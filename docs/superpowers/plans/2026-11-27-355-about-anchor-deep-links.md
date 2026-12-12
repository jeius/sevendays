# About Anchor Deep Links Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the two home CTAs land on Portfolio and Kind words without the sticky header obscuring either section.

**Architecture:** TanStack links emit real URL fragments, and the About route renders both targets in its server-rendered markup. A small landing module owns the fragment IDs and responsive scroll-margin classes; About-scoped CSS enables smooth scrolling without adding a second scroll handler or changing router restoration.

**Tech Stack:** TanStack Start / Router, React, Tailwind v4, Vitest, Chromium for browser verification.

**Spec:** [`docs/specs/2026-11-22-pre-handover-polish-spec.md`](../../specs/2026-11-22-pre-handover-polish-spec.md), item 2 and its lib-seam testing decision; [#355](https://github.com/jeius/sevendays/issues/355).

## Global Constraints

- Only the two home CTAs become `/about#gallery` and `/about#testimonials`. Nav, footer, and the share-your-story back link stay plain `/about`.
- The existing Portfolio and Kind words section wrappers carry matching IDs. Scrolling is smooth when motion is allowed, with a 56px margin at `md` and above and 60px below `md`.
- Gallery starts on All. Do not add tab selection from the hash or change content, layout, API reads, or existing e2e data seams.
- The shared vocabulary lives in a landing lib module. Do not alter global router settings, the sticky header, or shared UI primitives.
- No default-state visual change and no baseline updates. Load `prototype` and `ui-ux-pro-max` at execution per `AGENTS.md`; this is behavior on existing compositions, not a new composition.
- This plan targets `main`. Handle the `v1` pick separately under the existing runbook; #369's deferred homepage pick is not a dependency or permission to port its composition.

## Review Focus

| Case | Expected behavior | Check |
| --- | --- | --- |
| CTA click in a hydrated home page | The exact fragment is in the URL and the right heading settles below the sticky header. | Step 5, A |
| Cold load or reload of a shared link | Both sections are valid targets before client navigation; a fresh gallery opens on All. | Step 5, B |
| Back from the section and forward again | Back restores home and its scroll position; forward returns to the hashed About entry without fighting the router's saved position. | Step 5, C |
| Empty CMS content or a target near the end of the page | The wrapper still exists and the heading is visible even if scroll is clamped by the document height. | Step 5, D |
| Reduced motion and plain About links | No smooth animation under reduced motion; ordinary About links still open the unanchored page. | Step 5, E |

### Task 1: Ship both About anchors as one navigation change

**Files:**
- Create `apps/landing/src/lib/about-anchors.ts` for the fragment IDs and offset vocabulary.
- Create `apps/landing/src/lib/about-anchors.test.ts` for the two contract pins.
- Modify `apps/landing/src/components/home-composition.tsx:407-412,522-527` to emit the two hashes.
- Modify `apps/landing/src/routes/about.tsx:62-64,93,137` to mark the About route and apply IDs and margins.
- Modify `apps/landing/src/styles.css:77-87` for About-scoped smooth scrolling.
- Modify `docs/progress.md` after verification to record #355 and the confirmed landing test floor.

**Interfaces:**
- Produces `ABOUT_ANCHOR_IDS: { readonly gallery: 'gallery'; readonly testimonials: 'testimonials' }` and `ABOUT_ANCHOR_SCROLL_MARGIN: 'scroll-mt-15 md:scroll-mt-14'`.
- Consumes TanStack `Link` with `to='/about'` and `hash` set to a bare ID; TanStack adds `#`. Leave `getRouter()` and its `scrollRestoration: true` unchanged.

- [✅] **Step 1: Write the failing vocabulary tests** in `about-anchors.test.ts` using the existing lib-seam Vitest pattern.

  ```ts
  it('pins the two shareable About fragments without hash prefixes', () => {
    expect(ABOUT_ANCHOR_IDS).toEqual({ gallery: 'gallery', testimonials: 'testimonials' });
  });

  it('pins the 60px mobile and 56px desktop scroll margins', () => {
    expect(ABOUT_ANCHOR_SCROLL_MARGIN).toBe('scroll-mt-15 md:scroll-mt-14');
  });
  ```

- [✅] **Step 2: Verify red.** Run `pnpm --filter @sevendays/landing test src/lib/about-anchors.test.ts`; expect exit 1 because `./about-anchors` does not exist. Treat any different failure as a setup issue, not the expected red.

- [✅] **Step 3: Implement the anchors.** Export the literal values above. Set `hash={ABOUT_ANCHOR_IDS.gallery}` on “More of the work on About” and `hash={ABOUT_ANCHOR_IDS.testimonials}` on “More kind words, and share your own”; keep their text and classes. Apply the same IDs to the respective existing `<section>` wrappers and merge `ABOUT_ANCHOR_SCROLL_MARGIN` with their class strings via `cn`. Keep these wrappers unconditional, including when their content is empty. Mark the existing About page root `<div>` with `data-about-anchors`. In `styles.css`, under `@media (prefers-reduced-motion: no-preference)`, set `scroll-behavior: smooth` on `html:has(main [data-about-anchors])`. Scope to the viewport of About, not `body` or the target sections. Use CSS rather than a `scrollIntoView` effect or an unconditional `hashScrollIntoView={{ behavior: 'smooth' }}` so the browser and router share the same reduced-motion-aware behavior.

- [✅] **Step 4: Verify green.** Rerun `pnpm --filter @sevendays/landing test src/lib/about-anchors.test.ts`; expect exit 0 and 2 passing tests. The existing `gallery-tabs.test.ts` stays unchanged.

- [✅] **Step 5: Verify in Chromium.** Use this checkout with the seeded local development stack from `README.md` (`pnpm --filter @sevendays/api dev`, then `pnpm --filter @sevendays/landing dev`, with the landing `API_URL` pointing to the local API). Use a populated fixture for A–C and E. Test at 390×844 and 1280×900; capture the tested URL and settled geometry. For both targets, assert the heading's top is at or below the sticky header's bottom and the heading is in the viewport. Confirm computed `scrollMarginTop` on the wrapper is `60px` at 390px and `56px` at 1280px; use the heading for overlap because the header has a border and the section has top padding.
  - **A:** From home click each CTA. Assert its `href`, the post-click URL, and the matching heading (`Portfolio` for `#gallery`; `Kind words` for `#testimonials`). Under normal motion, observe intermediate `window.scrollY` values over animation frames when a scroll is needed, then verify the settled heading.
  - **B:** Open each deep URL in a fresh tab, then reload. Confirm landing geometry and that the populated Portfolio's `All` button has `aria-pressed="true"` on `#gallery`.
  - **C:** After each settled CTA click, go Back and verify the original home scroll position. Go Forward and verify the same fragment and heading. If the visitor scrolls further on About before leaving, the saved reading position should win on return.
  - **D:** Open `/about?empty=1#gallery` and `/about?empty=1#testimonials` in the dev server. Confirm each heading and its existing empty-state copy are reachable, with no gallery tabs in the empty presentation. Do not require exact pixel alignment when scroll reaches the end of the page.
  - **E:** Emulate reduced motion, repeat the two CTA clicks, and verify the root's computed `scrollBehavior` is `auto` and landing still works. Check desktop nav, mobile nav, footer, and the share-your-story back link still emit plain `/about`; plain About from a fresh entry starts at the top without a hash.

  **Execution:** A local read-only API fixture served populated gallery and testimonial data to the real landing app. Chromium passed A–E at both widths, including All pressed on a fresh gallery URL and the empty-state copy with no tabs in dev empty mode.

- [✅] **Step 6: Record and verify the settled change.** Run `graphify update .` after the code changes. Update `docs/progress.md` with #355, the browser evidence, and the verified landing floor (expected 21 files / 157 tests on the current base). Run `pnpm check --filter @sevendays/landing` once on the settled diff; expect lint, format, typecheck, and tests all exit 0. Run the em-dash gate (`pnpm em-dash check`) and `git diff --check`. Inspect the final diff to confirm no other About links or e2e data seams changed. Re-run any affected check if a verification fix changes tracked files.

- [✅] **Step 7: Commit the verified slice.** If the worktree is still detached, create `feat/355-about-anchor-deep-links` before committing. Stage the paths listed above, this plan, and only the graph changes attributable to the update. Re-run the tracked-files em-dash gate after staging. Commit as `feat(landing): deep-link home CTAs to About sections`.
