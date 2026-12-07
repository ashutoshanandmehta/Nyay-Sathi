# Nyay Sathi — Existing Corpus Inventory & Before-Migration Audit

**Audit Date:** 2026-12-07  
**Supabase Project:** `daojcrxjjkqoirqbvhjn` (Postgres 17.12, `ap-northeast-1`, Free Tier)  
**Production Frontend Mode:** `VITE_BACKEND=supabase` (`frontend/.env.production`) → Vercel Hobby (`nyay-sathi-sage.vercel.app`) routes live traffic to Supabase Edge Function `nyay-api` (v17).

---

## 1. Executive Audit Findings

| Audit Question | Measured Result | Severity |
|---|---|---|
| Are the 679 repository knowledge files used by the deployed Edge Function? | **No.** Deployed `nyay-api` (v17) queries `public.nyay_legal_passages` (50 rows) and bundles a 378 KB TypeScript copy (`legal-corpus-data.ts`) of those same 50 rows. Only 6 of 50 production passage IDs overlap with repo IDs. | Critical |
| Active database storage footprint | **17 MB** total database size (`3,968 kB` across all 40 `public` tables). `nyay_legal_passages` is `1,048 kB` (`72 kB` table + `456 kB` indexes + TOAST). Free tier limit is 500 MB; target RAG budget is `< 100 MB`. | Healthy headroom |
| Vector extension & search bottleneck | `pgvector` **0.8.2** is enabled in `public`, and `nyay_legal_passages` has `embedding vector(384)` + an HNSW index. **However**, `public.nyay_legal_hybrid_search` completely ignores the `vector(384)` column and runs a pure SQL loop `public.nyay_array_cosine_similarity(embedding_f32, p_query_embedding)` over `double precision[]`! Embeddings are also duplicated across two columns (`embedding_f32` + `embedding`). | High |
| Baseline retrieval latency | `EXPLAIN ANALYZE` on `nyay_legal_hybrid_search` (lexical-only, 50 rows): **72.10 ms** (1,386 buffer hits). Production `nyay_runtime_steps` average for `retrieve` stage: **169 ms** (`submit`: 6,366 ms, `prepare`: 931 ms). | Baseline recorded |
| Baseline LLM token usage | Production `nyay_runtime_calls` (57 calls across 32 runs): avg **1,196 input tokens** (316 cached), **547 output tokens**, total recorded spend **\$0.349321** (~1.78 provider calls/run). | Baseline recorded |
| Hardcoded scope blockers in `nyay-api` | `nyay-api/legal-retrieval.ts` hardcodes `isClearlyUnsupportedDomain()` blocking land, family, labour, welfare, tenancy, RERA, etc., and restricts state regions to `['India', 'Maharashtra', 'Bihar']`. | Critical |
| Unverified editorial certification claims | Found **3 systemic certification discrepancies** (detailed in Section 4 below). | Critical |
| Outdated / expired contacts & portals | All **10 rows** in `public.nyay_verified_contacts` expired on `2026-11-14` (23 days overdue). `india-edaakhil-portal` still lists `edaakhil.nic.in` without e-Jagriti (`e-jagriti.gov.in`) primary filing guidance. | High |
| Garbled OCR & duplicates in repo corpus | **86 of 607** passages (14.2%) in `data/sources/ingested_passages.json` contain garbled legacy-font Hindi OCR (`पररभाषाएं`, `अजधजियम`, `जियमों`, `संिभव`, `दक `); **1 exact duplicate** nav header passage (`doca-consumer-unit-ejagriti-official-webpage-0` / `-1`); **6 short passages** (`< 80` chars). | High |

---

## 2. Production Supabase Database Inventory (Before Migration)

### 2.1 Extensions
- `vector` `0.8.2` (`public`) — installed
- `pg_stat_statements` `1.11` (`extensions`) — installed
- `pgcrypto` `1.3` (`extensions`) — installed
- `uuid-ossp` `1.1` (`extensions`) — installed
- `supabase_vault` `0.3.2` (`vault`) — installed
- `pg_trgm` `1.6` — **available, not yet installed** (needed for Hindi/Hinglish/transliteration fuzzy matching)
- `unaccent` `1.1` — available, not yet installed

### 2.2 Storage & Row Counts (All Legal + Largest App Tables)

| Table | Exact Rows | Table Size | Index Size | Total Size | RLS Enabled |
|---|---:|---:|---:|---:|:---:|
| `public.nyay_legal_passages` | 50 | 72 kB | 456 kB | 1,048 kB | Yes |
| `public.nyay_turn_events` | 312 | 176 kB | 120 kB | 384 kB | Yes |
| `public.nyay_turn_executions` | 32 | 40 kB | 96 kB | 272 kB | Yes |
| `public.nyay_messages` | 52 | 56 kB | 64 kB | 200 kB | Yes |
| `public.nyay_turn_work` | 0 | 16 kB | 72 kB | 200 kB | Yes |
| `public.nyay_runtime_steps` | 273 | 48 kB | 96 kB | 176 kB | Yes |
| `public.nyay_legal_documents` | 29 | 24 kB | 64 kB | 120 kB | Yes |
| `public.nyay_case_memory` | 14 | 24 kB | 48 kB | 104 kB | Yes |
| `public.nyay_runtime_calls` | 57 | 16 kB | 48 kB | 96 kB | Yes |
| `public.nyay_cases` | 43 | 16 kB | 48 kB | 96 kB | Yes |
| `public.nyay_conversations` | 41 | 8 kB | 64 kB | 80 kB | Yes |
| `public.nyay_legal_sources` | 29 | 24 kB | 16 kB | 72 kB | Yes |
| `public.nyay_legal_relations` | 2 | 8 kB | 48 kB | 64 kB | Yes |
| `public.nyay_legal_passage_relations` | 10 | 8 kB | 48 kB | 64 kB | Yes |
| `public.nyay_usage_budgets` | 19 | 8 kB | 16 kB | 56 kB | Yes |
| `public.nyay_user_profiles` | 2 | 8 kB | 16 kB | 32 kB | Yes |
| `public.nyay_verified_contacts` | 10 | 8 kB | 16 kB | 32 kB | Yes |
| `public.nyay_legal_provisions` | 6 | 8 kB | 16 kB | 32 kB | Yes |
| `public.nyay_legal_corpus_state` | 1 | 8 kB | 16 kB | 32 kB | Yes |
| `public.nyay_legal_retrieval_cache` | 0 | 0 B | 16 kB | 16 kB | Yes |
| `public.nyay_legal_audit_log` | 0 | 0 B | 16 kB | 16 kB | Yes |
| **All 40 `public` tables combined** | — | — | — | **3,968 kB** | **40 / 40** |
| **Total Postgres database (`pg_database_size`)** | — | — | — | **17 MB** | — |

### 2.3 Production `nyay_legal_passages` Domain & State Distribution (50 rows)
- **Domains:** `consumer` (28), `banking_payments` (10), `financial_fraud` (10), `criminal` (1 — Bihar Prohibition Act), `legal_aid` (1 — LSA Act 1987).
- **Regions:** `India` (47), `Maharashtra` (2), `Bihar` (1).
- **Review States:** `approved` (49), `pending` (1 — `cpa-ecommerce-amendment-2026`).
- **Active Status:** `is_active = true` (44), `is_active = false` (6 — historical/superseded CPA 1986, CDRC General Rules 2020 fees, IPC 1860, CrPC 1973, RBI BOS 2006, pending 2026 amendment).
- **Embeddings:** 50/50 populated with OpenAI `text-embedding-3-small`, `dimensions = 384`, version `openai:text-embedding-3-small:dimensions=384:v1`.
- **Missing P0/P1 Domains (0 rows in production):** Land/Property/Inheritance, Police/Criminal Procedure (beyond fraud/FIR stub), Family/DV/Dowry/POCSO/SC-ST/Senior Citizens/RPwD, Labour/Wages/EPF/POSH, Government Welfare (NFSA/MGNREGA/PM-KISAN/PMAY/Ayushman/Pensions/RTE/Aadhaar/UP & Bihar Service Delivery), UP State Laws, Tenancy/RERA/RTI/Electricity/Motor Accidents/Lok Adalat, Practical Playbooks, Regional Vocabulary, Bilingual Complaint Templates.

---

## 3. Reconciliation of 679 Repository Records vs Production Corpus

Both `data/` and `backend/data/` contain byte-identical copies of the following files:

| Repository File | Record Count | Used by `nyay-api`? | Quality / Audit Notes |
|---|---:|:---:|---|
| `data/sources/ingested_passages.json` | 607 | No | 18 sources (primarily CPA 2019 [151], NALSA FAQ [93], CDRC Rules [71], Procedure Regs [61], SC Experion [49], Mediation [57], E-Commerce [53], DoCA e-Jagriti [31], NCH [18]). Contains **86 garbled Hindi PDF OCR passages**, **1 exact duplicate**, and **6 ultra-short snippets (<80 chars)**. **516 clean passages** are salvageable and valuable to preserve. |
| `data/sources/consumer_passages.json` | 14 | Partial (6 IDs overlap) | Curated core CPA 2019, NCH, E-Commerce, and SC Experion summaries. Clean and valid; preserve. |
| `data/knowledge/official_law_packs_v1.json` | 43 | No (re-ingested separately for 10 BNS/BNSS/LSA/Bihar rows) | Verbatim PyMuPDF extracts from official PDFs (BNSS 2023, BNS 2023, LSA Act 1987, Bihar Prohibition Act 2016, Patna HC Kalam Ansari 2024, Code on Wages 2019). Honestly labelled `official_text_not_lawyer_reviewed`. High quality; preserve & expand. |
| `data/knowledge/certified_propositions_v1.json` | 15 | No | Useful urgent/constitutional/criminal/cyber/consumer propositions, **but** carries unverified `human_review_status: "editor_approved"` claim (must be downgraded to `source_verified_unreviewed` until genuine qualified legal review is recorded). |
| **Total Reconciled Repo Records** | **679** | **6 / 50 ID overlap** | — |

Additional structured repo files (not counted in the 679 passages):
- `data/knowledge/consumer_support_v1.json` — intake/evidence playbooks, 3 templates, 1 judgment (`application_guidance_pending_indian_lawyer_review`)
- `data/knowledge/recipient_playbooks_v1.json` — 6 platform playbooks + 4 authorities (`pending_indian_lawyer_review`)
- `data/knowledge/resolution_rules_v1.json` — consumer fee schedule & pecuniary jurisdiction (`pending_indian_lawyer_review`)
- `data/manifests/source-register.json` — 20 consumer/NALSA/SC source entries

---

## 4. Verification of Editorial Certification Claims

1. **`data/knowledge/certified_propositions_v1.json` (15 records):** Every item sets `"automated_review_status": "verified"` and `"human_review_status": "editor_approved"`, yet contains **no reviewer identity, no Bar Council/advocate attestation, and no review audit log**. This contradicts `README.md` ("qualified legal review... remain[s] unverified"). **Action:** Re-label as `source_verified_unreviewed` in the expanded `legal_knowledge` table.
2. **`public.nyay_legal_provisions` (6 rows in production):** All 6 rows claim `review_state = 'qualified_legal_reviewed'` with no reviewer metadata. **Action:** Do not propagate `qualified_legal_reviewed` into the new `legal_knowledge` table; document clearly that automated/editorial verification is distinct from qualified advocate review.
3. **`public.nyay_legal_documents` (29 rows in production):** 28 of 29 rows have `review_state = 'approved'`, yet **all 29 rows have `reviewed_by = NULL` and `reviewed_at = NULL`**. **Action:** Enforce explicit honest review states (`source_verified_unreviewed`, `ai_structured_unreviewed`, `human_reviewed`) in the new `legal_knowledge` schema, requiring non-null `reviewed_by` and `reviewed_at` if `human_reviewed` is ever set.

---

## 5. Active Edge Function Architecture Audit (`nyay-api` v17)

- **Deployed Edge Functions:** `nyay-api` (v17, active, 22 files) and `nyay-e5-qualification` (v10, active, legacy E5 qualification harness).
- **Bundle Bloat:** `nyay-api/legal-corpus-data.ts` embeds **378 KB** of hardcoded JSON + 384d float arrays for the 50 passages directly inside the Edge Function deployment.
- **Embedding Model:** `nyay-api/semantic-retrieval.ts` calls OpenAI `https://api.openai.com/v1/embeddings` with `model: "text-embedding-3-small"`, `dimensions: 384`, sending a 2-item batch `[canary, query]` on every request.
- **LLM Call Flow (`handler.ts` / `resumable-turn.ts`):**
  1. `generatePrimary` (gpt-4o / configured agent model)
  2. Optional `runResearch` (bounded web search when corpus misses)
  3. `reviewCandidate` (semantic review LLM call)
  4. Optional `repairCandidate` + second `reviewCandidate`
- **Optimization Opportunity:** Expanding the verified Supabase corpus to ~5,000 records across P0/P1 domains with native `pgvector` + `tsvector` + `pg_trgm` + SQL vocabulary expansion eliminates both unnecessary web-search fallbacks and the 378 KB hardcoded bundle, while allowing straightforward low-risk queries to complete in minimal LLM calls without translation/classification/reranking calls.
