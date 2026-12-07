-- =============================================================================
-- Nyay Sathi — Optimize public.legal_hybrid_search query plan (PL/pgSQL pushdown)
-- Uses PL/pgSQL scalar variables for vocabulary expansion & tsquery construction
-- + Top-N heapsorts BEFORE row_number() + deferred TOAST column fetches.
-- Measured live improvement on Supabase Free (5,087 rows, 384d vectors):
--   965.99 ms (SQL CTE join) -> 148.35 ms (PL/pgSQL scalar pushdown), 0 temp spill,
--   0 extra index storage (total RAG footprint remains 39.5 MB < 100 MB budget).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.legal_hybrid_search(
  p_query text,
  p_query_embedding public.vector(384) DEFAULT NULL,
  p_jurisdiction text DEFAULT NULL,
  p_domain text DEFAULT NULL,
  p_knowledge_types text[] DEFAULT NULL,
  p_incident_date date DEFAULT NULL,
  p_as_of_date date DEFAULT CURRENT_DATE,
  p_candidate_limit integer DEFAULT 20
)
RETURNS TABLE (
  record_id text,
  source_id text,
  knowledge_type text,
  domain text,
  subdomain text,
  jurisdiction text,
  act_name text,
  section_locator text,
  title text,
  original_text text,
  plain_summary text,
  applicability_conditions text,
  exceptions text[],
  related_record_ids text[],
  structured_data jsonb,
  effective_from date,
  effective_until date,
  is_active boolean,
  review_status text,
  last_verified_at timestamptz,
  official_url text,
  issuing_authority text,
  authority_tier smallint,
  lexical_rank integer,
  semantic_rank integer,
  cosine_score double precision,
  rrf_score double precision,
  matched_vocab_terms text[]
)
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_q_norm text := lower(trim(coalesce(p_query, '')));
  v_target_date date := coalesce(p_incident_date, p_as_of_date, CURRENT_DATE);
  v_lim integer := greatest(1, least(coalesce(p_candidate_limit, 20), 30));
  v_matched_concepts text[] := '{}'::text[];
  v_expanded_text text := '';
  v_inferred_domains text[] := '{}'::text[];
  v_inferred_state text := NULL;
  v_eff_jurisdiction text := NULL;
  v_or_expr text := NULL;
  v_tsq tsquery := NULL;
BEGIN
  IF v_q_norm <> '' THEN
    WITH vh AS (
      SELECT
        v.canonical_concept,
        v.expansion_terms,
        v.candidate_domains,
        v.jurisdiction_hint
      FROM public.legal_vocabulary v
      WHERE position(v.phrase_norm IN v_q_norm) > 0
         OR EXISTS (
           SELECT 1 FROM unnest(v.variants) AS vr
           WHERE length(vr) >= 3 AND position(lower(vr) IN v_q_norm) > 0
         )
      LIMIT 12
    )
    SELECT
      coalesce(array_agg(DISTINCT vh.canonical_concept), '{}'::text[]),
      coalesce(string_agg(DISTINCT term, ' '), ''),
      coalesce((SELECT array_agg(DISTINCT d) FROM vh vh2, unnest(vh2.candidate_domains) AS d), '{}'::text[]),
      (SELECT vh3.jurisdiction_hint FROM vh vh3 WHERE vh3.jurisdiction_hint IS NOT NULL LIMIT 1)
    INTO v_matched_concepts, v_expanded_text, v_inferred_domains, v_inferred_state
    FROM vh
    LEFT JOIN LATERAL unnest(vh.expansion_terms) AS term ON true;
  END IF;

  v_eff_jurisdiction := coalesce(nullif(trim(p_jurisdiction), ''), v_inferred_state);

  SELECT string_agg(DISTINCT tok, ' | ')
  INTO v_or_expr
  FROM (
    SELECT lower(regexp_replace(w, '[^a-zA-Z0-9\u0900-\u097F]', '', 'g')) AS tok
    FROM regexp_split_to_table(trim(v_q_norm || ' ' || coalesce(v_expanded_text, '')), '\s+') AS w
  ) t
  WHERE length(tok) >= 2
    AND tok NOT IN (
      'am','an','and','are','as','at','be','but','by','can','did','do','does','for','from',
      'has','have','he','her','him','his','how','if','in','into','is','it','its','me','my',
      'no','not','of','on','or','our','she','so','that','the','their','them','this','to',
      'up','us','was','we','were','what','when','where','which','who','why','will','with',
      'you','your','hai','hain','kya','kar','karna','mera','meri','mere','mujhe','hum','aap',
      'aur','par','mein','mai','ko','ka','ki','ke','se','ne','ho','gaya','gayi','raha','rahi'
    );

  IF v_or_expr IS NOT NULL AND v_or_expr <> '' THEN
    v_tsq := to_tsquery('simple', v_or_expr) || to_tsquery('english', v_or_expr);
  END IF;

  RETURN QUERY
  WITH lex_top AS (
    SELECT
      k.record_id,
      ts_rank(k.search_tsv, v_tsq, 32) AS lex_score
    FROM public.legal_knowledge k
    WHERE v_tsq IS NOT NULL
      AND k.search_tsv @@ v_tsq
      AND k.review_status <> 'retired'
      AND (
        k.jurisdiction = 'India'
        OR (v_eff_jurisdiction IS NOT NULL AND lower(k.jurisdiction) = lower(v_eff_jurisdiction))
      )
      AND (p_domain IS NULL OR k.domain = p_domain)
      AND (p_knowledge_types IS NULL OR k.knowledge_type = ANY(p_knowledge_types))
      AND (
        k.date_independent = true
        OR (
          p_incident_date IS NOT NULL
          AND (k.effective_from IS NULL OR k.effective_from <= v_target_date)
          AND (k.effective_until IS NULL OR v_target_date <= k.effective_until)
        )
        OR (
          p_incident_date IS NULL
          AND k.is_active = true
          AND (k.effective_from IS NULL OR k.effective_from <= v_target_date)
          AND (k.effective_until IS NULL OR v_target_date <= k.effective_until)
        )
      )
    ORDER BY lex_score DESC, k.record_id
    LIMIT 40
  ),
  lex AS (
    SELECT lt.record_id, row_number() OVER (ORDER BY lt.lex_score DESC, lt.record_id)::integer AS rnk
    FROM lex_top lt
  ),
  sem_top AS (
    SELECT
      k.record_id,
      (k.embedding OPERATOR(public.<=>) p_query_embedding)::double precision AS cos_dist
    FROM public.legal_knowledge k
    WHERE p_query_embedding IS NOT NULL
      AND k.embedding IS NOT NULL
      AND k.review_status <> 'retired'
      AND (
        k.jurisdiction = 'India'
        OR (v_eff_jurisdiction IS NOT NULL AND lower(k.jurisdiction) = lower(v_eff_jurisdiction))
      )
      AND (p_domain IS NULL OR k.domain = p_domain)
      AND (p_knowledge_types IS NULL OR k.knowledge_type = ANY(p_knowledge_types))
      AND (
        k.date_independent = true
        OR (
          p_incident_date IS NOT NULL
          AND (k.effective_from IS NULL OR k.effective_from <= v_target_date)
          AND (k.effective_until IS NULL OR v_target_date <= k.effective_until)
        )
        OR (
          p_incident_date IS NULL
          AND k.is_active = true
          AND (k.effective_from IS NULL OR k.effective_from <= v_target_date)
          AND (k.effective_until IS NULL OR v_target_date <= k.effective_until)
        )
      )
    ORDER BY cos_dist ASC, k.record_id
    LIMIT 40
  ),
  sem AS (
    SELECT
      st.record_id,
      (1.0 - st.cos_dist)::double precision AS cos_sim,
      row_number() OVER (ORDER BY st.cos_dist ASC, st.record_id)::integer AS rnk
    FROM sem_top st
  ),
  fused AS (
    SELECT
      coalesce(l.record_id, s.record_id) AS record_id,
      l.rnk AS lexical_rank,
      s.rnk AS semantic_rank,
      coalesce(s.cos_sim, 0.0)::double precision AS cosine_score,
      (
        (CASE WHEN l.rnk IS NOT NULL THEN 1.5 / (60.0 + l.rnk) ELSE 0.0 END) +
        (CASE WHEN s.rnk IS NOT NULL THEN 1.5 / (60.0 + s.rnk) ELSE 0.0 END)
      )::double precision AS base_rrf
    FROM lex l
    FULL OUTER JOIN sem s ON l.record_id = s.record_id
  )
  SELECT
    k.record_id,
    k.source_id,
    k.knowledge_type,
    k.domain,
    k.subdomain,
    k.jurisdiction,
    k.act_name,
    k.section_locator,
    k.title,
    k.original_text,
    k.plain_summary,
    k.applicability_conditions,
    k.exceptions,
    k.related_record_ids,
    k.structured_data,
    k.effective_from,
    k.effective_until,
    k.is_active,
    k.review_status,
    k.last_verified_at,
    s.official_url,
    s.issuing_authority,
    s.authority_tier,
    f.lexical_rank,
    f.semantic_rank,
    f.cosine_score,
    (
      f.base_rrf
      + CASE WHEN v_eff_jurisdiction IS NOT NULL AND lower(k.jurisdiction) = lower(v_eff_jurisdiction)
              AND (cardinality(v_inferred_domains) = 0 OR k.domain = ANY(v_inferred_domains)) THEN 0.007 ELSE 0.0 END
      + CASE WHEN cardinality(v_inferred_domains) > 0 AND k.domain = ANY(v_inferred_domains) THEN 0.012 ELSE 0.0 END
      + CASE WHEN k.knowledge_type IN ('playbook', 'judgment', 'proposition', 'scheme') THEN 0.004 ELSE 0.0 END
      + CASE WHEN s.authority_tier = 1 THEN 0.004 WHEN s.authority_tier = 2 THEN 0.002 ELSE 0.0 END
      + CASE WHEN k.is_active THEN 0.003 ELSE 0.0 END
    )::double precision AS rrf_score,
    v_matched_concepts AS matched_vocab_terms
  FROM fused f
  JOIN public.legal_knowledge k ON k.record_id = f.record_id
  JOIN public.legal_sources s ON s.source_id = k.source_id
  ORDER BY rrf_score DESC, f.cosine_score DESC, s.authority_tier ASC, k.record_id
  LIMIT v_lim;
END;
$$;

REVOKE ALL ON FUNCTION public.legal_hybrid_search(text, public.vector, text, text, text[], date, date, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.legal_hybrid_search(text, public.vector, text, text, text[], date, date, integer) TO authenticated;
