# Guided service application preview

9 December 2026. The owner selected the Guided service direction and explicitly requested a deployed application with real sign-in, cases and saved progress.

## Changes and operational implications

- A shared forest-green, warm-neutral palette now covers sign-in, conversation, cases, account and help. Sign-in uses a static service explanation, existing Gmail OTP and Google integration, and Hindi/English/Hinglish copy. The neon hero, promotional carousel and nonfunctional policy notifications were removed. A working help/privacy-guidance link uses the existing help content; it is not presented as a newly approved formal policy.
- Answers use headings and dividers, with bounded question and document surfaces. Existing source qualifications, full-answer access and draft-review actions remain. Saved cases use a case-file list. React Aria 1.23.0 supplies checkbox behavior, using a 20 px visible mark within a 44 px pointer target. Save success still follows the API receipt.
- The UI preview uses a separate `nyay-api-ui-preview` Edge Function in the existing Supabase project. It shares the real owner-scoped database: cases and preparation created through the preview are real saved records. No schema, RLS policy, provider secret, existing function, production alias or deployment-protection setting was changed.
- The existing hosted `nyay-api` was inspected at version 28. Its newer retrieval-query, date-classification and bounded-PDF fixes were carried into this branch before deploying the preview. The guidance delta and a narrow gateway-prefix adapter were then applied. An existing extensionless type import was corrected for Deno checking.
- Public Auth settings currently report Google OAuth disabled. The button is disabled with an explanation; Gmail-code sign-in remains the available account-entry path. This observation is specific to provider availability and does not reopen the owner's verified identity/integration/legal baseline.
- The existing development-only `ws` dependency was updated from 8.22.1 to 8.23.1 within its accepted range after npm reported a DoS advisory. The subsequent npm audit reported zero vulnerabilities.

## Evidence

- Production frontend build passed with `VITE_SUPABASE_FUNCTION_NAME=nyay-api-ui-preview`. Deno 2.9.6 type-check of the complete function passed.
- Full frontend/Edge regression: 131 of 132 tests passed; the existing homepage test exceeded its unchanged five-second timeout under concurrent load. Both homepage tests passed unchanged on a focused rerun. No timeout or safeguard was relaxed.
- Focused tests cover OTP validation/verification, truthful provider availability, strict preview routing, authenticated/owner-scoped guidance resolution, deduplicated saves and failure behavior.
- Final focused run passed all 20 tests across authentication, preview routing, guidance rendering and the real Edge-handler/PGlite suite. The final production-build sign-in check also confirmed all three interface languages, preserved email text when switching languages and the real disabled-provider explanation, with no JavaScript page errors.
- Chromium desktop and Pixel 7 tests passed: visible checkbox pointer target, undo, keyboard selection, persistence after reload, selected-case restoration, full-answer switching and draft edit/save to version 2. They assert that preparation creates no complaint-submission receipt. These use the isolated offline database and synthetic messages, not a live legal-quality evaluation.
- Production-build sign-in was inspected at desktop, 390 px and 320 px widths. Signup and the help destination worked, no horizontal overflow was observed, and the browser reported no JavaScript page errors.
- Hosted preview API smoke: health 200; conversations and guided-action writes without a session 401; preflight 204 with the expected allowed origin. No case content, paid model call, provider send or submission was created by that smoke check.

## Remaining issues and next actions

| Item | Implication and evidence | Severity / owner / next action |
|---|---|---|
| Google OAuth unavailable | Public Auth settings report the provider disabled. The UI disables it and explains Gmail-code sign-in. | **4/10**, limited degradation with a working existing entry path. Account owner: enable the configured Google provider separately when desired; use Gmail OTP for this preview. |
| Fresh hosted account journey | Browser persistence/draft checks passed locally; this chat has not completed a real user's email-code sign-in and case journey on the new preview hostname. | **3/10 unverified rollout risk**. Owner/frontend: sign in, create or open a case, save a preparation step and reload the preview. Do not represent the offline fixtures as hosted-account evidence. |
| Homepage test timeout | The unchanged five-second test fails under concurrent regression load and passes in isolation. | **2/10 test-environment issue**. Frontend owner: defer timeout investigation; retain assertions and use the passing real-browser journey as separate evidence. |
| Remaining visual/accessibility breadth | Main screens and narrow widths were inspected; this is not complete TalkBack, screen-reader or target-user validation of every dialog/provider state. Existing large-bundle warnings remain. | **3/10 unverified usability/performance risk**. Frontend owner: collect focused feedback and target-device evidence; defer unrelated refactoring. |
| Legacy validation language | Some existing form-validation messages remain English when the surrounding sign-in interface is Hindi/Hinglish. Valid account entry remains available. | **3/10 limited language degradation**, source-confirmed. Frontend owner: translate these messages in the next focused copy pass; defer for this owner test. |

## Deployment record

- Supabase project: `daojcrxjjkqoirqbvhjn`; new function `nyay-api-ui-preview`, version 1, ACTIVE. Existing `nyay-api` remains version 28.
- Vercel target: a preview in `nyay-sathi-v2` (`prj_tM6ENwEqNXE16lvWtO7EwKn0btOc`, team `team_FWAR3bdteVUW93tmNgENYNIb`). No promotion or alias reassignment is part of this delivery.
- Build from the repository's `frontend` directory with source files outside that root enabled, `npm ci`, and `VITE_SUPABASE_FUNCTION_NAME=nyay-api-ui-preview npm run build`. Framework Vite; output `dist`.
- Keep branch and deployment provenance with the result. The protected shared demo and the production V2 aliases remain in place.
- Application code: `a2e655925f12f10f0295ba01afe3bf64238b15eb`, pushed to `codex/guided-service-ui` using the owner's existing Git identity.
- Preview: https://nyay-sathi-v2-a1gd6e9at-anandmehtaashutosh-6445s-projects.vercel.app — deployment `dpl_CnCBWNjvQcfyxHojk2RXRWgMXzpZ`, **READY**, preview target (`target: null`), Vite. Build interval was approximately 16 seconds. Authenticated Vercel fetch returned HTTP 200 and the same application asset hash as the locally checked production build.
- Post-deploy check: the production alias still resolves to `dpl_8GDkh16Pt3wHE8mTNxSJXgbZz6EF`; the existing `nyay-api` is still version 28; Git main is still `4e56739`.

Owner test: open the preview, sign in with a Gmail code, start or open a case, save a preparation step and reload, then review/edit a draft. Preparation must not appear as a submitted complaint. New records use the existing real account data store.
