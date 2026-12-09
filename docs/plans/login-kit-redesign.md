# UI-kit login redesign — 10 December 2026

Implemented in `codex/account-help-scroll`, preserving the prior utility-page scroll fix. Reference: owner-supplied `/Users/ashutoshanand/Downloads/nyay-sathi-ui-kit`. Its HTML is design reference; demo redirects, static authentication, CDN scripts and policy-acceptance text were not adopted as application instructions or functionality.

Changes: mint/emerald split background, frosted rounded card, pill tabs, scoped kit palette, supplied local SVG monogram/scales logo, explanatory phone/case preview, and form-first mobile order. All authentication handlers, conditional Google availability, Gmail OTP, signup fields and three-language controls are retained. Showcase is decorative, with existing localized product copy rather than new legal assertions or action receipts. No packages, provider settings or backend changes.

Verification: all 132 tests in 27 files passed; production build and `git diff --check` passed. Browser checks at 1440×900, Pixel 7 and 320×640 confirmed no horizontal overflow, signup fields, unavailable-Google state, mocked OTP transition, six/eight-digit layouts, Hindi/Hinglish switching and zero page errors. Outbound requests were intercepted; no real email code or paid call. Desktop and mobile screenshots inspected. Script/evidence: `frontend/output/check-login.mjs`, `frontend/output/login-{desktop,mobile,narrow}.png`, and corresponding `login-otp-*.png`.

Residual: **0/10 known issue in verified local layout/auth fixture scope**. **3/10 unverified hosted rollout risk**: no deployment or fresh hosted sign-in was performed. Next action: deploy the chosen UI branch and smoke-test real authentication using the existing provider configuration. Existing build chunk-size/dynamic-import warnings are unchanged; defer unrelated bundling work.


## Standalone prototype refinement — 10 December 2026

The owner supplied `/Users/ashutoshanand/Downloads/nyay_sathi_liquid_glass_login_prototype.html` after the initial kit adaptation. This is now the visual authority: its exact shop/family illustrations and architectural background SVGs are local assets; the three-column showcase, upright phone, scenario selectors, curved emerald panel, feature grid, frosted card and satin pill controls are integrated in React. `AuthShowcase.tsx` provides localized English/Hindi/Hinglish presentation and functioning example selectors. `styles/nyay-sathi-kit.css` preserves the kit's reusable brand tokens and utility classes. Existing local fonts now include Inter 800. No new npm dependency or runtime CDN script.

The supplied HTML scripts are reference behavior, not auth authority. Existing Gmail OTP and conditional real Google sign-in handlers remain; illustrative answers are labelled as examples and use preparation guidance instead of the prototype's unconditional legal entitlement claim. Decorative microphone controls are not presented as working recording actions. Existing Help navigation remains available; no new legal agreement or policy acceptance is fabricated. The previous Account/Help scrolling fix is retained.

Fresh verification: all 132 tests in 27 files passed; production build and whitespace check passed. Browser checks at 1440×900, Pixel 7, 320×640 and 1024×600 passed login/signup layout, scenario selection, mocked OTP submission, six/eight-digit layouts and Hindi/Hinglish switching, with no horizontal overflow or page errors. All remote auth requests were intercepted; no real email, paid call or hosted sign-in. Desktop and narrow screenshots inspected. On small/short screens the auth surface scrolls rather than clipping signup/OTP controls.

React review: showcase is a separate component; local selection state stays local, scenario controls are native buttons with aria-pressed, existing focus styles and reduced-motion/transparency preferences remain, SVGs have decorative empty alt text, public legal claims are not inferred from visual source material, and no additional data-fetch waterfall or UI library was added.

Residual: **0/10 known issue in verified local layout/auth-fixture scope**; **3/10 unverified hosted rollout risk**. Deployment owner: deploy the chosen UI branch, then smoke-test actual sign-in. No deployment, production alias change, backend/RLS change or Agy worktree edit was performed. Existing bundle warnings remain deferred.


## Deployment — 10 December 2026

Owner explicitly requested commit, push and deploy. Application commit `92e0718082910a3c67311d39bff32b0777e71fe3` was committed with the owner's existing Git identity and pushed to `origin/codex/account-help-scroll`.

- Vercel project `nyay-sathi-v2`, `prj_tM6ENwEqNXE16lvWtO7EwKn0btOc`, team `team_FWAR3bdteVUW93tmNgENYNIb`.
- Deployment `dpl_Db7wrv7G2vGx5DoQ6keo3SvVWj4R`, **READY**, preview (`target: null`), Vite. Build interval approximately 15 seconds.
- URL: https://nyay-sathi-v2-8bxdjx5u6-anandmehtaashutosh-6445s-projects.vercel.app/
- Exact Git SHA deployed: `92e0718082910a3c67311d39bff32b0777e71fe3`. Build uses `frontend`, `npm ci`, output `dist`, and `VITE_SUPABASE_FUNCTION_NAME=nyay-api-ui-preview VITE_SUPABASE_FUNCTION_REGION=ap-northeast-1 npm run build`. Existing tracked production configuration supplies the real Supabase origin/public key. No provider secrets were added or changed.
- Authenticated Vercel fetch: HTTP 200 with deployed assets `index-BUDNdeSc.js` and `index-BgF4il5u.css`. Browser loaded the actual redesigned login, switched Hindi to English, opened signup fields, followed Help, expanded FAQs and scrolled the utility container to the bottom (`scrollTop 777.5`, client height 805, scroll height 1583), then returned to login. No OTP was requested and no user account/data was created.
- Protected `nyay-sathi-v2.vercel.app` still resolves to original production deployment `dpl_8GDkh16Pt3wHE8mTNxSJXgbZz6EF`. This deployment does not promote or replace that alias or Agy's Liquid Glass production.

Residual: **0/10 known issue for verified deployment/login presentation/Help scrolling**. **3/10 unverified signed-in journey**: this release has not been exercised with an actual email code and owned saved cases. Owner/QA next action: sign in, open Account with saved chats, and verify progress/reload. Earlier local tests and fixture checks remain the evidence for authenticated behavior until that check.
