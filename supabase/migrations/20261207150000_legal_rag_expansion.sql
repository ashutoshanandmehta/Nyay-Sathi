-- =============================================================================
-- Nyay Sathi — Free-Tier Legal RAG Expansion Migration
-- Version: 20261207150000
-- Compatibility: Supabase Free Tier (Postgres 17 + pgvector 0.8.2 + pg_trgm)
-- Safety: Strictly additive & idempotent (ZERO DROP statements, preserves all
--         existing nyay_* tables, auth, profiles, cases, and private storage).
-- =============================================================================

-- 1. Extensions (pgvector already enabled in public; enable pg_trgm for Hindi/Hinglish fuzzy lookup)
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

-- Ensure private internal trigger helper exists (already created in 20261207133800)
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.set_updated_at() FROM PUBLIC, anon, authenticated;

-- =============================================================================
-- TABLE 1: public.legal_sources
-- Canonical source register for statutes, rules, notifications, judgments,
-- government schemes, and official portals.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.legal_sources (
  source_id text PRIMARY KEY CHECK (char_length(trim(source_id)) BETWEEN 2 AND 120),
  document_title text NOT NULL CHECK (char_length(trim(document_title)) >= 3),
  official_url text NOT NULL CHECK (official_url ~ '^https?://'),
  issuing_authority text NOT NULL CHECK (char_length(trim(issuing_authority)) >= 2),
  document_type text NOT NULL CHECK (
    document_type IN (
      'central_act',
      'state_act',
      'rules_regulations',
      'notification_circular',
      'supreme_court_judgment',
      'high_court_judgment',
      'scheme_guideline',
      'official_portal',
      'curated_playbook_pack',
      'curated_template_pack'
    )
  ),
  jurisdiction text NOT NULL DEFAULT 'India',
  authority_tier smallint NOT NULL DEFAULT 2 CHECK (authority_tier BETWEEN 1 AND 5),
  publication_date date,
  document_hash text,
  version text NOT NULL DEFAULT 'v1',
  last_verified_at timestamptz NOT NULL DEFAULT now(),
  ingestion_status text NOT NULL DEFAULT 'verified' CHECK (
    ingestion_status IN ('verified', 'partial', 'failed', 'superseded', 'pending')
  ),
  notes text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_legal_sources_jurisdiction_type
  ON public.legal_sources (jurisdiction, document_type);
CREATE INDEX IF NOT EXISTS idx_legal_sources_status
  ON public.legal_sources (ingestion_status);

ALTER TABLE public.legal_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.legal_sources FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.legal_sources TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'legal_sources' AND policyname = 'legal_sources_public_read'
  ) THEN
    CREATE POLICY legal_sources_public_read ON public.legal_sources
      FOR SELECT TO authenticated
      USING (ingestion_status IN ('verified', 'partial', 'superseded'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_legal_sources_updated_at') THEN
    CREATE TRIGGER trg_legal_sources_updated_at
      BEFORE UPDATE ON public.legal_sources
      FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
  END IF;
END $$;

-- =============================================================================
-- TABLE 2: public.legal_knowledge
-- Unified searchable knowledge table for statutes, rules, judicial precedents,
-- practical citizen playbooks, legal propositions, and bilingual complaint
-- templates. Uses JSONB for optional structured fields and a single vector(384)
-- column (consistent with OpenAI text-embedding-3-small 384d).
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.legal_knowledge (
  record_id text PRIMARY KEY CHECK (char_length(trim(record_id)) BETWEEN 3 AND 160),
  source_id text NOT NULL REFERENCES public.legal_sources(source_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  knowledge_type text NOT NULL CHECK (
    knowledge_type IN (
      'statute',
      'rule',
      'notification',
      'judgment',
      'playbook',
      'proposition',
      'complaint_template',
      'scheme',
      'definition'
    )
  ),
  domain text NOT NULL CHECK (
    domain IN (
      'land_property',
      'police_criminal',
      'family_vulnerable',
      'labour_wages',
      'government_welfare',
      'banking_cyber_fraud',
      'consumer_protection',
      'civil_contracts',
      'tenancy_rera',
      'rti_governance',
      'electricity_utilities',
      'motor_accident',
      'legal_aid_adr',
      'constitutional_rights'
    )
  ),
  subdomain text NOT NULL DEFAULT 'general',
  jurisdiction text NOT NULL DEFAULT 'India',
  act_name text NOT NULL DEFAULT '',
  section_locator text NOT NULL DEFAULT '',
  title text NOT NULL CHECK (char_length(trim(title)) >= 3),
  original_text text NOT NULL CHECK (char_length(trim(original_text)) >= 20),
  plain_summary text NOT NULL DEFAULT '',
  keywords text[] NOT NULL DEFAULT '{}'::text[],
  regional_synonyms text[] NOT NULL DEFAULT '{}'::text[],
  applicability_conditions text NOT NULL DEFAULT '',
  exceptions text[] NOT NULL DEFAULT '{}'::text[],
  related_record_ids text[] NOT NULL DEFAULT '{}'::text[],
  structured_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  effective_from date,
  effective_until date,
  date_independent boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  review_status text NOT NULL DEFAULT 'source_verified_unreviewed' CHECK (
    review_status IN (
      'source_verified_unreviewed',
      'ai_structured_unreviewed',
      'human_reviewed',
      'retired'
    )
  ),
  reviewed_by text,
  reviewed_at timestamptz,
  last_verified_at timestamptz NOT NULL DEFAULT now(),
  content_hash text NOT NULL CHECK (char_length(content_hash) >= 16),
  corpus_version text NOT NULL DEFAULT 'v2.0',
  embedding_model text NOT NULL DEFAULT 'text-embedding-3-small',
  embedding_version text NOT NULL DEFAULT 'openai:text-embedding-3-small:dimensions=384:v1',
  embedding public.vector(384),
  search_tsv tsvector,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Prevent false human-reviewed claims at the database constraint layer
  CONSTRAINT legal_knowledge_honest_review_check CHECK (
    review_status <> 'human_reviewed' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  )
);

-- Maintain weighted bilingual search_tsv automatically via trigger
-- Combines 'simple' (preserves Hindi Devanagari, Hinglish, and exact section numbers)
-- with 'english' (morphological stemming for English legal terms).
CREATE OR REPLACE FUNCTION private.legal_knowledge_build_tsv()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_kw text;
  v_syn text;
  v_struct_terms text;
BEGIN
  v_kw := coalesce(array_to_string(NEW.keywords, ' '), '');
  v_syn := coalesce(array_to_string(NEW.regional_synonyms, ' '), '');
  v_struct_terms := coalesce(NEW.structured_data->>'problem_description', '') || ' ' ||
                    coalesce(NEW.structured_data->>'authority', '') || ' ' ||
                    coalesce(NEW.structured_data->>'citation', '');

  NEW.search_tsv :=
    setweight(to_tsvector('simple', coalesce(NEW.title, '') || ' ' || coalesce(NEW.act_name, '') || ' ' || coalesce(NEW.section_locator, '')), 'A') ||
    setweight(to_tsvector('simple', v_kw || ' ' || v_syn), 'A') ||
    setweight(to_tsvector('english', coalesce(NEW.title, '') || ' ' || coalesce(NEW.act_name, '') || ' ' || coalesce(NEW.plain_summary, '')), 'B') ||
    setweight(to_tsvector('english', left(coalesce(NEW.original_text, ''), 4000) || ' ' || coalesce(NEW.applicability_conditions, '') || ' ' || v_struct_terms), 'C') ||
    setweight(to_tsvector('simple', left(coalesce(NEW.original_text, ''), 2000)), 'D');

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.legal_knowledge_build_tsv() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_legal_knowledge_build_tsv') THEN
    CREATE TRIGGER trg_legal_knowledge_build_tsv
      BEFORE INSERT OR UPDATE OF title, act_name, section_locator, plain_summary, original_text, keywords, regional_synonyms, applicability_conditions, structured_data
      ON public.legal_knowledge
      FOR EACH ROW EXECUTE FUNCTION private.legal_knowledge_build_tsv();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_legal_knowledge_updated_at') THEN
    CREATE TRIGGER trg_legal_knowledge_updated_at
      BEFORE UPDATE ON public.legal_knowledge
      FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
  END IF;
END $$;

-- Indexes for fast filtered lexical + exact vector search (under 100 MB budget)
CREATE INDEX IF NOT EXISTS idx_legal_knowledge_search_tsv
  ON public.legal_knowledge USING gin (search_tsv);
CREATE INDEX IF NOT EXISTS idx_legal_knowledge_source_id
  ON public.legal_knowledge (source_id);
CREATE INDEX IF NOT EXISTS idx_legal_knowledge_filter_active
  ON public.legal_knowledge (jurisdiction, domain, knowledge_type)
  WHERE is_active = true AND review_status <> 'retired';
CREATE INDEX IF NOT EXISTS idx_legal_knowledge_effective_dates
  ON public.legal_knowledge (effective_from, effective_until)
  WHERE review_status <> 'retired';
CREATE INDEX IF NOT EXISTS idx_legal_knowledge_content_hash
  ON public.legal_knowledge (content_hash);

-- NOTE (Section 10): Exact pgvector cosine scan is used as the initial benchmark
-- for ~5,000 records to save ~12-18 MB of index space and guarantee 100% recall.
-- Enable HNSW ONLY if measured warm vector scan latency exceeds 300 ms:
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_legal_knowledge_embedding_hnsw
--   ON public.legal_knowledge USING hnsw (embedding public.vector_cosine_ops)
--   WITH (m = 16, ef_construction = 64);

ALTER TABLE public.legal_knowledge ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.legal_knowledge FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.legal_knowledge TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'legal_knowledge' AND policyname = 'legal_knowledge_public_read'
  ) THEN
    CREATE POLICY legal_knowledge_public_read ON public.legal_knowledge
      FOR SELECT TO authenticated
      USING (review_status <> 'retired');
  END IF;
END $$;

-- =============================================================================
-- TABLE 3: public.legal_authorities
-- Verified official legal aid services, helplines, grievance portals, and
-- statutory authorities (NALSA, UPSLSA, BSLSA, pilot DLSAs, Tele-Law, CSC, etc.)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.legal_authorities (
  authority_id text PRIMARY KEY CHECK (char_length(trim(authority_id)) BETWEEN 3 AND 120),
  name text NOT NULL CHECK (char_length(trim(name)) >= 3),
  name_hi text NOT NULL DEFAULT '',
  category text NOT NULL CHECK (
    category IN (
      'legal_aid',
      'police_emergency',
      'cyber_fraud',
      'consumer',
      'banking_finance',
      'women_child',
      'labour',
      'revenue_land',
      'public_grievance',
      'welfare_ration',
      'electricity_utility',
      'human_rights_scst',
      'senior_disability'
    )
  ),
  jurisdiction text NOT NULL DEFAULT 'India',
  state text NOT NULL DEFAULT 'India',
  district text,
  phone_numbers text[] NOT NULL DEFAULT '{}'::text[],
  official_url text NOT NULL CHECK (official_url ~ '^https?://'),
  services text[] NOT NULL DEFAULT '{}'::text[],
  eligibility text NOT NULL DEFAULT 'Open to all eligible citizens as per statutory rules.',
  offline_channel text NOT NULL DEFAULT '',
  operating_hours text NOT NULL DEFAULT '',
  is_emergency boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  source_url text NOT NULL CHECK (source_url ~ '^https?://'),
  last_verified_at timestamptz NOT NULL DEFAULT now(),
  revalidate_after date NOT NULL DEFAULT (CURRENT_DATE + INTERVAL '90 days')::date,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_legal_authorities_cat_state
  ON public.legal_authorities (category, state)
  WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_legal_authorities_district
  ON public.legal_authorities (state, district)
  WHERE district IS NOT NULL AND is_active = true;

ALTER TABLE public.legal_authorities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.legal_authorities FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.legal_authorities TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'legal_authorities' AND policyname = 'legal_authorities_public_read'
  ) THEN
    CREATE POLICY legal_authorities_public_read ON public.legal_authorities
      FOR SELECT TO authenticated
      USING (is_active = true);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_legal_authorities_updated_at') THEN
    CREATE TRIGGER trg_legal_authorities_updated_at
      BEFORE UPDATE ON public.legal_authorities
      FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
  END IF;
END $$;

-- =============================================================================
-- TABLE 4: public.legal_vocabulary
-- Lightweight multilingual dictionary (Hindi, English, Hinglish, Romanized Hindi,
-- Bhojpuri, Awadhi, Maithili) for zero-LLM-cost query expansion.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.legal_vocabulary (
  vocab_id text PRIMARY KEY CHECK (char_length(trim(vocab_id)) BETWEEN 2 AND 100),
  phrase text NOT NULL,
  phrase_norm text NOT NULL,
  language_tag text NOT NULL CHECK (
    language_tag IN ('hi', 'en', 'hinglish', 'roman_hi', 'bhojpuri', 'awadhi', 'maithili')
  ),
  canonical_concept text NOT NULL,
  expansion_terms text[] NOT NULL DEFAULT '{}'::text[],
  variants text[] NOT NULL DEFAULT '{}'::text[],
  candidate_domains text[] NOT NULL DEFAULT '{}'::text[],
  jurisdiction_hint text,
  is_urgent boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_legal_vocabulary_phrase_trgm
  ON public.legal_vocabulary USING gin (phrase_norm extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_legal_vocabulary_variants_gin
  ON public.legal_vocabulary USING gin (variants);

ALTER TABLE public.legal_vocabulary ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.legal_vocabulary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.legal_vocabulary TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'legal_vocabulary' AND policyname = 'legal_vocabulary_public_read'
  ) THEN
    CREATE POLICY legal_vocabulary_public_read ON public.legal_vocabulary
      FOR SELECT TO authenticated
      USING (true);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_legal_vocabulary_updated_at') THEN
    CREATE TRIGGER trg_legal_vocabulary_updated_at
      BEFORE UPDATE ON public.legal_vocabulary
      FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
  END IF;
END $$;

-- =============================================================================
-- TABLE 5: public.public_retrieval_cache
-- Small bounded cache containing ONLY sanitized public legal query hashes and
-- retrieved record IDs. NEVER stores private user cases, user IDs, or PII.
-- Restricted strictly to service_role (no anon/authenticated access).
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.public_retrieval_cache (
  cache_key text PRIMARY KEY CHECK (
    cache_key ~ '^[a-f0-9]{64}$'
  ),
  corpus_version text NOT NULL,
  jurisdiction text NOT NULL DEFAULT 'India',
  domain_hint text,
  record_ids text[] NOT NULL DEFAULT '{}'::text[],
  authority_ids text[] NOT NULL DEFAULT '{}'::text[],
  hit_count integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + INTERVAL '24 hours')
);

CREATE INDEX IF NOT EXISTS idx_public_retrieval_cache_expires
  ON public.public_retrieval_cache (expires_at);
CREATE INDEX IF NOT EXISTS idx_public_retrieval_cache_version
  ON public.public_retrieval_cache (corpus_version);

ALTER TABLE public.public_retrieval_cache ENABLE ROW LEVEL SECURITY;
-- Zero client access: strictly server-side service_role only
REVOKE ALL ON TABLE public.public_retrieval_cache FROM PUBLIC, anon, authenticated;

-- Bounded cache pruning helper (max 2,000 rows, drops expired + stale corpus versions)
CREATE OR REPLACE FUNCTION private.prune_public_retrieval_cache(
  p_active_corpus_version text DEFAULT NULL,
  p_max_rows integer DEFAULT 2000
)
RETURNS integer
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_deleted integer := 0;
  v_overflow integer := 0;
BEGIN
  DELETE FROM public.public_retrieval_cache
  WHERE expires_at < now()
     OR (p_active_corpus_version IS NOT NULL AND corpus_version <> p_active_corpus_version);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  WITH ranked AS (
    SELECT cache_key,
           row_number() OVER (ORDER BY hit_count DESC, created_at DESC) AS rn
    FROM public.public_retrieval_cache
  )
  DELETE FROM public.public_retrieval_cache c
  USING ranked r
  WHERE c.cache_key = r.cache_key
    AND r.rn > greatest(100, p_max_rows);
  GET DIAGNOSTICS v_overflow = ROW_COUNT;

  RETURN v_deleted + v_overflow;
END;
$$;
REVOKE ALL ON FUNCTION private.prune_public_retrieval_cache(text, integer) FROM PUBLIC, anon, authenticated;

-- =============================================================================
-- SINGLE-RPC HYBRID RETRIEVAL: public.legal_hybrid_search
-- Combines:
--   1. Zero-LLM multilingual vocabulary expansion (public.legal_vocabulary)
--   2. Weighted PostgreSQL full-text search (GIN on search_tsv, English+Simple)
--   3. Native pgvector exact cosine similarity (<=> operator on vector(384))
--   4. Reciprocal Rank Fusion (RRF) with jurisdiction, current-law, domain,
--      and source authority-tier prioritization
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
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH params AS (
    SELECT
      lower(trim(coalesce(p_query, ''))) AS q_norm,
      coalesce(p_incident_date, p_as_of_date, CURRENT_DATE) AS target_date,
      greatest(1, least(coalesce(p_candidate_limit, 20), 30)) AS lim
  ),
  -- Step 1: Zero-LLM dictionary expansion from legal_vocabulary
  vocab_hits AS (
    SELECT
      v.phrase,
      v.canonical_concept,
      v.expansion_terms,
      v.candidate_domains,
      v.jurisdiction_hint
    FROM public.legal_vocabulary v, params pm
    WHERE pm.q_norm <> ''
      AND (
        position(v.phrase_norm IN pm.q_norm) > 0
        OR EXISTS (
          SELECT 1
          FROM unnest(v.variants) AS vr
          WHERE length(vr) >= 3 AND position(lower(vr) IN pm.q_norm) > 0
        )
        OR (
          length(pm.q_norm) BETWEEN 4 AND 80
          AND extensions.similarity(v.phrase_norm, pm.q_norm) >= 0.45
        )
      )
    LIMIT 12
  ),
  vocab_agg AS (
    SELECT
      coalesce(array_agg(DISTINCT vh.canonical_concept), '{}'::text[]) AS matched_concepts,
      coalesce(string_agg(DISTINCT term, ' '), '') AS expanded_text,
      coalesce(
        (SELECT array_agg(DISTINCT d) FROM vocab_hits vh2, unnest(vh2.candidate_domains) AS d),
        '{}'::text[]
      ) AS inferred_domains,
      (SELECT vh3.jurisdiction_hint FROM vocab_hits vh3 WHERE vh3.jurisdiction_hint IS NOT NULL LIMIT 1) AS inferred_state
    FROM vocab_hits vh
    LEFT JOIN LATERAL unnest(vh.expansion_terms) AS term ON true
  ),
  effective_scope AS (
    SELECT
      coalesce(nullif(trim(p_jurisdiction), ''), va.inferred_state) AS eff_jurisdiction,
      va.inferred_domains,
      va.matched_concepts,
      trim(pm.q_norm || ' ' || va.expanded_text) AS combined_query,
      pm.target_date,
      pm.lim
    FROM params pm, vocab_agg va
  ),
  -- Step 2: Clean tokens for English + Simple (Hindi/Hinglish/section-number) OR tsquery
  query_tokens AS (
    SELECT string_agg(DISTINCT tok, ' | ') AS or_expr
    FROM (
      SELECT lower(regexp_replace(w, '[^a-zA-Z0-9\u0900-\u097F]', '', 'g')) AS tok
      FROM effective_scope es,
           regexp_split_to_table(es.combined_query, '\s+') AS w
    ) t
    WHERE length(tok) >= 2
      AND tok NOT IN (
        'am','an','and','are','as','at','be','but','by','can','did','do','does','for','from',
        'has','have','he','her','him','his','how','if','in','into','is','it','its','me','my',
        'no','not','of','on','or','our','she','so','that','the','their','them','this','to',
        'up','us','was','we','were','what','when','where','which','who','why','will','with',
        'you','your','hai','hain','kya','kar','karna','mera','meri','mere','mujhe','hum','aap',
        'aur','par','mein','mai','ko','ka','ki','ke','se','ne','ho','gaya','gayi','raha','rahi'
      )
  ),
  parsed_tsq AS (
    SELECT
      CASE
        WHEN (SELECT or_expr FROM query_tokens) IS NOT NULL THEN
          to_tsquery('simple', (SELECT or_expr FROM query_tokens)) ||
          to_tsquery('english', (SELECT or_expr FROM query_tokens))
        ELSE NULL::tsquery
      END AS tsq
  ),
  -- Step 3: Indexed metadata, jurisdiction, and temporal applicability filtering
  eligible AS (
    SELECT
      k.*,
      s.official_url,
      s.issuing_authority,
      s.authority_tier
    FROM public.legal_knowledge k
    JOIN public.legal_sources s ON s.source_id = k.source_id
    CROSS JOIN effective_scope es
    WHERE k.review_status <> 'retired'
      AND (
        k.jurisdiction = 'India'
        OR (es.eff_jurisdiction IS NOT NULL AND lower(k.jurisdiction) = lower(es.eff_jurisdiction))
      )
      AND (
        p_domain IS NULL OR k.domain = p_domain
      )
      AND (
        p_knowledge_types IS NULL OR k.knowledge_type = ANY(p_knowledge_types)
      )
      AND (
        k.date_independent = true
        OR (
          p_incident_date IS NOT NULL
          AND (k.effective_from IS NULL OR k.effective_from <= es.target_date)
          AND (k.effective_until IS NULL OR es.target_date <= k.effective_until)
        )
        OR (
          p_incident_date IS NULL
          AND k.is_active = true
          AND (k.effective_from IS NULL OR k.effective_from <= es.target_date)
          AND (k.effective_until IS NULL OR es.target_date <= k.effective_until)
        )
      )
  ),
  -- Step 4: Lexical candidates (GIN-accelerated)
  lex AS (
    SELECT
      e.record_id,
      row_number() OVER (
        ORDER BY
          ts_rank_cd(e.search_tsv, pt.tsq, 32) DESC,
          e.authority_tier ASC,
          e.record_id
      )::integer AS rnk
    FROM eligible e, parsed_tsq pt
    WHERE pt.tsq IS NOT NULL
      AND e.search_tsv @@ pt.tsq
    LIMIT 40
  ),
  -- Step 5: Exact pgvector cosine similarity candidates (native C operator <=>)
  sem AS (
    SELECT
      e.record_id,
      (1.0 - (e.embedding OPERATOR(public.<=>) p_query_embedding))::double precision AS cos_sim,
      row_number() OVER (
        ORDER BY (e.embedding OPERATOR(public.<=>) p_query_embedding) ASC, e.record_id
      )::integer AS rnk
    FROM eligible e
    WHERE p_query_embedding IS NOT NULL
      AND e.embedding IS NOT NULL
    LIMIT 40
  ),
  -- Step 6: Reciprocal Rank Fusion + deterministic legal prioritization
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
    e.record_id,
    e.source_id,
    e.knowledge_type,
    e.domain,
    e.subdomain,
    e.jurisdiction,
    e.act_name,
    e.section_locator,
    e.title,
    e.original_text,
    e.plain_summary,
    e.applicability_conditions,
    e.exceptions,
    e.related_record_ids,
    e.structured_data,
    e.effective_from,
    e.effective_until,
    e.is_active,
    e.review_status,
    e.last_verified_at,
    e.official_url,
    e.issuing_authority,
    e.authority_tier,
    f.lexical_rank,
    f.semantic_rank,
    f.cosine_score,
    (
      f.base_rrf
      + CASE WHEN es.eff_jurisdiction IS NOT NULL AND lower(e.jurisdiction) = lower(es.eff_jurisdiction) THEN 0.008 ELSE 0.0 END
      + CASE WHEN cardinality(es.inferred_domains) > 0 AND e.domain = ANY(es.inferred_domains) THEN 0.006 ELSE 0.0 END
      + CASE WHEN e.authority_tier = 1 THEN 0.004 WHEN e.authority_tier = 2 THEN 0.002 ELSE 0.0 END
      + CASE WHEN e.is_active THEN 0.003 ELSE 0.0 END
    )::double precision AS rrf_score,
    es.matched_concepts AS matched_vocab_terms
  FROM fused f
  JOIN eligible e ON e.record_id = f.record_id
  CROSS JOIN effective_scope es
  ORDER BY rrf_score DESC, f.cosine_score DESC, e.authority_tier ASC, e.record_id
  LIMIT (SELECT lim FROM effective_scope);
$$;

REVOKE ALL ON FUNCTION public.legal_hybrid_search(text, public.vector, text, text, text[], date, date, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.legal_hybrid_search(text, public.vector, text, text, text[], date, date, integer) TO authenticated;

-- =============================================================================
-- COMPANION RPC: public.legal_lookup_authorities
-- Fast verified authority / helpline / DLSA lookup by category and state/district
-- =============================================================================
CREATE OR REPLACE FUNCTION public.legal_lookup_authorities(
  p_category text DEFAULT NULL,
  p_state text DEFAULT NULL,
  p_district text DEFAULT NULL,
  p_limit integer DEFAULT 6
)
RETURNS TABLE (
  authority_id text,
  name text,
  name_hi text,
  category text,
  jurisdiction text,
  state text,
  district text,
  phone_numbers text[],
  official_url text,
  services text[],
  eligibility text,
  offline_channel text,
  is_emergency boolean,
  source_url text,
  last_verified_at timestamptz
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT
    a.authority_id,
    a.name,
    a.name_hi,
    a.category,
    a.jurisdiction,
    a.state,
    a.district,
    a.phone_numbers,
    a.official_url,
    a.services,
    a.eligibility,
    a.offline_channel,
    a.is_emergency,
    a.source_url,
    a.last_verified_at
  FROM public.legal_authorities a
  WHERE a.is_active = true
    AND (p_category IS NULL OR a.category = p_category)
    AND (
      a.state = 'India'
      OR (p_state IS NOT NULL AND lower(a.state) = lower(p_state))
    )
    AND (
      a.district IS NULL
      OR (p_district IS NOT NULL AND lower(a.district) = lower(p_district))
    )
  ORDER BY
    a.is_emergency DESC,
    CASE WHEN p_district IS NOT NULL AND lower(coalesce(a.district, '')) = lower(p_district) THEN 0 ELSE 1 END,
    CASE WHEN p_state IS NOT NULL AND lower(a.state) = lower(p_state) THEN 0 ELSE 1 END,
    a.authority_id
  LIMIT greatest(1, least(coalesce(p_limit, 6), 20));
$$;

REVOKE ALL ON FUNCTION public.legal_lookup_authorities(text, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.legal_lookup_authorities(text, text, text, integer) TO authenticated;

-- =============================================================================
-- INTERNAL STORAGE MEASUREMENT VIEW / HELPER (service_role only, never user-facing)
-- =============================================================================
CREATE OR REPLACE FUNCTION private.measure_legal_rag_footprint()
RETURNS TABLE (
  table_name text,
  exact_rows bigint,
  table_bytes bigint,
  index_bytes bigint,
  total_bytes bigint,
  total_pretty text
)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_tbl text;
  v_oid oid;
  v_cnt bigint;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'legal_sources',
    'legal_knowledge',
    'legal_authorities',
    'legal_vocabulary',
    'public_retrieval_cache'
  ] LOOP
    SELECT c.oid INTO v_oid
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = v_tbl;

    IF v_oid IS NOT NULL THEN
      EXECUTE format('SELECT count(*) FROM public.%I', v_tbl) INTO v_cnt;
      table_name := v_tbl;
      exact_rows := v_cnt;
      table_bytes := pg_relation_size(v_oid);
      index_bytes := pg_indexes_size(v_oid);
      total_bytes := pg_total_relation_size(v_oid);
      total_pretty := pg_size_pretty(total_bytes);
      RETURN NEXT;
    END IF;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION private.measure_legal_rag_footprint() FROM PUBLIC, anon, authenticated;
