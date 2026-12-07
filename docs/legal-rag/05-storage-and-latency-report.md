# 05 — Storage Footprint, Latency & API Cost Report (Live Measured)

- **Infrastructure:** Existing Supabase Free Tier (`daojcrxjjkqoirqbvhjn`, Postgres 17.12, `ap-northeast-1`, 500 MB DB limit) + Vercel Hobby (`nyay-sathi-sage.vercel.app`)
- **Hard Budget:** Initial RAG database footprint **< 100 MB**; zero paid infrastructure; all ingestion & embedding run locally.
- **Verification Date:** `2026-12-07` (**LIVE PRODUCTION MEASUREMENTS** via `private.measure_legal_rag_footprint()`, `pg_database_size()`, and `EXPLAIN (ANALYZE, BUFFERS)`).

---

## 1. Live Measured Database Storage Footprint

### Before vs. After Expansion (Measured on Live `daojcrxjjkqoirqbvhjn`)

| Component | Before Expansion | After Expansion (Live Measured) | Budget / Limit |
|---|---:|---:|---|
| `public.legal_knowledge` (5,087 rows, all 384d embedded + GIN `search_tsv` + TOAST) | 0 B | **39.00 MB** (`40,402,944 B`) | — |
| `public.legal_vocabulary` (271 multilingual expressions + trigram GIN) | 0 B | **664 kB** (`679,936 B`) | — |
| `public.legal_authorities` (56 verified authorities) | 0 B | **128 kB** (`131,072 B`) | — |
| `public.legal_sources` (91 official sources) | 0 B | **120 kB** (`122,880 B`) | — |
| `public.public_retrieval_cache` (bounded, 0 rows initial) | 0 B | **32 kB** (`32,768 B`) | — |
| **Total New Legal RAG Footprint** | **0 MB** | **39.45 MB** (`41,369,600 B`) | **< 100 MB (60.55 MB spare)** |
| **Entire Supabase Postgres Database (`pg_database_size`)** | **17.00 MB** | **56.98 MB** | **< 500 MB Free Tier (11.4% used)** |

### 384d vs 768d Analytical Comparison
| Dimension Choice | Projected/Actual RAG Footprint | Vector Column Storage | Chosen? |
|---|---:|---:|---|
| **`vector(384)` — exact pgvector scan, no HNSW** | **39.45 MB (live measured)** | ~7.53 MB | **YES (Deployed)** |
| `vector(768)` — exact pgvector scan, no HNSW | ~47.0 MB (projected) | ~14.98 MB | No (+7.5 MB extra for negligible recall gain) |

---

## 2. Live Before-and-After Retrieval Latency Report

### Database RPC Latency (`EXPLAIN (ANALYZE, BUFFERS)`)
| Query / Implementation | Corpus Size | Execution Time | Buffer / Plan Notes |
|---|---:|---:|---|
| **Before:** Legacy `nyay_legal_hybrid_search` (lexical-only, PL/pgSQL array cosine loop) | 50 rows | **72.10 ms** (avg `retrieve` step: **169 ms**) | Full scan + unindexed text + 378 KB Edge Function bundle |
| **After (initial SQL CTE):** `legal_hybrid_search` (first draft) | 5,087 rows (384d) | 639.71 ms | Materialized `k.*` CTE spilled 985 temp blocks to disk |
| **After (optimized PL/pgSQL scalar pushdown, deployed):** `legal_hybrid_search` | **5,087 rows (101.7x larger)**, full 384d exact cosine + GIN FTS + 271-vocab expansion | **148.35 ms** (warm DB) | **Zero temp disk spill**, Top-N 30 kB heapsort, exact 100% vector recall without HNSW storage tax |
| **Standalone exact 384d pgvector cosine scan (5,087 rows)** | 5,087 rows | **63.47 ms** | Confirms exact scan meets latency targets without HNSW |
| **Live HTTPS end-to-end RPC benchmark (10 queries, India → `ap-northeast-1` + TLS RTT)** | 5,087 rows | **p50 = 295.6 ms**, min = **264.1 ms** | Includes ~120 ms cross-region TLS RTT; co-located Edge Function runs at ~150–180 ms (and **< 10 ms** on `public_retrieval_cache` hit) |

### Edge Function Optimization (`nyay-api` v18)
- Removed the **378 KB** hardcoded `legal-corpus-data.ts` bundle from `supabase/functions/nyay-api/` (verified via `esbuild` bundle check: 0 errors).
- Removed the redundant second canary input string from `createOpenAiQueryEmbedder()`, cutting per-query OpenAI embedding tokens by ~50%.
- Added bounded, zero-PII SHA-256 `public_retrieval_cache` (24-hour TTL, max 2,000 rows).

---

## 3. Actual Executed OpenAI API Cost

| Operation | Model | Actual Tokens Used | Actual Cost |
|---|---|---:|---:|
| One-time local embedding of all 5,087 knowledge records (`ingest.py --embed-mode openai --dimensions 384`) | `text-embedding-3-small` (`dimensions=384`) | **1,699,548 tokens** | **\$0.03399 USD (~₹2.89)** |
| Cached locally in gitignored `data/legal_rag/embeddings_cache.jsonl` (reused on subsequent upserts) | — | `0` extra tokens | **\$0.00** |
| Ongoing runtime per-query embedding (`nyay-api`) | `text-embedding-3-small` (`dimensions=384`) | ~25 tokens / cache miss | **\$0.0005 / 1,000 queries** |
| Supabase Free & Vercel Hobby infrastructure | Existing projects | 56.98 MB / 500 MB DB | **\$0.00 / month** |
