-- =============================================================================
-- NyaySaathi AI: Database (Profiles, Support Tickets, Private File Registry),
-- Private Supabase Storage Buckets & RLS, plus Security & FK Index Hardening
-- Purely additive, idempotent migration (zero DROP statements)
-- =============================================================================

-- 1. Private internal schema for trigger functions (not exposed via Data API)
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

-- 2. User Profiles Table (for Account page & Gmail OTP signup metadata)
CREATE TABLE IF NOT EXISTS public.nyay_user_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  full_name text,
  indian_mobile text CHECK (
    indian_mobile IS NULL OR indian_mobile ~ '^\+91[6-9][0-9]{9}$'
  ),
  preferred_language text NOT NULL DEFAULT 'hi' CHECK (
    preferred_language IN ('hi', 'en', 'hinglish')
  ),
  primary_topics text[] NOT NULL DEFAULT '{}'::text[],
  city text,
  state text,
  avatar_storage_path text CHECK (
    avatar_storage_path IS NULL OR avatar_storage_path LIKE user_id::text || '/%'
  ),
  notification_preferences jsonb NOT NULL DEFAULT '{"email_updates": true, "case_reminders": true}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.nyay_user_profiles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.nyay_user_profiles FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.nyay_user_profiles TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nyay_user_profiles' AND policyname='profile_owner_select') THEN
    CREATE POLICY profile_owner_select ON public.nyay_user_profiles
      FOR SELECT TO authenticated
      USING ((SELECT auth.uid()) = user_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nyay_user_profiles' AND policyname='profile_owner_insert') THEN
    CREATE POLICY profile_owner_insert ON public.nyay_user_profiles
      FOR INSERT TO authenticated
      WITH CHECK ((SELECT auth.uid()) = user_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nyay_user_profiles' AND policyname='profile_owner_update') THEN
    CREATE POLICY profile_owner_update ON public.nyay_user_profiles
      FOR UPDATE TO authenticated
      USING ((SELECT auth.uid()) = user_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false)
      WITH CHECK ((SELECT auth.uid()) = user_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nyay_user_profiles' AND policyname='profile_owner_delete') THEN
    CREATE POLICY profile_owner_delete ON public.nyay_user_profiles
      FOR DELETE TO authenticated
      USING ((SELECT auth.uid()) = user_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_nyay_user_profiles_updated_at') THEN
    CREATE TRIGGER trg_nyay_user_profiles_updated_at
      BEFORE UPDATE ON public.nyay_user_profiles
      FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
  END IF;
END $$;

-- Auto-provision profile for every non-anonymous auth.users signup/update
CREATE OR REPLACE FUNCTION private.handle_new_user_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_full_name text;
  v_mobile text;
  v_topics text[];
BEGIN
  IF coalesce(NEW.is_anonymous, false) THEN
    RETURN NEW;
  END IF;

  v_full_name := nullif(trim(coalesce(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', '')), '');
  v_mobile := nullif(trim(coalesce(NEW.raw_user_meta_data->>'indian_mobile', '')), '');
  IF v_mobile IS NOT NULL AND v_mobile !~ '^\+91[6-9][0-9]{9}$' THEN
    v_mobile := NULL;
  END IF;

  IF jsonb_typeof(NEW.raw_user_meta_data->'primary_topics') = 'array' THEN
    SELECT coalesce(array_agg(elem), '{}'::text[])
      INTO v_topics
    FROM jsonb_array_elements_text(NEW.raw_user_meta_data->'primary_topics') AS t(elem);
  ELSE
    v_topics := '{}'::text[];
  END IF;

  INSERT INTO public.nyay_user_profiles (user_id, email, full_name, indian_mobile, primary_topics)
  VALUES (NEW.id, NEW.email, v_full_name, v_mobile, v_topics)
  ON CONFLICT (user_id) DO UPDATE SET
    email = coalesce(EXCLUDED.email, public.nyay_user_profiles.email),
    full_name = coalesce(public.nyay_user_profiles.full_name, EXCLUDED.full_name),
    indian_mobile = coalesce(public.nyay_user_profiles.indian_mobile, EXCLUDED.indian_mobile),
    primary_topics = CASE
      WHEN cardinality(public.nyay_user_profiles.primary_topics) = 0 THEN EXCLUDED.primary_topics
      ELSE public.nyay_user_profiles.primary_topics
    END,
    updated_at = now();

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.handle_new_user_profile() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'on_auth_user_profile_sync') THEN
    CREATE TRIGGER on_auth_user_profile_sync
      AFTER INSERT OR UPDATE OF email, raw_user_meta_data ON auth.users
      FOR EACH ROW EXECUTE FUNCTION private.handle_new_user_profile();
  END IF;
END $$;

-- Backfill existing non-anonymous users cleanly
INSERT INTO public.nyay_user_profiles (user_id, email, full_name, indian_mobile, primary_topics)
SELECT
  u.id,
  u.email,
  nullif(trim(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', '')), ''),
  CASE
    WHEN (u.raw_user_meta_data->>'indian_mobile') ~ '^\+91[6-9][0-9]{9}$'
    THEN u.raw_user_meta_data->>'indian_mobile'
    ELSE NULL
  END,
  CASE
    WHEN jsonb_typeof(u.raw_user_meta_data->'primary_topics') = 'array'
    THEN coalesce((SELECT array_agg(elem) FROM jsonb_array_elements_text(u.raw_user_meta_data->'primary_topics') AS t(elem)), '{}'::text[])
    ELSE '{}'::text[]
  END
FROM auth.users u
WHERE coalesce(u.is_anonymous, false) = false
  AND u.email IS NOT NULL
ON CONFLICT (user_id) DO NOTHING;

-- 3. Support Tickets Table (for Help & Support page)
CREATE TABLE IF NOT EXISTS public.nyay_support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  case_id uuid REFERENCES public.nyay_cases(id) ON DELETE SET NULL,
  category text NOT NULL DEFAULT 'case_help' CHECK (
    category IN ('account', 'billing', 'case_help', 'bug_report', 'privacy_data', 'other')
  ),
  subject text NOT NULL CHECK (char_length(trim(subject)) BETWEEN 3 AND 200),
  message text NOT NULL CHECK (char_length(trim(message)) BETWEEN 5 AND 5000),
  status text NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'in_progress', 'resolved', 'closed')
  ),
  priority text NOT NULL DEFAULT 'normal' CHECK (
    priority IN ('low', 'normal', 'high', 'urgent')
  ),
  attachment_paths text[] NOT NULL DEFAULT '{}'::text[],
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nyay_support_tickets_owner_created
  ON public.nyay_support_tickets (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_nyay_support_tickets_case_id
  ON public.nyay_support_tickets (case_id)
  WHERE case_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_nyay_support_tickets_status_created
  ON public.nyay_support_tickets (status, created_at DESC);

ALTER TABLE public.nyay_support_tickets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.nyay_support_tickets FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.nyay_support_tickets TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nyay_support_tickets' AND policyname='ticket_owner_select') THEN
    CREATE POLICY ticket_owner_select ON public.nyay_support_tickets
      FOR SELECT TO authenticated
      USING ((SELECT auth.uid()) = owner_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nyay_support_tickets' AND policyname='ticket_owner_insert') THEN
    CREATE POLICY ticket_owner_insert ON public.nyay_support_tickets
      FOR INSERT TO authenticated
      WITH CHECK ((SELECT auth.uid()) = owner_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nyay_support_tickets' AND policyname='ticket_owner_update') THEN
    CREATE POLICY ticket_owner_update ON public.nyay_support_tickets
      FOR UPDATE TO authenticated
      USING ((SELECT auth.uid()) = owner_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false)
      WITH CHECK ((SELECT auth.uid()) = owner_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nyay_support_tickets' AND policyname='ticket_owner_delete') THEN
    CREATE POLICY ticket_owner_delete ON public.nyay_support_tickets
      FOR DELETE TO authenticated
      USING ((SELECT auth.uid()) = owner_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_nyay_support_tickets_updated_at') THEN
    CREATE TRIGGER trg_nyay_support_tickets_updated_at
      BEFORE UPDATE ON public.nyay_support_tickets
      FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
  END IF;
END $$;

-- 4. Extend nyay_case_documents with private storage metadata (backwards-compatible)
ALTER TABLE public.nyay_case_documents
  ADD COLUMN IF NOT EXISTS storage_bucket text,
  ADD COLUMN IF NOT EXISTS storage_path text,
  ADD COLUMN IF NOT EXISTS storage_uploaded_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'nyay_case_documents_storage_path_owner_check'
  ) THEN
    ALTER TABLE public.nyay_case_documents
      ADD CONSTRAINT nyay_case_documents_storage_path_owner_check
      CHECK (storage_path IS NULL OR storage_path LIKE owner_id::text || '/%');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_nyay_case_documents_storage_path
  ON public.nyay_case_documents (storage_bucket, storage_path)
  WHERE storage_path IS NOT NULL;

-- 5. Private File Vault Registry Table (tracks all user-owned files across private buckets)
CREATE TABLE IF NOT EXISTS public.nyay_private_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bucket_id text NOT NULL CHECK (
    bucket_id IN ('nyay-case-evidence', 'nyay-user-uploads')
  ),
  storage_path text NOT NULL UNIQUE CHECK (
    storage_path LIKE owner_id::text || '/%'
  ),
  purpose text NOT NULL CHECK (
    purpose IN ('case_evidence', 'avatar', 'support_attachment', 'case_export')
  ),
  case_id uuid REFERENCES public.nyay_cases(id) ON DELETE SET NULL,
  document_id uuid REFERENCES public.nyay_case_documents(id) ON DELETE SET NULL,
  ticket_id uuid REFERENCES public.nyay_support_tickets(id) ON DELETE SET NULL,
  filename text NOT NULL CHECK (char_length(trim(filename)) BETWEEN 1 AND 255),
  mime_type text NOT NULL,
  byte_length integer NOT NULL CHECK (byte_length > 0 AND byte_length <= 15728640),
  sha256 text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nyay_private_files_owner_purpose_created
  ON public.nyay_private_files (owner_id, purpose, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_nyay_private_files_case_id
  ON public.nyay_private_files (case_id)
  WHERE case_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_nyay_private_files_document_id
  ON public.nyay_private_files (document_id)
  WHERE document_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_nyay_private_files_ticket_id
  ON public.nyay_private_files (ticket_id)
  WHERE ticket_id IS NOT NULL;

ALTER TABLE public.nyay_private_files ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.nyay_private_files FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.nyay_private_files TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nyay_private_files' AND policyname='private_files_owner_select') THEN
    CREATE POLICY private_files_owner_select ON public.nyay_private_files
      FOR SELECT TO authenticated
      USING ((SELECT auth.uid()) = owner_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nyay_private_files' AND policyname='private_files_owner_insert') THEN
    CREATE POLICY private_files_owner_insert ON public.nyay_private_files
      FOR INSERT TO authenticated
      WITH CHECK ((SELECT auth.uid()) = owner_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nyay_private_files' AND policyname='private_files_owner_update') THEN
    CREATE POLICY private_files_owner_update ON public.nyay_private_files
      FOR UPDATE TO authenticated
      USING ((SELECT auth.uid()) = owner_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false)
      WITH CHECK ((SELECT auth.uid()) = owner_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nyay_private_files' AND policyname='private_files_owner_delete') THEN
    CREATE POLICY private_files_owner_delete ON public.nyay_private_files
      FOR DELETE TO authenticated
      USING ((SELECT auth.uid()) = owner_id AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_nyay_private_files_updated_at') THEN
    CREATE TRIGGER trg_nyay_private_files_updated_at
      BEFORE UPDATE ON public.nyay_private_files
      FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
  END IF;
END $$;

-- 6. Private Supabase Storage Buckets (public = false) & Owner-Only RLS
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'nyay-case-evidence',
    'nyay-case-evidence',
    false,
    15728640,
    ARRAY[
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
      'text/plain',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]
  ),
  (
    'nyay-user-uploads',
    'nyay-user-uploads',
    false,
    10485760,
    ARRAY[
      'image/png',
      'image/jpeg',
      'image/webp',
      'application/pdf',
      'text/plain'
    ]
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Strict storage.objects RLS: folder prefix MUST equal auth.uid(), non-anonymous only
-- Includes SELECT + INSERT + UPDATE (required for upsert) + DELETE
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='nyay_private_storage_select') THEN
    CREATE POLICY nyay_private_storage_select ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id IN ('nyay-case-evidence', 'nyay-user-uploads')
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
        AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='nyay_private_storage_insert') THEN
    CREATE POLICY nyay_private_storage_insert ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id IN ('nyay-case-evidence', 'nyay-user-uploads')
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
        AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='nyay_private_storage_update') THEN
    CREATE POLICY nyay_private_storage_update ON storage.objects
      FOR UPDATE TO authenticated
      USING (
        bucket_id IN ('nyay-case-evidence', 'nyay-user-uploads')
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
        AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
      )
      WITH CHECK (
        bucket_id IN ('nyay-case-evidence', 'nyay-user-uploads')
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
        AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='nyay_private_storage_delete') THEN
    CREATE POLICY nyay_private_storage_delete ON storage.objects
      FOR DELETE TO authenticated
      USING (
        bucket_id IN ('nyay-case-evidence', 'nyay-user-uploads')
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
        AND coalesce(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
      );
  END IF;
END $$;

-- 7. Security & Performance Hardening (Advisor Findings)
ALTER FUNCTION public.nyay_array_cosine_similarity(double precision[], double precision[])
  SET search_path = '';

-- Covering indexes for unindexed foreign keys across core & legal tables
CREATE INDEX IF NOT EXISTS idx_nyay_case_documents_case_owner ON public.nyay_case_documents (case_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_case_documents_conv_owner ON public.nyay_case_documents (conversation_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_case_memory_case_owner ON public.nyay_case_memory (case_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_drafts_case_owner ON public.nyay_drafts (case_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_drive_case_folders_conn_owner ON public.nyay_drive_case_folders (connection_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_editorial_propositions_decided_by ON public.nyay_editorial_propositions (decided_by);
CREATE INDEX IF NOT EXISTS idx_nyay_editorial_propositions_submitted_by ON public.nyay_editorial_propositions (submitted_by);
CREATE INDEX IF NOT EXISTS idx_nyay_gmail_approvals_case_owner ON public.nyay_gmail_approvals (case_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_gmail_approvals_conv_owner ON public.nyay_gmail_approvals (conversation_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_gmail_dispatches_approval_owner ON public.nyay_gmail_dispatches (approval_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_gmail_dispatches_case_owner ON public.nyay_gmail_dispatches (case_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_legal_documents_superseded_by ON public.nyay_legal_documents (superseded_by_document_id);
CREATE INDEX IF NOT EXISTS idx_nyay_legal_documents_supersedes ON public.nyay_legal_documents (supersedes_document_id);
CREATE INDEX IF NOT EXISTS idx_nyay_legal_passage_rels_from ON public.nyay_legal_passage_relations (from_passage_id);
CREATE INDEX IF NOT EXISTS idx_nyay_legal_passage_rels_to ON public.nyay_legal_passage_relations (to_passage_id);
CREATE INDEX IF NOT EXISTS idx_nyay_legal_passages_source_id ON public.nyay_legal_passages (source_id);
CREATE INDEX IF NOT EXISTS idx_nyay_legal_relations_from ON public.nyay_legal_relations (from_provision_id);
CREATE INDEX IF NOT EXISTS idx_nyay_legal_relations_to ON public.nyay_legal_relations (to_provision_id);
CREATE INDEX IF NOT EXISTS idx_nyay_legal_update_jobs_cand_doc ON public.nyay_legal_update_jobs (candidate_document_id);
CREATE INDEX IF NOT EXISTS idx_nyay_legal_update_jobs_source_id ON public.nyay_legal_update_jobs (source_id);
CREATE INDEX IF NOT EXISTS idx_nyay_messages_conv_owner ON public.nyay_messages (conversation_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_provider_secrets_owner ON public.nyay_provider_secrets (owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_runtime_runs_exec_owner ON public.nyay_runtime_runs (execution_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_submission_steps_case_owner ON public.nyay_submission_steps (case_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_submission_steps_conv_owner ON public.nyay_submission_steps (conversation_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_turn_events_exec_owner ON public.nyay_turn_events (execution_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_turn_executions_conv_owner ON public.nyay_turn_executions (conversation_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_turn_work_exec_owner ON public.nyay_turn_work (execution_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_user_actions_case_owner ON public.nyay_user_actions (case_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_nyay_user_actions_conv_owner ON public.nyay_user_actions (conversation_id, owner_id);
