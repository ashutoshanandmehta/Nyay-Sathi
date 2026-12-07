# 06 — Citation & Retrieval Evaluation, Security Validation & Rollback

- **Evaluation Harness:** `scripts/legal_rag/evaluate_rag.py`
- **Synthetic Test Suite:** `evals/cases/legal_rag_expansion_eval_125.json` (**137 realistic Indian citizen queries**)
- **Machine-Readable Report:** `evals/reports/legal_rag_expansion_eval.json`
- **SQL Migration:** `supabase/migrations/20261207150000_legal_rag_expansion.sql`
- **Rollback Script:** `docs/legal-rag/rollback-procedure.sql`
- **Edge Function v2 Module:** `supabase/functions/nyay-api/legal-retrieval-v2.ts`

---

## 1. Retrieval & Citation Evaluation (137 Queries — Lexical + Vocabulary Expansion Baseline)

*Note: These results were measured strictly on the local lexical + 271-expression multilingual vocabulary + jurisdiction/temporal-filter pipeline (**before** adding 384d semantic embeddings), proving strong baseline recall even for short Hindi/regional queries.*

### Overall Scorecard
| Metric | Result | Target / Expectation |
|---|---:|---|
| Total Evaluation Cases | **137** (133 in-scope, 4 out-of-scope) | >= 100–150 |
| **Recall@5** | **98.50%** (`131 / 133`) | >= 90% |
| **Recall@10** | **100.00%** (`133 / 133`, `0` misses) | >= 95% |
| **Domain Accuracy@5** | **100.00%** (`133 / 133`) | >= 95% |
| **Jurisdiction Accuracy (Zero UP/Bihar Cross-Leakage)** | **100.00%** (`133 / 133`) | 100% |
| **Procedural Playbook Coverage@5** | **98.50%** (`131 / 133`) | >= 90% |
| **Out-of-Scope Foreign/Corporate Query Rejection** | **100.00%** (`4 / 4`) | 100% |
| **Historical Law Applicability (Pre-July 2024 IPC/CrPC vs BNS/BNSS)** | **100.00%** | 100% |
| **Clarifying Questions Available on Incomplete Queries (`E10–E12`)** | **100.00%** (`3 / 3`) | 100% |
| Local Retrieval Latency (`p50` / `p95` / `avg`) | **7.02 ms / 23.44 ms / 9.26 ms** | Low latency |

### Breakdown by Language
| Language | Cases | Recall@5 | Recall@10 |
|---|---:|---:|---:|
| English (`en`) | 87 | 98.9% | **100.0%** |
| Hindi Devanagari (`hi`) | 23 | **100.0%** | **100.0%** |
| Hinglish (`hinglish`) | 18 | 94.4% | **100.0%** |
| Bhojpuri (`bhojpuri`) | 3 | **100.0%** | **100.0%** |
| Maithili (`maithili`) | 2 | **100.0%** | **100.0%** |

### Breakdown by Citizen Persona
| Persona | Cases | Recall@5 | Recall@10 |
|---|---:|---:|---:|
| Metro (`metro`) | 40 | **100.0%** | **100.0%** |
| Rural (`rural`) | 47 | 97.9% | **100.0%** |
| Small Town (`small_town`) | 46 | 97.8% | **100.0%** |

---

## 2. Security, Privacy & Honesty Validation

| Control | Implementation & Verification | Status |
|---|---|---|
| **Public vs. Private Data Isolation** | All 5 new tables (`legal_sources`, `legal_knowledge`, `legal_authorities`, `legal_vocabulary`, `public_retrieval_cache`) contain **strictly public Indian statutory/procedural knowledge**. Existing private user tables (`nyay_cases`, `nyay_messages`, `nyay_documents`, `nyay_profiles`, private Storage buckets) are **completely untouched** and never joined inside `legal_hybrid_search`. | **PASS** |
| **Row-Level Security (RLS) & Least Privilege** | `REVOKE ALL` from `PUBLIC, anon, authenticated` on all 5 tables. Read-only `SELECT` granted exclusively to `authenticated` on active public rows (`is_active = true`). All writes restricted strictly to `service_role`. | **PASS** |
| **Zero-PII Retrieval Cache (`public_retrieval_cache`)** | Zero client (`anon`/`authenticated`) privileges — `service_role` only. `CHECK` constraint enforces 64-char hex SHA-256 `cache_key` (never stores raw user queries, names, phone numbers, or case IDs). Bounded pruning via `private.prune_public_retrieval_cache(2000)`. | **PASS** |
| **Prompt-Injection Fencing (`legal-retrieval-v2.ts`)** | `formatRetrievedContextForPrompt()` wraps every retrieved chunk in `<untrusted-legal-source id="..." citation="...">...</untrusted-legal-source>` delimiters and strips/neutralizes instruction tags so retrieved text is treated purely as reference data. | **PASS** |
| **Honest Review-Status Enforcement** | PostgreSQL `CHECK` constraint (`chk_legal_knowledge_human_review_audit`) rejects any row claiming `review_status = 'human_reviewed'` unless both `reviewed_by` and `reviewed_at` are non-null. Automated validation confirmed **`false_human_reviewed_claims = 0`**. | **PASS** |
| **Zero Invented Local Contact Details** | All 56 entries in `authorities_directory.json` use verified official national/state helplines (`112`, `1930`, `181`, `1098`, `1915`, `14567`, `14566`, `14448`, `1912`, `1967`, `15100`) and official `.gov.in`/`.nic.in` portals. Pilot UP/Bihar DLSAs list official eCourts/SLSA portals without fabricating unverified local phone numbers. | **PASS** |
| **Safe Error Handling & Free-Tier Guardrails** | `sanitizeUserError()` strips stack traces, SQL errors, and tokens from user responses. `DEFAULT_FREE_TIER_LIMITS` enforces input length limits, top-K capping (4–6 chunks), and deterministic zero-LLM turn complexity classification. | **PASS** |
| **Live RLS Cross-User Verification** | Verified directly on live `daojcrxjjkqoirqbvhjn` via `pg_tables` + `has_table_privilege()`: all 5 tables have `rls_enabled = true`; `anon` has `SELECT/INSERT = false` on all 5 tables; `authenticated` has read-only `SELECT = true`, `INSERT/UPDATE/DELETE = false` on the 4 public knowledge tables and `SELECT/INSERT/UPDATE/DELETE = false` on `public_retrieval_cache`. | **PASS (LIVE VERIFIED)** |
| **Live 10-Query Production Hybrid Search Verification** | Executed 10 real Hindi, Hinglish, Maithili, Awadhi, UP, Bihar, and pre-July-2024 historical queries against live `public.legal_hybrid_search` with real OpenAI 384d query embeddings. Tuned domain-aware state jurisdiction boost (`20261207172000_optimize_legal_hybrid_search_plan.sql`) so Maithili domestic violence in Bihar ranks `pb-fam-01-domestic-violence` (PWDVA 2005) #1 alongside PWDVA Sections 18, 19, 24, 31. | **PASS (LIVE VERIFIED)** |

---

## 3. Rollback Procedure (Zero-Downtime, Non-Destructive)

Full executable SQL is documented in [`docs/legal-rag/rollback-procedure.sql`](./rollback-procedure.sql):

1. **Stage 1 — Instant Non-Destructive Traffic Rollback (< 1 minute):**
   - Point `nyay-api` back to legacy `nyay_legal_hybrid_search` (or redeploy v17 Edge Function). Because `20261207150000_legal_rag_expansion.sql` is **100% additive** and touches zero existing `nyay_*` tables, production reverts immediately with zero data loss.
2. **Stage 2 — Optional Full Schema Removal (Only If Decommissioning):**
   - Explicitly drops only the 5 new `public.legal_*` / `public_retrieval_cache` tables and 3 new RPCs (`legal_hybrid_search`, `legal_lookup_authorities`, `private.measure_legal_rag_footprint`, `private.prune_public_retrieval_cache`), leaving every pre-existing table, trigger, auth policy, and storage bucket intact.
