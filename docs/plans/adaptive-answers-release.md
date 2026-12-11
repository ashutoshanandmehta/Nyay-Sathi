# Adaptive answers release candidate

The model selects claim types, section order, optional comparison rows and intake questions within one structured answer. A single direct reply renders as prose. Tables appear when every cell is independently approved and carries its citations. Invalid layouts fall back to reviewed prose. [Structured model outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

The browser follows authenticated newline-delimited JSON streams and resumes from the last event sequence. It can also read the same log in pages. Server-approved short replies, safety messages and intake forms can appear while an answer is in progress. Substantive recommendations and conditions become visible upon review and durable publication. The existing worker owns model requests, so event reads and reconnects stay read-only. [Supabase Edge streaming](https://supabase.com/docs/guides/functions/ai-models)

Form submissions resolve questions against the original published turn. A single stable request ID and the existing metered admission transaction persist one private receipt. Later forms can carry relevant prior answers on the same topic. Unsubmitted drafts stay in the active tab. Sharing uses an exact local preview. A case-specific summary includes public citations and their limitations. Full answer text requires an explicit choice.

## Local verification

131 Vitest and PGlite tests passed, including owner scope, duplicate admission, reviewed table assembly and event replay. The Supabase-mode frontend build and Deno type check passed. The browser fixture passed on desktop and at 320 pixels with an early form, a completed cited table, an unrelated follow-up, a partial submission and exact clipboard and share payloads.

## Rollout

1. Apply migration `20261211133823_adaptive_reply_intake.sql` in staging, then deploy the Edge function and frontend.
2. Exercise an approved short answer, a reviewed cited comparison, a partial intake submission, an interrupted stream and a fresh unrelated question. Verify form ownership and replay with two test accounts. Measure first useful output, first reviewed block and completion under representative load.
3. Promote after the hosted checks. Roll back the frontend and Edge function to the verified production release if needed. The additive RPC migration can remain in place.

## Remaining checks

- **7/10 · Hosted compatibility, unverified.** Local provider fixtures, SQL and browser runs exercise the flow. The release owner should verify the live model contract, Edge delivery and ownership in staging before promotion.
- **5/10 · Latency, unverified.** The approved definition and suggestion route avoids a model request. The 2–4 second target and reviewed-answer p95 need hosted measurements from the release owner. The turn metrics endpoint reports durable publication timings.
- **2/10 · Existing development dependency advisory.** The full audit reports `ws` through jsdom. The production-dependency audit reports zero advisories. The maintainer can patch the test dependency during regular maintenance.
