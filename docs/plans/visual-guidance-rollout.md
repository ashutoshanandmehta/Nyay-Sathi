# Interactive legal guidance and saved preparation progress

9 December 2026. This change is based on main at `4e56739`, retaining the current sign-in/account flow, regional retrieval, document intelligence, voice adapters and citation-qualification fixes. The older local checkout was preserved in its original worktree; its auth scaffolding, Android files, runtime experiments and session notes are not included.

The owner confirmed that existing hosted identity, integration and legal review are verified. Those baseline gates are accepted and are not reopened by this change. This patch does not add legal content or claim that new domains or all corpus records have been reviewed.

## Delivered behavior

- Published answers can use a fixed catalogue of interactive cards with a full-answer switch. Existing legacy cards remain readable. Unsupported types, invalid grounding, duplicate block IDs and withheld metadata fall back to the answer text.
- Preparation and evidence checklists persist user-reported progress. A checkbox changes only after the save response; an unsuccessful save stays unchanged and presents a safe error. Checkboxes never file a complaint, create a submission receipt or verify evidence.
- A question card sends the user's answer through the existing chat workflow. Failed sends preserve the text. Draft previews open the existing case workspace for review/editing.
- English, Hindi and Hinglish controls use curated copy. Original legal text, qualifications and citations are retained. Rendering itself adds no model call or package dependency.
- Both Python and Supabase APIs resolve a step from the owner's published message. The client cannot supply a replacement instruction. Deterministic action IDs deduplicate retries using the existing action tables, with no new migration. Late responses cannot replace another open case.

## Verification

- Production frontend build passed on this branch.
- Fourteen focused frontend/Edge tests passed. Edge checks use the real handler with PGlite and the existing schema migrations; they cover retry deduplication, undo, forged references, authentication, owner/RLS reads and absence of filing receipts.
- Twenty-one Python guidance/API-security tests passed. Changed Python lint and `git diff --check` passed.
- Regression run: 128 of 129 frontend tests passed; one homepage test exceeded its unchanged five-second timeout. Both homepage tests then passed on a focused rerun. No timeout was extended and no safeguard or assertion was weakened. The earlier regression before adding the final Edge tests also passed all existing suites; the failures then were confined to the newly added invalid-metadata tests, which led to the strict fallback guard.
- Chromium desktop and Pixel 7 browser checks passed against an isolated offline Python/SQLite runtime: save, reload, selected-case restoration despite a newer chat, full-answer switching, draft edit/save to version 2 and no submission receipt. Fixture messages are synthetic and are not a live legal-quality evaluation. Browser language preferences are set through the existing preference contract.
- Existing live identity, retrieval, voice and provider integrations were retained rather than replaced; they were not independently rerun here. No paid call, hosted mutation or deployment was performed in this change.

## Remaining impact and next actions

| Item | Implication and evidence | Severity / owner / next action |
|---|---|---|
| Interactive scope | Long or complex multiline Markdown remains readable but cannot always be tracked as individual steps; manual case actions remain available. | **2/10**, safe workaround. Frontend owner: defer richer item contracts until pilot feedback justifies them. |
| Test timeout | One homepage test exceeded five seconds under the full regression workload, then passed unchanged in isolation. Both real-browser journeys passed. No corresponding product defect was observed. | **2/10 environment/test reliability issue**. Frontend owner: defer unless it repeats in CI; retain this reproduction and the unchanged assertions. |
| Bundle warnings | Build succeeds with the existing large-chunk and ineffective-dynamic-import warnings. Slow-device/slow-network impact was not measured. | **2/10 unverified performance risk**. Frontend owner: measure in the target-device pilot; defer unrelated bundle refactoring. |
| Hosted rollout of this patch | The verified baseline is accepted; this new endpoint/UI pair has not been deployed here. | No observed hosted defect; **unperformed patch check**, not an assumed baseline blocker. Deployment owner: deploy the compatible backend before the frontend and check save/reload/draft editing using the existing verified accounts and reviewed material. |

Push this feature branch for review without merging main or changing the protected shared Vercel demo. The explicit request for this delivery is Git commit/push, not production deployment.
