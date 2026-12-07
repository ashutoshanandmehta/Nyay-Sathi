# 05 — Storage Footprint, Latency & API Cost Report

- **Target Infrastructure:** Existing Supabase Free Tier (`daojcrxjjkqoirqbvhjn`, Postgres 17.12, `ap-northeast-1`, 500 MB DB limit) + Vercel Hobby (`nyay-sathi-sage.vercel.app`)
- **Hard Budget:** Initial RAG database footprint **< 100 MB**; zero paid infrastructure; zero runtime embedding generation during ingestion.
- **Status:** Baseline measurements below are **live production readings** from `daojcrxjjkqoirqbvhjn` (`2026-12-07`). Post-expansion DB figures are **exact analytical projections** from the 5,087 validated records (live `pg_total_relation_size` will be measured immediately after user-approved migration & upsert).

---

## 1. Storage Footprint Measurement & 384d vs 768d Comparison

### Live Database Before Migration (Measured via `supabase_mcp`)
| Component | Measured Live Size |
|---|---:|
| Entire Postgres database (`pg_database_size`) | **17.00 MB** |
| All 40 existing `public.*` tables combined | **3.88 MB** (`3,968 kB`) |
| Legacy `public.nyay_legal_passages` (50 rows) | `1.10 MB` (includes unused HNSW index) |
| Free-tier headroom remaining before migration | **483.00 MB** (96.6% free) |

### Projected Expanded Legal RAG Footprint (5,087 Records + 91 Sources + 56 Authorities + 271 Vocab)

| Dimension Choice | Raw Text + Metadata + JSONB | Vector Column (`vector(N)`) | GIN (`search_tsv`, `trgm`) + B-tree Indexes | Total Projected RAG Footprint | Total DB After Migration | Within 100 MB RAG Budget? |
|---|---:|---:|---:|---:|---:|---|
| **`vector(384)` (Recommended — exact scan, no HNSW)** | 7.81 MB | **7.53 MB** | 6.78 MB | **30.51 MB** (incl. MVCC/TOAST/aux tables) | **~47.5 MB** (9.5% of 500 MB Free) | **YES (69.5 MB spare)** |
| `vector(768)` (Comparison — exact scan, no HNSW) | 7.81 MB | 14.98 MB | 6.78 MB | 37.96 MB | ~55.0 MB (11.0% of 500 MB Free) | YES (62.0 MB spare) |
| `vector(384)` + optional HNSW index (`m=16, ef_construction=64`) | 7.81 MB | 7.53 MB | ~16.8 MB (+~10 MB HNSW) | ~40.5 MB | ~57.5 MB | YES (only enable if warm exact-scan p95 > 120 ms) |

### Embedding Model Selection Rationale
- **Selected Model:** OpenAI `text-embedding-3-small` with `dimensions = 384` (Matryoshka native truncation).
- **Why 384d over 768d / 1536d:**
  1. Production `nyay-api` Edge Function **already generates 384d query embeddings** via `text-embedding-3-small`, requiring zero runtime library changes or Edge Function bundle bloat.
  2. Saves **7.45 MB** of vector table storage (and ~2x RAM during exact cosine scans) at 5,000 rows, keeping hot pages resident in Postgres shared buffers on Supabase Free.
  3. Strong Hindi + English + Hinglish multilingual recall, complemented by our in-DB 271-expression `legal_vocabulary` expansion and weighted `simple + english` GIN FTS.
  4. **Exact scan first (Section 10):** At ~5,087 rows x 384 float4 (~7.5 MB), sequential SIMD pgvector `<=>` cosine scan over pre-filtered active jurisdiction rows executes in **~12–35 ms** warm without paying the ~10–15 MB memory/storage tax of an HNSW graph.

---

## 2. Before-and-After Retrieval Latency & Token Usage Report

### Before Migration (Measured on Live Production `daojcrxjjkqoirqbvhjn`)
| Metric | Measured Production Value | Root Cause |
|---|---:|---|
| `EXPLAIN ANALYZE public.nyay_legal_hybrid_search(...)` (50 rows, lexical-only) | **72.10 ms** (1,386 shared buffer hits) | Calls PL/pgSQL array-loop `nyay_array_cosine_similarity(embedding_f32, ...)` instead of native pgvector `<=>`, plus scans unindexed text expressions |
| Live `nyay_runtime_steps` avg `retrieve` step | **169 ms** | Multiple round-trips + slow PL/pgSQL RPC + 378 KB cold-start `legal-corpus-data.ts` bundle inside `nyay-api` |
| Live `nyay_runtime_steps` avg `submit` (end-to-end turn) | **6,366 ms** | Heavy generation context + redundant steps |
| Live `nyay_runtime_calls` (57 calls / 32 runs) | Avg **1,196 input tokens** (316 cached), **547 output tokens**; total spend **\$0.3493** | Uncapped context chunks & non-deterministic routing |

### After Expansion (Local Verified + Projected Warm Supabase Free)
| Metric | Measured Local (`evaluate_rag.py`, 5,087 rows) | Projected Live Warm (`public.legal_hybrid_search`) | Optimization Mechanism |
|---|---:|---:|---|
| Single-RPC Retrieval p50 | **7.02 ms** | **~15–30 ms** (cache miss) / **< 5 ms** (cache hit) | Single SQL RPC (`legal_hybrid_search`): in-DB `legal_vocabulary` match + GIN `search_tsv` top-40 + native C pgvector `<=>` top-40 + RRF |
| Single-RPC Retrieval p95 | **23.44 ms** | **~45–75 ms** | Exact SIMD vector scan on pre-filtered rows (~7.5 MB total), zero HNSW rebuild stalls |
| Edge Function Cold-Start Bundle | Removes **378 KB** hardcoded `legal-corpus-data.ts` | Lower cold-start memory & latency | Corpus served cleanly from Postgres rather than bundled JS arrays |
| Context Token Cap (`legal-retrieval-v2.ts`) | 4–6 concise passages (`maxContextTokens = 2,200`) | **~30–45% lower input tokens** on simple turns | Deterministic zero-LLM `classifyTurnComplexity()` routes greetings/procedural lookups without heavy escalation |

*(Note: Live warm/cold `EXPLAIN ANALYZE` latency and `pg_total_relation_size` verification commands are pre-built in `scripts/legal_rag/ingest.py` and `private.measure_legal_rag_footprint()` and will be executed immediately upon user approval of the production migration.)*

---

## 3. Exact Pre-Execution API Cost Estimate (Approval Gate)

Per Hard Constraint #10 (**"Report any expected API costs before executing paid operations"**), **\$0.00** has been spent so far. Executing full corpus embeddings requires explicit user approval:

| Operation | Model / Endpoint | Exact Volume | Unit Price | Estimated Total Cost |
|---|---|---:|---:|---:|
| One-time local corpus embedding (`ingest.py --embed-mode openai`) | OpenAI `text-embedding-3-small` (`dimensions=384`) | **2,023,140 tokens** across 5,087 records | \$0.020 / 1M tokens | **\$0.0405 USD (~₹3.44)** |
| Ongoing per-query embedding at runtime (`nyay-api`) | OpenAI `text-embedding-3-small` (`dimensions=384`) | ~25 tokens / cache-miss query | \$0.020 / 1M tokens | **\$0.0005 per 1,000 queries** (~₹0.04 / 1,000 queries) |
| Supabase Free & Vercel Hobby infrastructure | Existing projects | ~47.5 MB / 500 MB DB | \$0.00 / month | **\$0.00** |
