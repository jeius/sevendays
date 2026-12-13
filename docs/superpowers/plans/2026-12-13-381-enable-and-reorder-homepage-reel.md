# Enable and Reorder the Homepage Reel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let staff curate up to five Gallery frames and publish their order and rotation setting from the independent Home Reel card, with identical reel behavior on both editions.

**Architecture:** Keep the existing reel collection and add a reel-owned singleton for rotation; save both in one audited transaction and read both from one database snapshot. Admin keeps an ordered draft until Save succeeds. Landing resolves the eligible CMS frames before restoring the shipped playback controls.

**Tech Stack:** Zod, Hono RPC, Drizzle/Postgres, React/TanStack Start, existing admin dnd-kit, Vitest, standalone Playwright.

**Spec:** [`docs/specs/2026-12-12-homepage-reel-cms-spec.md`](../../specs/2026-12-12-homepage-reel-cms-spec.md), slice 2 ([#381](https://github.com/jeius/sevendays/issues/381)); slice 1 ([#380](https://github.com/jeius/sevendays/issues/380)) is the implementation baseline.

## Global Constraints

- “The Site settings singleton and the Gallery wire shapes are explicitly unchanged. Staff and admin traffic uses the shared API client, the only supported frontend-to-API path.”
- “Nothing seeds it, pads it, or auto-selects from the Gallery.” Do not reset #380 selections when adding this slice.
- “Public caching follows the normal transparent 60-second backstop, with invalidation requested on committed reel Saves and on relevant Gallery changes, per ADR-0025.”
- “The dedicated public reel response carries no raw storage keys.” Gallery originals and edition-specific calls to action are untouched.
- “No new component test harness is introduced.” Keep the local browser probe separate from `pnpm check` and deployed smoke/visual suites.
- No new dependencies, reel-only uploads (#382), crop/framing, production migration execution, deployment, or initial curation. Both edition readers must be verified before staff first publish; follow the [v1 pick discipline](../../agents/v1-picks.md).

## Review Focus

- Legacy #380 frames with no toggle row still read Off and keep their lead — Task 1 migration-compatibility pin.
- A newly chosen photo loses eligibility before Save; reject the write without stripping an already-saved hidden pick — Task 1 route pins and Task 2 draft pin.
- Deleting the final Gallery pick while On does not clear rotation; the empty reel renders the built-in still — Tasks 1 and 3.
- A reordered list and flipped toggle both roll back when audit fails — Task 1 real-Postgres rollback pin.
- An image fails after playback advances; show the built-in still and stop playback for that page visit without writing anything — Task 3 browser pin.

---

## File Map

| Responsibility | Paths |
| --- | --- |
| Write contract, schema, migration | `packages/types/src/home-reel{,.test}.ts`, `packages/db/src/schema/home-reel.ts`, generated `packages/db/migrations/0017_*` and `meta/` |
| Ordering, eligibility, atomicity, audit and cache pins | `apps/api/src/services/home-reel.ts`, `apps/api/test/{home-reel,read-cache,admin-mutation-log}.test.ts`, `apps/api/test/helpers/truncate.test.ts` |
| RPC contract pins | `packages/api-client/test/{loopback.test,mock-api}.ts`; existing admin/public routes and API client wrappers stay in place |
| Draft editor and accessible reorder | `apps/admin/src/lib/home-reel-state{,.test}.ts`, `apps/admin/src/components/settings/home-reel-card.tsx` |
| Landing resolution, playback and local browser evidence | `apps/landing/src/lib/home-reel{,.test}.ts`, `apps/landing/src/components/home-composition.tsx`, new `apps/landing/src/components/home-reel-playback.tsx`, new `scripts/probe-home-reel.mjs`, `docs/progress.md` |

## Task 1: Atomically save the toggle and ordered Gallery picks

**Files:** `packages/types/src/home-reel.ts:26–47` and `packages/types/src/home-reel.test.ts`; `packages/db/src/schema/home-reel.ts:13–27`, generated migration/snapshot/journal; `apps/api/src/services/home-reel.ts:20–130`, `apps/api/test/{home-reel,read-cache,admin-mutation-log}.test.ts`, `apps/api/test/helpers/truncate.test.ts`; `packages/api-client/test/{loopback.test,mock-api}.ts`.

**Interfaces:**
- Update `SaveHomeReelInput` to `{ rotationEnabled: boolean; galleryPhotoIds: string[] }`, strict. IDs are UUIDs, ordered, unique, and bounded at **0–5**; the toggle must be present and not coerced. Keep `HomeReel` and `AdminHomeReel` read schemas as-is.
- Export `homeReelSettings` for `home_reel_settings` from the existing DB schema file and barrel, with a fixed `id = 1` enforced by PK and check constraint, and non-null boolean `rotationEnabled` defaulting to `false`. No row is inserted by migration.
- Keep `readHomeReel(db, env): Promise<HomeReel>`, `readAdminHomeReel(db, env): Promise<AdminHomeReel>`, and `saveHomeReel(db, env, audit, input: SaveHomeReelInput): Promise<AdminHomeReel>`. The existing `admin.homeReel.update(input)` and `homeReel.get()` client wrappers consume the updated contract.

- [ ] **Write red contract pins** in `packages/types/src/home-reel.test.ts`. Replace the slice-1 limit with `accepts zero through five unique UUIDs and a strict boolean toggle`: for each length `0..5` and toggle `false`/`true`, `expect(saveHomeReelSchema.parse(body)).toEqual(body)`. In `rejects missing and non-boolean toggles, duplicates, malformed IDs, and six picks`, assert `expect(saveHomeReelSchema.safeParse(body).success).toBe(false)` for each input, plus an unknown extra key.
- [ ] **Write red request pins** in `apps/api/test/home-reel.test.ts` (use `setupFixtures`, `save`, `auditRows`, and real Gallery writes); update its Save helper to accept the whole new input. Replace the old single-position concurrency assertion with a complete-payload assertion. Pin:

  | Test | Assertions |
  | --- | --- |
  | `reads legacy picks with rotation Off until the first toggle Save` | Insert legacy frame rows without settings. Both GETs return `{ rotationEnabled: false }` and the selected frame. A new empty DB reads Off and empty. |
  | `saves the ordered list and toggle together, including On with no picks` | Save five public fixtures in reverse input order, then reorder two adjacent rows with rotation Off: both GETs return the requested order and flag; five picks survive Off. Save On with `[]`: both GETs return `{ rotationEnabled: true, frames: [] }`. Each successful Save records one `home-reel` audit row. |
  | `retains hidden picks but rejects a newly ineligible or missing photo` | Deactivate or uncategorize a saved pick, then Save the same membership with a flipped flag: succeed; admin still returns its slot and `isPublic: false`, public omits it and advertises the saved flag even if no frames are eligible. Saving a new inactive, uncategorized or deleted pick returns 400; public order/flag and audit count are unchanged. Reactivate the saved photo through Gallery: it returns at the same relative position with no reel Save. |
  | `deletes a Gallery pick without changing the toggle or survivor order` | Delete a middle pick: admin and public omit it; remaining IDs/URLs appear in relative order; first eligible leads. Delete the last remaining pick: `{ rotationEnabled: true, frames: [] }`. Removing a pick via reel Save leaves the Gallery original and Gallery record alone. |
  | `rolls back both toggle and order if audit fails` | Save an initial snapshot, force the existing audit-writer rejection, then submit a different order and flag. Assert non-2xx, both GET bodies equal the prior snapshots, and no added audit row or requested reel eviction. |
  | `serializes concurrent first Saves as whole payloads` | Submit two valid first Saves with different orders and flags, concurrently. Assert both succeed and final read matches one complete payload, not a mixture; exactly one singleton row and two audit rows exist. |

  Extend the existing public projection and cache pins: no `galleryPhotoId` or raw keys in public frame data; committed reel Save and Gallery eligibility/deletion request `/api/v1/home-reel` eviction; the TTL remains 60 seconds. Update valid Save payloads in `apps/api/test/read-cache.test.ts:348` and `apps/api/test/admin-mutation-log.test.ts:338–339` to include `rotationEnabled: false`; leave the pre-validation staff-gate rejection pin alone. In `packages/api-client/test/loopback.test.ts:402–425`, assert that the raw request sends both keys, valid responses parse, and an invalid toggle is rejected; update the Save handler in `packages/api-client/test/mock-api.ts` to echo the parsed flag in its staff read shape.
- [ ] **Run the red tests.** Start disposable Postgres with `docker start sevendays-test-db-5433` and `docker exec sevendays-test-db-5433 pg_isready -U postgres -d sevendays_test`; set `TEST_DATABASE_URL` inline on API runs, never to a live DB. Run:

  ```bash
  pnpm --filter @sevendays/types exec vitest run src/home-reel.test.ts
  TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/sevendays_test pnpm --filter @sevendays/api exec vitest run test/home-reel.test.ts test/read-cache.test.ts
  ```

  Expected: validation fails on the new Save shape and route pins reject multi-pick/toggle bodies or fail because the singleton is not defined yet. Do not proceed past unrelated fixture/setup failures.
- [ ] **Implement** the declared Zod input and new settings table, then run `pnpm --filter @sevendays/db db:generate --name home_reel_rotation`. Inspect the generated SQL, snapshot and journal: one singleton table after migration 0016; no data backfill or edits to existing migrations. Update the truncate-table count pin for the additional table.
- [ ] **Implement** `readReel` and `saveHomeReel`. Read toggle and frames in one statement: full-join the singleton to the Gallery-joined frame subquery, with eligibility filtered *inside* the public subquery, and order by frame position. A missing toggle defaults Off; a null-frame row supplies the toggle but no frame. On Save, upsert the fixed settings row first inside the transaction to serialize saves, then lock requested Gallery photos in deterministic ID order and validate their presence and public eligibility (retained picks may be hidden). Use a transactional delete-and-reinsert at positions `1..N` to avoid transient unique-position collisions; leave the existing FK cascade intact. Write the existing `home-reel` audit entry and materialize the staff read before commit. Reuse post-commit eviction and the existing 400 envelope, reporting invalid picks at their input index. Change no Gallery table or route.
- [ ] **Run the green tests.** Refresh workspace type exports with `pnpm build:packages && pnpm --filter @sevendays/api build`; run both red commands again and the focused gates below. Expected: all pass, real Postgres migration applies, and no new cache/route wiring is needed.

  ```bash
  TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/sevendays_test pnpm --filter @sevendays/api exec vitest run test/helpers/truncate.test.ts test/admin-gate.test.ts test/admin-mutation-log.test.ts
  pnpm --filter @sevendays/api-client exec vitest run test/loopback.test.ts
  ```

- [ ] **Checkpoint** the green backend and RPC checks for review. Commit with Task 2: the required toggle and its only application write caller must land together, without a temporary compatibility contract.

## Task 2: Extend the existing Home Reel card

**Files:** `apps/admin/src/lib/home-reel-state.ts:13–25`, `apps/admin/src/lib/home-reel-state.test.ts`, `apps/admin/src/components/settings/home-reel-card.tsx:49–433`. Use `apps/admin/src/components/testimonials/testimonials-screen.tsx:193–211,271–274,672–680` for stacked drag wiring and `apps/admin/src/components/packages/package-editor.tsx:475–510` for *local* reorder behavior. The existing dependencies are in **admin**, so install nothing.

**Interfaces:**
- `type HomeReelDraft = SaveHomeReelInput`; `draftFromReel(reel: AdminHomeReel): HomeReelDraft`; `reorderHomeReelDraft(draft: HomeReelDraft, activeId: string, overId: string): HomeReelDraft`; `isHomeReelDraftDirty(draft: HomeReelDraft, saved: HomeReelDraft): boolean`.
- `firstEligibleReelPick(draft: HomeReelDraft, photos: readonly Pick<GalleryPhoto, 'id' | 'isActive' | 'categoryId'>[]): string | null`; use the shared Gallery predicate. The API remains the final eligibility authority.

- [ ] **Write red draft pins** (`vitest`, no DOM harness). `draftFromReel` keeps a hidden middle pick and the saved flag; for `[A, B, C]`, `reorderHomeReelDraft(draft, C, A).galleryPhotoIds` equals `[C, A, B]`, leaves the incoming draft alone, and is a no-op for unknown/equal IDs; `isHomeReelDraftDirty` distinguishes toggle-only and order-only edits from an equal snapshot; for `[hidden, publicA, publicB]`, `firstEligibleReelPick` returns `publicA` (or `null` when none are eligible).
- [ ] **Run red:** `pnpm --filter @sevendays/admin exec vitest run src/lib/home-reel-state.test.ts` fails on absent or single-pick helpers.
- [ ] **Implement** the draft helpers and reuse the card layout. Add `Rotate the reel on the homepage` (existing Site checkbox), `n of 5`, numbered draft rows, and `Lead` on the first eligible draft row. Explain that Off keeps the list; On at zero uses the built-in still; On at one says `Rotation starts at two eligible frames`; On at two or more follows staff order. Keep the shared-edition note and distinguish live settings from unsaved changes, including toggle-only edits.
- [ ] **Add reorder and picker affordances** within the same card. Use Gallery IDs for React keys and sortable IDs, a single vertical dnd-kit context with a dedicated pointer/keyboard grip, and labelled Move up, Move down, and Remove buttons. Drag and buttons update the same local order; no reorder PUT. Hide nothing from the order list: a retained `Not public` row takes its numbered slot, remains manually movable/removable, is never the lead, and explains that it returns automatically if public again. Only public picks appear in the picker; show draft membership/position, prevent duplicates and cap additions at five including hidden rows. Retire the single-pick Clear affordance in favor of per-row Remove. Disable edits and drag during Save; pointer/touch scrolling outside the grip remains native.
- [ ] **Wire independent Save:** send the draft toggle and ordered IDs once through `admin.homeReel.update`. Reseed clean drafts from refetches and successful responses. On failure keep the draft, show the existing error affordance, and do not report publication. Gallery changes update eligibility without changing draft positions; a stale, newly ineligible pick must not block retaining an already-saved hidden row. No changes to the Site-tab Save.
- [ ] **Run green:** `pnpm --filter @sevendays/admin exec vitest run src/lib/home-reel-state.test.ts`; expect all pins pass. On the local admin, verify mouse and keyboard drag, buttons and grip focus on a narrow card, the Lead and hidden-slot labels, five-pick cap, a toggle-only Save with retained hidden rows, and failure retaining the draft. Record actions and observed results, using disposable fixtures only.
- [ ] **Commit** Tasks 1 and 2 together after checking the admin caller against the rebuilt RPC types (`pnpm --filter @sevendays/admin typecheck`, expected exit 0): `feat: save and reorder the curated homepage reel`.

## Task 3: Render the ordered reel and verify playback on both editions

**Files:** `apps/landing/src/lib/home-reel.ts:9–40`, `home-reel.test.ts`, `apps/landing/src/components/home-composition.tsx:50–70,164–169`, new `home-reel-playback.tsx`, new `scripts/probe-home-reel.mjs`, `docs/progress.md`. Reference #369 at `df13d268390b:apps/landing/src/components/home-composition.tsx:55–72,175–185,235–285`; progress/reduced-motion CSS remains in `apps/landing/src/styles.css:265,290–300`. Keep `routes/index.tsx`'s tolerant reel loader and the separate About/Gallery viewer.

**Interfaces:**
- `type HomeReelHeroImage = { id: string; src: string; alt: string }`; `type ResolvedHomeReel = { mode: 'static'; lead: HomeReelHeroImage } | { mode: 'rotating'; frames: readonly HomeReelHeroImage[] }`.
- `resolveHomeReel(reel: HomeReel | null, fallback: HomeReelHeroImage): ResolvedHomeReel`; `HomeReelPlayback({ reel, fallback }: { reel: ResolvedHomeReel; fallback: HomeReelHeroImage })`. Keep the shipped built-in photo and alt values from `HomeComposition`; use Gallery title then `GALLERY_ALT_FALLBACK` for curated images.

- [ ] **Write red resolver pins**: `expect(resolveHomeReel(null, hero)).toEqual({ mode: 'static', lead: hero })`; assert the same built-in hero and alt for both flags with no eligible frames; On with one eligible frame and Off with multiple resolve statically to the first; On with two or more resolves to `[first, second, …]` in response order, with the pinned title/fallback alt strings. Use a nonconsecutive eligibility case (e.g. the API served `[A, C]`) to assert no padding or sorting; assert the source `frames` are untouched. Keep the read-failure pin.
- [ ] **Run red:** `pnpm --filter @sevendays/landing exec vitest run src/lib/home-reel.test.ts` fails on the absent resolver or missing rotating output.
- [ ] **Implement** the resolver and playback component. Render one static image without controls for Off, On at 0/1, or failed read. For rotating mode start at index zero; reuse #369's 5,000 ms wraparound timer, segmented progress/selection, counter and pause/resume controls (`Show studio frame N`, `Pause studio reel`, `Resume studio reel`). Match the shipped control behavior: segment selection jumps immediately without resetting the interval; Pause clears it and Resume starts a new five-second interval. Under `prefers-reduced-motion: reduce`, do not auto-advance or animate; leave manual selection available. Never inject the built-in photo into the rotating list. An active image error switches to the built-in static still for this page visit and tears down playback; it does not trigger any writes or retry the failed image.
- [ ] **Run green:** `pnpm --filter @sevendays/landing exec vitest run src/lib/home-reel.test.ts` passes. Existing non-reel homepage content and edition-specific calls to action remain unchanged.
- [ ] **Add the local browser probe**, following `scripts/probe-cold-hydration.mjs` (`import { chromium } from '@playwright/test'`). `node scripts/probe-home-reel.mjs --checkout <path> --port <port>` starts a loopback fixture API and the named checkout's landing dev server, runs Chromium through the actual SSR loader, then shuts down all owned processes in `finally`. Set `API_URL` to the stub for the landing process and use `pnpm --filter @sevendays/landing exec dotenv -e <fixture-env-file> -- vite dev --port <port> --strictPort` from that checkout. Serve raw JSON success bodies, not envelopes, for six GETs under `/api/v1`: `site-settings` (match `EMPTY_SITE_SETTINGS` in `packages/types/src/site-settings.ts:59`), `service-packages`, `studio-services`, `testimonials` (each `[]`), `gallery` (`{ categories: [], photos: [] }`), and `home-reel` (`{ rotationEnabled, frames: [{ id, photoUrl, title }] }`). Vary only the reel response; serve local image fixtures including a deliberate 404 and reject unexpected writes. Browser `page.route()` cannot intercept the initial SSR reel request.

  | Probe case | Required observation |
  | --- | --- |
  | Off with multiple, On with none, On with one | Correct first/static image and alt; no slideshow controls; no change past one interval. |
  | On with three frames | First frame and `01 / 03` on load, segmented progress and `02 / 03` at the first five-second advance, then staff-order traversal and wrap. Manual `Show studio frame N` changes the active frame. |
  | Pause/resume | Active frame unchanged for longer than one interval while paused; after Resume advances again. |
  | Reduced motion | Emulate `reduce`; active frame unchanged for longer than one interval; no CSS progression; segment selection still works. |
  | Read/image failure | Failed reel read still renders homepage and built-in photo; a later frame's failed image switches to the same static fallback and removes controls, even past one interval. |

- [ ] **Run the probe on main-edition code and a v1 checkout with this change applied**, against identical local fixtures. From the implementation branch, run `pnpm exec playwright install chromium` if needed, then `node scripts/probe-home-reel.mjs --checkout . --port 3000` and `node scripts/probe-home-reel.mjs --checkout <v1-worktree-with-slice> --port 3001`. Prepare dependencies and built exports in each checkout using the repository setup commands. Expect both probes to exit 0 with named case results. Record edition Git SHAs and commands; do not run against deployed content and do not move any shared branch merely to verify.
- [ ] **Update** `docs/progress.md` with #381 implementation and verified scope; keep #382 and framing as separate slices and distinguish local verification from deployment. **Commit:** `feat: restore curated homepage reel playback`.

## Settled Verification and Handoff

- [ ] After all changes reconcile, build shared exports and API RPC types, then run one root gate: `pnpm build:packages && pnpm --filter @sevendays/api build && TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/sevendays_test pnpm check`. Require exit 0 and lint/format/typecheck/test evidence. Re-run affected checks after any changes.
- [ ] Keep the validated local browser results separate from the root gate. In the eventual PR/pick handoff record the v1 pick/split disposition per ADR-0015 and preserve the first-publication gate: both deployed edition readers ready and verified before staff publish. No release or CMS action is authorized by this plan.
