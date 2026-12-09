# Nyay Saathi UI research and reuse recommendation

Research date: 9 December 2026. Audience: people in India seeking practical legal information and help preparing a complaint, including Hindi/Hinglish speakers, people with limited reading confidence, users of inexpensive phones, and people under stress.

## Decision

Use the visual language of a clear, independent help service: restrained brand colour, ordinary language, readable documents, obvious next actions and dependable saved progress. Keep the conversational assistant available, but let the complaint and its next task organise the experience.

Reuse established service patterns and accessible component implementations. My preferred starting stack is **React Aria Components' ready-made vanilla-CSS examples, Nyay Saathi's own shared design tokens, the existing Lucide icons and existing Noto Sans Devanagari/Inter fonts**. Base UI is a credible alternative for the primitives layer. Choose one primary primitives library. An entire new application template or backend is unnecessary.

This is a design recommendation supported by source review and primary research, not a claim that one visual style has already improved outcomes for Nyay Saathi users.

## What was inspected

- Current main at `4e56739`, plus the interactive guidance branch at `289edf8`: sign-in, home/conversation structure, sidebar, case presentation, icons, shared CSS and guidance styles.
- The actual `frontend/src/assets/auth-hero.jpg` image: a luminous 3D assistant surrounded by floating panels and figures.
- Official service design systems, accessibility guidance, low-literacy interface research, legal guided-interview examples and component documentation.
- Live npm registry metadata for 16 candidate packages: version, licence, React peer range and dependencies. Registry unpacked size is **not** browser bundle size and is not used to rank performance.
- Vercel project metadata identified `nyay-sathi-v2`. Its public alias redirected to Vercel authentication, so this is not a fresh authenticated production usability or accessibility audit. The source, assets and earlier local browser previews provide the site-specific evidence. Existing hosted identity, integration and legal review remain accepted as confirmed by the owner.

No application code, dependency, authentication setting, deployment or legal content was changed for this research.

Two interactive design directions accompany the research: **Guided service** for a first-time question and **Case notebook** for a returning case. Their different colours illustrate alternatives; a production implementation should choose one shared palette. Browser checks passed for both question branches, back navigation, variant switching, preparation counts, opening/closing the example draft and Hindi/English switching. Both layouts fit 320 px and 1,024 px content widths without horizontal overflow, with no JavaScript page errors. Desktop and mobile screenshots were inspected. These checks cover the examples, not the deployed application or a full accessibility audit.

## Why the current interface reads as an AI template

These are source-supported design observations; their effect on comprehension needs user testing.

| Observation | Evidence in this project | Recommended treatment |
|---|---|---|
| The sign-in screen and application feel like different products | `AuthPage.css` has a purple/indigo gradient logo, pale violet wash, separate display-font styling and multicolour story accents. `styles.css` uses evergreen, jade and coral. | One set of shared tokens and components across sign-in, help, chat, cases, documents and settings. |
| The hero explicitly advertises AI spectacle | The existing hero is a luminous 3D guide with floating screens; the wordmark carries an AI badge and the page uses promotional story panels. | Lead with the user's problem and a real product/document preview, or omit the hero on sign-in. Keep a plain AI-assistance disclosure. |
| Almost every response section has its own visual container | Guidance cards, rounded task rows, grounding pills, borders and shadows repeat within one answer. | Use headings, spacing, lists and dividers for continuous guidance. Reserve a distinct surface for the current interactive task or a separate document. |
| Controls are visually oversized in places | `guidance.css` makes the checkbox itself 48×48 px. | A roughly 20 px checkbox inside a 44–48 px interactive row. The hit area can be large without making the visible symbol large. |
| The presentation can overstate certainty | Repeated positive source/verification badges visually dominate qualifications. | Explain the source and what it supports on demand. Keep uncertainties next to the relevant instruction; avoid a blanket certified-looking stamp. |
| Marketing copy competes with help | The sign-in story rotates every 5.4 seconds and uses phrases such as “instant” and “in minutes.” | Static, concise explanations of supported tasks and what happens next. Avoid speed/outcome promises in general-purpose marketing copy. |
| Policy navigation behaves like a notification | The sign-in Terms and Privacy buttons currently show short toast messages. | Open the actual policy pages, including an accessible back path. This is a navigation finding, not a finding about the legality or correctness of the underlying policies. |

The new interactive logic is useful. Its rendering can be simplified while keeping saving, ownership checks, citations and honest receipts intact.

## What the research supports

### Public-service design patterns are a better starting point than a generic dashboard

[GOV.UK's multiple-task pattern](https://design-system.service.gov.uk/patterns/complete-multiple-tasks/) shows how to support a transaction over multiple sessions. Its [task-list component](https://design-system.service.gov.uk/components/task-list/) provides identifiable tasks and statuses. Use this for a returning case: confirm facts, prepare evidence, review a draft, record what happened.

[USWDS card guidance](https://designsystem.digital.gov/components/card/) distinguishes collections of independent summaries from continuous or sequential content. Applied here, an explanation and ordered legal steps should usually be a reading layout; a collection of separate saved cases can be cards or rows. A button can stand on its own without another enclosing card.

[NHS patterns](https://service-manual.nhs.uk/design-system/patterns) provide useful examples of question pages, answer review, confirmation and freshness information for consequential decisions. Their subject matter is different, so adapt the interaction pattern rather than claiming the same outcomes for legal assistance.

GOV.UK explicitly documents [use without government branding](https://frontend.design-system.service.gov.uk/using-govuk-frontend-without-govuk-branding/). Reuse patterns with Nyay Saathi's own name, colours, fonts and assets. Do not imply government affiliation.

### Low literacy calls for multiple ways to understand and respond

[Microsoft Research's low-literacy programme](https://www.microsoft.com/en-us/research/project/uis-low-literate-users/) reports substantial fieldwork across several countries, including India, using combinations of voice and graphics. It supports testing spoken guidance and recognisable visuals with the intended users. It does not establish that any particular icon, illustration or palette will work for Nyay Saathi.

Make short written instructions, explicit read-aloud controls, typing and speech available together. Keep audio private and user-initiated. Do not require a person to understand a microphone-only, icon-only or text-only interface. Confirm names, amounts and dates before they enter a draft.

### Legal help benefits from a guided interview and a useful output

[CLEO's Guided Pathways](https://stepstojustice.ca/guided-pathways/immigration-law/) demonstrate interviews that turn answers into draft forms and permit saving or printing. This is a useful interaction reference; its Canadian legal content is not applicable content for this Indian product.

[Stanford Legal Design Lab](https://law.stanford.edu/legal-design-lab/) works on understandable forms, notices, service websites and process explanations. This supports a document/process-oriented direction. Its older visual-guides microsite currently redirects to an access restriction, so I have not treated that microsite as a fully inspected reusable asset library.

## A consistent visual system

### Proposed light palette

This is a design proposal. The contrast values below were calculated from the exact solid sRGB colour pairs using relative luminance; they are not a claim of whole-site WCAG conformance.

| Role | Colour | Rule |
|---|---|---|
| Page background | `#F7F5EF` | A quiet warm neutral; no paper texture. |
| Reading/input surface | `#FFFFFF` | Documents, editable fields and the current task. |
| Main text | `#1F2926` | Body text, headings, labels. |
| Secondary text | `#5F6864` | Supporting text that remains readable. |
| Primary action | `#24594C` | One main action within a task; white label. |
| Links | `#225C50` | Underline links in prose. |
| Caution | `#8A5A18` | Relevant uncertainty or a correction needed; include text. |
| Error/urgent action | `#A12D2F` | Errors and genuine urgency; include text and a clear action. |

Calculated examples: main text on page **13.73:1**; secondary text on page **5.28:1**; white on primary **8.05:1**; link on white **7.74:1**. An alternative primary, muted ink blue `#284C6C`, gives white text **8.97:1**.

The current jade `#55B6A2` gives white text only **2.44:1**. This does not establish that an existing rendered control fails: text colour, size, background and state must be checked on the actual element. Use that light jade for accents with dark text or subtle surfaces rather than assuming it works with white labels. Current jade-ink `#2E7D6D` with white is **4.92:1** and can remain useful.

Keep colour roles stable across pages. Green should not simultaneously mean branding, selected navigation, independently verified evidence, a sent complaint and a resolved dispute. Those states need words and supporting evidence. Define hover, active, disabled, focus, error and dark-mode pairs too. [Radix Colors' role-based scale](https://www.radix-ui.com/colors/docs/palette-composition/understanding-the-scale) is a reusable starting point; custom brand values still need checking.

### Typography and spacing

- Keep Noto Sans Devanagari for Hindi. The project already includes it; its [published font licence is OFL-1.1](https://github.com/google/fonts/blob/main/ofl/notosansdevanagari/OFL.txt). Inter can remain for Latin text. A font replacement alone will not solve the layout problem.
- Proposed body sizes: 17–18 px for guidance, 18 px for substantial Hindi reading; line height around 1.6–1.75. These are project recommendations to test, not WCAG-prescribed font sizes.
- Use sentence-case headings and three principal text levels. Avoid uppercase/letter-spaced labels as the main information hierarchy.
- Keep important instructions out of 10–12 px badges. Let titles wrap on mobile and with larger system text.
- Use a 4/8 px spacing rhythm, restrained 6–10 px control corners and minimal elevation. Reading sections normally need spacing or a divider, not a shadow.
- Preserve visible keyboard focus and predictable reading order. Support narrow screens and zoom without hiding required actions behind horizontal scrolling.

[WCAG contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) specifies 4.5:1 for ordinary text and 3:1 for qualifying large text. [WCAG 2.2 minimum target-size guidance](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) uses 24 CSS px with exceptions; the proposed 44–48 px important touch targets are a usability choice above that minimum.

### Icons and illustrations

Keep the installed Lucide family. Standardise ordinary icons around 20–22 px, a consistent stroke and restrained colours. Pair important actions with visible text: microphone + Speak, paperclip + Add document, file + Review draft, clock + Waiting for a reply. Avoid a scale-of-justice icon on every section and a sparkle as the generic sign of usefulness.

[Lucide's accessibility guidance](https://lucide.dev/how-to/accessibility) supports visible labels, consistent symbols and sufficient hit areas. The [ISC licence](https://lucide.dev/license) permits reuse and modification with its notice. [Phosphor](https://github.com/phosphor-icons/react) is an MIT alternative if a complete icon refresh is desired; choose a consistent weight and replace the family systematically rather than mixing multiple styles.

Use illustrations only when they explain a task. A receipt, sample letter or labelled office route can be useful. Avoid making a large floating assistant character the primary sign-in experience. No new image-generation dependency is needed.

## Page and functionality presentation

| Area | Recommended presentation |
|---|---|
| Sign-in | Same brand as the app, an obvious language choice, brief privacy context, existing working sign-in methods and actual policy links. Remove the rotating promotional story. Preserve the verified authentication implementation. |
| Home/new problem | A plain question such as “बताइए, क्या हुआ?”, one clear text/speech input and a short list of common problems. Distinguish “Start a new problem” from “Continue my case.” |
| An answer | Short explanation, the next useful task, necessary facts and uncertainty, then expandable sources/details. The answer should remain understandable without opening every disclosure. |
| A guided question | One decision at a time, a visible label, short help, “Not sure” when appropriate, Back and Continue. Use the original answers when switching between chat and guided views. |
| Evidence | Compact rows with file name/type and honest states: not added, selected, uploading, saved, needs review. Offer ways to describe missing evidence without promising its legal sufficiency. |
| Draft | A document reading/editor view with named recipient, editable content, missing-field prompts and a review step. Saved, downloaded, sent and filed remain different states. |
| Returning case | A task list and short chronology: what the user reported doing, what was acknowledged, what remains. A preparation counter must not look like a probability of success or dispute-resolution score. |
| Sources | A source title and locator beside the claim it supports; detailed excerpt and checked/applicability information on demand. Avoid a blanket AI-verified badge. |
| Help | Plain explanations of what the service can do, how private case records work and how to reach appropriate human assistance. Avoid exposing internal agent/debug controls in the ordinary journey. |
| Errors and waiting | Explain the next useful action, preserve drafts, indicate saved/unsaved status accurately and allow safe retry. Use restrained motion and respect reduced-motion preferences. |

Aim for a coherent page, not a card for each sentence. Cards remain useful for genuinely separate saved cases, independent document previews or a choice between services. Sequential instructions should look sequential.

India's [GIGW 3.0 guidance](https://guidelines.india.gov.in/new-features-of-gigw-3-0/?hash=accessibility1) is relevant contextual reading for user-centred, accessible public services. Its [scope is government websites and apps](https://guidelines.india.gov.in/scope-and-objective/); I am not asserting that Nyay Saathi is a government service or inherits a certification.

## Packages and code worth reusing

Metadata checked against the npm registry on the research date. Versions are a reference for evaluation, not a request to update dependencies. React peers checked against the project's React 19.3.1. A permitted peer range does not establish tested compatibility of the eventual integration.

| Option | Version / licence | Practical fit and decision |
|---|---|---|
| [React Aria Components](https://react-aria.adobe.com/getting-started) | 1.23.0 / Apache-2.0 | Preferred: copy its ready-made vanilla-CSS examples and adapt fields, dialogs, menus, selects, disclosures and file controls. Existing CSS can remain. React peer range includes 19. Its [quality guidance](https://react-aria.adobe.com/quality) covers focus and assistive interactions, while leaving visual contrast, labels and testing to us. |
| [Base UI](https://base-ui.com/react/overview/about) | 1.9.0 / MIT | Strong alternative: unstyled components, React 17+, Vite and arbitrary CSS support. Good for a smaller component layer. Choose this or React Aria as the primary primitives system. |
| [shadcn/ui](https://ui.shadcn.com/docs) | CLI 4.24.1 / MIT | Useful when owning and modifying supplied component code is the priority. The CLI version is not one monolithic runtime-library version. Its [standard Vite installation](https://ui.shadcn.com/docs/installation/vite) adds Tailwind, which this app does not currently use. Plan that change deliberately and restyle the supplied components; a stock template can recreate the same visual problem. React Aria also offers examples distributed through the shadcn CLI, so the approaches are not mutually exclusive. |
| [Mantine](https://mantine.dev/getting-started/) | core 9.9.0 / MIT | Best alternative for a comprehensive ready-styled suite. Official Vite starters and numerous form components save work. React peer is ^19.2.0, compatible with the declared 19.3.1. Expect a broader theme/CSS migration than incremental primitives. |
| [Radix Primitives](https://www.radix-ui.com/primitives/docs/overview/introduction) | Dialog 1.3.4 / MIT | Mature accessible primitive option with React 19 support. The quoted version is the dialog package, not the version of every primitive. Worth retaining if already adopted through another chosen kit; no reason to introduce multiple implementations of the same dialog/menu. |
| [Chakra UI](https://chakra-ui.com/) | 3.38.0 / MIT | Credible full suite, but adopting its styling/provider conventions is a broader migration. It has no clear advantage over the shortlist for this plain-CSS application. |
| [GOV.UK Frontend](https://frontend.design-system.service.gov.uk/using-govuk-frontend-without-govuk-branding/) | 6.6.0 / MIT code | Excellent source of task, question, review and error patterns. HTML/Sass/JS rather than a drop-in React design system; rebrand and avoid competing imperative DOM ownership. |
| [USWDS](https://designsystem.digital.gov/) | 3.14.0 / [licence with component/asset exceptions](https://github.com/uswds/uswds/blob/develop/LICENSE.md) | Useful reference and reusable HTML/Sass patterns. Much is public-domain/CC0; its licence explicitly identifies exceptions. Review the actual pieces used rather than treating every bundled asset as unrestricted. |
| Existing [Lucide](https://lucide.dev/license) | installed 1.68.0; latest checked 1.89.0 / ISC | Keep it; no upgrade is needed just to redesign the UI. Phosphor 2.1.10/MIT is the optional systematic replacement. |
| [React Hook Form](https://react-hook-form.com/advanced-usage) + [Zod](https://zod.dev/) | 7.93.0 + 4.6.7 / MIT | Add when guided intake needs meaningful field validation, error association and reusable form rules. Keep server validation authoritative. Avoid adding these merely to manage a single simple input. |
| [react-dropzone](https://react-dropzone.js.org/) | 20.2.1 / MIT | Useful for a polished file-selection interaction if the existing uploader needs it. It does not replace server-side MIME/size checks, consent, storage or actual upload receipts. A native file input remains important on mobile. |
| [Uppy](https://uppy.io/) | core 6.3.2 / MIT | Consider only when reliable multi-file upload/recovery becomes substantial product work. Its full dashboard and source integrations are more scope than a simple attach button. |

[Docassemble](https://docassemble.org/) deserves study as an existing legal guided-interview/document-assembly platform. Its [installation model](https://docassemble.org/docs/installation.html) includes a server/container and supporting services. It is an architectural option for a future template-heavy product, not a UI package to drop into this React/Vercel/Supabase MVP. Individual interview packages and legal templates require their own content and licence review.

Reusing accessible primitives and examples provides tangible savings: focus traps, keyboard interaction, selection semantics, overlays and states need not be invented. The product's legal workflow, plain-language content and action receipts remain application responsibilities.

## Recommended next working slice

1. Agree on the visual direction using the same refund example across sign-in, home, answer and returning-case states. Choose the base library once.
2. Introduce shared semantic tokens, typography and a small set of components: button, field, disclosure, dialog/sheet, task row, document row, notice and source reference.
3. Redesign sign-in, the first question and one refund answer together. Preserve authentication, retrieval, legal review, saved progress, drafts and provider approvals. Move essential policy and help links to real destinations.
4. Apply the same system to cases, documents, help and settings. Remove old CSS overrides as each area moves; avoid another parallel styling layer.
5. Test comprehension and successful next action with a small formative group spanning Hindi reading confidence, digital familiarity and phone quality. Five to eight participants per focused round is a practical proposed starting point, not a statistical efficacy claim. Measure routing/task errors and assistance needed; test audio in private and noisy settings. Use a larger study only when the basic journeys are stable.

Do not select the design solely from screenshots. Check keyboard/TalkBack operation, long Hindi text, a denied microphone request, a missing document, an interrupted save and a clear boundary between preparation and actual submission.

## Short delivery/issue record

| Finding | Implication / evidence | Remaining severity and next action |
|---|---|---|
| Fragmented visual system and repeated card chrome | Source and hero-asset review confirm the differing styles. Usability impact remains a design hypothesis. | **3/10 design/usability risk**; design/frontend owner: resolve in the coordinated visual slice. |
| Policy-link interaction | Source shows Terms/Privacy opening brief toasts on sign-in. The public authenticated DOM was not tested. | **5/10 limited trust/navigation issue**, not a finding against verified identity/legal review; frontend owner: link to the actual policy destinations. |
| Palette/accessibility | Proposed solid colour pairs were calculated; font sizes/contrast/target compliance have not been audited across all live states. | **4/10 unverified accessibility risk**; frontend owner: test the implementation on target devices before accepting the redesign. |
| Package integration | Documentation, licences and React peer metadata reviewed. No candidate was installed or benchmarked in this task. | **3/10 integration uncertainty**; frontend owner: test the selected primitives on one flow before wider adoption. |

The research and examples are ready to guide a concrete design decision. They do not change the deployed product or reopen already verified baseline work.
