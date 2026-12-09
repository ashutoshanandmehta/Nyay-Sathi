# Account and Help scrolling repair

10 December 2026. Worktree: `/Users/ashutoshanand/Downloads/Nyay-Saathi-Scroll-Fix`; branch: `codex/account-help-scroll`, based on Guided Service `483e02f`.

The shared utility routes expanded with their contents while the chat application's `body { overflow: hidden }` prevented viewport scrolling. Real wheel input reproduced `scrollTop: 0` before the fix. `utility-pages.css` now constrains `.utility-page` to `height: 100dvh` with `overflow-y: auto`. Account, Help and Cases use that container; the chat shell's scrolling policy and all backend behavior remain unchanged.

Verification:
- Before fix: the desktop browser reproduction failed because wheel input never moved the page.
- After fix: `npx playwright test --config playwright.layout.config.ts` — 2 passed (desktop Chrome and Pixel 7 emulation). Real sidebar navigation, wheel scrolling, keyboard PageUp, final saved chat, expanded Help content, and return to chat were verified. Fixtures intercept all API requests; no real user data or paid provider calls.
- `npm test -- --maxWorkers=2` — 132 tests passed in 27 files.
- `npm run build` and `git diff --check` passed. Existing bundle-size/dynamic-import warnings remain.
- Browser screenshots under `frontend/test-results/account-scroll-{desktop,mobile}.png` and `help-scroll-{desktop,mobile}.png` were produced; mobile Account and desktop Help inspected visually.

The first post-fix browser harness used Control+End, which did not scroll to the container end on this macOS host; overlapping keyboard-animation and wheel input also caused a mobile test timing failure. The final test separates wheel-to-bottom and keyboard PageUp assertions and preserves the original real-wheel regression check. No product assertion or timeout was weakened.

Remaining impact: **0/10 known issue in the verified local scroll/navigation scope**. Hosted rollout remains **3/10 unverified integration risk** because no deployment or hosted signed-in check was performed in this task. Deployment owner: carry this narrow CSS fix into the chosen deployment and verify Account/Help scrolling there. A zero-context patch at `output/account-help-scroll.patch` passed `git apply --unidiff-zero --check` against Liquid Glass `4c61c35`; it was not applied to that worktree. Preserve both visual shells and the protected demo.


Deployed with application commit `92e0718` to Vercel preview `dpl_Db7wrv7G2vGx5DoQ6keo3SvVWj4R` (READY). Actual hosted Help scrolling to the bottom verified; hosted Account with saved chats requires user sign-in. The protected production alias is unchanged. Full receipt: `login-kit-redesign.md`.
