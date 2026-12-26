# Reduce the Landing Entry Bundle Weight Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking; tick a completed step as `- [✅]` (never plain `[x]`).

**Goal:** A visitor opening `/` downloads less first-party JavaScript **and** less CSS before interacting, without losing homepage content or needing a second tap to open a photo.

**Architecture:** Measure a cold visit against the built landing Worker with fixed local data. Keep the three photo triggers and their selected indices, but load the shared viewer and its styles on intent or activation rather than page render. A separate Vite build check limits the static entry and homepage assets; the browser, not that approximation, decides whether the change saved bytes.

**Tech Stack:** `@sevendays/landing`, TanStack Start, React, Vite 8, Cloudflare Vite plugin and local Wrangler, `yet-another-react-lightbox` (YARL), Vitest (Node), existing Playwright Chromium and Node tooling. No new dependencies.

**Spec:** [#415](https://github.com/jeius/sevendays/issues/415) and the owner-approved design below (2026-12-23, decisions Q1–Q11). Read the [viewer spec](../specs/2026-11-19-landing-image-viewer-spec.md#L40), [observability requirements](../specs/2026-10-05-m6-production-hardening-observability-spec.md#L105), [#408 baseline plan](2026-12-19-408-landing-baseline.md) and [#410 image plan](2026-12-22-410-landing-image.md). File anchors refer to `59731d2b95f4e00b984bd5b87073938cb1f2fd40`, not a measured baseline.

## Global Constraints

- **Acceptance:** “Entry JS and CSS bytes reduced” and “the before and after recorded here” mean both totals separately, on [#415](https://github.com/jeius/sevendays/issues/415). Compare matched production builds, same-origin decoded response bytes through network idle, including preloads. A smaller named file, different compression, fewer third-party requests or shifting startup work to another chunk does not establish savings.
- **Approach:** Prefer removing measured unnecessary imports and deferring optional viewer work over a route rewrite. Investigate production devtools, booking, below-fold code and unused CSS; do not assume a source import ships. Preserve SSR content, hydration, hero priority, image candidates, page layout, routing, early Sentry capture, initial and subsequent PostHog pageviews and vitals. No analytics delay, image rendition work, SSR fan-out change, API/DB change or general cleanup.
- **Stop rule:** No invented minimum percentage. Require a reproducible drop in each total attributable to identified work no longer downloaded. If the viewer is immaterial, either result is noise, a required behavior breaks, or the next step requires broader work, stop with measured contributors and alternatives for the owner. Do not buy a green result by changing fixtures or weakening the check.
- **Recovery (Q11 amends Q5):** Retry and Cancel come first. A transient stylesheet failure must recover without navigation. Retry JavaScript in place; only if an explicit Retry fails to load the JavaScript may the viewer also offer **Reload page**. Only the visitor can initiate that reload. No automatic refresh, dependency upgrade or relaxation of recovery tests.
- **Budget:** Protect at least 75% of each saving. For the same metric and build profile, `ceiling = after + floor((before - after) / 4)` in whole bytes, only when `before > after`. Set fixed JS and CSS limits separately from the **build** measurements; never substitute browser totals, auto-ratchet on rebuild or silently raise a ceiling.
- **Evidence:** [#408's deployed results](https://github.com/jeius/sevendays/issues/408#issuecomment-7872186947) count all origins. Leave `scripts/probe-landing-payload.mjs` unchanged. Keep local browser work out of `pnpm check` and CI per ADR-0022. No edits to the #192-reserved `.github/workflows/ci.yml`, no deploy, live writes, credentials, publication or v1 branch operations.
- **Execution only:** Use an isolated task worktree per `AGENTS.md`. For viewer UI, load `prototype` + `ui-ux-pro-max` + `yet-another-react-lightbox` and name these skills in the implementation ticket update. Show the owner rendered pending/error variants before settling any new composition. Keep app compositions local and use existing shared primitives and semantic tokens.
- **Checkpoints:** Use focused checks during each task. Treat each checkpoint as a review boundary with a proposed commit subject; do not commit red work. Reconcile all changes before the single settled root gate.

## Review Focus

1. A fallback page, stale build, missing response body or uncounted preload makes a false saving. Require real fixture SSR, loaded hero, complete response records and repeatable totals (Task 1).
2. Shared files, the root `styles.css?url` link or a changed route split escape the build check. Reconcile actual URLs; fail ambiguous selection rather than reporting zero (Task 2).
3. A cold tap, keyboard activation or hover race opens the wrong photo or leaves focus behind. Exercise all three surfaces and original indices (Task 3).
4. A failed download leaves the viewer unstyled, silently refreshes the page or reopens after dismissal. Interrupt real JS and CSS requests separately; prove in-place recovery and the user-only last resort (Task 3).
5. JS savings mask CSS growth, or a fresh build learns a higher limit. Pin equality, rounding, one-byte overages and immutable limits (Task 4).

---

## File Map

| Responsibility | Paths |
| --- | --- |
| Local-only production measurement and proof | New `scripts/probe-landing-entry.mjs`, `scripts/landing-entry.test.mjs`; reuse `scripts/probe-landing-loading.mjs` and the fixture conventions of `scripts/probe-home-reel.mjs`. Keep all reports under ignored `.scratch/415/`. |
| Build inventory and enforcement | `apps/landing/vite.config.ts:8-17`; new `apps/landing/entry-budget.ts`, `apps/landing/src/lib/entry-budget.test.ts`. No runtime import from the app. |
| Shared viewer boundary | `apps/landing/src/components/photo-viewer.tsx:3-92`, new `apps/landing/src/components/PhotoViewerContent.tsx`, `apps/landing/src/styles.css:9-11,186-207`, new `apps/landing/src/photo-viewer.css`. |
| Triggers and regression proof | `apps/landing/src/components/home-composition.tsx:411-443`, `mosaic-photo-grid.tsx:38-67`, `package-detail.tsx:90-152` in the same directory; new `apps/landing/src/lib/viewer-load.ts` and `viewer-load.test.ts`; existing `apps/landing/src/lib/viewer.test.ts`, `scripts/probe-home-reel.mjs:1131-1470,1817-1897`. |
| Handoff | `docs/progress.md`, this plan and #415. `docs/agents/v1-picks.md` at merge only. |

## Task 1: Establish a trustworthy cold homepage baseline

**Files:** New `scripts/probe-landing-entry.mjs` and `scripts/landing-entry.test.mjs`. References: `scripts/probe-landing-loading.mjs:191-261`, `scripts/probe-home-reel.mjs:55-121,185-241,263-332,1954-2016`, `scripts/probe-landing-payload.mjs:103-107,237-247,402-483,544-548`, `apps/landing/src/lib/api.server.ts:7-40`.

**Interfaces:**
- `node scripts/probe-landing-entry.mjs --checkout "$PWD" --port 4415 --out .scratch/415/before.json` starts and stops the built app and fixture, writes the report and exits nonzero on incomplete evidence. Importing the script for a Node test must not start servers.
- `entryTotals(origin, responses)` returns `{jsBytes, cssBytes}`. Each response has `{requestId, url, resourceType, mimeType, status, decodedBytes}`; the last field is a nonnegative integer or `null` when unreadable. Keep per-request metadata with each run, not body contents or just sums.

- [✅] **Prepare the baseline.** Record `git rev-parse HEAD` and `git status --short`. In a fresh task worktree run `pnpm install --frozen-lockfile` and, if missing, `pnpm exec playwright install chromium`. Require exit 0. Keep application sources unchanged until the baseline is saved.
- [✅] **Pin accounting and refusal cases.** With `node:test` and `node:assert/strict`, write `counts a preload once per transfer` and `rejects incomplete cold loads`. Use same-origin 100 B script, 40 B JS preload classified as `other`, 20 B CSS, repeat observation of the same preload request, external 900 B script and 700 B image:

  ```js
  assert.deepEqual(entryTotals(origin, rows), { jsBytes: 140, cssBytes: 20 })
  assert.deepEqual(entryTotals(origin, [...rows, secondTransferOfScript]), { jsBytes: 240, cssBytes: 20 })
  assert.throws(() => entryTotals(origin, [...rows, unreadableCss]))
  assert.throws(() => entryTotals(origin, [...rows, failedScript]))
  ```

  Also reject a non-loopback target, a missing fixture marker, a timeout and a zero asset class. Classify preloads by response MIME and request evidence, not by hashed filenames or by adding HTML link sizes a second time.
- [✅] **Run red:** `node --test scripts/landing-entry.test.mjs`. Expect the new export/behavior to be missing, not an unavailable browser or dependency.
- [✅] **Build the isolated fixture.** Use `loadingResponses('home', 'long', emptySettings, frame)` with the existing settings/frame shapes. Serve only the six expected home reads and deterministic image responses on `127.0.0.1:14415` (probe port + 10000); reject unexpected traffic and count attempted writes. The existing reel probe uses `vite dev`; this new probe must serve the **built** Worker with the landing workspace's local Wrangler. Verify `dist/server/wrangler.json` and its entry and client assets after the fresh build. Never run the stale `start` script or overwrite `.dev.vars`.
- [✅] **Prove isolation before counting.** `apps/landing/wrangler.jsonc:6-7` declares an `API` binding that can override `API_URL`. Stage a disposable copy of the built output outside the project's Wrangler redirect, preserving relative paths, removing the service binding and setting `API_URL` to the loopback stub in the copied config only. From that staging directory invoke the workspace Wrangler binary with `dev --local --config dist/server/wrangler.json --ip 127.0.0.1 --port 4415`. Verify the resolved entry and assets, no real secrets or remote bindings, fixture hits, known nonempty gallery and reel data in SSR, successful hydration and decoded hero. Reject dev/HMR resources, non-loopback traffic, writes or missing markers. Clean up owned processes and temporary files on every exit.
- [✅] **Measure.** Run three independent fresh Chromium contexts, 1440×900 DPR 1, service workers blocked, no click, hover, focus or scroll. Observe from before navigation to `/` through network idle (60 s maximum), drain captured body reads, count actual same-origin JS/CSS transfers using decoded body lengths. Keep the request list sorted by bytes, per-run totals, fixture identity, revision/diff identity, build profile, browser version and failures. Require stable asset sets and totals across runs or diagnose before comparing. Never log secrets.
- [✅] **Run green and save the baseline before product edits.** From the task root with local dependencies and Chromium available:

  ```sh
  mkdir -p .scratch/415
  node --test scripts/landing-entry.test.mjs
  pnpm build:packages && pnpm --filter @sevendays/api build
  pnpm --filter @sevendays/landing run build
  node scripts/probe-landing-entry.mjs --checkout "$PWD" --port 4415 --out .scratch/415/before.json
  ```

  Expected: all commands exit 0, all named tests discovered, three complete samples, positive JS and CSS, zero writes. Use a fresh direct production build with the same lockfile, toolchain and unset optional telemetry variables in both arms. Do not reuse an old `dist/`, the ticket's 675 KB file estimate or a live deployment as the denominator.
- [✅] **Checkpoint:** `test(landing): measure cold homepage bytes against built local fixtures`. Hand off the report and exact run conditions; keep the measured assets available for comparison.

## Task 2: Identify contributors and validate a static build signal

**Files:** `apps/landing/vite.config.ts:8-17`, new `apps/landing/entry-budget.ts`, `apps/landing/src/lib/entry-budget.test.ts`. Inspect `apps/landing/src/routes/__root.tsx:2-17,52-56,114-124`, `src/routes/index.tsx:20,128-145`, `src/router.tsx:1-26` and `src/styles.css:1-11` under the landing app.

**Interfaces:** `landingEntryBudget()` returns a Vite plugin, registered once, build-only and client-only. `measureEntry(graph: EntryGraph): EntryReport` consumes `{chunks: EntryChunk[], styles: Record<string, number>}` where `EntryChunk` has `file: string`, `bytes: number`, `isEntry: boolean`, `moduleIds: string[]`, `imports: string[]` (static only), `css: string[]`. The styles map keys are emitted filenames and values are byte lengths. `EntryReport` has `jsBytes: number`, `cssBytes: number`, `jsFiles: string[]`, `cssFiles: string[]`. Report only in this task; enforce in Task 4.

- [✅] **Write the graph tests.** `counts the entry and home union once` uses 100 B entry, 20 B homepage component, 30 B shared dependency imported by both, 11 B linked root CSS and 4 B route CSS. Include an unrelated 500 B dynamic route and its 50 B sheet. `fails on incomplete or ambiguous graphs` covers a missing static target, two candidate home components, missing root CSS and a renamed/unrecognized split.

  ```ts
  expect(measureEntry(graph)).toMatchObject({ jsBytes: 150, cssBytes: 15 })
  expect(measureEntry(renamedFiles)).toMatchObject({ jsBytes: 150, cssBytes: 15 })
  expect(() => measureEntry(missingStyle)).toThrow(/css/i)
  expect(() => measureEntry(ambiguousHome)).toThrow(/home/i)
  ```

- [✅] **Run red:** `pnpm --filter @sevendays/landing exec vitest run src/lib/entry-budget.test.ts`. Expect missing inventory behavior. Keep tests under `src/**/*.test.ts` per `apps/landing/vitest.config.ts:8-9`.
- [✅] **Inventory without changing output.** Observe the final client `generateBundle` output after CSS emission. Identify the app entry and homepage component by entry metadata and normalized `src/routes/index.tsx` module identity, distinguishing the component split from eager route registration. Follow static imports from both roots once; do not recursively count every dynamic route. Count final UTF-8 code and unique emitted styles, including the linked `styles.css?url` via verified Vite CSS/asset metadata. Never parse private server JS or guess hash patterns. Log the report and per-file byte counts; reject missing or ambiguous roots and unresolved assets.
- [✅] **Run green:** repeat the focused Vitest command, then `pnpm --filter @sevendays/landing run build > .scratch/415/build-before.log 2>&1` and the Task 1 probe with `--out .scratch/415/instrumented.json`. Require exit 0, the same cold totals as `before.json` and a nonempty client report. Reconcile each selected file against SSR preloads, linked styles and actual requests. Explain hydration-only requests separately. A missing initial stylesheet or incorrect homepage root blocks calibration; do not fall back to an index-only limit.
- [✅] **Rank the actual costs.** For the largest transferred files, associate emitted module IDs with viewer/plugins, telemetry, devtools, route code and shared dependencies; distinguish whole-file sizes from module estimates. Inspect CSS sources and confirm whether booking or other below-fold work is actually eager. Retain a ranked table with attribution and the action or reason to leave each alone. Apply the stop rule before introducing a new loading experience for negligible benefit.
- [✅] **Checkpoint:** `build(landing): report entry and homepage assets from the client build`. Save the static before totals separately from the browser baseline. The verifier must be able to reproduce both from this checkpoint.

## Task 3: Pay for the shared photo viewer on intent, not page load

**Files:** The viewer, styles, triggers and test files in the File Map; extend `scripts/probe-landing-entry.mjs` with a separate `--viewer` walk. Preserve `apps/landing/src/lib/viewer.ts:21-133` and the slide builders from #410. Keep existing trigger buttons and their click handlers as the owners of selection.

**Interfaces:**
- Keep `PhotoViewer({ slides, index, onClose, variant })` from `photo-viewer.tsx:32-45`: `slides: Slide[]`, `index: number | null`, `onClose: () => void`, `variant?: 'mosaic' | 'cover'` (default `mosaic`). `null` means closed, not slide zero. `PhotoViewerContent` consumes the same props, owns the existing YARL rendering and is the only runtime importer of YARL and its plugins.
- `viewer-load.ts` exposes `warmPhotoViewer(): void` (silent speculation) and `loadPhotoViewer(): Promise<typeof import('../components/PhotoViewerContent')>` (activation or Retry). Resolve only when the content **and** its styles are ready. Reject with a `ViewerLoadError` carrying `asset: 'js' | 'css'` and `cause: unknown`, classified at the loader boundary, not by browser error text. Keep type-only references out of the runtime graph.

- [✅] **Pin the loader lifecycle.** In `viewer-load.test.ts` use controlled asset completions to test `warm then activate shares one flight`, `rejection is retryable` and `successful reopen reuses assets`. Assert observable attempts and results, not React internals:

  ```ts
  warmPhotoViewer()
  const opening = loadPhotoViewer()
  expect(requests).toHaveLength(1)
  firstAttempt.reject(networkError)
  await expect(opening).rejects.toMatchObject({ asset: 'js', cause: networkError })
  await expect(loadPhotoViewer()).resolves.toBe(content)
  await expect(loadPhotoViewer()).resolves.toBe(content)
  expect(requests).toHaveLength(2)
  ```

- [✅] **Add browser pins before changing the viewer.** In `--viewer`, use separate contexts from the cold measurement. First observe a successful home-gallery open to identify the actual JS and CSS requests after intent; correlate with emitted files and module IDs, not a hard-coded hash. Require a nonempty deferred set and no viewer code or viewer-only CSS in the initial transfers. Use fresh contexts for interception. Delay the response on a cold tap, then release it: a single activation opens the chosen slide fully styled. Test a real keyboard focus and a pointer hover followed by a click during warmup: no premature dialog or duplicate fetch.
- [✅] **Pin CSS recovery on production output.** Abort only the first viewer stylesheet transfer. Require Retry and Cancel, no Reload page, and no unstyled portal. Retry must produce a second successful stylesheet transfer, open the same photo fully styled and leave the document unchanged. Repeated CSS failures must still offer Retry and Cancel, never Reload page.
- [✅] **Pin JavaScript recovery on production output.** Abort only the first viewer JS transfer in a fresh context. Require Retry and Cancel, no Reload page. Release the fault and activate Retry once. Where the browser refetches, require a second successful transfer, the same selected slide and zero navigations. On a browser that caches the failure, prove that the loader tried again and rejected, the viewer stayed closed and **Reload page** became available alongside Retry and Cancel. Do not count a cached rejection as successful recovery.
- [✅] **Force the last resort independently.** Keep JS unavailable across the initial request and explicit retry. Assert zero document navigations until the visitor activates Reload page. Exercise Cancel first in one run (restore focus, no reload), then activate Reload page in another (exactly one reload, no automatic loop). A failed warmup alone cannot reveal this action. Hold a successful request past Escape, Cancel or navigation away and verify no late portal or focus theft. Retain the existing individual-slide 404 behavior.
- [✅] **Run red** against the Task 2 build:

  ```sh
  pnpm --filter @sevendays/landing exec vitest run src/lib/viewer-load.test.ts src/lib/viewer.test.ts
  node scripts/probe-landing-entry.mjs --checkout "$PWD" --port 4415 --viewer --out .scratch/415/viewer-red.json
  ```

  Expected: the new loader is absent and the browser shows eager viewer cost or no deferred boundary. An unresolved fixture, stale build or broken selector is not evidence of red.
- [✅] **Split the viewer and styles together.** Move the core, Captions, Counter and Zoom runtime imports behind the shared boundary. Move only YARL core/Captions/Counter styles and viewer-specific overrides out of global CSS. Preserve cascade order, both themes, reduced motion, accurate slide dimensions and `preload: 2`. Keep normal page and thumbnail styles eager. Do not mount lazy content just because the closed shell rendered, or start it from an idle timer.
- [✅] **Make CSS independently retryable.** The locked Vite 8.2.2 predates the [CSS refetch fix](https://vite.dev/blog/announcing-vite8-4#refetching-dynamic-imports). Use the app-local viewer sheet as a build-resolved URL, not an automatic CSS dependency of the dynamic import. Insert its stylesheet link on demand, wait for load, remove a failed link and create a fresh one on Retry. Verify the sheet is neither inlined into the initial JS nor linked or preloaded by SSR. Keep the viewer overrides after the library rules.
- [✅] **Retry the module, not a rejected promise.** Deduplicate pending loads, discard rejected attempts and reissue the same dynamic import on explicit Retry. Keep retry state local to this opening and reset it on dismissal. Do not add a global preload-error handler. [Browser module caching](https://vite.dev/guide/troubleshooting#poor-network-conditions) can prevent a second network request. The pinned Chromium 153 predates Chrome 156's retriable module loading; verify actual behavior rather than branching on browser version. Keep the controlled successful-retry test and the real failure walk. Record a successful JS refetch separately on a capable browser when available; otherwise mark that browser evidence pending, not passed.
- [✅] **Connect the three entry points.** Warm on pointer hover and keyboard focus without opening or changing selection. Preserve Home's original slide index, About's captioned mosaic and the package's single-image cover (Zoom only, no arrows); no cover means no trigger. Keep slide references stable. Capture the actual opener before awaiting work, retain the shell's focus restoration and live-index reset, and do not let an old completion supersede a newer selection or reopen a closed viewer.
- [✅] **Make waiting and failure usable.** On activation expose “Loading photo…” as status with a reachable Cancel action. On failure announce “Couldn’t load the photo viewer.” with Retry and Cancel. Only after a failed explicit JS retry, add the secondary **Reload page** button. Keep Retry and Cancel primary. Preserve context and keyboard dismissal, give the ready viewer focus, and restore the original trigger on dismissal if still connected. Do not surface speculative errors before activation, strand focus, hide the page or show an unstyled portal.
- [✅] **Verify all surfaces.** Extend `runImageCases` in `scripts/probe-home-reel.mjs` around its existing viewer assertions. Keep original-index coverage including second column/last row, cover exclusions, captions, missing-image recovery, Zoom, Esc and focus return. Use the existing gallery, portfolio and `.yarl__portal` selectors. Check desktop and touch widths, light/dark and reduced motion. Run:

  ```sh
  pnpm --filter @sevendays/landing exec vitest run src/lib/viewer-load.test.ts src/lib/viewer.test.ts
  pnpm --filter @sevendays/landing run build > .scratch/415/build-after.log 2>&1
  node scripts/probe-landing-entry.mjs --checkout "$PWD" --port 4415 --viewer --out .scratch/415/viewer.json
  node scripts/probe-landing-entry.mjs --checkout "$PWD" --port 4415 --out .scratch/415/after.json
  node scripts/probe-home-reel.mjs --checkout "$PWD" --port 4415 --images
  ```

  Expected: exit 0 for each, all named cases observed, no unintended network failures or writes. The last command uses the development fixture for interaction coverage, **not** byte evidence.
- [✅] **Compare and decide.** Compare `before.json` with `after.json`, and `build-before.log` with `build-after.log` independently. Record absolute bytes, deltas and percentages for each asset class, plus bytes paid on first open. Confirm the missing cold work accounts for the reduction. Remove only confirmed unnecessary production imports with a focused regression pin and repeat the comparison. Do not broaden into speculative route splitting: if more changes are necessary, apply the stop rule.
- [✅] **Checkpoint:** `perf(landing): defer shared photo viewer and styles until intent`. Keep all three callers, styling, accessibility and failure recovery together.

## Task 4: Enforce the measured savings in the landing build

**Files:** `apps/landing/entry-budget.ts`, `apps/landing/src/lib/entry-budget.test.ts`, `apps/landing/vite.config.ts:8-17`. Consume the Task 2 client report. No package-script, CI, Turbo or deployment changes.

**Interfaces:** `type EntryBytes = { jsBytes: number; cssBytes: number }`. `budgetFor(before: EntryBytes, after: EntryBytes): EntryBytes` validates positive integer reductions and computes the two ceilings. `assertEntryBudget(actual: EntryBytes, limits: EntryBytes): void` throws with class, actual, allowed and excess bytes. `landingEntryBudget()` checks every production client build against limits derived only from a fixed, reviewed calibration pair checked into `entry-budget.ts`.

- [✅] **Pin independent limits.** Write `retains at least three quarters of every saving`, `equality passes`, `one byte over either limit fails`, `no saving cannot be calibrated` and `rebuilding never resets the limit`. These numbers are synthetic test inputs, not project budgets:

  ```ts
  const before = { jsBytes: 109, cssBytes: 27 }
  const after = { jsBytes: 100, cssBytes: 20 }
  const limits = budgetFor(before, after)
  expect(limits).toEqual({ jsBytes: 102, cssBytes: 21 })
  expect(() => assertEntryBudget(limits, limits)).not.toThrow()
  expect(() => assertEntryBudget({ jsBytes: 103, cssBytes: 10 }, limits)).toThrow(/JS.*103.*102/i)
  expect(() => assertEntryBudget({ jsBytes: 90, cssBytes: 22 }, limits)).toThrow(/CSS.*22.*21/i)
  expect(() => budgetFor(before, { ...after, cssBytes: 27 })).toThrow()
  ```

- [✅] **Run red:** `pnpm --filter @sevendays/landing exec vitest run src/lib/entry-budget.test.ts`. Expect missing enforcement, not a graph fixture failure.
- [✅] **Calibrate and wire the gate.** Use the verified static before/after pair from Tasks 2 and 3, with revision and build profile next to it. If either static class does not reflect the measured improvement, reconcile the discrepancy before setting any limits. Fail a client build on invalid measurement or either overage. Print actual and budget per class and the largest contributors. Keep the plugin independent of route names unique to one edition. Any future increase requires explicit review and new evidence.
- [✅] **Verify the guard really runs.** Repeat focused Vitest, then `pnpm --filter @sevendays/landing run build`. Expect green and both comparisons in the log. In a disposable local change lower just the JS limit by one byte below the measured actual and repeat the build; require nonzero exit naming JS and a one-byte excess. Repeat for CSS alone. Restore only those temporary changes and verify the diff and successful build. No bypass flag or deliberately low limit ships.
- [✅] **Check profile sensitivity.** The check job and deployment builds differ in `VITE_SENTRY_*` and `VITE_POSTHOG_*` presence (`.github/workflows/ci.yml:57-70,102-107,130-133`). Repeat a direct landing build with syntactically valid non-secret local stand-ins for the configured profile, without starting analytics or contacting external services. Record both comparisons. A materially different result or false failure goes back for calibration review, not automatic extra headroom. Return to the original clean profile for final evidence.
- [✅] **Checkpoint:** `build(landing): enforce separate homepage JavaScript and CSS budgets`. Review the fixed measurements, calculations, negative controls and successful production build together.

## Settled Verification and Handoff

- [✅] **Implementation verifier:** reconcile all files and remove temporary edits. Run `node --test scripts/landing-entry.test.mjs` and `pnpm --filter @sevendays/landing test`. Require exit 0, nonzero test counts including both new Vitest files, and no regression in existing landing tests.
- [✅] **Root gate:** from the repo root run `pnpm build:packages && pnpm --filter @sevendays/api build && pnpm check && pnpm build`. Require exit 0. `pnpm check` alone does not run the landing build. Retain the uncached direct build evidence for the guard. Inspect failures before repairs and refresh affected evidence after edits.
- [✅] **Browser verifier:** on a fresh direct build matching the original profile repeat Task 3's cold and viewer walks with `final.json` and `viewer-final.json`. Run `node scripts/probe-home-reel.mjs --checkout "$PWD" --port 4415` and repeat with `--loading` and `--images` sequentially, reusing valid unchanged evidence. Require no failures, zero writes, working hero and navigation, and both cold totals still below baseline. Do not infer live transfer or LCP improvements.
- [✅] **#415 evidence:** at implementation handoff, record the ranked contributors and changes, revision pair, build/fixture/browser profiles, sample counts, commands, exit statuses and report references. Post separate rows for cold first-party JS, cold first-party CSS, build JS and build CSS with before, after, bytes saved, percentage saved and build-only ceilings. Report CSS recovery, successful JS refetch and visitor-initiated reload as separate outcomes with browser versions, attribution limits and any pending verification. Publish the figures on the issue, not just in ignored reports.
- [✅] **Deployed verification (owner-gated):** once an authorized deployment actually contains the change, run `E2E_BASE_URL="$DEPLOYED_ORIGIN" pnpm test:e2e` and `node scripts/probe-landing-payload.mjs payload --base "$DEPLOYED_ORIGIN"` per #408. Require passing E2E and valid all-origin decoded and wire totals; record revision, origin and results separately by edition. Until then mark deployed checks pending on #415. Local proof cannot close that acceptance item. **Teaser verified 2026-12-26 at main squash `5737ca8`: CI run 51906236188 (check + Deploy teaser (main)), E2E workflow run 51907158134 (23 passed), payload probe exit 0 (all-origin desktop JS 381,347 wire / 1,132,003 decoded; CSS 21,123 wire / 118,638 decoded). v1 deferred per owner scope ruling on #407 (comment 8086260410).**
- [✅] **Delivery:** update `docs/progress.md` only when implemented state changes. Record ADR-0015 **SPLIT** in the PR and `docs/agents/v1-picks.md` at merge: shared landing code, build guard and app tests are candidates for v1; root probes, this plan and handoff records stay main-only. Verify the actual v1 build and guard before accepting a pick; do not assume its graph matches main. Run `graphify update .` after code edits. Tick steps `- [✅]` as evidence lands. This plan does not authorize implementation, merging, picking, deploying or production content changes. **ADR-0015 SPLIT recorded in PR #442 and `docs/agents/v1-picks.md`; v1 build/guard verification and execution deferred per the #407 owner scope ruling (comment 8086260410).**
