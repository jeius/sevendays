# Home Reel Motion and Landing Loading Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking; tick a completed step as `- [✅]` (never plain `[x]`).

**Goal:** Give each rotating Home Reel photo one gentle, alternating 3% zoom and keep the first screen steady while any of the eight data-backed landing pages loads.

**Architecture:** Keep playback state local to the landing reel, with a pure, testable hold model independent of the existing advance timer. Render pending and loaded content through the same responsive layouts; keep booking-specific layouts in the booking cluster. Extend the existing loopback Playwright probe with a separately runnable loading check.

**Tech Stack:** React, TypeScript, TanStack Start/Router and Query, Tailwind v4, `@sevendays/ui`, node Vitest, Playwright Chromium. No new dependencies.

**Spec:** [Home reel motion and landing loading polish](../specs/2026-12-16-home-reel-and-landing-loading-spec.md), all sections; [#400](https://github.com/jeius/sevendays/issues/400). Baseline: `4d03315`, [#383 framing plan](2026-12-14-383-adjust-per-photo-framing.md) and ADR-0029. One delivery, not separate tickets.

## Global Constraints

- “The motion is display-only.” Ship approved visual B only. No change to saved crop, zoom, focus, `projectCover`, CMS preview, API, DB, media or content. Keep the existing client/server data path through `@sevendays/api-client`.
- Preserve the `5000` ms interval, current dissolve keyframes, progress, labels, counter, controls, reduced motion and fallback behavior. No lateral pan, reversal within a hold or extra zoom on the dissolve.
- “Which case applies never changes the heading's position or size.” Render already-resolved headings; otherwise reserve the same typography. No loaded-page redesign, pretend controls, disposable inputs, artificial delay, permanent spacer, hidden or fixed footer. Leave Share Your Story unchanged.
- Load `prototype` + `ui-ux-pro-max` and `design-system`/`ui-styling` for UI execution. Use the approved compositions, not another motion comparison. If a genuinely new composition becomes necessary, show rendered variants to the owner before proceeding.
- “No clamp or mask may conceal a shift here.” No component/DOM harness, deployed URL, credentials, live CMS, real bucket or production writes. Keep browser proof out of `pnpm check` (ADR-0022). No deploy, seed, release or configuration change.
- **Owner decisions for #400:** A late selection moves at normal speed until the next scheduled cut, even if that truncates the hold. While paused, selecting another photo displays its own starting scale, still paused. Selecting the active photo does nothing. Reuse the local probe, not the deployed suite. Target zero movement; allow **≤1 CSS px** rounding per shared first-screen measurement, never a footer intrusion.

## Review Focus

1. Three photos wrap to the first in the opposite direction; a late selection neither accelerates nor resets the clock (Task 1).
2. Pausing mid-zoom, reselecting and switching while paused must not move the frozen photo or silently restart playback (Task 1).
3. An off-center saved focus stays put, including after resize; the existing dissolve must not hide a second scale or a crop change (Task 1).
4. A warm cache can bypass pending entirely. Require an observed pending state and track the footer through the transition, not just in two screenshots (Tasks 2–3).
5. A prefilled Book URL and a missing appointment must never show unverified selections, confirmation or personal data while pending (Task 4).

---

## File Map

Paths below are relative to `apps/landing/src/` unless rooted at `scripts/`, `packages/` or `docs/`. Ranges refer to the baseline.

| Responsibility | Paths |
| --- | --- |
| Hold model, integration, node tests | `lib/home-reel-motion.ts` (new), `lib/home-reel-motion.test.ts` (new), `components/home-reel-playback.tsx` |
| Pending semantics, first-screen reservation and neutral treatment | `components/skeletons.tsx`, `styles.css`, `routes/__root.tsx` (layout boundary) |
| Six public layout pairs | `routes/index.tsx`, `components/home-composition.tsx`, `routes/services.tsx`, `routes/packages/index.tsx`, `components/catalog-plates.tsx`, `routes/packages/$slug.tsx`, `components/package-detail.tsx`, `routes/branches.tsx`, `routes/about.tsx`, `components/mosaic-photo-grid.tsx` |
| Main-only booking pairs | `routes/book.tsx`, `routes/booking.$id.tsx`, `components/booking/summary-rail.tsx`, `components/booking/confirmation-card.tsx` |
| Local evidence and handoff | `scripts/probe-home-reel.mjs`, `scripts/probe-landing-loading.mjs` (new, imported checks only), this plan, `docs/progress.md` |

Use an isolated task worktree per `AGENTS.md`. From its root, install with `pnpm install --frozen-lockfile` if needed, then `pnpm build:packages && pnpm --filter @sevendays/api build` and `pnpm exec playwright install chromium`. Require exit 0. Reserve free ports `4310` and `14310`; do not override or remove `apps/landing/.dev.vars` if the probe refuses to run. Use a clean worktree instead. Treat setup, routing and fixture errors as blockers, never as a red test.

## Task 1: Alternate the scale on real advances, not photo indices

**Files:** Create `lib/home-reel-motion.ts` and `lib/home-reel-motion.test.ts`; modify `components/home-reel-playback.tsx:17–60,77–83,125–192,205–237` and `scripts/probe-home-reel.mjs:297–327,333–542,700–909`. Keep `lib/home-reel.ts:12–31`, `packages/types/src/home-reel-framing.ts:31–53` and `styles.css:242–304` unchanged.

**Interfaces:** The new pure module exports `Hold = { direction: 'in' | 'out'; elapsedMs: number; running: boolean }`, `advance(h: Hold, from: number, to: number): Hold`, `pause(h: Hold, elapsedMs: number): Hold`, `resume(h: Hold): Hold`, `scaleFor(direction: Hold['direction'], elapsedMs: number): number`, `canZoom(rotating: boolean, count: number, failed: boolean, reduced: boolean): boolean` and `anchorLocal(box: { width: number; height: number }, focus: { x: number; y: number }): { x: number; y: number }`. Consume the existing resolved reel and `projectCover(source, box, framing, alignment)` output; no extra read or change to `HomeReelPlayback` props.

- [✅] **Write node pins** alongside the existing `lib/home-reel.test.ts` resolver tests. Start with `h = { direction: 'in', elapsedMs: 0, running: true }` typed as `Hold`. Put each group in a named Vitest case.

  ```ts
  // Odd wrap and manual skip count advances; the same segment does not.
  const b = advance(h, 0, 1), c = advance(b, 1, 2), a = advance(c, 2, 0)
  expect([h, b, c, a].map(v => v.direction)).toEqual(['in', 'out', 'in', 'out'])
  expect(advance(h, 0, 2).direction).toBe('out')
  expect(advance(b, 1, 1)).toBe(b)
  // Endpoint continuity, clamping and no mid-hold reversal
  for (const d of ['in', 'out'] as const) {
    const s = [-1, 0, 1250, 2500, 3750, 5000, 6000].map(t => scaleFor(d, t))
    expect([s[0], s[1], s[5], s[6]]).toEqual(d === 'in' ? [1, 1, 1.03, 1.03] : [1.03, 1.03, 1, 1])
    expect(s.slice(1, 5).every((v, i) => d === 'in' ? v < s[i+2] : v > s[i+2])).toBe(true)
  }
  // Paused retarget starts still; ordinary resume retains elapsed time.
  const frozen = pause(h, 2100)
  expect(resume(frozen)).toEqual({ ...h, elapsedMs: 2100 })
  expect(advance(frozen, 0, 2)).toEqual({ direction: 'out', elapsedMs: 0, running: false })
  expect(advance(frozen, 0, 0)).toBe(frozen)
  // Gate and never mutate the saved focus or zoom
  expect(canZoom(true, 3, false, false)).toBe(true)
  expect([canZoom(false, 3, false, false), canZoom(true, 1, false, false),
    canZoom(true, 3, true, false), canZoom(true, 3, false, true)]).toEqual([false, false, false, false])
  const crop = Object.freeze({ x: 0.25, y: 0.75, zoom: 2 })
  expect(anchorLocal({ width: 800, height: 400 }, crop)).toEqual({ x: 200, y: 300 })
  expect(crop).toEqual({ x: 0.25, y: 0.75, zoom: 2 })
  ```

- [✅] **Run red:** `pnpm --filter @sevendays/landing exec vitest run src/lib/home-reel-motion.test.ts src/lib/home-reel.test.ts`. Expect just the missing motion module or failing new assertions, not a missing built workspace package.
- [✅] **Pin the moving image in Chromium.** Extend the existing three-photo, framed and legacy cases. Install `page.clock` before navigation in a dedicated motion context; do not change the existing real-time cases. Sample the image transform separately from the dissolving ancestor at multiple points within each hold and on both sides of a completed cut. Check `1 → 1.03 → 1` with no reversal, then the opposite direction on the fourth hold of three photos. Compare scale within `0.001` at endpoints. Use `expectedPlacement` and marker pixels to verify the focus stays within 1 CSS px of its independently projected point at two scales and after resize. Keep the original at-rest crop assertions with motion disabled, including the unframed `object-position` check. Do not wait for motion to finish before sampling it.
- [✅] **Cover interactions.** Use `Show studio frame N` and existing pause/resume labels. Select a different segment at `4500 ms`: immediate retarget, no full zoom in the remaining `500 ms`, automatic advance at the original `5000 ms`. Pause at `2100 ms`, wait beyond a tick, compare frozen scale and counter, resume from that scale with a fresh five-second timer. Repeat with same/different selections while paused. Check a live reduced-motion switch, manual navigation under reduction, the single photo, built-in lead, failed image and failed read. Preserve progress, labels, timing and fallback checks.
- [✅] **Run browser red:** `node scripts/probe-home-reel.mjs --checkout . --port 4310`. Require the current rotating image to fail the new changing-scale check, not the fixture or the original crop checks.
- [✅] **Implement the pure exports.** Use one monotonic ease over clamped `0…5000 ms` between `1` and `1.03`, reversed for out. Change direction and clear elapsed only on a different active frame. Retain the running flag on advance. A frozen hold keeps elapsed time; resume completes only the remaining movement and may rest at the endpoint.
- [✅] **Integrate in playback.** Keep the interval independent of the index. Route timer and segment changes through the same advance boundary. Use monotonic elapsed time for the image transform; stop frame callbacks on freeze, unmount, failure or reduction. Keep the original progress clock. When reduced, remove the hold transform entirely and disable auto-advance; toggling the preference is not an advance. Preserve manual navigation and the pause setting. Static, single, built-in and failed paths never animate the hold.
- [✅] **Apply the scale only to the image** after its existing placement. Use the normalized saved focus × projected image dimensions for the transform origin, not the hero center. On the legacy `object-cover` path use its own box × `(0.5, 0.2)` for rotating photos. Preserve right/center placement for the static lead. Keep the dissolve on the existing wrapper; don't remove its original keyframes or add a second zoom to them.
- [✅] **Run green:** repeat both red commands. Require exit 0, both node files exercised, and the existing camera, resize, hydration, fallback and control cases still passing at `390×844` and `1280×720` where applicable.
- [✅] **Checkpoint:** `feat(landing): alternate focus-anchored reel zoom on actual advances`.

## Task 2: Prove the pending contract on Home and Services

**Files:** Modify `scripts/probe-home-reel.mjs:39–46,121–165,545–600,920–936`; create `scripts/probe-landing-loading.mjs` for the checks. Modify `routes/__root.tsx:104–108`, `components/skeletons.tsx:1–57,111–122`, `styles.css:151–183`, `routes/index.tsx:20–71`, `components/home-composition.tsx:36–63,160–211`, `routes/services.tsx:13–90`.

**Interfaces:** `node scripts/probe-home-reel.mjs --checkout . --port 4310 --loading [comma-separated-case-ids]` selects loading only; no list means all registered cases. Keep server startup, write guard, browser and teardown in the existing script. The new module exports `runLoadingChecks({ browser, base, cases, fixtures }): Promise<void>`; `cases` is the selected ID list and `fixtures` exposes `select(id, outcome)`, `hold(path)`, `waitForRead(path)` and `release(path)`. Fail on unknown IDs, zero checks, absent held reads, missing pending/loaded landmarks, timeouts or attempted writes. No second CLI, server or Playwright config.

- [✅] **Add the fixture gate.** In loading mode only, serve deterministic catalog, gallery, testimonials and settings using the corresponding shapes in `packages/api-client/test/mock-api.ts:17–138,162–176,208–214,219–246` and the probe's loopback images. Select the fixture before the visit; release held GETs explicitly, including on failure. Populate enough rows to make the long result scroll. Keep the original reel run unchanged.
- [✅] **Measure real client navigation.** Start each case in a fresh context on `/share-your-story`, wait for chrome, fonts and hydration, then arm the target read. In the probe only, use `window.__TSR_ROUTER__` (router-core `1.172.0`); fail explicitly if absent. From `router.options.context.queryClient` remove only the exact target query when warm (`lib/queries.ts:15–105`). In particular evict `['branches']` after the root primes it, not the resolved settings. Start `router.navigate({ to, params, search })` without blocking the test on its completion. Never `page.goto` the target (SSR), hover a preload link, or make application code sleep.
- [✅] **Check both timing paths.** Await the held read and visible pending region past the router threshold, sample it, release and await navigation and the real result. Use bounded waits and release in `finally`. Navigate again between two data-backed pages. With a fast fixture, verify no forced loading flash or artificial minimum. Do not change the router's default `1000/500 ms` pending thresholds or the app's `60_000 ms` cache policy to pass the test.
- [✅] **Pin both pages before changing UI.** Register `home` (`/`, hold the packages list) and `services` (`/services`, hold the services list). For each, run `375×812`, `390×844`, `1440×900` × light/dark × `no-preference`/`reduce`. Confirm actual theme and media preference. Use paired landmarks in the same viewport with fonts ready; collect raw `getBoundingClientRect()` values, not masked snapshots or test-imposed heights.
  - Home: compare the viewfinder, bottom-left heading, copy and action row. Require the real `82vh` minimum, the same heading type and baseline, and no live reel controls while waiting. Also check a minimal catalog, empty lists, a failed catalog read and a failed reel read. In the last case require the existing built-in lead, not a failed page.
  - Services: compare intro, first card slot and grid start. Verify the real call-or-visit strip and working `Find a branch` link during loading. Add a long result, a short result, an empty result and a failed read.
  - For each pair, require `Math.abs(pending[key] - loaded[key]) <= 1` for `x`, `y`, `width` and stable `height`. Compare container edges, not text ink or arbitrary content below the fold. Sample `footer.getBoundingClientRect().top >= innerHeight` every animation frame from pending through settlement on long results. During pending require the same bound for long-capable routes even if the eventual result is short. After a short, empty, error or not-found result, require normal flow and no pending-only reservation.
  - Assert a named busy region, decorative shapes hidden from assistive technology, no fake controls or editable fields and no active sweep under reduced motion. Require the busy state to disappear on settlement. Save before/after evidence and raw deltas even on assertion failure.
- [✅] **Run red:** `node scripts/probe-home-reel.mjs --checkout . --port 4310 --loading home,services`. Expect observed slow navigation but missing busy semantics, the short Home silhouette or the missing Services intro/strip. Validate the stub and routing independently of any new selector.
- [✅] **Create the shared pending treatment.** In `components/skeletons.tsx` export `PendingRegion({ label, reserve, children }: { label: string; reserve: boolean; children: React.ReactNode }): React.JSX.Element` and `Placeholder({ className }: { className: string }): React.JSX.Element`. Use a named region with `aria-busy="true"` and `aria-label="Loading …"` naming the page. Hide only decorative shapes with `aria-hidden="true"`, never real links or headings. Reuse `packages/ui/src/components/skeleton.tsx:3–10` without its pulse; replace the brand sweep locally with a quiet neutral sweep in both themes. Suppress both animations under reduced motion.
- [✅] **Reserve space during pending only.** Set `reserve=true` on Home, Services, Packages index, Package detail, Branches, About and Book. Set `reserve=false` on Booking details. Use the root's existing flex column and the actual remaining viewport below the responsive header; do not assume the header is always 56px. Keep the footer in flow. On replacement, including errors, the reservation goes away with the region. Preserve root queries, cache policy and router timing.
- [✅] **Share Home geometry.** Extract `HomeFrame({ background, heading, copy, actions, featured, gallery, services, testimonials })` in `home-composition.tsx` (named slots are `React.ReactNode`, result `React.JSX.Element`). Keep the real viewfinder, `-mt-14`, `min-h-[82vh]`, `max-w-6xl`, bottom padding and bottom-left copy layout in one place. Use the same heading, paragraph and two-action row structure and following section containers in both states. Only loaded content mounts playback. Preserve conditional sections when data is absent.
- [✅] **Share Services geometry.** In `routes/services.tsx` extract `ServicesFrame({ intro, grid }: Record<'intro' | 'grid', React.ReactNode>): React.JSX.Element`. Keep `max-w-5xl`, `pt-12`, the `sm:grid-cols-2` grid, `min-h-72` card footprint and real closing strip. Keep the actual empty branch separate from placeholders.
- [✅] **Wire both routes.** Give `pendingComponent` a local zero-argument component returning the same frame in `PendingRegion` with `reserve`. Move old standalone page silhouettes out of `skeletons.tsx` as each route migrates; it must not import routes. Read already-resolved `siteSettingsQueries.all()` data non-suspending as in `routes/__root.tsx:87`. Use `homeTitle`/`servicesTitle` and available copy, including absence of optional descriptions. If unresolved, put a line box at the exact heading size and line height. Never pass invented data to a loaded component.
- [✅] **Run green:** repeat the `home,services` command. Require exit 0, 24 base cases plus the outcome and navigation checks. Verify the long Services result at all three widths afresh; the earlier zero-pixel mockup is not evidence for this implementation.
- [✅] **Checkpoint:** `feat(landing): share Home and Services layouts across slow loads`. Keep the opt-in measurement code with the first two proven routes.

## Task 3: Match the remaining four public pages to their loaded layouts

**Files:** Modify `routes/packages/index.tsx:12–86`, `components/catalog-plates.tsx:31–108`, `routes/packages/$slug.tsx:9–43`, `components/package-detail.tsx:21–105`, `routes/branches.tsx:13–84`, `routes/about.tsx:22–195`, `components/mosaic-photo-grid.tsx:18–60`, `components/skeletons.tsx:60–108,125–163` and `scripts/probe-landing-loading.mjs`.

**Interfaces:** Consume Task 2's `PendingRegion`, `Placeholder`, fixture controls and measurements. Each frame, grid or wall below takes one object with the named `React.ReactNode` properties and returns `React.JSX.Element`. Keep route loaders, metadata, data hooks and loaded empty/error branches intact.

- [✅] **Extend the red matrix.** Register `packages`, `package-detail`, `branches`, `about`. Hold the package list, one known package slug, branches, and gallery/testimonials respectively. Assert the pairs below, visible chrome and working links. Test missing settings with a matching heading line box; do not expect a fake title.
  - Packages and Branches: for each, test one row without a cover, an empty list and a failed list read. Check the genuine empty or error result, not a permanently busy grid.
  - Package detail: test a short unpriced package without cover or inclusions, unknown and inactive slugs, and a failed read. Distinguish not-found from a server error.
  - About: check one photo and one testimonial, both lists empty, and each read failing independently. The real outcome must replace the busy state without leaving a footer spacer.
- [✅] **Run red:** `node scripts/probe-home-reel.mjs --checkout . --port 4310 --loading packages,package-detail,branches,about`. Expect the old bars, missing structures or missing named regions. Require proof of an actual held read on each route.

| Pair to implement and measure | Shared structure and loaded exception |
| --- | --- |
| `PackagesFrame({ intro, plates })` in `routes/packages/index.tsx` | Compare `packagesTitle`, description and plate-grid start. Extract `PlateGrid({ children })` in `components/catalog-plates.tsx` with existing two-column breakpoint, `4/3` images, `p-5` body and description floor. On empty, show the actual whole-page line and CTA, not a skeleton. |
| `PackageDetailFrame({ plate, panel, sheet })` in `components/package-detail.tsx` | Share the real back link, five-column desktop split, `min-h-64 md:min-h-[26rem]` plate, padded panel and three-column spec sheet. `pkg.name` is unresolved: reserve its exact heading line box. Check the split and sheet start where visible. Unknown/inactive slugs must settle to global not-found with working navigation. |
| `BranchesFrame({ intro, cards })` in `routes/branches.tsx` | Compare `branchesTitle`, optional intro and first card origin, `16/9` cover and `p-6` body. No invented map action. Restore the normal empty line on an empty response. |
| `AboutFrame({ intro, story, portfolio, testimonials })` in `routes/about.tsx` | Use resolved `aboutTitle` and story. Keep portfolio heading, tab-row space, wall, testimonials and submission CTA card. Extract `MosaicWall({ children })` from `components/mosaic-photo-grid.tsx` with its two/four-column and `9rem`/`11rem` row rules. Compare visible section starts. Keep real in-page empty messages after loading. |

- [✅] **Share the Packages frame and plate grid** between the index route's loaded and pending components using the first row.
- [✅] **Share the detail frame** between the slug route's pending component and `PackageDetail`, without creating a fake `ServicePackageRead`.
- [✅] **Share the Branches frame** between its pending and populated branches, including the cover footprint when a map action is unavailable.
- [✅] **Share the About frame and wall** without mounting data-backed tabs or controls. Only actions that work without the held read may be interactive.
- [✅] **Remove the four replaced silhouette exports** from `components/skeletons.tsx` after all consumers migrate.
- [✅] **Run green:** repeat the four-route command. Require exit 0 with 48 base cases plus outcomes. Verify `/share-your-story` itself never gains a pending region or loses its existing form.
- [✅] **Checkpoint:** `feat(landing): align catalog, branches and about pending layouts`. No booking import or runtime edition switch.

## Task 4: Reserve the booking wizard and show nothing unverified

**Files:** Modify `routes/book.tsx:38–49,105–146,373`, `routes/booking.$id.tsx:13–42`, `components/booking/summary-rail.tsx:4`, `components/booking/confirmation-card.tsx:21–55` and `scripts/probe-landing-loading.mjs`. Reuse `components/booking/step-progress.tsx:8` and `lib/api-404.ts:12–17` unchanged.

**Interfaces:** Consume Task 2's pending region and loading checks. Keep `BookPending(): React.JSX.Element` and `BookingDetailsPending(): React.JSX.Element` local to their respective routes. Export `SummaryRailFrame({ children }: { children: React.ReactNode }): React.JSX.Element` from the booking rail; `SummaryRail` retains its real `BookingWizard` input. No booking references in public skeletons.

- [✅] **Pin the two client navigations.** Add `book` with and without valid branch/service prefill, plus `booking-details` with a verified and a missing UUID. Hold `['service-packages']` for Book and `GET /api/v1/appointments/:id` for details. Use Task 2's client navigation with `to: '/booking/$id', params: { id }` rather than submitting the wizard. Use synthetic data shaped like `packages/api-client/test/mock-api.ts:140–158,520–547`; a missing ID returns 404 `{ error: 'Appointment not found.' }`.
  - Book: compare heading, step 1, question panel, branch area and rail. Assert zero choices, selections, inputs or wizard actions **while pending**, including on the prefilled URL. After release, real choices and the existing prefill behavior return. Repeat with one branch, no branches and a failed packages read; each must leave pending without fabricated choices or a stale rail.
  - Details: compare the neutral card's top and width with the verified card. Assert no success icon, status, name, date/time, price or email before release. After a 200, assert the synthetic details; after a 404, assert global not-found in working chrome and no confirmation. A 500 must not masquerade as a 404.
- [✅] **Run red:** `node scripts/probe-home-reel.mjs --checkout . --port 4310 --loading book,booking-details`. Expect held requests but no booking pending regions on either route; an invalid UUID, accidental SSR or failed fixture is not this failure.
- [✅] **Share the Book frame.** Extract `BookFrame({ progress, question, rail }: Record<'progress' | 'question' | 'rail', React.ReactNode>): React.JSX.Element` in `book.tsx`. Use the existing `max-w-5xl px-6 py-12`, progress spacing, `md:grid-cols-[1fr_16rem]`, bordered `p-6` panel and `mt-5 grid gap-3 sm:grid-cols-2` choice area. Use actual noninteractive step-one progress and a neutral branch area and rail. Only the loaded branch instantiates `useBookingWizard`, applies search parameters or renders `ChoiceCard` buttons.
- [✅] **Share the details frame.** In `booking.$id.tsx` reuse the page container in both states. Extract `ConfirmationFrame({ children }: { children: React.ReactNode }): React.JSX.Element` from `confirmation-card.tsx` for the single `mx-auto mt-8 max-w-lg rounded-xl border p-6` shell. Render only neutral shapes in it until verification. Only verified data may render `ConfirmationCard`; retain the existing `appointmentQueries.byId(id)` loader and `toNotFoundError` handling. Wire both `pendingComponent` options. Keep all booking-only imports under the main-only paths in `scripts/seed-v1/paths.txt:7–13`.
- [✅] **Run green:** repeat the filtered command. Require exit 0, both routes observed in all 12 environments each, prefill and negative outcomes verified, zero write attempts. Inspect the diff for booking leakage into shared components.
- [✅] **Checkpoint:** `feat(landing): keep booking loads neutral until verified`. Main only; no v1 route, fallback or runtime edition flag.

## Settled Verification and Handoff

- [✅] **Reconcile the four checkpoints.** Review `git diff --check` and `git status --short`. No generated route drift, changes to shared schemas, dashboard, stored framing, deployment config, deployed Playwright suites or Share Your Story. Mark completed steps `- [✅]`. Record local results and any remaining blockers briefly in `docs/progress.md`; link proof against the 13 criteria on #400 at handoff, not in the spec.
- [✅] **Verify motion** with `node scripts/probe-home-reel.mjs --checkout . --port 4310`. Require exit 0, nonzero original and new cases, no fixture writes and no skipped motion assertions.
- [✅] **Verify loading** with `node scripts/probe-home-reel.mjs --checkout . --port 4310 --loading`. Require exit 0, all eight routes × three widths × two themes × two motion preferences (96 base cases). Repeat each route's applicable short, empty, failure and not-found cases across the same 12 environments. Require no missing observations or writes. Keep a local report of route, fixture, viewport, theme, motion, pending and settled rectangles, worst delta and minimum footer top. Include unmasked before/after captures for review. This is local fixture evidence, not a production layout-shift guarantee.
- [✅] **Run the settled root gate once:** `pnpm build:packages && pnpm --filter @sevendays/api build && pnpm check`. Require exit 0. Revalidate affected evidence after repairs. Keep root and browser verdicts separate; do not invoke deployed smoke or visual jobs. Run `graphify update .` after code changes.
- [✅] **Commit reviewed checkpoints only when green.** Use the subjects above; keep each feature with its tests. For ADR-0015 record the expected **SPLIT** in the PR: public loading and playback are candidates for v1, preserving its booking-free Home and Services links. Exclude booking routes/components, scripts, plan and main-only handoff text. At merge, run `node scripts/v1-triage.mjs <main-squash-sha>`, review transformed hunks, and record the decision in `docs/agents/v1-picks.md`. This plan does not authorize a pick, push, deployment or production change.
