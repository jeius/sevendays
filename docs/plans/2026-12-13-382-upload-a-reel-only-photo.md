# Upload a Reel-Only Photo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking; tick a completed step as `- [✅]` (never plain `[x]`).

**Goal:** Let staff upload a JPEG with alt text, publish it through the independent Home Reel Save, and use it as the single static lead on both editions without adding it to Gallery.

**Architecture:** Use the existing staff presign and browser PUT flow. Home Reel Save verifies and promotes staged uploads, then binds the internal committed keys to frame-owned records in the existing audited transaction. The public projection keeps its existing wire shape; Save attempts to retire removed reel-owned files only after commit and reports unconfirmed cleanup separately from publication.

**Tech Stack:** Zod, Hono RPC, Drizzle/Postgres, R2 media service with recording fixtures, React/TanStack Start, Vitest, standalone loopback Playwright.

**Spec:** [Homepage Reel CMS, slice 3](../specs/2026-12-12-homepage-reel-cms-spec.md); ticket [#382](https://github.com/jeius/sevendays/issues/382), parent [#358](https://github.com/jeius/sevendays/issues/358). Builds on #380 and the ordered reel from the [#381 plan](2026-12-13-381-enable-and-reorder-homepage-reel.md).

## Global Constraints

- “JPEG of at most 10 MiB with a required alt description” through the “existing session-gated media presign, verify, and commit topology under a new dedicated media purpose.” The browser gets a staging key; `commitUpload` returns the final key to its authorized service caller for binding. Do not add a commit endpoint, change the presign response, or add JPEG decoding. Keep the signed content-type and stored size/type checks.
- “The dedicated public reel response carries no raw storage keys.” Keep `HomeReel` strict and wire-compatible with both editions: resolve keys to URLs and project only `id`, `photoUrl`, and `title` per frame. For a reel-only frame, `title` carries its stored alt description into the existing landing resolver; Gallery titles and fallback alt are unchanged.
- “The Site settings singleton and the Gallery wire shapes are explicitly unchanged. Staff and admin traffic uses the shared API client, the only supported frontend-to-API path.” A reel-only upload has no Gallery row or ownership. Separately staged uploads are never deduplicated by content.
- One ordered list of up to five slots shared by both editions. Mix uploads and Gallery picks in any order; hidden retained Gallery picks still use a slot. No automatic replacement, padding, or selection. Keep the current rotation rules and edition-specific calls to action.
- Publication requires the independent atomic, audited Home Reel Save. An upload, verification, or pre-commit Save failure does not change the published reel or its existing files. Use the current `tmp/` expiry for abandoned staging objects. No final-object scavenger; never delete a promoted file on an uncertain transaction outcome.
- **Approved cleanup clarification:** If the Save commits but removal cleanup fails or cannot be confirmed, the new reel stays published. Show “The reel was updated, but photo cleanup couldn’t be confirmed.” instead of the normal Save confirmation, and log the cleanup failure. Do not roll back the committed Save or retry it automatically. Keep commit-triggered public cache eviction and the ADR-0025 60-second backstop. No durable cleanup retries in #382.
- “No new component test harness is introduced.” No new dependencies, real bucket writes, deployment, production migration, or CMS publication. #383 owns framing. Main-only plan and probe tooling stay out of the v1 artifact; follow ADR-0015.

## Review Focus

1. A retirement delete fails after commit: the new scene remains live, cache eviction and audit still occur, and the editor shows a cleanup warning, not `Saved.` (Tasks 2 and 3).
2. Audit rolls back after promotion: the old scene and every old file survive; no retirement or cache eviction occurs (Task 2).
3. Save retains or reorders a saved upload: keep its frame ID and stored object. A stale ID cannot resurrect a removed object (Task 2).
4. Identical bytes arrive with distinct staging keys: promote to distinct final keys and retire only the removed frame's file (Tasks 1 and 2).
5. The public reel has one uploaded frame while rotation is On: both editions render one static image with the supplied alt and no playback controls (Task 3).

---

## File Map

| Responsibility | Paths |
| --- | --- |
| Media purpose and verification | `packages/types/src/media{,.test}.ts`, `apps/api/src/services/media{,.test}.ts`, `apps/api/test/media-routes.test.ts` |
| Mixed write contract, frame ownership, projection, cleanup | `packages/types/src/home-reel{,.test}.ts`, `packages/db/src/schema/home-reel.ts`, generated `packages/db/migrations/`, `apps/api/src/services/home-reel.ts`, `apps/api/src/routes/admin-home-reel.ts`, `apps/api/src/observability/events.ts` |
| Request and RPC pins | `apps/api/test/{home-reel,admin-gate,admin-mutation-log,read-cache}.test.ts`, `apps/api/test/helpers/r2-stub.ts` (if extending the delete fixture), `packages/api-client/src/routes/admin.ts`, `packages/api-client/test/{loopback.test,mock-api}.ts` |
| Admin editor | `apps/admin/src/lib/home-reel-state{,.test}.ts`, `apps/admin/src/lib/admin.functions.ts`, `apps/admin/src/components/settings/home-reel-card.tsx`; reuse `apps/admin/src/lib/cover-upload.ts` |
| Landing and handoff evidence | `apps/landing/src/lib/home-reel.test.ts`, `scripts/probe-home-reel.mjs`, new `scripts/probe-home-reel-upload.mjs`, `docs/progress.md` |

## Task 1: Add a dedicated Home Reel media purpose

**Files:** `packages/types/src/media.ts:15-85`, `packages/types/src/media.test.ts`, `apps/api/src/services/media.ts:29-41,78-186`, `apps/api/src/services/media.test.ts`, `apps/api/test/media-routes.test.ts`.

**Interfaces:**
- Add `home-reel-photo` to `MediaPurpose` and map it to `home-reel` in `FINAL_PREFIXES`. The existing presign response remains `{key, uploadUrl}` with a `tmp/<uuid>.jpg` key. `commitUpload(bucket, { stagingKey, purpose: 'home-reel-photo' })` keeps its existing result union and promotes to `home-reel/<uuid>.jpg`.
- Keep `MEDIA_UPLOAD_CAP_BYTES = 10 * 1024 * 1024`, the non-logo JPEG policy, and the existing presign session gate. No change to other purpose prefixes or callers.

- [ ] **Write red media pins.**

  | Test | Assertions |
  | --- | --- |
  | `accepts only JPEG for the reel purpose` | `expect(mediaPresignRequestSchema.safeParse({ purpose: 'home-reel-photo', contentType: 'image/jpeg' }).success).toBe(true)`; `image/png` and `image/webp` give `false`. Staff route fixture returns the existing presign shape for JPEG and `400` for PNG; unauthenticated gets `401`. |
  | `promotes two identical reel JPEGs to distinct keys at the cap` | Stub two different staging keys with identical body/metadata and HEAD size `10485760`. Both commits succeed; both keys match `/^home-reel\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$/`, `expect(a.finalKey).not.toBe(b.finalKey)`, each promoted object keeps JPEG metadata, and the stub records deletion of both staging keys. |
  | `rejects invalid staging metadata without promoting` | For HEAD size `10485761` or stored `image/png`, `expect(result).toMatchObject({ok:false, reason:'cap_violation'})`, `expect(puts).toHaveLength(0)`, and the stub deletes the invalid staging object. A missing staging object returns `not_found`; a final key returns `foreign_key` and is not deleted. |

- [ ] **Run red:** `pnpm --filter @sevendays/types exec vitest run src/media.test.ts`, then `TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/sevendays_test pnpm --filter @sevendays/api exec vitest run src/services/media.test.ts test/media-routes.test.ts`. Start the disposable `sevendays-test-db-5433` container first if needed. Expected: the new purpose is rejected or cannot promote to the new prefix. Do not accept a setup failure as red.
- [ ] **Implement** the enum and prefix entry; reuse existing presign, HEAD validation, promotion, and staging cleanup. No route or public response change.
- [ ] **Run green:** refresh shared exports with `pnpm build:packages`, then run both red commands again. Expected: exit 0, including existing purpose pins and the unchanged session gate.
- [ ] **Commit:** `feat: add a dedicated Home Reel media purpose`.

## Task 2: Publish mixed reel frames through one Save

**Files:** `packages/types/src/home-reel.ts:8-59` and its tests; `packages/db/src/schema/home-reel.ts:27-41` and generated migration/snapshot/journal; `apps/api/src/services/home-reel.ts:17-203`, `apps/api/src/routes/admin-home-reel.ts:14-25`, `apps/api/src/observability/events.ts:47-81`; request tests and fixtures in the file map; `packages/api-client/src/routes/admin.ts:594-608` and RPC fixtures; `apps/admin/src/lib/{admin.functions.ts:330-354,home-reel-state.ts:8-56,home-reel-state.test.ts}`, `apps/admin/src/components/settings/home-reel-card.tsx:120-701`.

**Interfaces:**
- Replace `SaveHomeReelInput` with strict `{ rotationEnabled: boolean; frames: HomeReelSaveFrame[] }`, at most five entries in staff order. Define `HomeReelSaveFrame` as strict alternatives `{source:'gallery'; galleryPhotoId:string}`, `{source:'reel-upload'; stagingKey:string; alt:string}`, `{source:'reel-only'; frameId:string; alt:string}`. Reuse the lowercase UUID and staging-key schemas; trim alt and reject empty/whitespace-only values. Reject repeated Gallery IDs, staging keys, or saved reel-only IDs; the second occurrence's field gets the validation issue. Saved reel-only IDs refer only to currently bound reel-only frames, not Gallery frame IDs.
- `AdminHomeReel.frames` stays ordered; its strict Gallery shape is the current frame plus `source:'gallery'`. Its reel-only shape is `{id:string; photoUrl:string; title:string; source:'reel-only'; isPublic:true}`, with `title` equal to the saved description. Neither shape exposes storage keys. `HomeReel.frames` stays `{id, photoUrl, title: string | null}` with no source discriminator.
- `homeReelFrames` keeps its ID, position bounds/uniqueness, and Gallery FK with cascade. Make `galleryPhotoId` nullable and add nullable `reelPhotoKey` and `reelPhotoAlt`; require exactly one complete source: a Gallery FK with both reel fields null, or no Gallery FK and a unique, non-null reel key plus nonblank alt. Preserve existing rows and uniqueness across non-null Gallery IDs. Keep the ID and key stable for retained reel-only frames.
- `saveHomeReel(db, env, audit, input: SaveHomeReelInput): Promise<AdminWriteFailure | {ok:true; row:AdminHomeReelSaveResult}>`; its env now includes `MEDIA_BUCKET`. `adminHomeReelSaveResultSchema` extends the staff read schema with `photoCleanup: 'complete' | 'unconfirmed'`. `admin.homeReel.update(input): Promise<AdminHomeReelSaveResult>` parses that result; GET continues returning `AdminHomeReel`. Both committed outcomes return HTTP `200` so cache eviction and mutation logging follow publication; only `complete` gets the normal editor Save confirmation. `saveAdminHomeReel` forwards the result through its existing success data branch.
- Keep `HomeReelDraft = SaveHomeReelInput`. `draftFromReel(reel: AdminHomeReel): HomeReelDraft` maps saved reel-only `id/title` to `frameId/alt`; `reorderHomeReelDraft(draft, activeId: string, overId: string): HomeReelDraft` moves either source with stable, source-prefixed editor row IDs. Keep transient file/preview/upload status out of the Save payload. Reuse `uploadCover(file, presignAdminCoverUpload, onStatus, 'home-reel-photo')` with the existing server function adapter.

- [ ] **Write red contract, fixture, and editor-state pins.** Update the #381 fixtures to the new ordered write contract without dropping their Gallery, audit, concurrency, or staff-gate assertions.

  | Test | Assertions |
  | --- | --- |
  | `parses mixed Home Reel writes` | `expect(saveHomeReelSchema.parse({rotationEnabled:false, frames:[gallery, {...upload, alt:'  Studio portrait  '}, retained]}).frames).toEqual([gallery, {...upload, alt:'Studio portrait'}, retained])`. `safeParse(...).success` is `false` for six frames, a repeated reference of each source, blank/missing alt, a final key passed as `stagingKey`, an extra key, or a non-boolean flag. An empty list still parses. |
  | `publishes and retains reel uploads without Gallery ownership` | With two byte-identical staging fixtures, Save upload A alone; `expect(publicFrame).toEqual({id,photoUrl,title:'Studio portrait'})` and verify Gallery records/originals unchanged. Save `[gallery, retainedA, uploadB]` and reorder/edit A; assert exact order and updated alt in both GETs, A's ID/URL stable, B's URL distinct, one audit row per Save, no raw-key properties or temporary-key values, and zero Gallery writes/deletes. |
  | `rejects bad references and verification before publication` | Missing staging object, over-cap or wrong stored type, stale saved reel ID, and newly ineligible Gallery ID return `400`; `expect(afterPublic).toEqual(beforePublic)` and compare admin read, audit count, and old bucket objects. With known invalid references, `expect(puts).toHaveLength(0)` even if an upload is listed first. Unauthenticated GET/PUT remain `401`. |
  | `retires only departed reel-owned keys after commit` | Remove an uploaded frame and a Gallery pick in one Save, retain a second upload. From the bucket delete hook read via a separate DB request: the committed reel already omits the departed frames and audit exists. `expect(finalDeletes).toEqual([removedUploadKey])`; retained and Gallery originals still exist. A later Save referencing the retired frame ID returns `400`. |
  | `rolls back an audited mixed Save without retiring live files` | Mock `writeAuditRow` rejection as in `home-reel.test.ts:509-520`; submit a changed toggle/list with a staged upload and a removal. Assert `500`, exact prior staff/public reads, audit count unchanged, `expect(finalDeletes).toEqual([])`, no reel eviction, and the previous live file still present. A promoted-but-unbound new file is outside the DB rollback per the approved cleanup scope. |
  | `reports unconfirmed cleanup after publication` | Reject an owned final-key delete with the stub. Assert `200`, `expect(body.photoCleanup).toBe('unconfirmed')`, both reads show the committed scene, one audit row and one mutation event, reel eviction requested, and a sanitized retirement failure logged. Other departed keys still get attempted. Normal committed Saves return `'complete'`. |
  | `preserves RPC and editor source identity` | Loopback: `expect(rawPutBody).toEqual({rotationEnabled,frames})`; GET parses the read schema, PUT parses both cleanup outcomes, and a malformed cleanup result fails parsing. Editor-state: `draftFromReel(reel).frames` preserves mixed order/alt, namespaced reorder does not mutate input, hidden Gallery rows remain ineligible, and `isHomeReelDraftDirty` detects alt-only changes. |

- [ ] **Run red:** use the commands below. Expected: the new contract is rejected or the mixed ownership/cleanup assertions fail on the Gallery-only baseline. Fix unrelated fixture/setup failures before proceeding.

  ```bash
  pnpm --filter @sevendays/types exec vitest run src/home-reel.test.ts
  TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/sevendays_test pnpm --filter @sevendays/api exec vitest run test/home-reel.test.ts test/admin-gate.test.ts test/admin-mutation-log.test.ts test/read-cache.test.ts
  pnpm --filter @sevendays/api-client exec vitest run test/loopback.test.ts
  pnpm --filter @sevendays/admin exec vitest run src/lib/home-reel-state.test.ts src/lib/cover-upload.test.ts
  ```

- [ ] **Implement contracts and frame ownership.** Generate the migration with `pnpm --filter @sevendays/db db:generate --name home_reel_upload`; inspect generated SQL, journal and snapshot for preservation of existing Gallery picks and the two valid source shapes. In `readReel`, keep the one-snapshot settings/frame query; include reel-only rows while preserving the existing Gallery eligibility predicate, ordering and missing-key invariant. Resolve URLs at read time. Use the exact existing strict public frame projection.
- [ ] **Implement the Save and cleanup boundary.** Check known invalid references before promotion, verify/promote new staging objects with the existing media service, and do not hold the DB transaction during bucket I/O. Inside the transaction keep the settings-upsert serialization point and sorted Gallery locks; revalidate references against locked/current state, capture departed reel-owned keys, persist toggle and positions together, and preserve retained reel-only IDs and keys. Materialize the staff read and write the existing `home-reel` audit row before commit. After commit attempt all departed-key deletes; on rejection set `photoCleanup:'unconfirmed'` and emit one sanitized retirement warning per failed attempt through the media log seam, with no keys or underlying error text. Issue the normal mutation event and cache eviction for either committed outcome. Map expected pre-commit errors to the existing field-path `400` envelope.
- [ ] **Implement the editor.** On execution load `prototype` and `ui-ux-pro-max`; give the owner rendered variants of the new controls without reopening the approved behavior. In Settings > Site keep **Choose from Gallery** and add **Upload to Reel** with required **Alt description**. Block upload until alt is nonblank and a draft slot is available; a pending upload reserves a slot and blocks Save until it is ready or abandoned. Show the staged preview and let staff edit the draft alt; the uploaded row is not published by PUT. Reuse ordering and the shared five-slot count; never evict a frame automatically. For a published reel-only row marked for removal, show “If you save this removal, you’ll need to upload this photo again to add it back to the reel.” inline until Save or undo; no modal. Undo is draft-only and cannot exceed the cap. An ordinary pre-commit failure retains the draft and shows the existing error; if staging is gone on retry, staff can remove and reupload that draft frame. On either committed result reseed the editor/cache from the returned snapshot; on `unconfirmed` show only the approved cleanup warning and do not resubmit. Leave the independent Site Save alone.
- [ ] **Run green:** `pnpm build:packages && pnpm --filter @sevendays/api build`, apply the generated migration to the disposable test DB through the API test setup, then repeat all red commands. Also run `pnpm --filter @sevendays/admin typecheck` against the rebuilt RPC types. Expected: all exit 0, including the existing concurrent Save and Gallery-only regression pins.
- [ ] **Commit the contracts and editor together:** `feat: publish reel-only homepage photos from Home Reel Save`. Do not land the new required write contract ahead of its callers.

## Task 3: Verify the upload workflow and static lead locally

**Files:** `apps/landing/src/lib/home-reel.test.ts`, `scripts/probe-home-reel.mjs:1-16,97-127,281-319,558-577`, new `scripts/probe-home-reel-upload.mjs`, `docs/progress.md`. Keep the existing `resolveHomeReel` and playback implementation unless a pin proves it needs to change.

**Interfaces:**
- `resolveHomeReel(reel: HomeReel | null, fallback: HomeReelHeroImage): ResolvedHomeReel` consumes the unchanged public frame shape. `node scripts/probe-home-reel.mjs --checkout <path> --port <port>` keeps its existing CLI.
- `node scripts/probe-home-reel-upload.mjs --base-url http://localhost:3000 --fixture-port 13000` drives the main-edition admin dev server using `ADMIN_EMAIL` / `ADMIN_PASSWORD` for disposable local staff. The fixture API lives at `127.0.0.1:<fixture-port>`; print named cases and fail nonzero on any mismatch. Do not print credentials or auth headers.

- [ ] **Pin landing resolution.** For `photo = {id,photoUrl,title:'Studio portrait'}`, assert `expect(resolveHomeReel({rotationEnabled,frames:[photo]}, fallback)).toEqual({mode:'static',lead:{id,src:photoUrl,alt:'Studio portrait'}})` for both booleans. Run `pnpm --filter @sevendays/landing exec vitest run src/lib/home-reel.test.ts`. The single-frame unit pin may already pass by design; do not change the resolver to manufacture red. The API/loader browser checks must still prove the wiring.
- [ ] **Add local browser cases.** Extend the #381 loopback landing probe with the uploaded-frame public fixture and assert one hero image with the supplied `alt` and `src`, no playback controls, and unchanged edition links. Build the admin probe with Chromium and a recording `node:http` fixture API behind the actual admin server's `API_URL`. Serve the existing Site/Gallery reads (include a nonempty Gallery fixture) and staff reel GET/PUT; assert the body of `POST /api/v1/admin/media/presign` and a forwarded staff authorization header. Return a loopback signed-PUT substitute and handle browser PUT and CORS `OPTIONS`. Fail on unexpected writes or any non-loopback API or media target. Stop the owned fixture server in `finally`. The stub stands in for media/persistence in this probe only; Task 2 tests the real Save service.

  | Browser case | Required observation |
  | --- | --- |
  | Alt and staging | Blank alt blocks upload. With `Studio portrait` and the local JPEG fixture, presign sends `home-reel-photo`/`image/jpeg`, fixture receives the JPEG PUT, preview appears, and both the public fixture body and Save request count remain unchanged until Save. |
  | Save and identity | Save sends precisely one staged frame with its description. The persisted response reseeds the row and contains only a resolved photo URL, not a raw-key field. The public fixture returns exactly the strict public body consumed by the landing probe. |
  | Removal and failure | Remove the published row, see the approved inline warning, then undo to restore the draft and clear the warning without issuing a Save. Remove it again and click Save. A forced pre-commit error leaves the public fixture and draft intact. A subsequent `unconfirmed` result updates the published fixture, reseeds the editor, and shows the approved cleanup warning without a normal Save confirmation or a repeat PUT. |
  | Gallery originals | Gallery fixture readback, including original and thumbnail URLs, is deep-equal before/after staging, Save, and removal. No write reaches any Gallery route. |

- [ ] **Run the admin probe with an isolated auth DB.** Verify `docker exec sevendays-test-db-5433 pg_isready -U postgres -d sevendays_test`. Apply migrations with `DATABASE_MIGRATE_URL=postgres://postgres:postgres@127.0.0.1:5433/sevendays_test pnpm --filter @sevendays/db db:migrate`. Use the #294 checksum/restore pattern for `apps/admin/.env.local`: record `sha256sum`, temporarily point `DATABASE_URL` to that DB and `API_URL` to `http://127.0.0.1:13000`, restore byte-for-byte in cleanup, and verify the checksum. Provision a throwaway local staff user with `pnpm --filter @sevendays/admin create-staff --email reel-probe@local.test --name "Reel Probe" --role staff` (interactive password); start `pnpm --filter @sevendays/admin dev`. Run the admin probe command above and stop the admin process before the landing leg. Require exit 0 with each named browser case and no unexpected writes. No real API or R2 credentials needed for this probe.
- [ ] **Run the landing probe for both editions.** Prepare the implementation branch and a disposable v1 worktree with the slice applied locally; do not push, deploy, or move a shared branch. Install Chromium once if needed with `pnpm exec playwright install chromium`; use the repo setup commands in each checkout. Run `node scripts/probe-home-reel.mjs --checkout . --port 3000` and `node scripts/probe-home-reel.mjs --checkout <v1-worktree-with-slice> --port 3001` from the implementation checkout against identical fixture cases. Both commands and the focused resolver test must exit 0. Record edition SHAs, tested case output, and stub/media limitations separately from the standard gate.
- [ ] **Checkpoint:** update `docs/progress.md` with what is implemented and verified locally, what remains undeployed, and #383 as separate work. Commit tests and evidence with `test: verify reel-only uploads and the static lead`.

## Settled Verification and Handoff

- [ ] Record the approved post-commit cleanup clarification in #382 and the spec before implementation handoff: an unconfirmed storage deletion is not a failed database Save and must not cause restoration or a normal Save confirmation.
- [ ] Work in repo-local implementation worktrees per `AGENTS.md`; keep this plan main-only. Reconcile writers and update Graphify after code changes with `graphify update .`.
- [ ] Once reconciled, run one settled root gate: `pnpm build:packages && pnpm --filter @sevendays/api build && TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/sevendays_test pnpm check`. Require exit 0; re-run affected focused checks if edits follow. Keep local browser evidence separate from the root gate and deployed smoke (ADR-0022).
- [ ] Record the ADR-0015 v1 pick/split in the eventual PR and `docs/agents/v1-picks.md` at merge time. Both editions' readers must be rollout-ready before staff use the new purpose with shared live content. This plan authorizes no release, deployment, production migration or content change.
