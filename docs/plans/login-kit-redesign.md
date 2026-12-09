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
