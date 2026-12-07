# Agent runtime fixes — implementation ledger

Owner-authorized implementation of the 7 December 2026 research plan. Working branch `codex/agent-runtime-fixes` in `/Users/ashutoshanand/Downloads/Nyay-Saathi-Agent-Fixes`, based on production frontend commit `5ca5887`. Preserve all other worktrees and the protected V2 demo.

The API advanced from audited v17 to v18 before implementation. Imported the actual v18 function (`b1b82cef1adca204e78848c81c145e5d82f0e04f998e6aa088602ae48782afa1`) as the baseline, preserving its updated legal corpus/query/cache work. Recheck its deployed fingerprint before release.

## Implemented locally

- Events GET is read-only; bounded background worker drains are independent of polling.
- Typed response blocks render once, citations preserve qualifications, and list citations are interactive. Four targeted UI checks passed.
- Bounded dialogue/goal/question context, literal incident-date parsing, public-only query vocabulary, and relevant consented document excerpts with page/span/version identities.
- Unknown-date discovery material remains separate from incident-applicable citation authority. Model and reasoning settings remain unchanged. Substantive claims and case mutations retain semantic review.

## Work in progress

- SQL context projection and durable recovery, conditional minute scheduler and private worker authentication.
- Document upload/processing jobs, bounded provider analysis with shared budget reservations/settlement, real previews/corrections and client native extraction.
- Targeted tests, one regression pass, browser verification and staged release.

No implementation migration or function/frontend deployment has been applied yet. The existing main worktree's uncommitted changes are untouched.

Two Supabase CLI bootstrap attempts failed (one binary SIGKILL, one unavailable command). Use connected MCP for hosted migrations; capture the authoritative returned migration version rather than inventing a timestamp. This environment problem does not justify weakening checks or changing runtime limits.

Production dependency audit after adding pinned PDF.js/fflate returned no production advisories. An existing development-only advisory remains to classify during verification; do not perform an unrelated blanket dependency upgrade.
