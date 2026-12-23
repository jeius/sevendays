# Shared Landing Images and Hero Priority Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking; tick a completed step as `- [✅]` (never plain `[x]`).

**Goal:** Load the active home hero first, lazy-load other landing images, and keep home content in place while photos arrive.

**Architecture:** One landing-local `LandingImage` renders all ten app-owned image sites. A shared image policy also feeds the two viewer modes through the lightbox's public API so its renderer still learns dimensions for zoom. Current CMS URLs stay single-source; known local dimensions and reserved gallery slots stabilize layout without changing the API.

**Tech Stack:** TanStack Start, React server rendering, TypeScript, Tailwind v4, `yet-another-react-lightbox` 3.33.1, Node Vitest, existing Playwright loopback probes, offline FFmpeg/libwebp.

**Spec:** [Image Renditions, D2/D9/D10 and testing](../specs/2026-12-19-image-renditions-spec.md), [ADR-0030](../adr/0030-image-renditions-derived-at-commit.md), [#410](https://github.com/jeius/sevendays/issues/410) under [#407](https://github.com/jeius/sevendays/issues/407). Builds on [#408's baseline](2026-12-19-408-landing-baseline.md) and [#409's bake-off](2026-12-20-409-image-rendition-bake-off.md). Owner decisions confirmed 2026-12-22; paths and line numbers below refer to `dc4fb15`.

## Global Constraints

- D10: “a shared landing image component emits `srcset`/`sizes`, real `width`/`height`, `fetchpriority="high"` on the hero and lazy loading elsewhere; the still-referenced local fallbacks get WebP/AVIF copies; it falls back to the Original only while Renditions are missing. Invariant: landing never renders an Original where a Rendition exists.”
- For #410, supply one responsive set in tests, not invented URLs in production. [#411](https://github.com/jeius/sevendays/issues/411) supplies real cover Renditions; [#417](https://github.com/jeius/sevendays/issues/417) owns multi-format selection. No ladder, CMS quality, API, schema, storage, dependency or `packages/ui` change. The existing `packages/api-client` path stays intact.
- #410: “No layout shift from images on the home route (dimensions or reserved aspect boxes)”. Never present a crop ratio as a photo's intrinsic dimensions. No change to reel timing, motion preferences, focus framing, gallery order, alt text or caption rules.
- Load `prototype` + `ui-ux-pro-max` and `ui-styling` at UI execution; name them on #410. **The one visual decision gate is the gallery pattern in Task 4**, not approval of the six WebP encodes.
- No live bindings, production data, deployment, release or v1 operation. Local browser evidence is separate from `pnpm check` (ADR-0022) and cannot establish deployed LCP p75.

## Review Focus

1. A responsive image still requests the Original, or a plain URL acquires invented metadata: inspect the actual server-rendered image attributes (Task 1).
2. A curated frame fails before hydration or after rotation: the built-in WebP becomes the sole eager/high hero without a retry loop (Task 2).
3. A service with a real cover inherits fallback dimensions or a logo loses its accessible treatment: pin URL precedence, exact local metadata and decorative markup (Task 2).
4. Lazy viewer neighbors flash blank on a fast swipe, or unknown dimensions disable zoom: exercise both library-rendered modes with real image loads (Task 3).
5. Delayed mixed-orientation photos move later tiles or the footer, or a cropped thumbnail opens the wrong photo: compare pre/post-load geometry and original indices (Task 4).

---

## File Map

Paths beginning `components/` or `lib/` below are relative to `apps/landing/src/`. Run commands from the worktree root. On a fresh checkout first run `pnpm install --frozen-lockfile`, `pnpm build:packages` and `pnpm --filter @sevendays/api build` (each exit 0). A setup failure is not a red test.

| Responsibility | Paths |
| --- | --- |
| App-local policy and HTML | New `lib/landing-image.ts`, `components/landing-image.tsx`, `components/landing-image.test.ts` |
| Fallback metadata and files | `lib/landing-image.ts`, `components/home-copy.ts`, `lib/service-image{,.test}.ts`, `apps/landing/public/photos/` |
| Ten image sites in nine files | `components/{home-reel-playback,site-header,site-footer,error-component,cover-panel,mosaic-photo-grid,home-composition,service-card,home-cards}.tsx` |
| Gallery and cover lightboxes | `lib/viewer{,.test}.ts`; keep `components/photo-viewer.tsx` as renderer host |
| Home gallery and local evidence | `components/home-composition.tsx`, `scripts/probe-home-reel.mjs`, `scripts/probe-landing-loading.mjs` |
| Handoff | This plan and `docs/progress.md` once implementation status changes |

**Local browser protocol (Tasks 2–4).** Install Chromium once with `pnpm exec playwright install chromium`. Use a clean task checkout without `apps/landing/.dev.vars`; do not remove a developer's file to run a probe. Use the existing loopback-only stub, not a deployed URL. Run probes serially, require exit 0, nonempty expected case names, no failures and `writeAttempts: 0`. A timeout is a failure even if the final JSON has an empty `failures` array.

- [✅] **Capture the unmodified baseline** before changing the app: `node scripts/probe-home-reel.mjs --checkout "$PWD" --port 4310` and `node scripts/probe-home-reel.mjs --checkout "$PWD" --port 4310 --loading`. Save output and exit status separately. During planning the default walk on `a47aad6` (same app and probe as `dc4fb15`) exited 1 twice, ports 4310/4311: five passes, then `waitForCounter('02 / 03')` timed out at `scripts/probe-home-reel.mjs:1074` after 9000 ms; zero writes. Cause unverified. Reproduce before attributing it to #410. Do not weaken the assertion, change reel timing or silently waive it. If it persists, report it separately and hold sign-off for resolution.
- [✅] **Keep new assertions independently runnable.** Task 2 adds `node scripts/probe-home-reel.mjs --checkout "$PWD" --port 4310 --images` (called the **image walk** below); Tasks 3 and 4 extend the same mode. Reuse the stub, teardown and failure accounting. The default and `--loading` walks must remain independently runnable and unchanged in scope.

## Task 1: Pin the browser-facing image contract

**Files:** Create `lib/landing-image.ts`, `components/landing-image.tsx` and `components/landing-image.test.ts`. Keep the existing Node runner (`apps/landing/vitest.config.ts:8-10`).

**Interfaces** (internal rendering inputs, **not** new wire schemas):

- `ImgCandidate = { src: string; width: number; height: number }`. `ResponsiveImageInput` accepts either `{ src: string; width?: number; height?: number }` without candidates or `{ src: string; candidates: readonly [ImgCandidate, ...ImgCandidate[]]; sizes: string }`. For the latter, `src` must match a candidate; it is not an Original fallback. Require real positive pixel sizes, distinct candidate widths and a nonblank display size. Do not hardcode a width ladder.
- `responsiveImageAttrs(image: ResponsiveImageInput, priority?: boolean): { src: string; srcSet?: string; sizes?: string; width?: number; height?: number; loading: 'eager' | 'lazy'; fetchPriority?: 'high' }`. Use the matching candidate's dimensions in responsive mode. Reject a mismatched default rather than emitting an Original. Omit an incomplete or nonpositive intrinsic pair on a plain URL.
- `LandingImage({ image, priority, ...rest }: LandingImageProps): ReactElement`. Require `image: ResponsiveImageInput`, `alt: string`; optional `priority: boolean`. Accept remaining `ComponentPropsWithRef<'img'>` except the managed attributes above. Forward the ref and events to the **same** `<img>` without a wrapper; policy owns the final attributes.

- [✅] **Write red markup tests.** In `.test.ts` use relative imports, `renderToStaticMarkup(createElement(LandingImage, props))`, and isolate the `<img>` start tag case-insensitively. React 19 may hoist a preload link: it must not satisfy an image assertion. Use these named cases (attribute names normalized to lowercase, values unchanged):

  ```ts
  const set = {
    src: '/a.webp', sizes: '(max-width: 600px) 100vw, 50vw',
    candidates: [{ src: '/a.webp', width: 400, height: 300 }, { src: '/b.webp', width: 800, height: 600 }],
  } as const
  // "plain CMS image is lazy and honest" — image = {src: '/cms.jpg'}, alt = ''
  expect(img).toMatchObject({ src: '/cms.jpg', alt: '', loading: 'lazy' })
  for (const key of ['width', 'height', 'srcset', 'sizes', 'fetchpriority']) expect(img).not.toHaveProperty(key)
  expect(html).not.toContain('rel="preload"')
  // "priority is explicit" — same image, priority = true
  expect(hero).toMatchObject({ loading: 'eager', fetchpriority: 'high' })
  // "responsive default belongs to the set" — 400×300 and 800×600 fixtures
  expect(responsive).toMatchObject({ src: '/a.webp', width: '400', height: '300',
    srcset: '/a.webp 400w, /b.webp 800w', sizes: '(max-width: 600px) 100vw, 50vw' })
  expect(responsiveHtml).not.toContain('/original.jpg')
  expect(() => responsiveImageAttrs({ ...set, src: '/original.jpg' })).toThrow()
  expect(() => responsiveImageAttrs({ ...set, sizes: ' ' })).toThrow()
  expect(() => responsiveImageAttrs({ ...set, candidates: [set.candidates[0], set.candidates[0]] })).toThrow()
  ```

  Also pin `width: 400` alone and `width: 400, height: 0` → neither dimension. Check a complete `400×300` pair survives on a bare URL. A candidate with a zero dimension is invalid, not a plain URL. The two widths above are test fixtures only.
- [✅] **Run red:** `pnpm --filter @sevendays/landing exec vitest run src/components/landing-image.test.ts`. Expect missing new module(s), not zero discovered tests.
- [✅] **Implement** the policy and component at the paths above. Reuse existing React and Vitest dependencies; do not add a second HTML element for format selection.
- [✅] **Run green:** repeat the red command, then `pnpm --filter @sevendays/landing typecheck`. Require all named cases collected and passing, both commands exit 0.
- [✅] **Checkpoint:** `feat(landing): define the responsive image and priority contract` — keep policy, component and markup tests together.

## Task 2: Ship six WebPs and migrate all app-owned images

**Files:** `apps/landing/public/photos/` (six new files below); `components/home-copy.ts:6-8`, `lib/service-image.ts:8-26`, `lib/service-image.test.ts:25-38`, Task 1's policy and tests, the nine component files below, `scripts/probe-landing-loading.mjs:694`, `scripts/probe-home-reel.mjs:34-52,114-204,350-363,912-944,1240-1301`. Keep `lib/home-reel.ts:31-47` and its URL passthrough behavior intact.

**Interfaces:** Add `imageForUrl(src: string): ResponsiveImageInput` to `lib/landing-image.ts`. Match **only** exact known `/photos/` paths for intrinsic dimensions; return `{ src }` for anything else. Keep `HERO_PHOTO: string`, `serviceBackground(name: string): string` and `serviceImage(service: Pick<StudioServiceWithBranches, 'name' | 'coverImageUrl'>): string` as strings. The real service cover still wins.

| Under `apps/landing/public/photos/` | Intrinsic pixels | JPEG bytes (each WebP must be smaller) | WebP bytes at q80 |
| --- | ---: | ---: | ---: |
| `cover_photo.webp` | 2000×1333 | 235678 | 122054 |
| `service-recovery.webp` | 1600×1063 | 265814 | 128734 |
| `service-framing.webp` | 1600×1067 | 258834 | 105982 |
| `service-id.webp` | 1600×2400 | 622968 | 440096 |
| `service-printing.webp` | 1600×1067 | 254989 | 100344 |
| `cover-portrait.webp` | 1600×2000 | 275071 | 102126 |

Recorded 2026-12-23 at the settled post-fix tree; `service-id.webp` was re-encoded through an Adobe RGB (1998)→sRGB pixel conversion because its source JPEG embeds an Adobe RGB profile (the other five sources carry sRGB profiles). Do not rerun the plain loop above on `service-id.jpg`: decode raw RGB24 without colour management, linearise with Adobe gamma 563/256, multiply linear RGB by `[[1.3983557440, -0.3983557440, 0], [0, 1, 0], [0, -0.0429289893, 1.0429289893]]`, apply sRGB companding/clipping, then `ffmpeg -f rawvideo -pix_fmt rgb24 -s 1600x2400 -i - -c:v libwebp -quality 80 -compression_level 6`. #417 must apply the same colour handling when deriving AVIF copies.

- [✅] **Write red pins.** In `service-image.test.ts` switch each expected local URL to the table's `.webp` path and keep the CMS precedence case. In `landing-image.test.ts` parameterize the six rows plus unchanged `sd.png` (751×492). Update the loading probe's built-in hero expectation to `/photos/cover_photo.webp`, not a wildcard.

  ```ts
  // "known local assets reserve their real size" — one assertion per table row and sd.png
  expect(imageForUrl(src)).toEqual({ src, width, height })
  expect(HERO_PHOTO).toBe('/photos/cover_photo.webp')
  // "no basename guessing" — CMS and local file can share a name
  const remote = 'https://example.test/photos/service-id.webp'
  expect(imageForUrl(remote)).toEqual({ src: remote })
  // "decorative logo" — render with alt="" aria-hidden="true"
  expect(logo).toMatchObject({ alt: '', 'aria-hidden': 'true', loading: 'lazy', width: '751', height: '492' })
  ```

- [✅] **Add the image walk's hero cases first.** In `scripts/probe-home-reel.mjs:969-976` dispatch `--images` separately from the timer-dependent default walk. Reuse `frame`, `heroImg`, `gotoHome`, `settleHero`, the controlled clock from `runMotionCases:858-859`, delayed-hydration routing and `check()` reporting. Check the active DOM image is eager/high initially, after a controlled frame change and on fallback. Force a curated 404 both before hydration and on a later frame, then a built-in 404 and check no retry loop. Check lazy logos, remote covers without invented dimensions and the built-in hero's exact WebP URL.
- [✅] **Run red:** `pnpm --filter @sevendays/landing exec vitest run src/lib/service-image.test.ts src/components/landing-image.test.ts src/lib/home-reel.test.ts`, then the image walk. Expect old `.jpg` choices, missing local metadata and missing hero priority; existing reel selection tests stay green.
- [✅] **Encode and verify** from the original files with local FFmpeg (validated with 6.1.1). Start at quality 80; retain original pixel dimensions and orientation. Check for visible damage and adjust affected files only if needed; record any quality change. No owner side-by-side approval. Run this on a clean output set:

  ```bash
  (
    set -eu
    cd apps/landing/public/photos
    for name in cover_photo service-recovery service-framing service-id service-printing cover-portrait; do
      ffmpeg -n -v error -i "$name.jpg" -c:v libwebp -quality 80 -compression_level 6 "$name.webp"
      ffprobe -v error -select_streams v:0 -show_entries stream=width,height,codec_name -of csv=p=0 "$name.webp"
      stat -c '%n %s' "$name.webp"
      test "$(stat -c %s "$name.webp")" -lt "$(stat -c %s "$name.jpg")"
    done
  )
  ```

  Expected: exit 0, six `webp` reports matching the table. Keep every JPEG, logo and unrelated stand-in. No runtime transcode, `<picture>` or JPEG fallback in markup.
- [✅] **Switch the lookups and migrate the ten sites** to `LandingImage` with `image={imageForUrl(existingUrl)}`. Preserve each wrapper, classes, accessible name and conditional empty state. Only the gallery crop changes later.

  | `components/` | Required behavior |
  | --- | --- |
  | `home-reel-playback.tsx:156-162,189-202,233-259`; built-in frame at `home-composition.tsx:151` | `priority` on every mounted active frame only. Preserve key, image ref, cached failure check, load/error callbacks, natural-size framing and projected style. No future-frame preload. A failed curated image falls back once; a failed built-in never retries. |
  | `site-header.tsx:33`, `site-footer.tsx:54`, `error-component.tsx:16` | Lazy decorative logos. Keep `alt=""`, `aria-hidden`, existing boxes and configured logo URL precedence. |
  | `cover-panel.tsx:25-30`, `mosaic-photo-grid.tsx:51-56` | Preserve the missing-cover panel, mosaic spans and viewer triggers. |
  | `home-composition.tsx:416-421,466-472`, `service-card.tsx:71-77`, `home-cards.tsx:28-34` | Keep photo button/index and service selection. All four lazy. |

- [✅] **Run green:** repeat both red commands and `pnpm --filter @sevendays/landing typecheck` (exit 0). `rg -n '<img\b' apps/landing/src -g '*.tsx'` must show only the new renderer.
- [✅] **Checkpoint:** `feat(landing): prioritize the active hero and serve local WebP fallbacks` — include all six assets with their consumers and changed expectations.

## Task 3: Share the policy without replacing the viewer renderer

**Files:** `lib/viewer.ts:19-95`, `lib/viewer.test.ts:39-131`, `scripts/probe-home-reel.mjs` (Task 2 image walk), `scripts/probe-landing-loading.mjs:191-261,304` (fixture reuse). Verify, do not replace, `components/photo-viewer.tsx:32-90` and its consumers `components/{home-composition.tsx:437,mosaic-photo-grid.tsx:66,package-detail.tsx:147-152}`.

**Interfaces:** `slideAttrs(image: ResponsiveImageInput): Pick<SlideImage, 'src' | 'width' | 'height' | 'srcSet'>` in `lib/viewer.ts` consumes Task 1's policy. `photoSlides(photos: PublicGalleryPhoto[], { captions = false }: { captions?: boolean } = {}): Slide[]` and `coverSlides(pkg: { name: string; coverImageUrl: string | null }): Slide[]` keep their public shapes. `MOSAIC_CAROUSEL` and `COVER_CAROUSEL` add `imageProps.loading` from the shared non-hero policy. Retain `DeepPartialValue<CarouselSettings, 'imageProps'>` and the Captions type augmentation.

- [✅] **Write red tests.** Extend both strict carousel equality pins with `imageProps: { loading: 'lazy' }`, not partial matches. Preserve `preload: 2`, `imageFit: 'contain'`, `padding: '16px'`, `spacing: '30%'`, mosaic `finite: false` and cover `finite: true`. Pin the two output forms using Task 1's candidate values:

  ```ts
  // "plain slides reuse the wall URL; no false dimensions"
  expect(slideAttrs({ src: '/cms.jpg' })).toStrictEqual({ src: '/cms.jpg' })
  expect(coverSlides({ name: 'Studio', coverImageUrl: null })).toEqual([])
  // "viewer gets a candidate array, not an HTML srcset or sizes"
  expect(slideAttrs(set)).toStrictEqual({ src: '/a.webp', width: 400, height: 300, srcSet: set.candidates })
  ```

  Keep the existing fallback alt (`Studio gallery photograph`), caption gating, cover name and suppressed cover navigation assertions.
- [✅] **Extend the image walk** with populated gallery and package fixtures from `loadingResponses` instead of the reel stub's empty gallery. Use distinguishable, zoomable local photos, not 1×1 stand-ins. Open `/` (`[data-strip="gallery"]`), `/about` (`[data-portfolio-grid]`, filtered tab) and `/packages/<fixture-slug>` (`detailFixture`). Assert lazy slide images, full uncropped photo, zoom above 1× after load, rapid next/previous swipes with no stuck blank or wrong photo, keyboard navigation, gated captions, no cover arrows, Escape and restored focus. Exercise a missing slide and verify built-in error UI and recovery to a valid neighbor. Do not infer a network request count from `preload: 2`.
- [✅] **Run red:** `pnpm --filter @sevendays/landing exec vitest run src/lib/viewer.test.ts src/components/landing-image.test.ts`, then the image walk. Expect missing adapter, both carousel equality failures and absent viewer lazy loading.
- [✅] **Implement** both slide builders using `imageForUrl` and `slideAttrs`. Reuse Task 1's selected URL, validated dimensions and loading policy. Pass candidates as `{ src, width, height }[]` only when supplied. Let the library determine viewer `sizes`; `carousel.imageProps` is for loading, not `src`, `srcSet` or callbacks. Do not provide `render.slide`: bypassing the library's load measurement breaks zoom on today's dimensionless URLs. Keep stable memoized slides, plugin sets, controls and focus restoration.
- [✅] **Run green:** repeat both red commands and `pnpm --filter @sevendays/landing typecheck`. Require exit 0 with viewer assertions reported for all three entry points.
- [✅] **Checkpoint:** `feat(landing): share image selection and lazy loading with both viewers`.

  **Final-review amendment (2026-12-23):** both viewer carousels omit `imageProps`/`loading`; preloaded neighbours stay eager (YARL mounts `[index−preload, index+preload]`), because lazy `imageProps` could defer those neighbours on fast swipes and spec D10's lazy policy is scoped to the shared landing image component. The strict carousel pins use `toStrictEqual` without `imageProps`; the three viewer `*-lazy-slides` image-walk checks became non-lazy `*-slides-not-lazy` / `cover-slide-not-lazy` pins. The #411 handoff comment was corrected accordingly on 2026-12-23 (https://github.com/jeius/sevendays/issues/411#issuecomment-7980977132).

## Task 4: Reserve home gallery space and prove stability

**Files:** `components/home-composition.tsx:158-173,401-437`; the image walk in `scripts/probe-home-reel.mjs`. Reuse geometry conventions from `scripts/probe-landing-loading.mjs:433-534,847-851`; do not change the `/about` mosaic.

**Interfaces:** Keep the current responsive breakpoints, three-column distribution (`originalIndex % 3`, `md:grid-cols-3`), button names and `setViewerIndex(originalIndex)` over the unfiltered photos. The thumbnail slot, not the photo metadata, owns the aspect ratio. The image walk reports per-viewport before/after rectangles and image-attributed shift entries alongside screenshots.

- [✅] **Write the delayed-image case first.** Exercise 390×844 and 1440×900 in light and dark with a static hero, real service/cover slots and at least six alternating portrait/landscape photos. Hold image responses, not route data. Install a buffered `layout-shift` observer before navigation. Wait for the route and fonts, not all images. Measure the top of the page and scroll through the lazy gallery while its responses are held; release by group, await successful decode and compare document-relative rectangles. Require actual delayed requests and painted images so a missing gallery cannot pass.

  ```js
  // "image loads do not move home content" — compare the same landmarks at each stage
  check('home/gallery-populated', after.tiles.length >= 6, `tiles=${after.tiles.length}`)
  check('home/slots-reserved', before.tiles.length === after.tiles.length &&
    before.tiles.every(tile => tile.height > 0), JSON.stringify(before.tiles))
  check('home/hero-tiles-following-strip-footer-stable', maxDeltaPx <= 1, `delta=${maxDeltaPx}px`)
  check('home/no-image-shifts', imageShifts.length === 0, JSON.stringify(imageShifts))
  ```

  `maxDeltaPx` covers top, left, width and height of the hero, logos, covers, service boxes and every gallery button, plus the following strip and footer tops. The 1 CSS px tolerance is for geometry rounding only. Include displaced siblings in shift attribution; preserve raw entries and rectangles in the report. No hiding, clamping or scrolling away a failed comparison.
- [✅] **Run red:** run the image walk. Expect an unreserved gallery slot or moved content when the response arrives. A blocked navigation, empty list or missing image request is a fixture failure, not this red case.
- [✅] **Render the two options** using the same ordered photos at both viewports. Alternate portrait and landscape by original photo index, starting portrait. A: `4:5` / `5:4`. B: `3:4` / `4:3`. Both fill the reserved slot with a centered `object-cover` crop instead of `object-[50%_20%]`; no CMS crop editor, hidden overflow at page level or change to the full image.
- [✅] **Stop for the owner's layout choice.** Show labeled phone and desktop renders of A and B. Record the selected pair and evidence on #410 before finalizing; do not default to either option or ship a comparison switch.
- [✅] **Finalize and pin the chosen pair.** Assert the first six button ratios within 1 CSS px at both sizes, including before decode. Open a thumbnail from the second column and one from the last row: each full slide must match the clicked photo's URL and original sequence position. Close back to the same button.
- [✅] **Run green:** run the image walk again. Require all hero, viewer, slot, index and geometry cases green at their declared sizes, with zero image-caused shifts. Retain the per-viewport evidence outside tracked assets.
- [✅] **Checkpoint:** `fix(landing): reserve stable home gallery slots without cropping viewer photos`.

## Settled Verification and Handoff

- [✅] Reconcile the four checkpoints. Run `pnpm --filter @sevendays/landing test` and confirm nonzero discovery including `landing-image.test.ts`, `service-image.test.ts`, `home-reel.test.ts` and `viewer.test.ts`. Update `docs/progress.md` briefly with implemented vs. deferred work and any remaining probe blocker. Run `graphify update .` after code changes.
- [✅] On the settled tree run `pnpm build:packages && pnpm --filter @sevendays/api build && pnpm check` once. Require exit 0 before committing. Revalidate affected checks after a repair. Use the checkpoint subjects above for coherent changes; never commit a reference without its asset or a failing intermediate state.
- [✅] Separately run the default, `--loading` and `--images` commands from the local browser protocol. Record exact commands, statuses, case counts, write counts and report paths; compare the default walk to baseline. Do not count a partial run as green. Preserve the owner-selected layout and six encoded dimensions/byte counts in the handoff.
- [ ] Review `git status --short` and `git diff --check` (exit 0). Tick steps `- [✅]` as work lands. In the PR, distinguish the plan alone (**SKIP**) from the anticipated implementation **SPLIT**: shared landing changes and assets are eligible, planning/progress and main-only probes stay out. Inspect `site-header.tsx` and `service-card.tsx` for booking-specific hunks. At merge time verify with `node scripts/v1-triage.mjs <squash-sha>` and record the actual ADR-0015 disposition in `docs/agents/v1-picks.md`.
- [✅] Hand the candidate interface to #411. No claim that CMS bytes or field LCP improved: [#420](https://github.com/jeius/sevendays/issues/420) owns the deployed comparison, separately from this local evidence.
