# Production UI/backend integration — 10 December 2026

The previous production release c6ba36d used an older Guided Service frontend and nyay-api-ui-preview v1. It replaced Agy's newer chat presentation and did not connect to Agy's active nyay-api v31. This was a release integration mistake, not a browser cache problem.

This branch starts at Agy's 642ee2be280028e33f743a348db5cc8d620b2537 and carries only the requested prototype login, shared motion, localized auth controls, and Account/Help scrolling repair. Existing Terms/Privacy navigation is retained. A mobile sidebar stacking fix keeps the menu above its dismiss scrim so Account/Help links work.

Agy's backend source, api.ts, byok.ts, backend.ts, MessageView.tsx, types.ts and locationPrompt.ts are unchanged from 642ee2b. App.tsx changes only by passing language controls to AuthPage. The production transport targets /functions/v1/nyay-api; there is no backend deployment or secret/schema change. Existing v31 streaming status, public reasoning summaries, sources and text delivery remain wired to the UI.

## Verification

- Frontend regression: 86 tests across 18 files passed, including two new tests for production API destination/auth headers and v31 SSE delivery.
- Production build passed. Nonblocking existing chunk-size/dynamic-import warnings remain.
- Desktop, Pixel 7, 320px narrow and short-desktop auth fixtures passed signup, example selection, OTP layouts and languages without page errors or horizontal overflow. Requests were intercepted; no real code email was sent.
- Normal and reduced-motion probes passed, including email preservation when switching modes.
- Desktop/mobile Account and Help browser regressions passed after the sidebar stacking fix, using real wheel/keyboard scrolling and synthetic records.
- Production dependency audit: zero advisories with --omit=dev. npm ci reports one inherited high-rated development dependency advisory; maintenance owner should review separately, severity 2/10 in the production release because it is absent from runtime dependencies.
- Agy's active nyay-api v31 was confirmed before release; no paid model turn was used for verification.

## Release boundaries and remaining scope

Deploy only to main nyay-sathi / nyay-sathi-sage.vercel.app. Preserve protected nyay-sathi-v2 demo and Agy's original worktree. Preserve owner Git identity and omit AI attribution.

Known remaining issues in verified local integration and interaction scope: 0/10; proceed with production release and hosted smoke. Fresh real email-code sign-in and live model/provider answer quality were not exercised: unverified coverage risk 3/10, owner/QA to check in the next ordinary signed-in session. Do not describe fixture streaming as a live web-search/model-quality test. The previously accepted spending limitation is unchanged.

## Hosted receipt

App a341e711578b8d2459079ea3c5ef29e476a5e7f6 pushed to codex/production-ui-backend-sync. Vercel production dpl_4E5rTmcujNJqr87jqTH8prNN42a6 is READY; main https://nyay-sathi-sage.vercel.app resolves to that SHA. Served JS matches the verified local build byte-for-byte; it contains production nyay-api and thinking-summary presentation, and excludes nyay-api-ui-preview. Protected V2 demo remains dpl_8GDkh16Pt3wHE8mTNxSJXgbZz6EF.

Hosted existing-session check confirmed glass header/sidebar, six bento topics, enabled composer after loading, Account/Help navigation and scroll-container styling. Main-origin backend preflight204, health200 and unauthenticated conversations401 passed. Supabase nyay-api remains ACTIVE v31. These checks did not send an AI question or a real sign-in code.

Verified deployment/wiring/UI scope: 0/10 known remaining issue. FreshOTP/live provider quality remains unverified coverage risk3/10, owner/QA next ordinary session. Runtime dependency audit is clean; development-only advisory2/10 deferred to maintenance. Canonical Agent_convo C018 and checklist updated with the integration correction and baseline guidance for Agy.
