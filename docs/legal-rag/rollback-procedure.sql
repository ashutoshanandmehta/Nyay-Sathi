-- =============================================================================
-- Nyay Sathi — Legal RAG Expansion Rollback Procedure
-- Target Migration: 20261207150000_legal_rag_expansion.sql
--
-- IMPORTANT:
--   1. The expansion migration is 100% additive and does NOT modify or drop any
--      existing nyay_* tables, RLS policies, user profiles, cases, or storage.
--   2. Safe instant rollback (Step A): simply point nyay-api back to the legacy
--      nyay_legal_hybrid_search RPC / previous Edge Function version. Zero DB
--      changes required and zero data loss.
--   3. Full schema removal (Step B — DESTRUCTIVE, requires explicit operator
--      approval and verification that no active Edge Function depends on these
--      objects).
-- =============================================================================

-- STEP A (NON-DESTRUCTIVE): Disable new corpus traffic by switching Edge Function
-- env var NYAY_RAG_V2_ENABLED=false or redeploying nyay-api v17.
-- Existing public.nyay_legal_passages (50 rows) and public.nyay_legal_hybrid_search
-- remain completely intact throughout the migration.

-- STEP B (OPTIONAL FULL CLEANUP — RUN ONLY AFTER STEP A IS VERIFIED):
BEGIN;

DROP FUNCTION IF EXISTS public.legal_hybrid_search(text, public.vector, text, text, text[], date, date, integer);
DROP FUNCTION IF EXISTS public.legal_lookup_authorities(text, text, text, integer);
DROP FUNCTION IF EXISTS private.measure_legal_rag_footprint();
DROP FUNCTION IF EXISTS private.prune_public_retrieval_cache(text, integer);

DROP TABLE IF EXISTS public.public_retrieval_cache;
DROP TABLE IF EXISTS public.legal_vocabulary;
DROP TABLE IF EXISTS public.legal_authorities;
DROP TABLE IF EXISTS public.legal_knowledge;
DROP TABLE IF EXISTS public.legal_sources;

DROP FUNCTION IF EXISTS private.legal_knowledge_build_tsv();

-- Note: Keep pg_trgm extension and private.set_updated_at() intact because
-- private.set_updated_at() is used by nyay_user_profiles, nyay_support_tickets,
-- and nyay_private_files.

COMMIT;
