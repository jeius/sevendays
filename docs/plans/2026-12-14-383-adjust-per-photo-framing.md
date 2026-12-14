# Adjust Per-Photo Framing (#383) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking; tick a completed step as `- [✅]` (never plain `[x]`).

**Goal:** Let staff try, apply, reset and publish one non-destructive framing per Home Reel photo, with live phone and desktop previews that reflect both editions.

**Architecture:** Store an optional source-image focus point and zoom on the reel frame, not on the media or Gallery record. The editor and landing page project that point into the available space using the same calculation. Apply edits a draft; the existing independent, audited Home Reel Save publishes framing, order and rotation together.

**Tech Stack:** React 19, TanStack Start, Base UI, Zod, Hono RPC, Drizzle/Postgres, Vitest and existing local Playwright probes. `react-easy-crop` is a candidate, not an adopted dependency.

**Spec:** [Homepage Reel CMS](../specs/2026-12-12-homepage-reel-cms-spec.md), slice 4 (lines 31, 95–101, 121–122, 134–135), [#383](https://github.com/jeius/sevendays/issues/383) under [#358](https://github.com/jeius/sevendays/issues/358). Builds on [#381 playback](2026-12-13-381-enable-and-reorder-homepage-reel.md) and [#382 mixed sources](2026-12-13-382-upload-a-reel-only-photo.md), baseline `9fa7e01ee05452397a31f009656d4704e1b64d40`. Owner decisions below were confirmed on 2026-12-14.

## Global Constraints

- **Reset means the shipped default, not a stored coordinate.** The owner resolved the ticket's “lead” ambiguity in favor of today's playback. A static lead uses right center (100% / 50%). With rotation on and at least two eligible photos, **every** rotating photo, including the first, uses 50% / 20%. Preview an inactive or hidden photo at the rotating default and explain that it isn't currently shown. Do not change untouched reels.
- “One crop setting per photo is shared across layouts, travels with the photo when it is reordered, and never alters the immutable original or any Gallery output”. Keep the chosen point as close to center as the edges allow; cover the box without blank space. Different screens can show different edges. Zoom is 1×–3× in 0.05× steps relative to cover.
- Staff can edit either preview. Use a local fade-only dialog with keyboard panning and labelled zoom. Leave the shared dialog unchanged. At UI execution name `prototype` + `ui-ux-pro-max` in #383, load both and show the owner rendered variants before settling the composition.
- “The Site settings singleton and the Gallery wire shapes are explicitly unchanged. Staff and admin traffic uses the shared API client, the only supported frontend-to-API path.” Validate at `packages/types`; keep routes thin and DB access in `packages/db`. No image rewrite, derivative, extra upload, raw keys in reads or changes to Gallery output.
- Preserve the five-slot limit, eligibility, upload staging, removal acknowledgement, cleanup warning, audit, cache eviction and 60-second backstop (ADR-0025). No automatic picks or changes to playback controls, fallback, edition-specific links or Site Save.
- “No new component test harness is introduced.” Local browser evidence is separate from `pnpm check` and deployed smoke (ADR-0022). No dependency adoption before Task 1 passes, no deployment, production migration, real storage writes or live CMS edits.

## Review Focus

1. Opening, resizing or switching previews silently moves a face near an edge. Prove the point survives a clamped view and a round trip without drift (Tasks 1, 2, 5).
2. An older tab reorders photos and erases another editor's framing. Distinguish omission from explicit Reset under the Save lock (Tasks 2, 3, 5).
3. A failed Save changes the live crop, file or audit. Force rollback and retry, separately from committed cleanup warnings (Tasks 3, 5).
4. A reorder, temporary removal or hidden pick transfers framing to the wrong photo. Pin identity across both sources and staged promotion (Tasks 3, 5).
5. Reset changes the first rotating photo or motion overrides zoom. Check both editions at phone and desktop sizes, including one eligible photo and reduced motion (Task 4).

---

## File Map

| Responsibility | Paths |
| --- | --- |
| Compatibility gate only | Disposable spike checkout in Task 1; no spike files in the feature branch |
| Shared framing contract and placement | `packages/types/src/{index,home-reel,home-reel.test}.ts`, new `packages/types/src/home-reel-framing{,.test}.ts` |
| Atomic persistence and transport | `packages/db/src/schema/home-reel.ts`, generated `packages/db/migrations/`, `apps/api/src/services/home-reel.ts`, `apps/api/test/{home-reel,read-cache,admin-mutation-log}.test.ts`, `packages/api-client/test/{loopback.test,mock-api}.ts` |
| Landing placement and verification | `apps/landing/src/lib/home-reel{,.test}.ts`, `apps/landing/src/components/home-reel-playback.tsx`, `scripts/probe-home-reel.mjs` |
| Draft and editor | `apps/admin/src/lib/home-reel-state{,.test}.ts`, `apps/admin/src/components/settings/home-reel-card.tsx`, new sibling `ReelFramingDialog.tsx`, `apps/admin/package.json`, `pnpm-lock.yaml`, `scripts/probe-home-reel-upload.mjs` |
| Handoff | New `docs/adr/0029-home-reel-framing.md`, `docs/specs/2026-12-12-homepage-reel-cms-spec.md`, `docs/progress.md`, this main-only plan |

## Task 1: Prove the cropper works in the real admin before adopting it

**Files:** Only in `.worktrees/383-framing-spike/`: `apps/admin/package.json`, `pnpm-lock.yaml`, `apps/admin/src/components/settings/home-reel-card.tsx:186`, disposable sibling `FramingSpike.tsx` and `scripts/probe-framing-spike.mjs`. Reference `packages/ui/src/components/dialog.tsx:36–74`; do not edit it.

**Interfaces:** Consume the actual React 19/TanStack Start admin and local browser setup below. Exercise [react-easy-crop 6.2.5](https://github.com/ValentinH/react-easy-crop#known-issues) in controlled mode (`crop: {x:number;y:number}`, `zoom: number`, `onCropChange`, `onZoomChange`, `keyboardStep`). Produce a pass/fail report, not a production component.

- [✅] **Isolate.** From the primary checkout verify `git check-ignore -v .worktrees/`, then `git worktree add -b spike/383-framing .worktrees/383-framing-spike HEAD`. Never reuse an existing checkout. In it run `pnpm install --frozen-lockfile && pnpm build:packages && pnpm --filter @sevendays/api build`. Confirm `pnpm --filter @sevendays/admin exec vitest run src/lib/home-reel-state.test.ts` exits 0. A stale `dist` error about `source` is setup failure, not a framing test.
- [✅] **Write the probe first.** `node scripts/probe-framing-spike.mjs --base-url http://localhost:3000 --fixture-port 13000` reuses the local sign-in and fixture flow below. On the baseline expect failure specifically waiting for **Adjust framing** on the fixture row.
- [✅] **Try the candidate only here.** Run `pnpm --filter @sevendays/admin add --save-exact react-easy-crop@6.2.5` in the disposable checkout. Render it only on client open, inside a measured, relatively positioned box with a fade-only modal. Use an asymmetric local photo, keyboard controls and both preview shapes from Task 5. Present rendered layout variants to the owner.
- [✅] **Decide.** Run `pnpm --filter @sevendays/admin typecheck && pnpm --filter @sevendays/admin build` and repeat the probe. Require exit 0, no SSR/hydration or console errors, focus containment/return, arrow pan, labelled stepped zoom, pointer drag, no scale animation, and correct sizing on first open, reopen, resize and layout switch. At an edge, repeated switches without input must not change canonical focus. Capture versions, observations and screenshots.
- [✅] **Checkpoint, no spike commit.** Confirm no feature-checkout manifest or lockfile changed. If any requirement fails, stop and take evidence back to the owner to reassess the library; do not substitute one or proceed to adoption. On success, from the primary root run `git worktree add -b feat/383-framing .worktrees/383-framing HEAD` for Tasks 2–5 and repeat the clean setup there. Only Task 5 adds the verified dependency there.

## Task 2: Define one framing value and a shared placement rule

**Files:** `packages/types/src/home-reel.ts:13–65,84–166`, `packages/types/src/home-reel.test.ts`, new `packages/types/src/home-reel-framing{,.test}.ts`. Expose the framing schema, inferred type and two helpers via the package root `packages/types/src/index.ts`, reusing existing barrel exports.

**Interfaces:**
- `homeReelFramingSchema` → `HomeReelFraming = { x: number; y: number; zoom: number }`, strict, finite normalized source coordinates from top left, each in `[0,1]`. Zoom must be one of the 41 ticks `20/20` through `60/20`. No coercion or rounding of invalid requests.
- Public and staff frames, including Save results: `framing?: HomeReelFraming`, **absent** at default. Each `HomeReelSaveFrame` variant adds `framing?: HomeReelFraming | null`: omitted preserves retained framing or defaults new rows; object sets; `null` resets. Keep `removedReelOnlyFrameIds` and every existing strictness/refinement.
- `Size = {width:number;height:number}`, `Point = {x:number;y:number}`. `projectCover(source: Size, box: Size, framing: HomeReelFraming | null, alignment: Point): {size: Size; offset: Point}` accepts positive dimensions and returns image size and center-relative CSS pixels. `focusAfterPan(previous: Point, size: Size, before: Point, after: Point): Point` converts actual user movement back to source coordinates.

- [✅] **Write the failing pins.** Use `f = {x:0.9,y:0.2,zoom:1}` and a square 100×100 image. Compare floating projections with `toBeCloseTo` on each axis.

  | Test | Assertions |
  | --- | --- |
  | `round-trips all sources and all zoom ticks` | For Gallery, staged and retained upload fixtures and each of omitted, `f`, `null`, `expect(saveHomeReelSchema.parse(input)).toEqual(input)`. Read schemas accept missing or object, reject explicit `null`. Accept `x:0,y:1` and all 41 ticks. |
  | `rejects ambiguous framing` | `expect(homeReelFramingSchema.safeParse(value).success).toBe(false)` for missing y, `x:-0.01`, `y:1.01`, nonfinite values, string numbers, zoom `0.95`, `1.01`, `3.05`, extra `phone` or `desktop` keys. |
  | `keeps the focus inside the covered image` | For boxes 100×200 and 200×100 expect size 200×200, offsets `(-50,0)` and `(0,50)` at 1×; size 400×400, offsets `(-150,100)` and `(-100,120)` at 2×. Project phone → desktop → phone: `expect(f).toEqual({x:0.9,y:0.2,zoom:1})`. |
  | `keeps defaults distinct from an explicit focus` | With no framing, square source into phone at `(1,0.5)` → `(-50,0)`; into desktop at `(0.5,0.2)` → `(0,30)`. Panning from `(-50,0)` to `(-20,0)` on a 200×200 image starting at `(0.9,0.2)` yields `(0.6,0.2)`, not `(0.6,0.5)`. |

- [✅] **Run red.** `pnpm --filter @sevendays/types exec vitest run src/home-reel.test.ts src/home-reel-framing.test.ts` must reject the new field or fail on missing helpers.
- [✅] **Implement the contract and pure geometry.** Scale by `max(box.width/source.width, box.height/source.height) × zoom` (default zoom 1). Per axis, with rendered length `M` and half-overflow `d = (M − boxLength)/2`, use `clamp((0.5 − focus) × M, −d, d)` for custom framing and `(0.5 − alignment) × 2d` for defaults. Invert only a genuinely panned axis with `0.5 − offset/M`; keep the other coordinate. Never recover canonical focus from a clamped resize or rounded crop rectangle.
- [✅] **Run green.** Repeat the red command, then `pnpm build:packages && pnpm --filter @sevendays/api build`. Require exit 0 and updated exports before testing consumers.
- [✅] **Document the decision** in `docs/adr/0029-home-reel-framing.md` using `docs/adr/0000-template.md` (check number before creating). Record why one source focus beats fixed pixels or per-layout crops, the omission/reset compatibility rule, and the cropper decision with Task 1 evidence.
- [✅] **Checkpoint:** Review the contract with its numeric examples. Commit with Task 3; do not ship a writer that accepts but discards framing.

## Task 3: Round-trip framing through the audited Home Reel Save

**Files:** `packages/db/src/schema/home-reel.ts:34–55`, generated migration after `0018_home_reel_upload` and metadata; `apps/api/src/services/home-reel.ts:36–139,204–221,305–487`, `apps/api/test/{home-reel,read-cache,admin-mutation-log}.test.ts`, `packages/api-client/test/{loopback.test.ts:358, mock-api.ts}`. Verify unchanged routes `apps/api/src/routes/{home-reel,admin-home-reel}.ts` and wrappers `packages/api-client/src/routes/{home-reel.ts:7–14,admin.ts:596–607}`.

**Interfaces:**
- Add nullable `focusX`, `focusY` (double precision) and `zoomTicks` (integer) to `homeReelFrames`. Require all three null **or** all three explicitly non-null with coordinates in `[0,1]` and ticks in `[20,60]`. Existing records stay unframed. The DB stores ticks, not the displayed multiplier.
- Keep `readHomeReel(db, env): Promise<HomeReel>`, `readAdminHomeReel(db, env): Promise<AdminHomeReel>` and the `saveHomeReel(db, env, audit, input: SaveHomeReelInput, log?)` success/failure and cleanup contract. Both reads and both committed Save outcomes use Task 2's projection. Keep the server function name/path `saveAdminHomeReel` in `apps/admin/src/lib/admin.functions.ts:330–341` stable.

- [✅] **Write failing request and RPC tests.** Reuse existing Postgres, authenticated requests, recording R2 and loopback fixtures. Set `a = {x:0.9,y:0.2,zoom:1.25}` and `b = {x:0,y:1,zoom:3}`.

  | Test | Assertions |
  | --- | --- |
  | `preserves old rows and rejects partial storage` | Pre-framing Gallery and reel-only rows read without `framing`. Through Drizzle, reject partial triples, out-of-range coordinates and ticks 19/61; accept all-null and `(0,1,60)`. |
  | `binds by photo across promotion and reorder` | Save `[gallery(a),staged(b)]`, then reverse using the saved reel-only ID and flip rotation. For both GETs `expect(frames.map(p => p.framing)).toEqual([b,a])`; ID/key of retained upload unchanged; one audit and eviction request per committed Save. No raw keys. Hide the Gallery photo: staff retains `a`, public omits the row; restore eligibility and `a` returns. |
  | `distinguishes omission from reset` | Save a reorder from a #382-shaped tab after a newer framing Save. Omitted keys retain the latest locked values, including when the preflight snapshot is older. Send `framing:null` for just one: `expect(resetFrame).not.toHaveProperty('framing')`; neighbor unchanged. Save removal and re-add the same Gallery ID in a later Save: no framing. |
  | `does not publish a failed crop` | Invalid zoom `1.01` → `400` at the offending frame, no promotion. Force `writeAuditRow` rejection on a crop + reorder + toggle → `500`; `expect(afterPublic).toEqual(beforePublic)` and same for staff, audit count and files; no eviction. A committed `photoCleanup:'unconfirmed'` still returns the new framing and evicts. |
  | `does not touch media when reframing` | For a framing-only Save, `expect(galleryAfter).toEqual(galleryBefore)` on response bytes and original object bytes, retaining the same URLs; no media PUT/delete. Keep stale-removal, unauthorized, max-five and concurrent whole-Save cases green. |
  | `parses legacy and framed RPC bodies` | Assert exact outbound `frames` including omission vs `null`. Strict GET and Save wrappers parse old bodies and framed bodies, reject malformed framing and unexpected keys. Unframed public bodies remain byte-compatible with #382. |

- [✅] **Run red.** Verify `docker exec sevendays-test-db-5433 pg_isready -U postgres -d sevendays_test` succeeds, then run the commands below. Expect missing storage or lost framing on readback, not a database or build failure.

  ```bash
  TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/sevendays_test pnpm --filter @sevendays/api exec vitest run test/home-reel.test.ts test/read-cache.test.ts test/admin-mutation-log.test.ts
  pnpm --filter @sevendays/api-client exec vitest run test/loopback.test.ts
  ```

- [✅] **Generate storage.** Define the columns and check in the Drizzle schema. Run `pnpm --filter @sevendays/db db:generate --name home_reel_framing`; inspect generated migration, journal and snapshot for additive changes only. No hand-edited SQL, backfill or Gallery change.
- [✅] **Implement persistence.** Carry the triple through both levels of `readReel`, staff source branches and public projection. In `saveHomeReel` use the locked `txCurrent` after settings serialization and Gallery locks, before replacing rows. Match Gallery by `galleryPhotoId`, never the regenerated frame UUID; retained uploads by `frameId`; new staged uploads receive only their own setting. Respect Task 2's three write cases. Keep the transactional staff read and audit, then the existing post-commit eviction and retirement boundary.
- [✅] **Run green.** `pnpm build:packages && pnpm --filter @sevendays/api build`, then repeat both red commands. Require exit 0, generated migration applied on disposable Postgres and no regression to #382's cleanup or cache behavior.
- [✅] **Checkpoint Tasks 2–3 together:** `feat: persist per-photo framing through Home Reel Save`. Keep publication on hold until both editions are compatible.

## Task 4: Render the saved focus on both landing editions

**Files:** `apps/landing/src/lib/home-reel.ts:12–38`, `apps/landing/src/lib/home-reel.test.ts`, `apps/landing/src/components/home-reel-playback.tsx:34–105`, `scripts/probe-home-reel.mjs:83–124,281–319`. Preserve the scroll and motion owners at `home-composition.tsx:101–104,160–169` and `apps/landing/src/styles.css:229–251,278–306`.

**Interfaces:** Extend `HomeReelHeroImage` with `framing?: HomeReelFraming`. Keep `resolveHomeReel(reel: HomeReel | null, fallback: HomeReelHeroImage): ResolvedHomeReel` and the playback props unchanged. Use `projectCover` from Task 2, natural image size and the actual visible hero box, not the viewport or a fixed aspect.

- [✅] **Write `preserves framing in static and rotating resolution`.** For photo `{id,photoUrl,title:'Studio',framing:a}` from Task 3, expect `lead` to equal `{id,src:photoUrl,alt:'Studio',framing:a}` for Off or On with one eligible photo. On with two photos yields `expect(frames.map(p => p.framing)).toEqual([a,b])` in order. Null/empty/read failure uses the untouched built-in; missing framing adds no field. Assert no input mutation.
- [✅] **Extend the landing probe.** Use a local asymmetric image with a visible off-center marker instead of the existing 1×1 for these cases. At 390×844 and 1280×720, check static and rotating framing, reorder, Reset and resize without reload. Independently measure marker position against expected covered edges/center within one CSS pixel after motion settles. Verify no uncovered strip. Check the unframed first rotating image at 50% / 20%, static at 100% / 50%. Exercise normal and reduced motion, cached image load, active image failure, pause/resume, five-second advance and edition links.
- [✅] **Run red.** `pnpm --filter @sevendays/landing exec vitest run src/lib/home-reel.test.ts` and `node scripts/probe-home-reel.mjs --checkout . --port 3000`. Expect missing saved focus in resolution or wrong marker placement.
- [✅] **Implement.** Pass framing through the resolver. Leave the default and built-in rendering paths intact. For framed photos measure the untransformed box with `ResizeObserver` and natural dimensions at load or already-complete mount; skip zero-size boxes and clean up on image change/unmount. Render the centered, scaled image with the projected offset in a clipped box. Isolate placement from the outer motion transforms; keep opacity, alt, error handling and the existing keyed playback lifecycle.
- [✅] **Run green.** Repeat the two red commands and `pnpm --filter @sevendays/landing typecheck`. Require all exits 0. Repeat the probe in the prepared v1 checkout at handoff.
- [✅] **Checkpoint:** `feat: render adaptive framing on the homepage reel`.

## Task 5: Let staff try and apply framing without publishing

**Files:** `apps/admin/src/lib/home-reel-state.ts:17–107,168–237,345–384` and `home-reel-state.test.ts`; `apps/admin/src/components/settings/home-reel-card.tsx:216–348,388–424,475–509,595–666,808–813,902–1115,1201–1204,1354–1358`; new `apps/admin/src/components/settings/ReelFramingDialog.tsx`; `apps/admin/package.json`, `pnpm-lock.yaml`, `scripts/probe-home-reel-upload.mjs:86–107,393–443` and its existing workflow cases.

**Interfaces:**
- Keep `HomeReelDraft = SaveHomeReelInput`. `draftFromReel(reel: AdminHomeReel): HomeReelDraft` carries effective values (absent = default). `applyReelFraming(draft: HomeReelDraft, rowId: string, next: HomeReelFraming | null): HomeReelDraft` is immutable. `reelSaveInput(draft: HomeReelDraft, baseline: HomeReelDraft): SaveHomeReelInput` emits only framing differences against the seeded baseline by source-prefixed ID, not index. All non-framing fields still form a complete Save.
- `ReelFramingDialog({src, alt, initial, mode, onApply, onCancel})` uses `src: string`, `alt: string`, `initial: HomeReelFraming | null`, `mode: 'static' | 'rotating' | 'inactive'`, `onApply: (value: HomeReelFraming | null) => void`, `onCancel: () => void`. Mount by current row identity. Only the card owns draft mutations and Save.

- [✅] **Pin draft behavior first.** Reuse `a` and `b` from Task 3. Test `marks only effective changes dirty`: equal copied values and setting then resetting an originally default photo yield `expect(isHomeReelDraftDirty(draft, baseline)).toBe(false)`; a changed focal point alone yields `true`. In `sends only explicit framing edits`, unchanged retained frames omit the key even on reorder; edited/new frames send `a`; resetting saved `a` sends `null`. Assert removal acknowledgements survive and unknown row IDs are no-ops.
- [✅] **Pin identity and eligibility.** `restores the draft by source identity` expects `[b,a]` after swapping Gallery and upload, `a` after removing and repicking the same Gallery photo, and `b` plus edited alt after reel-only Undo. A successful removal Save clears the remembered value; a new upload with identical bytes starts unframed. A retained hidden Gallery row keeps its setting and slot but never leads. With one eligible frame and rotation On, only that frame uses the static default.
- [✅] **Add browser cases to the existing upload probe.** Use an asymmetric local JPEG with a marked subject for staged, retained and Gallery cases. Keep its existing auth, request recorder, redirect protection, cleanup and no-unexpected-write assertions. For identical fixture dimensions and framing, measure the image beneath the guides against Task 4's expected marker positions at matching box sizes, not screenshots of different-sized layouts.

  | Case | Required browser evidence |
  | --- | --- |
  | `try-without-publishing` | **Adjust framing** opens by keyboard. Focus stays inside and returns to the trigger. Arrow keys move the image, not the sortable row; pointer drag works. **Zoom** exposes min 1, max 3, step 0.05 and a visible multiplier. Cancel, Escape or dismiss discards only this session, including Reset. No PUT or dirty change from open, switching previews or cancel. |
  | `preview-parity` | Both labelled previews update live with noninteractive text/button guides. Edit from each, switch repeatedly, resize, then reopen: the underlying focus and zoom do not drift. The inactive layout shows the same subject as near center as possible, not identical edges. No scale animation; no motion under reduced motion. Narrow screens stack without clipping actions. |
  | `apply-reorder-and-reset` | Run for Gallery and reel-only photos. Apply, reorder, remove and restore by both supported paths. No publication until one Home Reel Save. After Save/refetch the same photo is framed. Reset + Apply previews the correct default immediately; Save sends `null` and the next GET omits framing. Reset + Cancel keeps the prior crop. |
  | `availability-and-retry` | A hidden retained pick with a preview can be framed but remains **Not public**. Pending upload, unavailable image and active Save disable editing. Bound staged preview is editable before its first Save. Force Save failure: live fixture unchanged, draft retained. Retry commits once, reseeds, and clears dirty state. Neither framing nor reset writes Gallery or uploads image bytes again. |

- [✅] **Run red.** `pnpm --filter @sevendays/admin exec vitest run src/lib/home-reel-state.test.ts` and the admin probe below should fail on lost framing or missing **Adjust framing**, not staff authentication.
- [✅] **Implement draft transitions.** Compare values rather than object identity. Keep removed Gallery edits by photo ID in draft-only memory until committed reseed; retain the full edited reel-only row in existing Undo. Preserve dirty/open work across refetches, and never apply to a replacement row if the target disappeared. Keep pending object URL lifetime, stale-removal safeguards, errors, committed cleanup warnings and deferred refetch handling. Call `saveAdminHomeReel` once using `reelSaveInput` only from Home Reel Save.
- [✅] **Adopt the verified package.** Only with Task 1 evidence, run `pnpm --filter @sevendays/admin add --save-exact react-easy-crop@6.2.5` in the feature checkout. Inspect the manifest/lockfile diff; reject unrelated upgrades. Use the shared `@sevendays/ui/components/dialog` via a local wrapper that removes opening **and** closing scale with scoped styling. No change to the primitive, direct Base UI dependency or server rendering of the cropper.
- [✅] **Implement the editor.** Put **Adjust framing** outside the drag grip. Enable it for previewable rows, including retained hidden photos and bound uploads. Disable it while saving, pending or missing an image, without clearing existing framing. Stage changes inside the modal; **Reset** sets the working copy to default, **Apply framing** updates only the draft, and **Cancel**, Escape or dismissal discards it. Reuse the draft's eligible order for lead and mode. Refresh the card's lead image and reel thumbnails from draft framing, leaving the Gallery picker alone.
- [✅] **Connect both preview shapes.** Use representative Phone 390×844 and Desktop 1280×720 viewports with the hero's `82vh` minimum height as the reference, not a fixed promise. Show approximate lower-left copy/button guides based on `apps/landing/src/components/home-composition.tsx:160–204`, without interactive links. Use one active cropper and one projected preview, both visible; let **Phone** and **Desktop** switch the editing surface. Explain that visible edges vary. Show inactive placement without implying publication.

> **Owner override (2026-12-14):** the owner chose ONE preview at a time with a very noticeable Phone/Desktop switcher, superseding the "both visible" wording above. The spec and progress handoff record the ruling.
- [✅] **Protect the chosen point.** On first real input from default, seed from the active preview's visible center. Preserve existing focus on zoom; change only moved axes on pan. Ignore automatic mount, measurement and layout-switch callbacks. Use the Task 2 projection for both surfaces, with keyboard pan and the stepped slider as the zoom authority. Preserve focus trap/return and separate keyboard drag and framing events.
- [✅] **Run green.** Repeat the draft tests and browser probe, then `pnpm --filter @sevendays/admin typecheck`. Require exit 0, all existing upload cases green, no unexpected requests and screenshots at both widths for owner review.
- [✅] **Checkpoint:** `feat: preview and apply per-photo Home Reel framing`. Keep the verified dependency, UI and caller together.

## Local browser setup (Tasks 1, 4 and 5)

- [✅] Use only disposable worktrees, loopback fixtures and `sevendays_test`. Install Chromium once if missing with `pnpm exec playwright install chromium`. Run one probe at a time; the admin and main landing probes share ports 3000/13000. Never run DB-resetting tests against the browser's auth DB while the probe is using it.
- [✅] For admin, verify the disposable DB as in Task 3. Run `DATABASE_MIGRATE_URL=postgres://postgres:postgres@127.0.0.1:5433/sevendays_test pnpm --filter @sevendays/db db:migrate`. In the isolated checkout only, use an ignored `apps/admin/.env.local` with `DATABASE_URL` equal to that disposable URL, `API_URL=http://127.0.0.1:13000`, `BETTER_AUTH_URL=http://localhost:3000` and a fresh local `BETTER_AUTH_SECRET`. Never copy primary secrets. Preserve and restore any existing file byte-for-byte.
- [ ] Provision a disposable login in a terminal with `pnpm --filter @sevendays/admin create-staff --email reel-framing@local.test --name "Framing Probe" --role staff`. Supply the password interactively. Start `pnpm --filter @sevendays/admin dev`; export `ADMIN_EMAIL` and `ADMIN_PASSWORD` privately for the probe. Run Task 1's command or `node scripts/probe-home-reel-upload.mjs --base-url http://localhost:3000 --fixture-port 13000` for Task 5. Record named results, not credentials. Stop owned processes and remove temporary secrets in cleanup. The fixture replaces API/media persistence, not auth or Task 3's DB tests.
- [✅] Landing probes start their own dev server and fixture. From the implementation checkout run `node scripts/probe-home-reel.mjs --checkout . --port 3000`. Apply the app/package slice locally to a dedicated v1 worktree based on current `origin/v1`, without moving shared branches. Use the same frozen setup there. Run `node scripts/probe-home-reel.mjs --checkout "$V1_WORKTREE" --port 3001` with `V1_WORKTREE` set to that checkout's absolute path. Require both exits 0 with the same framing cases and edition-specific CTAs intact.

## Settled Verification and Handoff

- [✅] Record the approved playback-mode interpretation in the spec at lines 31, 96 and 121 and in the #383 handoff. Update `docs/progress.md:10,31` only as implementation lands; distinguish locally verified work from deployed behavior. Keep the rollout hold visible. Require `node scripts/em-dash-sweep.mjs check` to exit 0.
- [✅] Reconcile all writers, inspect generated migration and lockfile scope, then run `graphify update .` after code changes. Run the settled gate once: `pnpm build:packages && pnpm --filter @sevendays/api build && TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/sevendays_test pnpm check`. Require exit 0 before committing. Revalidate affected checks after repairs.
- [✅] Attach commands, exit codes, edition SHAs, spike decision and browser evidence separately from the root gate. Keep the plan, spec and probe tooling on main; record the ADR-0015 pick/split in the PR and `docs/agents/v1-picks.md` at merge. Tick completed steps `- [✅]`.
- [ ] **Staff hold, not a feature flag:** under separate release authorization, apply the additive migration once to the shared DB. Verify both editions' API writers preserve omitted framing, both admin clients accept framed responses, and both landing readers accept new and legacy bodies **before the first custom framing Save**. Old strict readers reject even a new null field; old writers can erase crops. Do not roll back to incompatible readers/writers after first use. If readiness is uncertain, keep staff on hold. No release or content action is authorized by this plan.

  _2026-12-14: migration 0019 was applied to the shared DB and both editions were deployed with the release (PR #395, v1 pick `79759c7`); the first custom framing Save remains owner-held._
