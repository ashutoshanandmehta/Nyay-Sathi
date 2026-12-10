# Agent runtime fixes — delivery evidence

Owner-authorized implementation of the 7 December 2026 research and faster-RAG plan. Worktree: `/Users/ashutoshanand/Downloads/Nyay-Saathi-Agent-Fixes`; branch: `codex/agent-runtime-fixes`. The original dirty worktrees and Git identity are preserved. No AI authors/trailers are added.

## Implemented

- Strict, localized no-model greetings/thanks; short contextual replies remain on the reasoning path. Read-only event polling, bounded independent workers, durable conditional recovery and shared budget settlement.
- Previous assistant question, goal, stage, relevant consented document spans, processing status, literal incident dates and explicitly reported incident state. Location hints stay separate from incident jurisdiction. Explicit older attachments are included.
- Real native PDF/DOCX/image preparation, private temporary originals/frames, durable bounded document analysis, quote/page validation, authenticated previews, correction/reanalysis and truthful partial/failed statuses. Up to 50 native PDF pages and two visual pages per upload; analysis excerpt omissions are disclosed. Originals expire after 24 hours; case text remains until case deletion.
- Typed answer blocks render once, interactive citations preserve qualifications, supporting detail can be expanded and drafts are not duplicated.
- Retained model/reasoning settings and independent review. Shortened internal bookkeeping/verdict wording; public original-law text takes priority over generated guidance. Generated summaries/playbooks and unreviewed precedents cannot supply legal-authority IDs. One legacy grievance proposition was quarantined after its source binding was proven incorrect; ingestion cannot resurrect it.
- Document-derived changes to existing facts are staged for user confirmation; documents cannot select the user’s requested remedy. Incident-date validation uses India’s local date, including after midnight. These checks add no provider calls.
- Regional invocation is configurable; only the confirmed Vercel project receives `VITE_SUPABASE_FUNCTION_REGION=ap-northeast-1`.

The API advanced v17 → v18 → v19 → v21 during this work. Actual hosted baselines and the current main-branch corpus, security and chat/location UX changes were reconciled, rather than restoring an old snapshot. The final release section below records actual deployed versions; do not infer them from this implementation list.

## Verification

- Final integrated frontend regression: **115 tests passed in 24 files**; TypeScript/frontend production build and strict hosted-source check passed. New assertions cover no-model routing, pure event reads, contextual replies, dates/states, document quotes/page bounds, native DOCX, response/citation rendering, regional URL/cursor handling, document conflict/remedy guards, India-midnight date boundaries and SQL authorization/leases/budget settlement/revocation/ambiguous paid submissions.
- Browser: actual compressed PDF text recovered; separate two-page markers retained; DOCX invoice text recovered; third scanned page explicitly unprocessed with two visual frames. At 390px, page width remained 390px, four typed blocks and one draft rendered, and citation controls worked. Evidence: `frontend/output/mobile-response.jpg`.
- Hosted SQL: additive migration `20261207175337_agent_runtime_documents_and_recovery`; quarantine migration `20261207181346_quarantine_unverified_grievance_proposition`; India-date correction `20261207183644_confirm_incident_date_on_india_clock`. Hosted verification observed 7 December UTC / 8 December India and confirmed the RPC uses India’s date while authenticated clients cannot execute it directly. Worker/economic/context RPCs deny anon/authenticated; jobs are service-only. Conditional minute scheduler is active, and idle next-delay is null.
- Recovery: a synthetic greeting was admitted directly into the durable queue. Internal recovery returned HTTP 202 and the greeting completed with **zero model calls**, without browser polling to execute it.
- Live synthetic no-model replies: automatic Mumbai **3.611s / 4.007s**; Tokyo **4.246s cold / 0.842s warm**. These endpoint observations include polling and an additional metrics read; they are not latency percentiles.
- Live same-model consumer scenario: **26.272s** initially; **17.954s** with warm retrieval and concise internal review output. Both made two provider calls. Primary time 11.12s → 10.77s; review 7.83s → 5.65s; retrieval 4.595s → 0.164s. Cache state and provider variability differ, so these runs do not isolate causation or establish quality parity.
- Native text import → new durable reanalysis: **12.493s**, six exact invoice fields/quotes preserved, honest text-only/partial coverage, no automatic rewrite of user allegations. This is not proof of the new private-original upload flow or vision OCR accuracy.
- General legal answer: cited original Rules pages, retained qualifications and independent review. A provenance defect in the first run was quarantined. After source-policy enforcement, the run took **30.278s**, made three calls for a source gap, and reported partial support. The latency tail remains an explicit follow-up, not a completed speed target.
- Production dependency audit: zero advisories. One existing development-only `ws@8.22.1` issue is inherited through jsdom/Vitest; no production dependency contains it. No blanket dependency upgrade was performed.

Synthetic request details and raw metrics are local ignored artifacts under `frontend/output/`; public reports should not contain temporary session tokens. Normal provider tests used the existing bounded project/owner budget; no paid hosting/database tier or new paid infrastructure was added.

## Remaining impact and next action

| Scope | Residual score /10 | Implication, evidence, owner / next action |
|---|---:|---|
| Document fact/remedy and local date safeguards | 0 in the tested scope | Three targeted conflict/remedy tests and the India-midnight SQL boundary passed; deployed API v26 and hosted function/grants verified. Backend owner: retain regression checks. This score excludes the unverified scan flow below. |
| Latency and broad answer quality | 6, unverified parity | Warm greeting improved; reviewed answers still take ~18–30s in small probes. Backend/evaluation owner: measure cold/warm p50/p95 across multilingual scenarios, then reduce remaining source-gap/model-output work. Keep review. |
| Private-original upload + vision | 6, unverified live integration | Browser extraction, hosted native analysis and SQL fences passed; a signed-in owner upload/scan has not been demonstrated. Product/backend owner: verify that flow with representative scans; preserve explicit partial/failed statuses and page limits. |
| Legal corpus provenance | 6 outside checked sources | One incorrect legacy source mapping is quarantined; generated/unreviewed legal material is discovery-only. Content owner: validate source bindings, exact excerpts and judicial treatment before promoting additional authority. |
| Context limits | 4 | Bounded literal date/state handling works; ambiguous dates/places still need clarification. Complex long/multilingual inputs need a larger paired evaluation. Backend owner: extend from concrete failures, preserve qualifications. |
| UI/device breadth | 2 | 390px layout/citations/draft uniqueness verified; broader browser/device coverage not established. Frontend owner: defer to normal device QA. |
| Dev dependency | 2 | jsdom-only WebSocket DoS advisory; no production advisory. Tooling owner: update in maintenance; stop the temporary dev server. |

## Release

Released application commit: `efff2b0932e08b64ff0695909213a954700be25b` (main and `codex/agent-runtime-fixes`). The first Vercel application deployment `dpl_FXCWQ7i6cYKXjaUAUpnTSVrvY5pA` was verified READY. The later documentation-only rebuild `dpl_Fgj9UcAWb5VmMtYPNFErPxaXL2pR` was observed on the `nyay-sathi-sage.vercel.app` alias; later documentation/backend-test commits can produce identical-frontend rebuilds. Its published bundle includes regional routing, the new document import flow and typed response blocks. The authenticated application API is Supabase `nyay-api` **v26**, fingerprint `9f354c34dd4b008ccb1c6cfc5b08040482c6b39b127816d2441fac98c90c4d9e`; health returned OK in Tokyo.

Protected V2 remains on `dpl_8GDkh16Pt3wHE8mTNxSJXgbZz6EF`, with SSO protection enabled. Its project settings/deployment were not changed. The temporary local dev server was stopped. Synthetic tests recorded an estimated **$0.1754963** in the existing shared provider ledger, not a provider billing receipt; hosting plans and the $5/day project cap were not upgraded. After testing, pending turn/document work was zero; 33 successful recovery checks had generated one internal HTTP response (the intentional recovery test), not idle repeated worker calls.

Commit `248e0e1` recorded the first observed application release. The final follow-up adds deterministic backend case-data safeguards and the India-clock correction, with no frontend behavior change. The 115-test regression and strict API type check passed after those changes. No claim of universal subsecond legal answers or full quality parity is made.

Supabase CLI bootstrap failed twice in this environment. Connected MCP applied migrations and supplied their authoritative versions; no migration timestamp was invented. Baseline Supabase advisor notices remain for the public vector extension, the intentionally reviewer-callable editorial function, password-protection configuration and service-only RLS tables. This repair does not weaken those protections.
