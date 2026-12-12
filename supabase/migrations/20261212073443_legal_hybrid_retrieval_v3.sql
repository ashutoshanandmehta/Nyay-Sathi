-- V3 retrieval preserves the legacy RPC for rollback. Historical candidates
-- are returned only for an explicitly unconfirmed incident date. The Edge
-- retrieval port supplies per-source uncertainty and publication checks.
-- The preceding v3 turn migration creates the cosine HNSW index.
CREATE OR REPLACE FUNCTION public.legal_hybrid_search_v3(
  p_query text,
  p_query_embedding public.vector(384) DEFAULT NULL,
  p_jurisdiction text DEFAULT NULL,
  p_domain text DEFAULT NULL,
  p_knowledge_types text[] DEFAULT NULL,
  p_incident_date date DEFAULT NULL,
  p_as_of_date date DEFAULT CURRENT_DATE,
  p_candidate_limit integer DEFAULT 20,
  p_unconfirmed_incident_date boolean DEFAULT false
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
SET hnsw.iterative_scan = 'relaxed_order'
SET hnsw.ef_search = '64'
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
          AND (k.effective_from IS NULL OR k.effective_from <= v_target_date)
          AND (
            p_unconfirmed_incident_date
            OR (k.is_active AND (k.effective_until IS NULL OR v_target_date <= k.effective_until))
          )
        )
      )
    ORDER BY lex_score DESC, k.record_id
    LIMIT 40
  ),
  lex AS (
    SELECT lt.record_id, row_number() OVER (ORDER BY lt.lex_score DESC, lt.record_id)::integer AS rnk
    FROM lex_top lt
  ),
  sem_top AS MATERIALIZED (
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
          AND (k.effective_from IS NULL OR k.effective_from <= v_target_date)
          AND (
            p_unconfirmed_incident_date
            OR (k.is_active AND (k.effective_until IS NULL OR v_target_date <= k.effective_until))
          )
        )
      )
    -- The planner can use the cosine HNSW index only with direct distance ordering and a limit.
    ORDER BY k.embedding OPERATOR(public.<=>) p_query_embedding ASC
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

REVOKE ALL ON FUNCTION public.legal_hybrid_search_v3(text, public.vector, text, text, text[], date, date, integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.legal_hybrid_search_v3(text, public.vector, text, text, text[], date, date, integer, boolean) TO service_role;

-- Reuse the existing private TTL/size maintenance routine.
select cron.schedule(
  'nyay-v3-public-retrieval-cache',
  '*/15 * * * *',
  $job$select private.prune_public_retrieval_cache('v2.0', 2000)$job$
);

-- Only refresh records that still identify the verified public service.
-- Preserve explicit retirement and any newer manual verification.
update public.nyay_verified_contacts as contact
set official_source_url = verified.source_url,
    label = coalesce(verified.label, contact.label),
    checked_at = date '2026-12-12',
    revalidate_after = date '2027-03-12'
from (values
  ('india-erss-112', '112', null,
    'https://www.mha.gov.in/sites/default/files/AREnglish_24032026.pdf#page=294'),
  ('india-women-181', '181', 'Women Helpline (where operational)',
    'https://www.sansad.in/getFile/annex/270/AU4318_RJynhA.pdf?source=pqars#page=1'),
  ('india-telemanas-14416', '14416', null,
    'https://telemanas.mohfw.gov.in/about/tele-manas'),
  ('india-cyber-1930', '1930', null,
    'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2287674&reg=48&lang=2'),
  ('india-cyber-portal', 'https://cybercrime.gov.in/', null,
    'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2287674&reg=48&lang=2'),
  ('india-ambulance-108', '108', 'Emergency Ambulance Service (where operational)',
    'https://nhm.gov.in/nrhm-components/index1.php?lang=1&level=2&lid=189&sublinkid=1217')
) as verified(id, destination, label, source_url)
where contact.id = verified.id
  and contact.destination = verified.destination
  and contact.jurisdiction = 'India'
  and contact.checked_at < date '2026-12-12'
  and not contact.retired;
