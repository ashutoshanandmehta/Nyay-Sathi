# Faster RAG for Nyay Saathi — architecture decision and release plan

Prepared 7 December 2026 for `nyay-sathi-sage.vercel.app`. This extends the earlier agent/document audit with the owner's request to make even simple messages fast. Implementation status belongs in `agent-runtime-fixes-status.md`; a design below is not a claim that it is deployed or that quality parity has been measured.

## Decision

Use a small, explicitly routed hybrid RAG pipeline on the existing Supabase backend. Keep Vercel as the frontend host. Handle known conversational/status responses in application code; retrieve once for ordinary knowledge questions; keep independent review for substantive legal claims and case mutations; allow bounded additional research only for a material evidence gap. Retain the existing model and reasoning settings initially.

This is an engineering recommendation for this workload, not a universal claim that one RAG architecture wins every benchmark. LangChain's official comparison describes predictable call counts for two-step RAG and variable latency for agentic RAG; hybrid validation fits an application that needs both speed and legal-source checks. [Architecture comparison](https://docs.langchain.com/oss/python/deepagents/retrieval).

## Evidence that determines the plan

- The old deployed worker set `route='fast'` for greetings but still entered retrieval and primary generation. That label did not remove any work.
- The two earlier observed completed turns took about 25–28 seconds. Their primary observations were 6.34/12.61 seconds and review observations 8.54/8.99 seconds. These are a small observational sample, not production percentiles or a universal provider speed estimate.
- Events GET used to await a worker step. A provider request could run for 28 seconds while the client abandoned the poll after 10 seconds. Increasing the client timeout alone would preserve this unnecessary coupling.
- The live backend advanced from audited v17 to v18 and then v19 while this work was underway. v18 introduced the expanded legal search/cache path. v19 changed public progress wording and knowledge content. Those changes must be preserved in any release.
- A new read-only probe on the expanded 5,087-record corpus took 2,486.7 ms on its initial invocation, then 52.3 ms for the same broad query and 62.9 ms for `refund` on warm invocations. It used an existing stored vector to measure SQL without buying an embedding; it does not measure embedding latency or retrieval relevance. The database is about 57 MB. One cold/warm sequence is insufficient to infer p95.

Generation, review and execution failures are the first targets. The current SQL does warrant cold/warm instrumentation, but the warm observations do not justify buying a separate vector service. OpenAI recommends measuring the complete wait, reducing sequential requests and using code for known answers. [Latency guidance](https://developers.openai.com/api/docs/guides/latency-optimization).

## Request paths

| Request | Work on the critical path | Publication rule |
|---|---|---|
| Exact greeting or thanks, no attachment | Authenticate, durable admission, approved localized reply, commit | Zero retrieval and zero model calls; preserve pending intake |
| Known document/job/case status | Owner-checked database read and a truthful status template | Zero model calls; report the saved state only |
| A reply to intake | Load the prior assistant question, goal, facts and current reply; use the normal contextual path | Never classify `yes`, `no`, an amount or a date as disposable small talk |
| Question-only intake | At most one generation; mechanical checks | Publish questions only; no model-authored legal assertions bypass review |
| Routine grounded legal question | One retrieval pass, one primary call, one claim review | Exact source IDs, jurisdiction/date, conditions and exceptions required |
| Requested legal draft or consequential advice | Retrieval, primary and review; one targeted repair only if necessary | Review assertions and case mutations before publication |
| Corpus miss / complex research | One distinct extra search when it can change the evidence | Stop unchanged searches; explain coverage limits; no false claim of live web research |
| Uploaded document | Client extraction, private durable analysis job and bounded provider work | Chat does not repeat OCR; pending/failed/partial results remain explicit |

The greeting allowlist must match the entire message. `Hi, my account was hacked` is a legal/safety request. A model calling its own assertion “practical” is insufficient permission to skip legal review. New broad intent classifiers or smaller models need a paired quality evaluation before replacing the conservative fallback.

## Retrieval and memory design

1. Preserve the existing `legal_hybrid_search` RPC, multilingual vocabulary, full-text search, exact vector search and reciprocal rank fusion. Fetch 12 candidates and pass at most six relevant, complete spans to generation. Retrieve legal propositions with their conditions and exceptions, not title-only snippets. [Supabase hybrid search](https://supabase.com/docs/guides/ai/hybrid-search).
2. Construct public queries from public legal vocabulary and prior issue context. Keep private names, identifiers and document contents out of shared public retrieval caches. The generated 271-entry vocabulary snapshot complements the smaller issue mappings; changes to it need a corpus version update.
3. Reuse public retrieval results by normalized issue, jurisdiction, date basis, applicable date and corpus/embedding version. Cache public record IDs, then fetch/recheck current records. A cache hit is not permission to bypass applicability or publication checks. Add a bounded query-vector cache only if embedding timings show a material remaining wait. Never share case answers, documents or user summaries across owners.
4. Carry a compact case envelope: requested remedy, stage, confirmed/alleged facts, contradictions, actions already taken, pending question and both sides of recent dialogue. Select relevant document spans across consented case documents, with document/version/page/offset identity. Include explicitly selected older documents even outside the recent-document window.
5. Unknown incident dates may allow source discovery, but discovery material gets no publishable authority ID for historical incident claims. Literal, unambiguous dates must be projected under the active lease/version; ambiguous/relative dates remain unresolved.
6. Use one question ledger. Ask one material question at a time; record the source reply and distinguish declined, answered and unresolved details. Do not ask again simply because the last assistant turn was omitted from the prompt.

Do not add approximate HNSW search just to obtain a faster benchmark. pgvector documents a recall/speed tradeoff and warns that filters can reduce approximate-search results. Retain exact search at this scale; consider HNSW only after slow-query evidence and a recall comparison across historical dates, states and rare provisions. [pgvector indexing and filtering](https://github.com/pgvector/pgvector#filtering).

## Execution and delivery

- Admission returns promptly after durable reservation and job creation. A bounded `EdgeRuntime.waitUntil` worker drains ready stages independently of UI polling. Every paid submission has a persisted intent; ambiguous submissions are never automatically repeated. Provider timeout is a saved failure/uncertainty, not a fabricated answer.
- Events/status GETs read saved events only. Initially keep the working replay protocol and adaptive polling; persistent SSE is an optional later transport improvement once reconnect/auth/CORS are verified. An SSE label or spinner does not reduce answer latency. Legal text becomes visible only after required review; reviewed blocks can then render progressively.
- Keep job leases, document versions, consent and atomic commits in Postgres. If the process dies, conditional database recovery wakes due work. `waitUntil` alone is not durable scheduling and remains subject to runtime limits. [Background tasks](https://supabase.com/docs/guides/functions/background-tasks).
- Keep extraction/OCR outside chat. PDF.js handles native compressed PDFs in the browser; bounded JPEG frames support scans; DOCX uses bounded text extraction. One document-analysis call combines the selected visual transcription and useful fields. Reanalysis consumes saved text unless the original is explicitly supplied again. Exact quotes and page identities remain inspectable.
- Render typed direct answers, actions, drafts and one follow-up once. Keep evidence/alternatives expandable, citations interactive, and all qualifications intact. A short direct answer can precede detail, but no qualification is deleted to make the output seem faster.

## Free-plan fit

No new paid hosting, Redis, vector database, queue service or always-on worker is required for this slice. This does not mean unlimited traffic or free model/OCR usage.

Supabase currently includes 500 MB database space, 1 GB file storage and 500,000 Edge invocations on Free. The current ~57 MB database fits, with a budget needed for corpus growth, indexes, telemetry and case text. Use 24-hour temporary originals/frames with bounded cleanup; keep extracted case text until the owner's case deletion. Supabase Free Edge has 256 MB memory, two seconds of CPU time and 150 seconds of wall time, so CPU-heavy PDF/OCR engines do not belong inside that function. [Plan allowances](https://supabase.com/docs/guides/platform/billing-on-supabase), [Edge limits](https://supabase.com/docs/guides/functions/limits).

A five-second unconditional worker sweep makes 518,400 invocations in 30 days before users send a message. Use a minute database check that sends HTTP only when due work or cleanup exists. A 20-second turn polled every 1.5 seconds makes roughly 14 poll calls, plus admission/worker traffic; polling should back off during model waits and stop at completion. Vercel Hobby cron is restricted to daily execution and cannot provide this recovery loop. [Edge invocation allowance](https://supabase.com/docs/guides/functions/pricing), [Vercel Hobby cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing).

Keep shared project/owner provider caps and reserve/settle document calls in the same ledger as chat. Caching cannot remove all provider cost. Do not use premium processing or reduce model quality silently to meet latency targets.

The database is in Tokyo. Test explicit regional invocation beside automatic routing before pinning DB-heavy workers; avoid moving the database during this repair. Pinning changes outage behavior, so use measured results to decide. [Supabase regional invocation](https://supabase.com/docs/guides/functions/regional-invocation).

## Alternatives considered

| Alternative | Decision for this release |
|---|---|
| Always run a planning/research/review agent loop | Too much sequential work for greetings and ordinary questions; keep only bounded escalation |
| One model call for every legal answer | Faster but removes a current publication safeguard; evaluate only within narrower reviewed/template scopes |
| GraphRAG / graph-wide summaries | Useful for relationship/global-corpus synthesis; no evidence it solves these greetings, polls and case-context defects. Adds indexing/model/storage work. [Microsoft overview](https://microsoft.github.io/graphrag/index/overview/) |
| A hosted reranker on every query | Adds another network call; use only after a retrieval evaluation shows a gain worth the latency |
| Context-enriched chunks | Useful ingestion improvement: prepend source/section/scope metadata without changing the verbatim quote. Evaluate before broad reindexing. [Contextual retrieval](https://www.anthropic.com/research/contextual-retrieval) |
| Move everything to a new Vercel/agent framework | Does not remove provider time and risks reintroducing the two-backend mismatch; retain the active runtime for the repair |

## Release order and acceptance

1. **Remove known wasted work.** Strict no-model greetings; read-only event polls; bounded background drain; preserve v19 content and v18 corpus/cache. Network-blocked tests must prove zero provider/retrieval calls for exact greetings and no work-claim RPC from GET events.
2. **Repair quality context.** Previous assistant question, goal, date projection, relevant consented spans and one-question ledger. Verify short replies, refusal/unknown answers, contradictory documents and withheld consent.
3. **Complete document and rendering parity.** Real originals/previews, native PDF/DOCX extraction, bounded visual coverage, durable statuses, quote checks and truthful correction receipts. Verify SQL ownership, leases, reservation/settlement and revocation, plus a browser fixture using compressed multi-page PDF.
4. **Measure the deployed path.** Log route, queue wait, context load, retrieval cache hit, embedding time, SQL time, primary/review time, first approved block, total time and provider tokens/cost. Do not log private prompts, document text or provider error bodies.
5. **Evaluate before further tradeoffs.** Use the same multilingual prompts, model/reasoning and corpus in randomized before/after runs; report cold/warm p50/p95 separately and assess source support, temporal/state applicability, preserved qualifications, document values, follow-up relevance and draft usefulness. Keep a small bounded provider budget and stop on a critical regression.

Initial targets, not promises: direct routine replies under one second warm, short one-call intake about 4–8 seconds, routine reviewed legal answers about 12–20 seconds; investigate p95 tails separately. A spinner, request acknowledgment or unsafe unreviewed text does not count as useful approved content. Live quality parity and these latency targets remain unverified until that comparison is run.

## Remaining decisions / severity

| Issue | Remaining impact /10 | Evidence and next action |
|---|---|---|
| Slow routine path / polling coupling | 7 before verified release: broken basic responsiveness | Reproduced in deployed source; implement and verify now |
| Full model legal/vision quality and latency parity | 6, unverified risk | Offline tests cannot establish it; run bounded paired live evaluation before claiming parity |
| Unknown-date / wrong-state legal assertions | 8 if publication allowed | Keep applicability/publication gate; safe discovery only until confirmed |
| Broader native/visual document coverage | 5 within the disclosed bounded slice | Two visual pages, 50 native pages; show exact omissions and request relevant remaining pages |
| GraphRAG, new reranker, new paid infrastructure | 2 for deferred optimization | No demonstrated benefit to the core path; backend owner defers pending measured need |


## Implementation update — 7 December 2026

The core routes, recovery, context, document jobs and renderer described above have been implemented. See `agent-runtime-fixes-status.md` for exact release IDs and residual severity. Final integrated checks passed 115 tests in 24 files, production build and strict hosted-source type checking. Live observations include a 0.842s warm no-model greeting in Tokyo, 4.246s cold, a 17.954s reviewed consumer scenario, 12.493s native-text document reanalysis and a 30.278s cited legal answer with a source gap. These are small synthetic observations with different cache/provider states, not p50/p95 or proof of quality parity.

Live verification exposed a more important quality issue than output formatting: a legacy Rules paraphrase was linked to an Act PDF and mixed legal text with an unverified escalation interpretation. The record is quarantined, its cached matches invalidated, and re-ingestion skips it. Original Rules pages remain available. Generated summaries/playbooks and unreviewed precedents are discovery material, not original legal authority; raw legal text is prioritized within the same six-span context budget. The source drawer describes an excerpt plus context rather than falsely promising a verbatim original for every field. Source bindings and judicial treatment still need ongoing content-owner review.

The source-gap tail remains open. The next optimization should measure whether the stronger preference for complete original provisions prevents extra search/generation rounds, then assess shorter review verdicts on a multilingual set. Keep claim review and applicability checks; do not label a single 18-second run as a universal speed result. A fully signed-in private-original/scan upload still needs end-to-end validation; browser extraction and hosted native-text analysis were verified separately.

Final safeguard follow-up (8 December India time): document-sourced contradictions are staged for confirmation, documents cannot choose a user’s remedy, and incident dates use India’s day at the UTC midnight boundary. The deployed API is v26; these deterministic checks do not add model calls.
