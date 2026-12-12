# Gallery-backed Homepage Lead (#380) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let Site staff deliberately save or clear one public Gallery photo as the static homepage lead on both editions.

**Architecture:** A separate, ordered Postgres collection holds Gallery references; fresh public reads resolve live eligibility and expose only publishable frames. A session-gated, audited Save edits the collection independently of Site settings, while each edition resolves the same cached public read to one static image.

**Tech Stack:** Drizzle/Postgres, Hono RPC, shared Zod and `@sevendays/api-client`, TanStack Start/Query, Vitest, existing Chromium browser verification.

**Spec:** [`docs/specs/2026-12-12-homepage-reel-cms-spec.md`](../../specs/2026-12-12-homepage-reel-cms-spec.md), slice 1 ([#380](https://github.com/jeius/sevendays/issues/380)).

## Global Constraints

- “Both editions ship with rotation Off and an empty saved list, with no seeding of the old automatic picks, no automatic padding, and no automatic selection from the Gallery.”
- “The reel is modeled as its own ordered collection with a dedicated public read. The Site settings singleton and the Gallery wire shapes are left alone.”
- “Staff and admin access goes through the shared API client, the only supported path from the frontends to the API.”
- “The Home Reel card is saved independently, with its own Save separate from the rest of Site settings. Nothing publishes until that Save succeeds, and a successful Save is audited under the existing conventions.”
- “Public reads follow the normal transparent 60-second cache backstop, with invalidation requested on a committed reel Save and on relevant Gallery changes, and public reel responses never expose raw keys.” Use ADR-0025; do not add a longer landing cache.
- “Picking a photo confers no Gallery ownership and changes nothing about the Gallery original.” No media operations on a reel Save; existing Gallery-owned delete still retires its object after commit (ADR-0019).
- “If the reel read fails, the homepage falls back to the built-in static lead and otherwise stays healthy; the saved reel is never rewritten by a failed read.”
- “No new component test harness is introduced.” Keep browser evidence separate under ADR-0022. Automated tests require no real bucket. Actual rollout and initial production curation are not part of implementation.
- No separate hero field, rotation toggle/reorder (#381), reel-only upload (#382), or framing (#383). No changes to edition-specific CTAs. The ordered read can represent five frames; this slice's Save accepts zero or one.

## Review Focus

1. A previously selected photo becomes uncategorized after the picker loads: Save rejects the stale choice, but visibility-only Gallery edits never erase a saved pick (Task 1).
2. The audit insert fails after changing the slot: the old lead and audit history survive and no eviction is requested (Task 1).
3. A deactivated category is not a deactivated photo: existing Gallery AR3 eligibility still applies (Task 1).
4. The API answers 200 with an invalid reel payload: the client rejects it and the homepage still renders its existing fallback and other sections (Tasks 2 and 4).
5. Staff lose the Save request, or the Gallery changes while a draft is open: the independent editor preserves the draft, not an optimistically published state (Task 3).

---

## File Map and Contracts

| Unit | Files and responsibility |
| --- | --- |
| Storage and validation | `packages/db/src/schema/{home-reel,index}.ts` and generated migration/snapshot/journal; `packages/types/src/{home-reel,gallery,audit,index}.ts` and tests. Storage is not Site settings. |
| API | `apps/api/src/services/{home-reel,gallery,read-cache}.ts`, `routes/{home-reel,admin-home-reel,v1,admin}.ts`; request, cache, gate, log, and schema inventory tests under `apps/api/test/`. |
| RPC | `packages/api-client/src/{index,routes/home-reel,routes/admin}.ts`; the existing `test/{mock-api,loopback.test}.ts` validates the envelope on both channels. |
| Admin | `apps/admin/src/lib/{admin.functions,cms-queries,home-reel-state,home-reel-state.test}.ts` and `components/settings/{settings-screen,home-reel-card}.tsx`; separate card, saved snapshot, and draft. `lib/audit/filters.ts` follows the shared audit enum in Task 1. |
| Landing | `apps/landing/src/lib/{api.functions,home-reel,home-reel.test}.ts`, `src/routes/index.tsx`, `src/components/home-composition.tsx`; dedicated loader leg, pure resolution, one lead image. |
| Handoff | `docs/progress.md`; post-merge `docs/agents/v1-picks.md` ledger. Browser notes go on #380 or its implementation PR, not in the scheduled smoke suite. |

**Wire contracts** (`packages/types/src/home-reel.ts`, exported from the barrel; use strict objects, UUIDs for IDs, absolute URLs for `photoUrl`):

```ts
type HomeReelFrame = { id: string; photoUrl: string; title: string | null };
type AdminHomeReelFrame = HomeReelFrame & { galleryPhotoId: string; isPublic: boolean };
type HomeReel = { rotationEnabled: boolean; frames: HomeReelFrame[] };
type AdminHomeReel = { rotationEnabled: boolean; frames: AdminHomeReelFrame[] };
type SaveHomeReelInput = { galleryPhotoIds: string[] };
```

`homeReelSchema` and `adminHomeReelSchema` bound `frames` to five, ordered by position on the server. `saveHomeReelSchema` requires `galleryPhotoIds` with max length one (`[]` clears; `[galleryPhotoId]` sets/replaces), so duplicates, multiple slots, omitted field, and stray `rotationEnabled` are not valid writes. Empty response on both channels: `{ rotationEnabled: false, frames: [] }`. In #380 every read returns `rotationEnabled: false`; #381 adds persistence and control without changing the public type. No position or storage key on the wire.

**Setup for implementation:** From a clean branch containing the spec, run `pnpm install --frozen-lockfile`, `pnpm build:packages`, and `docker compose up -d db` for the **local** API-test database. The Vitest global setup migrates and truncates `sevendays_test`; never point it at shared or production data. Rebuild packages/API declarations when the wire changes before checking RPC consumers.

### Task 1: Ordered collection, audited Save, and cache

**Files:** Storage, validation, and API rows in the file map, plus `apps/admin/src/lib/audit/filters.ts` for enum exhaustiveness. New tests: `packages/types/src/home-reel.test.ts`, `apps/api/test/home-reel.test.ts`. Extend `packages/types/src/audit.test.ts`, `apps/api/test/helpers/truncate.test.ts`, and `apps/api/test/{read-cache,admin-gate,admin-mutation-log}.test.ts`; reuse `apps/admin/src/lib/audit/filters.test.ts`.

**Interfaces:** `readHomeReel(db: Database, env: Pick<Env, 'MEDIA_PUBLIC_BASE_URL'>): Promise<HomeReel>`; `readAdminHomeReel(db, env): Promise<AdminHomeReel>` (same parameter types); `saveHomeReel(db, env, audit: AuditActor, input: SaveHomeReelInput): Promise<AdminCreateResult<AdminHomeReel>>`. Hono: `GET /api/v1/home-reel`, and `GET`/`PUT /api/v1/admin/home-reel`.

- [ ] **Step 1: Write the failing schema/request/cache pins.** Use the site-settings request harness (`testEnv`, `signUpSession`, `app.request`) with a regular staff session, a public Gallery fixture, an inactive fixture, and an active uncategorized fixture. Use `loadGalleryFixtures` or insert derivative fixture rows through Drizzle. Pin these assertions:

  ```ts
  // home-reel.test.ts (types): strict, bounded, slice-1 Save is set or clear
  expect(saveHomeReelSchema.safeParse({ galleryPhotoIds: [] }).success).toBe(true);
  expect(saveHomeReelSchema.safeParse({ galleryPhotoIds: [galleryId] }).success).toBe(true);
  expect(saveHomeReelSchema.safeParse({ galleryPhotoIds: [galleryId, galleryId] }).success).toBe(false);
  expect(saveHomeReelSchema.safeParse({ galleryPhotoIds: [galleryId, otherId] }).success).toBe(false);
  expect(saveHomeReelSchema.safeParse({ galleryPhotoIds: ['invalid'] }).success).toBe(false);
  expect(saveHomeReelSchema.safeParse({}).success).toBe(false);
  expect(saveHomeReelSchema.safeParse({ galleryPhotoIds: [], rotationEnabled: true }).success).toBe(false);
  expect(homeReelSchema.safeParse({ rotationEnabled: false, frames: sixFrames }).success).toBe(false);

  // home-reel.test.ts (API): route observations, all from actual request responses
  expect(emptyPublic).toEqual({ rotationEnabled: false, frames: [] });
  expect(emptyAdmin).toEqual(emptyPublic);
  expect(savedPublic.frames).toEqual([{ id: savedFrameId, photoUrl, title }]); // exact, no keys
  expect(savedAdmin.frames[0]).toMatchObject({ galleryPhotoId: galleryId, isPublic: true });
  expect(clearedPublic).toEqual(emptyPublic);
  expect(galleryRowAfterClear).toEqual(galleryRowBeforeSave);
  expect(bucketDelete).not.toHaveBeenCalled(); // pick and clear
  expect(auditRowsForSave).toEqual([expect.objectContaining({
    entity: 'home-reel', entityId: null, action: 'update', actorEmail, requestId,
  })]);
  ```

  Extend `admin-gate` with unauthenticated GET and malformed PUT → 401; extend `admin-mutation-log` with one successful `PUT` `home-reel` line, `entityId: null`. In the request suite, cover unknown UUID, inactive, and uncategorized Save inputs (each 400 with `['galleryPhotoIds', '0']`, same public payload and no reel audit). Replace an eligible first pick with another and assert no old ID in the public reply. After saving an eligible pick, deactivate then reactivate it via Gallery PUT: fresh public read changes to empty and back, staff read still has the same saved ID with `isPublic: false` in between. Repeat visibility loss by unsetting `categoryId`; deactivating only its category leaves the photo public. Gallery DELETE returns 204, removes the reference from staff/public reads, and calls only the existing Gallery-owned bucket cleanup. Seed out-of-insertion-order slots and assert eligible frames arrive in position order with gaps omitted. Separately make `writeAuditRow` reject once on a valid replacement (Vitest partial module seam, otherwise real writer); assert 500, old frame still saved/public, and no audit delta or eviction. In `read-cache.test.ts`, use the injected store to assert the first GET fills, second GET hits, and staff GET bypasses; successful Save/clear evict `/api/v1/home-reel`, photo mutations evict both gallery/reel paths, and 400/500 don't evict. Pin `PUBLIC_READ_TTL_SECONDS === 60` with the existing store/header seam. Bump the explicit table inventory from 24 to 25 and assert `home_reel_frames` is included.
- [ ] **Step 2: Run to verify red.** `pnpm --filter @sevendays/types exec vitest run src/home-reel.test.ts src/audit.test.ts` and `pnpm --filter @sevendays/api exec vitest run test/home-reel.test.ts test/read-cache.test.ts test/admin-gate.test.ts test/admin-mutation-log.test.ts test/helpers/truncate.test.ts` → nonzero for the missing contract/routes/table, not a database or setup failure.
- [ ] **Step 3: Implement schemas and storage.** Export `homeReelFrames` (`home_reel_frames`): UUID `id` default random primary key; integer `position` with unique constraint and `1..5` check; nonnull unique `galleryPhotoId` FK to `galleryPhotos.id` with `ON DELETE CASCADE`. No seed or rotation-setting row. Add `home-reel` to `auditEntitySchema` and `'home-reel': 'Home Reel'` to the exhaustive `AUDIT_ENTITY_LABELS` in the same commit. This collection-level mutation uses action `update`, `entityId: null`, and `summary: null` on set and clear. Export `isGalleryPhotoPublic(photo: Pick<GalleryPhoto, 'isActive' | 'categoryId'>): boolean` from the existing Gallery types module (active and categorized). In `services/gallery.ts` export the matching `publicGalleryPhotoFilter()` Drizzle predicate and reuse it on both public reads; don't join to active categories for eligibility.
- [ ] **Step 4: Generate the migration.** `pnpm --filter @sevendays/db db:generate` → exit 0, one new `0016_*.sql` plus corresponding snapshot/journal changes, only the new table/check/uniques/FK, no data change. Do not hand-edit generated files.
- [ ] **Step 5: Implement service, routes, and cache wiring.** Public read joins the Gallery photo, applies `publicGalleryPhotoFilter()`, sorts ascending by position, and projects `id`, resolved `photoUrl`, `title`. Staff read omits the filter and adds source ID/`isPublic`. Resolve URLs through `resolveMediaUrl`; preserve the Gallery invariant that a missing resolved URL is an error, not a raw-key or null image response. Save opens one transaction: for a nonempty input lock the referenced photo `FOR UPDATE`, check `isGalleryPhotoPublic`, and reject missing/ineligible before slot/audit writes with a `400` validation detail at `['galleryPhotoIds', '0']` (`Choose a public Gallery photo.`). Upsert the first position (`position = 1`) for set, or delete that position for clear; materialize the staff read in the transaction before the final audit insert. An error after writes must throw and roll back. Neither Save path touches Gallery rows or media. Mount chained routes on `v1.ts`/`admin.ts`; `requireSession` runs before parsing; successful PUT returns 200, the staff response, and the normal `logAdminMutation` event. Add `home-reel` to the public cache allowlist and admin eviction map; extend `gallery-photos` eviction without changing Gallery-category eviction (AR3 plus the referenced-category delete guard). Keep existing best-effort eviction and the 60-second TTL.
- [ ] **Step 6: Verify green.** Run `pnpm build:packages && pnpm --filter @sevendays/api build` so Vitest and Task 2 consume the updated workspace exports. Rerun Step 2 (exit 0); additionally include `test/public-reads.test.ts` and `test/site-settings.test.ts` in the API command to protect unchanged contracts. Run `pnpm --filter @sevendays/admin exec vitest run src/lib/audit/filters.test.ts` → exit 0 for audit label exhaustiveness.
- [ ] **Step 7: Commit.** Stage the task's named paths and generated migration artifacts only; commit `feat(api): persist and serve the homepage reel`.

### Task 2: Typed public and staff API-client methods

**Files:** RPC row in the file map, plus `packages/api-client/test/typing.test.ts`. No application callers yet.

**Interfaces:** `ApiClient.homeReel.get(): Promise<HomeReel>`; `ApiClient.admin.homeReel.get(): Promise<AdminHomeReel>` and `.update(input: SaveHomeReelInput): Promise<AdminHomeReel>`.

- [ ] **Step 1: Add failing loopback and typing pins.** Add the three routes to the mock Hono chain, stub a public payload plus a staff payload with an ineligible retained pick, and cover clear and malformed 200s. Pin `expect(await client.homeReel.get()).toEqual(publicPayload)`, `expect(await client.admin.homeReel.get()).toEqual(staffPayload)`, `expect(await client.admin.homeReel.update({ galleryPhotoIds: [] })).toEqual(emptyReel)`, and assert the mock receives the exact clear JSON. For read and write schema checks use invalid URL, invalid staff `isPublic`, and a public frame with `r2Key`; pin `.rejects.toBeInstanceOf(ZodError)` on malformed 200s, and retain the existing `ApiClientError` envelope on a staff 400. In `typing.test.ts`, pin `expectTypeOf(client.homeReel.get).returns.toEqualTypeOf<Promise<HomeReel>>()` and the corresponding `Promise<AdminHomeReel>` on both staff methods.
- [ ] **Step 2: Run to verify red.** `pnpm --filter @sevendays/api-client exec vitest run test/loopback.test.ts test/typing.test.ts` → nonzero for absent wrapper methods.
- [ ] **Step 3: Implement the wrappers.** Add RPC methods using the rebuilt `AppType` and `unwrap` with the matching shared Zod response schema on all three success paths. Assemble them in `src/index.ts` and `routes/admin.ts` beside the Site settings precedent. Do not introduce direct frontend fetches.
- [ ] **Step 4: Verify green.** Rerun Step 2 → exit 0; `pnpm --filter @sevendays/api-client typecheck` → exit 0.
- [ ] **Step 5: Commit.** Stage the named API-client paths; commit `feat(api-client): add typed homepage reel methods`.

### Task 3: Independent Home Reel card and Gallery picker

**Files:** Admin row in the file map.

**Interfaces:** `fetchAdminHomeReel` server function → `AdminHomeReel`; `saveAdminHomeReel({ data: SaveHomeReelInput })` → `AdminMutationResult<AdminHomeReel>`; `adminHomeReelQuery.all()` key `['admin', 'home-reel']`; `HomeReelCard()`; `homeReelDraftFromRead(read: AdminHomeReel): string | null`, `buildHomeReelSavePayload(draftId: string | null): SaveHomeReelInput`, and `eligibleHomeReelPhotos(photos: GalleryPhoto[]): GalleryPhoto[]`.

- [ ] **Step 1: Review rendered prototypes before styling.** Load `prototype` and `ui-ux-pro-max`, plus `design`/`design-system`/`ui-styling` as relevant. Render two card/picker variants with fixture data, empty and already-picked states, at desktop and narrow widths in both themes. Ask the owner to choose/react before implementing the composition. Show the independent Save/clear affordance and the shared-editions message in each variant.
- [ ] **Step 2: Add failing Node seam pins.** In `home-reel-state.test.ts`, pin `expect(homeReelDraftFromRead(emptyReel)).toBeNull()`, `expect(homeReelDraftFromRead(retainedNonpublicRead)).toBe(galleryId)`, `expect(buildHomeReelSavePayload(galleryId)).toEqual({ galleryPhotoIds: [galleryId] })`, `expect(buildHomeReelSavePayload(null)).toEqual({ galleryPhotoIds: [] })`, and `expect(eligibleHomeReelPhotos([publicPhoto, inactivePhoto, uncategorizedPhoto])).toEqual([publicPhoto])`. In `cms-queries.test.ts`, pin the new key, distinct from Site settings, and `staleTime` of `300_000`.
- [ ] **Step 3: Run to verify red.** `pnpm --filter @sevendays/admin exec vitest run src/lib/home-reel-state.test.ts src/lib/cms-queries.test.ts` → nonzero for missing state/query functions.
- [ ] **Step 4: Implement the approved card.** Use session-scoped server functions and the existing Site settings mutation error envelope; use `adminGalleryQueries.photos()` for the picker, filter with `isGalleryPhotoPublic`, and refresh Gallery and saved reel data when opening the picker. Mount the card beside `<SiteTab />` inside the Site branch of `settings-screen.tsx` so neither card's read failure hides the other. Use `Home Reel`, `Choose from Gallery`, `Clear`, `Save`, and `Saving…`; state that the same reel serves both editions. Show which committed photo leads or that the built-in photo leads; mark an already saved choice and label a retained hidden pick `Not public`, explaining that it returns automatically if made public again. Selection and clear change only the draft. Disable Save when unchanged or pending; on failure show the house field/error feedback, preserve draft, and don't update the committed snapshot. On success only update the reel query and reseed its draft. Let background reads update the committed snapshot without overwriting a dirty draft. Keep support for managing multiple or reordered hidden slots in #381.
- [ ] **Step 5: Verify green.** Rerun Step 3 → exit 0. Demonstrate failure handling and Save isolation in Task 4's browser pass, not via a new DOM harness.
- [ ] **Step 6: Commit.** Stage the named admin paths and `cms-queries.test.ts`; commit `feat(admin): add independent Home Reel editor`.

### Task 4: Static landing lead and delivery verification

**Files:** Landing and handoff rows in the file map. The existing Gallery read stays wired for the homepage gallery wall/viewer.

**Interfaces:** `getHomeReel` server function → `HomeReel`; `loadHomeReel(read: () => Promise<HomeReel>): Promise<HomeReel | null>`; `resolveHomeReelLead(reel: HomeReel | null, fallback: { src: string; alt: string }): { src: string; alt: string }`; `HomeCompositionProps.homeReel: HomeReel | null`.

- [ ] **Step 1: Replace the legacy auto-pick pins with failing static/fallback assertions.** In `home-reel.test.ts`:

  ```ts
  expect(resolveHomeReelLead(curated, hero)).toEqual({ src: photoUrl, alt: title });
  expect(resolveHomeReelLead(untitled, hero)).toEqual({
    src: photoUrl, alt: 'Studio gallery photograph',
  });
  expect(resolveHomeReelLead({ rotationEnabled: false, frames: [] }, hero)).toEqual(hero);
  expect(resolveHomeReelLead(await loadHomeReel(rejectedRead), hero)).toEqual(hero);
  expect(resolveHomeReelLead(twoEligibleInOrder, hero)).toEqual({ src: firstUrl, alt: firstTitle });
  ```

  Use the existing `hero` fixture shape; empty covers clear and eligibility loss (server pins in Task 1). Pin `loadHomeReel` resolving `null` on both a rejected transport and an API-client parse rejection; no Gallery argument or write dependency.
- [ ] **Step 2: Run to verify red.** `pnpm --filter @sevendays/landing exec vitest run src/lib/home-reel.test.ts` → nonzero for missing static resolution functions.
- [ ] **Step 3: Implement the loader and static render.** Add a `getHomeReel` server function using `getApiClient().homeReel.get()`. As an independent leg of the existing `/` loader `Promise.all`, call `loadHomeReel(() => getHomeReel())` and return its result alongside settings; pass it from `Route.useLoaderData()` to the composition. No Suspense read or second client cache for this leg. Replace the Gallery auto-pick mapper, reel timer, progress, and pause/resume UI with a single lead image resolved from `frames[0]` or the built-in `HERO_PHOTO`/`HERO_PHOTO_ALT` (`/photos/cover_photo.jpg`, `Photographer holding a Canon DSLR by the studio window (the studio’s own photo)`). Use `title ?? GALLERY_ALT_FALLBACK` and the shipped lead placement (`object-right`). Don't hide the lead's alt from assistive technology. Keep the existing layout, unrelated motion/sections, and each edition's CTAs.
- [ ] **Step 4: Verify green and update progress.** Rerun Step 2 → exit 0. Update `docs/progress.md` with shipped slice scope, the rollout gate, and deferred ticket IDs; don't mark browser/release checks green without evidence. Run `graphify update .` after code changes per repo rules. After all writer changes are reconciled, run `pnpm check && pnpm build` from root → both exit 0. Inspect relevant diffs and report exact commands, statuses and logs; don't update visual baselines to hide a layout regression.
- [ ] **Step 5: Commit.** Stage the named landing paths and progress update; commit `feat(landing): render the shared static homepage lead`. Keep generated graph cache/query noise out of the commit.
- [ ] **Step 6: Verify the Save/clear journey separately from `pnpm check`.** Use Chromium and an **isolated, disposable preview dataset** shared by the main and v1 preview readers and one admin/API pair, with a fixture Gallery image and ordinary staff credentials. Use a temporary split-pick build on a scratch branch for the v1 preview; do not move the `v1` ref. Apply the generated migration to that database before deploying preview Workers. Keep the existing browser suite read-only on deployed studio data (`e2e/README.md`, ADR-0022). If isolated targets or credentials aren't available, report this browser gate blocked rather than mutate live data or claim it passed. Record URLs/build SHAs, expected vs. actual image URL/alt, and evidence for:

  1. On both previews: initial built-in image and alt, no controls or advance after the old five-second interval, otherwise healthy home and original edition-specific CTA.
  2. In Settings → Site: edit a Site settings draft and pick a fixture in Home Reel; check both homes before Save (unchanged). Force one failed Save in Chromium by blocking its server-function request; verify draft retained and homepage unchanged. Restore requests and use the reel's Save. Both freshly loaded editions show the same selected URL/alt; the Site settings draft persists in the editor but its public field is unchanged. Confirm the successful Save in owner Audit Log evidence.
  3. On the same fixture, emulate failure of only the landing reel API read at the preview service binding (not the Gallery read), verify the built-in lead and working other home sections on fresh loads, restore that read and verify the saved pick still leads. Clearing without saving doesn't publish; then Save clear and check the built-in hero on both. Confirm the Gallery row and original asset URL/bytes are unchanged after picking and clearing. Do not assume cross-edge invalidation is immediate; record convergence within the 60-second cache policy.
- [ ] **Step 7: Carry the post-merge release gate to the owner.** Follow `docs/agents/v1-picks.md`: `node scripts/v1-triage.mjs <main-squash-sha>`, content pass, then the `git cherry-pick -x` split as required; preserve booking-free CTA/route hunks, pick the shared API/editor/resolver/tests/migration, and leave planning and browser artifacts main-only. Require `pnpm check && pnpm build` on v1 and an exit-0 absence audit (`node scripts/audit-v1-absence.mjs v1 --repo ~/Projects/sevendays-v1-seed`); verify private v1 deployment, teaser skip in that run, and record the ledger. On approved rollout, migrate the shared deployment DB before the new API/readers, and keep the live collection empty until API read and **both edition readers** are deployed and verified. Only then tell staff they can first Save a live pick. No seeding or live publishing by the implementation agent.
