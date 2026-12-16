# Home reel motion and landing loading polish Spec

## Problem Statement

From the visitor's seat, the homepage hero is a slideshow of stills: each curated photo appears with a brief dissolve and then sits perfectly still for its five seconds, so the reel reads as a sequence of static images rather than the living photo highlight the studio wants. The studio owner asked for the subtle, sustained zoom that photo-highlight reels use (the Google Photos highlights reference), without turning the hero into a panning slideshow and without touching the framing staff already control.

The loading states have a second, related problem. On slow in-site navigation, every data-backed page of the landing site replaces itself with a skeleton silhouette that only loosely resembles the real page. When the real content arrives, blocks move: the generic silhouettes are shorter or differently shaped than the content, and on pages that grow past the viewport the footer is first visible at the bottom of the screen and then jumps out of it. The jump is most obvious when navigating between two skeleton-rendering pages, where the footer moves at every hand-off. The skeletons are also loud brand-tinted blocks rather than quiet placeholders, and some pages show none of their closing content while loading; Services is the clearest case, with four generic cards and no closing call-or-visit strip.

An earlier scope for this round covered nine pages. Explicit final approval superseded it: eight data-backed pages are in scope, and the ninth, Share Your Story, is static and already immediately usable, so it stays unchanged. Booking surfaces exist only on the main edition; the booking-free v1 edition has no booking pages to stabilize (ADR-0015). Nothing here may change stored Home Reel framing or zoom, the CMS preview, the API or the database (ADR-0029), and browser-level verification stays outside `pnpm check` (ADR-0022).

## Solution

The homepage reel gains one subtle per-hold motion. During each existing five-second active frame, the photo scales from its saved crop to 3% closer toward the focus the studio chose, and on the next hold it starts 3% closer and eases back to the saved crop. Direction alternates with every actual advance rather than with the frame's position in the list: with three photos the holds read A in, B out, C in, then A out again. The scale at the end of a completed hold meets the start of the next, so the frame change has no visible snap. There is no lateral pan, no reversal inside a hold, and no zoom layered on the dissolve itself. The existing five-second timing, segmented progress, manual segment jumps, pause and resume, framing defaults, static and single-frame modes, broken-image fallback and reduced-motion behavior all stay exactly as shipped. Pause freezes the motion where it is, and reduced motion gets no auto-advance and no animated zoom. The motion is display-only: stored framing, the admin preview, the API and the database are untouched.

On the loading side, each of the eight data-backed pages now keeps the real page's responsive structure while it waits: the same container, heading position, section order, and the closing or static content that needs no data. Known headings render immediately, safe controls stay usable, and only the missing content is replaced, by quiet neutral placeholders sized and shaped like what will fill them, under a subtle sweep with accessible busy semantics. No pretend controls are drawn and no input is ever rendered that loading could discard. The footer stays in normal flow, below the initial viewport while a potentially long page is pending, so it neither flashes at the bottom nor gets pushed out when content lands; short, empty, error and not-found results settle it naturally, with no permanent spacer, hidden footer or artificial delay. Per page: Home keeps its real 82vh viewfinder hero and copy geometry; Services keeps its intro and renders the closing call-or-visit strip immediately; the packages index keeps its intro and plate grid; package detail keeps its plate-and-panel split and spec sheet; Branches keeps its intro and card grid; About keeps its intro and story followed by the portfolio and testimonials section shapes; Book shows step one and the summary rail with no assumed prefill; Booking Details stays a neutral card until the appointment is verified, since it may be not-found. Share Your Story has no pending state at all and its submit feedback is unchanged.

Design basis: the prototype, ui-ux-pro-max and ui-ux-design skills; the owner reacted to rendered mockups and approved the alternating reel motion and the shared pending/loaded page structure over duplicated silhouettes. The approved Services mockup measured 0 px geometry change for one controlled long fixture at 375, 390 and 1440 widths. That is a fixture measurement, not a production result, and no geometry promise is made for arbitrary content.

## User Stories

1. As a site visitor, I want the active homepage photo to move with a subtle zoom during its five-second hold, so that the hero feels like a living photo highlight instead of a static slide.
2. As a site visitor, I want that zoom aimed at the focus the studio chose when framing the photo, so that the subject staff framed stays the subject the motion moves toward.
3. As a site visitor, I want each hold to move in only one direction, so that the motion reads as a gentle breath and never as a wobble that reverses mid-hold.
4. As a site visitor, I want consecutive holds to alternate between easing in and easing out, so that the reel does not pump in a single direction forever.
5. As a site visitor, I want the alternation to follow each actual advance rather than the frame's position in the list, so that a wrap-around or a manual jump alternates exactly like an automatic advance; with three photos, the fourth hold is an ease-out even though it shows the first photo again.
6. As a site visitor, I want the end of a completed hold to meet the start of the next at the same scale, so that the frame change has no visible snap.
7. As a site visitor, I want no lateral panning, so that the studio's framing is never overridden sideways by the motion.
8. As a site visitor, I want no extra zoom layered on the dissolve itself, so that the transition stays the existing cross-fade rather than becoming a push.
9. As a site visitor, I want manual segment selection to keep jumping immediately and to start a fresh hold with the alternated direction, so that direct navigation behaves exactly as before.
10. As a site visitor, I want the five-second advance timing unchanged, so that the approved reel rhythm is preserved.
11. As a site visitor, I want Pause to freeze both the hold and the zoom where they are, so that pausing truly stops all movement.
12. As a site visitor, I want Resume to continue the frozen hold without a jump, so that pausing never rewinds or snaps the photo.
13. As a visitor who prefers reduced motion, I want neither auto-advance nor animated zoom, so that photography never moves against my stated preference.
14. As a site visitor seeing a static reel (rotation Off, or fewer than two eligible frames), I want no per-hold zoom at all, so that a still is a still.
15. As a site visitor whose reel image fails, I want the existing built-in still fallback with no zoom, so that a broken read changes nothing about today's recovery.
16. As a site visitor viewing a legacy frame saved without framing, I want the same default placement as today with the zoom anchored at that default focus, so that old saved reels gain motion without changing their crop.
17. As a screen reader visitor, I want the reel controls, labels and counter unchanged, so that the motion adds nothing to my interface.
18. As the studio owner, I want stored framing, the admin preview, the API and the database untouched by the motion, so that a display effect can never rewrite curation.
19. As a maintainer, I want the motion expressed as a display transform over the existing saved-focus placement, so that framing geometry remains one source of truth (ADR-0029).
20. As a site visitor on a slow in-site navigation, I want the pending page to keep the first screen's layout, so that nothing jumps when the data lands.
21. As a site visitor, I want the footer to start below the initial viewport while a potentially long page is loading, so that it does not flash at the bottom and then get pushed out.
22. As a site visitor, I want the footer never to move from inside the viewport to outside it when a long page finishes loading, so that the page does not visibly grow out of its frame.
23. As a site visitor navigating between two loading pages, I want the footer to hold its position, so that every hand-off does not move it.
24. As a site visitor, I want the page heading in its final position immediately when it is known, so that the first thing I read does not move.
25. As a site visitor, I want placeholders quiet and neutral, so that loading looks like an unfinished page rather than a wall of brand color.
26. As a site visitor, I want placeholders sized and shaped like the content they stand in for, so that arrival feels like filling in, not re-layout.
27. As a site visitor, I want a page's closing and static content to appear immediately while it loads, so that I am not shown a page missing its own ending.
28. As a site visitor, I want controls that work without data (site navigation, theme toggle, footer links, the Services closing strip's branch link) usable immediately, so that loading never traps me.
29. As a site visitor, I want no pretend controls while loading, so that nothing invites a click that cannot do anything.
30. As a site visitor who typed something into a form, I want the pending state never to render an input that will be discarded, so that no keystroke is lost to loading.
31. As a visitor who prefers reduced motion, I want the placeholder sweep to stop, so that loading respects my preference as it does today.
32. As a screen reader visitor, I want the pending region to expose a busy loading state with a label, so that I know the page is still arriving.
33. As a site visitor, I want fast visits to render the real page with no artificial delay, so that polish never costs speed.
34. As a site visitor arriving at a short, empty, error or not-found result, I want the footer to settle naturally rather than keep reserved whitespace, so that a small page stays a small page.
35. As a site visitor to the homepage, I want the pending hero to keep its real viewfinder height and copy geometry, so that the largest surface on the site does not resize under me.
36. As a site visitor to Services, I want the pending page to keep its intro and its closing call-or-visit strip, so that the page's shape is honest before the cards arrive.
37. As a site visitor to the packages index, I want the pending page to keep its intro and plate grid shape, so that the catalog does not reflow on arrival.
38. As a site visitor to a package detail page, I want the pending page to keep the plate-and-panel split and the spec-sheet block, so that the detail page does not restructure when it loads.
39. As a site visitor to Branches, I want the pending page to keep its intro and branch card grid, so that the branch list lands in place.
40. As a site visitor to About, I want the pending page to keep its intro and story, then the portfolio and testimonials section shapes, so that the long page settles without a jump.
41. As a customer opening the booking flow, I want the pending state to show step one and the summary rail, so that the flow's frame is stable from the first moment.
42. As a customer, I want the pending booking state to assume no branch, package or service prefill, so that it never implies a choice I did not make.
43. As a customer opening a booking confirmation link, I want a neutral pending card with no success mark, status, name, date or price before the appointment is verified, so that a not-found result was never previewed as a confirmation.
44. As a customer whose booking link is not found, I want the normal not-found surface inside working chrome, so that the failure is honest and navigable.
45. As a visitor to the booking-free v1 edition, I want no booking skeletons because booking does not exist there, so that the edition never advertises a surface it lacks.
46. As a visitor to Share Your Story, I want the page to remain immediately usable with its existing submit feedback, so that the one public write surface is not disturbed by loading polish.
47. As a maintainer, I want the pending state to share the loaded page's structure rather than duplicate it as a parallel silhouette, so that the two cannot drift apart.
48. As a maintainer, I want the Services pending geometry verified against a controlled long fixture at phone and desktop widths, with the honest bound that this is a fixture measurement at 375, 390 and 1440 widths, not a promise for arbitrary content or a production result.
49. As a maintainer, I want the reel's direction, pause and framing logic covered by the existing logic-test seam, so that the behavior is pinned without a DOM harness.
50. As a maintainer, I want the reel and pending behavior covered in a real browser, so that motion and layout are verified as visitors see them.
51. As a maintainer, I want all browser verification outside `pnpm check`, so that commit-green stays browser-free per ADR-0022.

## Implementation Decisions

### Home reel per-hold motion

- The approved motion is visual B: a scale-only transform on the active photo, applied over its existing saved-focus placement, from the saved crop to 3% closer toward the saved focus. The saved focus anchors the scale; the hero box's center does not. ADR-0029's one normalized source focus remains the only framing truth.
- The owner compared rendered variants and chose B over A (reusing the current entrance motion per hold) and C (a 5% zoom). Only B ships, and 3% is the approved magnitude. Neither rejected alternative is implemented.
- Direction alternates per actual advance, not per frame index: the first hold eases in, the second out, the third in, the fourth out. Every active-frame change counts as an advance, including wrap-around and manual segment selection, so with three photos the fourth hold is an ease-out of the first photo.
- Each hold runs one direction only. An in-hold runs from the saved crop to 3% closer; an out-hold runs from 3% closer back to the saved crop. No hold reverses.
- At a completed hold the scales meet exactly: an in-hold ends where the next out-hold starts, and an out-hold ends where the next in-hold starts. The existing dissolve keyframes are unchanged and carry no additional zoom, so the cut has no visible snap. A manual jump is an immediate retarget under that same dissolve: the incoming hold starts at its own start scale.
- Only scale changes: there is no lateral pan, and the saved focus's horizontal and vertical placement is preserved.
- Timing and navigation keep their shipped behavior: the 5000 ms wrap-around interval, segment selection jumping without resetting the interval, pause clearing it, and resume starting a fresh interval.
- Pause freezes the zoom at its current scale. Resume continues from that frozen scale in the same direction, never restarting backwards, and the zoom settles at the hold's end scale if the fresh interval outlasts it.
- Reduced motion keeps the existing no-auto-advance rule and disables the zoom animation entirely; the frame sits at its saved crop, and manual navigation stays instant.
- Static mode, a single eligible frame, the built-in hero, a failed reel read, and the active-image error fallback keep today's behavior exactly, with no per-hold zoom.
- Legacy frames saved without framing keep today's default placement (rotating default focus at 50%/20%, static lead right/center) and, when they rotate, anchor the zoom at that same default focus.
- The motion is display-only. Stored framing and zoom, the admin cropper preview, the API contract and the database schema are unchanged.

### Pending-state structure

- Each data-backed page's pending state shares the loaded page's responsive structure: the same container width and padding, section order, heading position and type size, and the same closing or static sections. It is not a parallel duplicate page that can drift; only data-backed content is substituted.
- A page heading renders its real text when the value is already available from chrome data resolved before the page's pending state, and otherwise a placeholder at the heading's exact type size and line height. Which case applies never changes the heading's position or size.
- Placeholders are quiet and neutral: neutral surface fills matching the real element geometry (image aspect ratios, card heights, text line counts, control heights) under a subtle sweep. The existing brand-tinted sweep is not the approved look. The sweep stops under reduced motion.
- The pending region exposes an accessible busy loading state with a label. Decorative placeholders are hidden from assistive technology.
- Only controls that work without the pending data render while pending: global chrome, the theme toggle, footer links, and the Services closing strip's branch link. No control whose action depends on unloaded data renders, and no interactive input renders in a pending state, so typed input can never be lost to loading.
- The footer stays in normal flow and reachable by scrolling. On pages whose real content can exceed one screen (Home, Services, the packages index, package detail, Branches, About, Book), the pending content reserves at least the remaining first-screen height so the footer starts below the initial viewport, never flickering inside it and then being pushed out on a long load.
- First-viewport stability is the contract, not prediction of total length: the pending state is judged by the first screen and the footer's start position, not by matching the final page height. Short, empty, error and not-found results settle the footer naturally after load, and no permanent spacer, fixed footer or hidden footer remains.
- There is no artificial minimum pending duration; a fast navigation renders the real page immediately.
- Home keeps the real 82vh viewfinder hero with its bottom-left copy geometry (heading, paragraph, two-CTA row) and the following sections in their real order and silhouette. Services keeps its intro and renders the closing call-or-visit strip immediately, with the card grid as placeholder geometry. The packages index keeps its intro and plate grid, and its whole-page empty line with CTA is not skeletonized. Package detail keeps the back link, the plate-and-panel split and the spec-sheet block; an unknown or inactive package resolves to the global not-found inside working chrome. Branches keeps its intro and card grid, and its empty line is not skeletonized. About keeps its intro and story, then the portfolio section (heading, tab row, mosaic wall) and the testimonials section with its submission CTA card; in-page empties are not skeletonized. Book shows step one (step progress, the question card, the branch choice area) plus the summary rail, assuming no prefill from branch, package or service search parameters and drawing no data-backed choice cards. Booking details shows a neutral card silhouette only, with no success mark, status, name, schedule, price or email before the appointment read verifies, because it may resolve to not-found. Share Your Story has no pending state: it has no data load, it is immediately usable, and its submit feedback is unchanged.
- Edition posture: booking surfaces are absent on v1, so Book and Booking details pending work is main-edition only (ADR-0015).
- Design basis: the prototype, ui-ux-pro-max and ui-ux-design skills. The owner reacted to rendered mockups and approved visual B, the shared page structure over duplicated silhouettes, and the neutral layout.
- Honest bound: the approved Services mockup measured 0 px geometry change for one controlled long fixture at 375, 390 and 1440 widths. That is a fixture measurement, not a production result, and no geometry promise is made for arbitrary content.

## Testing Decisions

- Existing landing logic-test seam (pure functions in Vitest, no DOM; prior art: the shipped Home Reel resolver tests): alternation derived from advance count, including wrap and manual jump, and never from frame index; hold direction and start/end scale continuity; pause freeze and resume continuation without reversal; reduced-motion gating; static, single-frame, built-in and failed-read cases producing no per-hold motion; and saved framing never mutated, with the anchor derived from saved focus or the documented default alignment.
- Existing Playwright-driven Home Reel browser probe (local stack, stubbed API fixtures; prior art: its fixture scenarios, its independent projection geometry checks with marker-pixel sampling, and its five-second advance, pause and reduced-motion cases): per-hold scale in and out anchored at the saved focus, alternation across automatic advances, wrap and manual segment selection, continuity at the cut with no snap, no reversal within a hold, no lateral pan, unchanged timing and controls, pause freeze and resume, reduced motion with no zoom, and unchanged static, single-frame and broken fallback behavior.
- Focused slow-loader geometry check in the existing browser foundation, deliberately kept out of `pnpm check` (ADR-0022): under a controlled slow loader, capture the first screen and the footer before and after load at phone and desktop widths, in light and dark, default and reduced motion, for every in-scope page including short, empty, failure and not-found results. It must show no first-screen shift, a footer starting below the initial viewport on potentially long pending pages, no inside-to-outside footer jump on long loads, and natural footer placement on short results. No clamp or mask may conceal a shift here; the deployed visual baselines, which clamp and mask CMS content, are not the proof for this behavior.
- No new harness: no component or DOM unit-test harness is introduced. Browser work extends the existing foundation and remains a separate verdict from the commit-green check (ADR-0022).
- No test may require a deployed environment, live credentials, real CMS content, a real media bucket, or network conditions beyond the controlled slow loader.

## Out of Scope

- Any change to stored Home Reel framing or zoom, the cropper or CMS preview, the Home Reel API contract, or the database schema (ADR-0029).
- Lateral pan, reversal within one hold, zoom on the transition itself, or a change to the five-second timing, pause/resume semantics or manual navigation.
- A universal zero-layout-shift guarantee for arbitrary content, or predicting a page's total length from its pending state.
- Redesigning loaded pages; only pending states and the structure they share change.
- Share Your Story pending work or changes to its submit feedback; it is static and unchanged.
- Booking pending work on the v1 edition, where booking is absent (ADR-0015).
- New test infrastructure, a component test harness, or folding browser checks into `pnpm check`.
- Deployment, production content changes, or issue splitting.

## Further Notes

- Provenance: owner polish round on the landing site, grilled on 2026-12-16 against the current landing; the design basis was the prototype, ui-ux-pro-max and ui-ux-design skill set.
- Supersession: the initial nine-page skeleton scope was superseded by explicit final approval of eight data-backed pages; Share Your Story remains the static, unchanged ninth page.
- Approval: on 2026-12-16 the owner approved the alternating reel motion (visual B), first-screen stabilization, the shared pending/loaded layouts, all eight data-backed pages, and both testing seams (focused logic tests plus real browser tests).
- Delivery breakdown: one approved delivery slice, the standalone ticket "Polish Home Reel motion and stabilize landing-page loading", covering this spec in full, with no blockers, no dependencies and no spec parent; it publishes as a ready-for-agent ticket. Live status belongs on that ticket, not here.
- Rollout gate: none; nothing deploys or seeds.
- Terminology follows the project glossaries: Gallery Photo, Booking flow, Studio Service, Slot, Confirmation and Branch keep their glossary senses. A hold is one five-second active frame; the per-hold motion is a scale and must never be described as a pan.
