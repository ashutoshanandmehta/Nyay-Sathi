# Main production release — 10 December 2026

Owner explicitly requested the active main production site be updated after previous releases were previews. This authorizes changing `nyay-sathi-sage.vercel.app`; the separate protected V2 demo remains unchanged.

- Main URL: https://nyay-sathi-sage.vercel.app/
- Vercel project: `nyay-sathi`, `prj_SAn3TrBGtLcPIocOMcomzkfGKZMf`, team `team_FWAR3bdteVUW93tmNgENYNIb`.
- Deployment: `dpl_7tNutUxsgdPXoqBUyRuJyvrbgC3j`, **READY**, **production**, aliases include `nyay-sathi-sage.vercel.app`.
- Application SHA: `c6ba36de39c2b94b670a523dd990c32b47328377`, already pushed on `codex/account-help-scroll`. No merge to Git main was required for a production-hostname release.
- Build: frontend root, Vite, `npm ci`, output `dist`; `VITE_BACKEND=supabase VITE_SUPABASE_FUNCTION_NAME=nyay-api-ui-preview VITE_SUPABASE_FUNCTION_REGION=ap-northeast-1 npm run build`. Uses the same existing backend connection as the tested preview, sharing the real owner-scoped database. No Edge deployment, schema, provider secret or corpus change.
- Rollback reference: prior main production `dpl_ukaqeKP9X3bLWy2pJBfeqJDZoNEH`.
- Protected demo `nyay-sathi-v2.vercel.app` remains `dpl_8GDkh16Pt3wHE8mTNxSJXgbZz6EF`.

Verification: Vercel lookup of the actual main URL resolves to this production deployment/SHA. Main URL HTTP200 serves `index-B9UKFa-Q.js` / `index-Dr8DFPXa.css`; served bundle contains the prototype login, intended backend function and motion styles. Backend accepts the production origin: preflight204 and health200. Browser on the actual main hostname restored the existing signed-in session and rendered owned saved chats; Account showed an auto scroll container and PageDown moved scrollTop to612. Help navigation/disclosures/scrolling worked and navigation control transition duration was0.26s. No OTP email, AI request, external send or test case was created. Account content and credentials are excluded from this report.

Remaining impact: **0/10 known issue for verified release, restored-session navigation, Account/Help scrolling and CSS motion scopes**. **3/10 unverified fresh-OTP/other-device journey**: a new email-code sign-in was not performed during this release. Owner/QA next action: ordinary fresh-sign-in and target-device testing. Earlier132-test suite, normal/reduced-motion probes, four responsive auth fixtures and desktop/mobile scrolling checks passed for the deployed code; no code changes occurred during this release.
