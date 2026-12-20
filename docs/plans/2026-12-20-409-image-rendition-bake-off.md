# Image Renditions: AVIF vs WebP at Indistinguishable Quality Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking; tick a completed step as `- [✅]`.

**Goal:** Give the owner evidence to choose a width ladder, format set and quality settings for studio photos, or identify exactly why no choice passes.

**Architecture:** A private, disposable study reads owner-approved JPEGs and calls a loopback Worker with one real Cloudflare Images binding. Compare the returned files with their Originals blind, then reveal the delivery and storage costs. Only anonymized findings and the owner's decision survive in GitHub and the spec. This is not the production encoder.

**Tech Stack:** Node 24, `node:test`, scratch-only `sharp@0.35.6`, workspace Wrangler 4.127.1, the Images binding and a local browser. No project dependency changes.

**Spec:** [Image Renditions, D4/D5/D12 and “To confirm in plan”](../specs/2026-12-19-image-renditions-spec.md), [ADR-0030](../adr/0030-image-renditions-derived-at-commit.md), [#409](https://github.com/jeius/sevendays/issues/409) under [#407](https://github.com/jeius/sevendays/issues/407). Baseline: [spec PR #406](https://github.com/jeius/sevendays/pull/406) at `5fb49ae5db6628987de730c00ebad140b9528307`. No predecessor implementation plan; [#408](https://github.com/jeius/sevendays/issues/408) is a separate performance baseline.

## Global Constraints

- “Three to five owner-chosen photos (include dark tones, skin tones and fine texture)”. Use the owner's **existing local archive**, not stock substitutes, the CMS, a live bucket or new uploads. Do not modify the masters. The tracked studio cover is only 2000 px wide.
- The bar is “visually indistinguishable at display size”. The owner judges before seeing format, quality or bytes. No metric, automated check or agent substitutes for that verdict.
- “AVIF is only ever shipped with a WebP fallback per rung (no blank images)”. Compare WebP alone against **complete** AVIF plus complete WebP, never AVIF alone or a partial AVIF ladder.
- “Renditions stay below the Originals they replaced, on library average”. Compare sums on the same approved sample, strictly less than, with all fallback files included. This is a sample estimate, not a library audit. Among eligible choices favor smaller delivery over smaller storage.
- **Two stops:** obtain explicit approval of files, Cloudflare account and capped run before any remote processing; obtain the blind verdict and then the owner's final decision before publishing. Approval to execute this plan is not approval to send photos. No paid overage, unattended retries or new runs.
- Keep inputs, names, paths, embedded metadata, comparison pages, outputs, receipts and tooling out of Git and GitHub. No public endpoint, Worker deployment, production read/write, migration, product code, new test harness in CI, or change to the upload policy. No change to the shared API client or app bindings.
- Leave the per-Save Workers plan check, API compatibility, generation, pruning, backfill and deployed LCP to their respective tickets. Local evidence is neither a deployment nor an ADR-0022 smoke result.

## Review Focus

1. A small or rotated JPEG generates duplicates or a fictitious 3200 px result: pin oriented widths, deduplication and the minimum sample in Task 1.
2. A changed file, stale approval or interrupted run sends extra photos or spends more: prove zero calls outside the approved manifest in Task 2.
3. An AVIF request returns WebP/JPEG, or a missing ICC tag is mistaken for conversion: inspect actual files and compare color controls in Task 2.
4. A narrow phone crops a landscape hero more tightly than its viewport suggests: check rendered coverage and blind comparisons at actual size in Task 3.
5. A winner hides fallback bytes, fails one size or depends on per-photo tuning: exercise the decision rules and the no-winner path in Task 3; preserve them in Task 4.

---

## File Map

| Responsibility | Paths |
| --- | --- |
| Read only: sample provenance, binding precedent | `apps/landing/public/photos/README.md:1-45`, `apps/api/wrangler.toml:25-29`, `apps/api/src/services/media.ts:325-346` |
| Read only: display geometry | `scripts/probe-landing-loading.mjs:176-180`, `apps/landing/src/routes/branches.tsx:36-38`, `apps/landing/src/components/branch-card.tsx:36`, `apps/landing/src/components/home-composition.tsx:75-76`, `apps/landing/src/components/home-reel-playback.tsx:222-259`, `packages/types/src/home-reel-framing.ts:37-39`, `apps/landing/src/lib/viewer.ts:51-90`, `apps/landing/src/components/photo-viewer.tsx:32-85` |
| Disposable, ignored, new | `.scratch/409/` (`S` below): `package.json`, `package-lock.json`, `study.mjs`, `study.test.mjs`, `worker.mjs`, `wrangler.toml`, `private/`, `blind/`, `report/` |
| Durable, main-only | This plan; `docs/specs/2026-12-19-image-renditions-spec.md:49-50,57,97-104` at the evidence checkpoint only; comments on #409 and #407 |

## Task 1: Freeze the sample and the measurement budget

**Files:** Create `S/study.mjs`, `S/study.test.mjs`, `S/private/selection.json`, `S/private/manifest.json` and the two color controls. No tracked changes.

**Interfaces:**
- `rungs(orientedWidth: number): [nominal: number, actual: number][]` returns increasing, distinct widths. Cap each nominal width at the source width; keep the first nominal size reaching the cap.
- `study.mjs shortlist "$ARCHIVE"` lists local candidates privately. `study.mjs freeze` consumes `selection.json` (selected source IDs and coverage tags) and writes the immutable run manifest. Each row has a unique `rowId`, `sourceId`, `kind` (`photo`, `p3`, `cmyk`), source digest, oriented dimensions, Original bytes, nominal and capped target width, requested MIME and quality. Keep the ID-to-path map separate and private.

- [✅] **Prepare the private workspace at execution only.** From a non-main task worktree root set `ROOT="$PWD"; S="$ROOT/.scratch/409"; umask 077`. Run `git check-ignore -v .scratch/409/private/manifest.json` (expect `.gitignore`), then `mkdir -p "$S/private" "$S/report"`. Stop rather than overwrite existing evidence. Have the owner designate `ARCHIVE`; do not search elsewhere.
- [✅] **Check tools.** If the fresh worktree lacks the locked workspace dependencies, use `pnpm install --frozen-lockfile` at execution. Verify `"$ROOT/apps/api/node_modules/.bin/wrangler" --version` reports 4.127.1. In `S` create a private npm package and run `npm install --prefix "$S" --workspaces=false --save-exact --no-audit --no-fund sharp@0.35.6`. Verify only `S` gained a lockfile.
- [✅] **Write the offline pins.** In `study.test.mjs` use `node:assert/strict` for `matrix: cap once` and `matrix: coverage`. Import `rungs` from `./study.mjs` with no command or network side effects.

  ```js
  assert.deepEqual(rungs(640), [[800, 640]])
  assert.deepEqual(rungs(2000), [[800, 800], [1600, 1600], [2400, 2000]])
  assert.deepEqual(rungs(3200), [[800, 800], [1600, 1600], [2400, 2400], [3200, 3200]])
  ```

  An orientation-swapped 4000×2000 JPEG is 2000 wide for this test. For two photos, missing subject coverage, or no genuine 3200-wide input assert `freeze` exits nonzero and writes no manifest.
- [✅] **Run red:** `node --test --test-name-pattern='matrix:' "$S/study.test.mjs"`. Expect missing `rungs` or failed coverage assertions, not a package or path error.
- [✅] **Implement the local shortlist and freeze commands.** Run `node "$S/study.mjs" shortlist "$ARCHIVE"`. Select 3–5 readable studio JPEGs under 20 MB each, covering all three subjects, with at least one oriented width ≥3200. Present private thumbnails and anonymous IDs for selection. No adequate set means stop for different existing originals; never enlarge or silently substitute stock.
- [✅] **Prepare two non-client controls.** Use [Sharp's built-in ICC transforms](https://sharp.pixelplumbing.com/api-output#withiccprofile) to encode the same known color patches as tagged Display P3 RGB and tagged CMYK JPEGs. Use an 800 px test width, verify the input profiles and channel counts by reopening, and save a color-managed sRGB reference from each encoded input. These are controls, not extra photos.
- [✅] **Run green:** repeat the matrix tests, then `node "$S/study.mjs" freeze`. Expect all named tests passing and six rows per distinct width: `image/webp` and `image/avif`, each at `70`, `80`, `90`. Controls use one width each. Maximum **120 photo + 12 control = 132 output requests**, less for fewer or narrower files. Record the actual row count and manifest digest; no remote requests yet.
- [✅] **Owner checkpoint.** Show the selected files, the fact that Cloudflare receives the input bytes including any embedded metadata, the account, remaining allowance, row count, and a conservative upper bound using one chargeable transformation per row. Check [binding billing](https://developers.cloudflare.com/images/optimization/binding/#billing) and [current pricing](https://developers.cloudflare.com/images/pricing/#images-transformed); requests are not a bill. Stop if allowance is unknown or insufficient. Record explicit approval bound to that account, manifest digest and exact maximum calls in `S/private/approval.json`. Nothing to commit.

## Task 2: Measure real formats, bytes and color

**Files:** Create `S/worker.mjs`, `S/wrangler.toml`, `S/private/results.jsonl` and private output files; extend `S/study.mjs` and `S/study.test.mjs`.

**Interfaces:**
- `study.mjs measure` consumes Task 1's approved manifest once. One loopback `POST /one` per approved row carries the JPEG body and its approved width, MIME and quality. Reject unmatched rows and browser-origin requests. No file paths, remote URLs or general-purpose proxy.
- `IMAGES.input(stream).transform({width}).output({format, quality})` returns a `Promise<ImageTransformationResult>`; inspect `contentType()` and `response()` as well as the decoded output. `results.jsonl` joins to the manifest by row ID and adds status, returned MIME, detected format, decoded dimensions, byte count, profile/color finding, and any error or substitution. Preserve raw bytes locally, not just headers.

- [✅] **Write the offline red cases** `capture: approval`, `capture: substitution`, `capture: color` using a fake transport. Assert `calls === 0` for absent approval, changed account/digest/source bytes, exhausted cap or a second attempt at a started row. A 3200 AVIF request returning a valid 3200 WebP is `substituted`, never AVIF. A MIME/decoder mismatch, failed decode or wrong width is `invalid`. Untagged output without matching reference colors is `unresolved`, not proven sRGB.
- [✅] **Run red:** `node --test --test-name-pattern='capture:' "$S/study.test.mjs"`. Expect missing guards or classification, never a real binding call.
- [✅] **Implement the isolated transport and recorder.** Make the Worker loopback-only, accessible to the local driver with a private one-run token. Use a scratch config with `main = "worker.mjs"`, the repo compatibility date and only `[images]` with `binding = "IMAGES"` and `remote = true`. Do not load the API config, its secrets or its R2 binding. Reserve each row in a private ledger before dispatch. Record failures without automatic retry; on a changed approval, uncertain spend or interrupted run, stop and reconcile before requesting new approval.
- [✅] **Run green offline:** repeat the capture tests with no Cloudflare credentials. Expect all named cases passing, including a fake failed row with exactly one attempt. A simulator run cannot establish real format, size or color behavior.
- [✅] **After Task 1 approval only**, confirm the authenticated account matches the receipt. Start the [local Worker with a remote Images binding](https://developers.cloudflare.com/images/optimization/binding/#interact-with-your-images-binding-locally) in its own terminal:

  ```sh
  (cd "$S" && "$ROOT/apps/api/node_modules/.bin/wrangler" dev -c wrangler.toml --ip 127.0.0.1 --port 8799 --persist-to "$S/private/state")
  ```

  Expect loopback and just `IMAGES` remote. Neither `--local` (disables remote bindings) nor `--remote` (uploads the Worker). Stop on any other binding or account.
- [✅] **Capture once:** `node "$S/study.mjs" measure`. Stop Wrangler immediately afterward. Reconcile attempted, returned, failed and not-run rows against the cap. For each 3200 AVIF request record whether bytes really are AVIF, another format, a smaller image or an error. Do not count substitute bytes as an extra WebP rendition. Missing evidence is not a pass.
- [✅] **Inspect the controls.** For both formats and all three qualities report source and returned profile presence/identity, color space, and patch-center RGB differences against the managed reference. Compare against an unmanaged reading where possible. Distinguish retained profile, conversion consistent with sRGB, rejection, visible shift and inconclusive evidence. Missing ICC alone proves none of these. Check privately for unexpected GPS/camera metadata without publishing values. Withhold sign-off for affected input types and bring them to the owner; keep unrelated findings.
- [✅] **Checkpoint:** hand off the private row reconciliation and color findings. Do not show file sizes, encodings or quality keys to the visual reviewer yet. Nothing to commit.

## Task 3: Judge real display sizes before comparing costs

**Files:** Extend `S/study.mjs` and `S/study.test.mjs`; create `S/blind/`, `S/private/key.json`, `S/private/verdict.json` and `S/private/comparison.json`. The landing sources in the file map are read-only.

**Interfaces:** `study.mjs blind` consumes the manifest and measured outputs. `verdict.json` records blind pair ID, view and owner result (`indistinguishable`, `different`, `unsure`). `study.mjs compare` joins the sealed verdict with the private key and results, returning qualifying settings, delivery bytes by view, total stored bytes, or `no-winner`.

**Slot checks for the proposed ladder.** These are CSS-derived predictions, not measured results. Use the real box, aspect ratio, cover/contain behavior and device pixel ratio (DPR). Check the same crop and focus for both sides. Cap at the actual source width.

| View | 390×844, DPR 3 | 1440×900, DPR 1 and 2 |
| --- | --- | --- |
| Branch card, width-driven | 342 CSS px → 1026 device px → 1600 | 476 CSS px → 476 / 952 → 800 / 1600 |
| Hero, cover, minimum height 82vh | Square source needs about 2076 → 2400. A 3:2 source needs about 3114 → 3200. A 16:9 source needs about 3691: **flag the cap**. | Width-driven 1440 / 2880 → 1600 / 3200. Check wide panoramas separately. |
| Viewer, contain, 16 px padding | At most 358 CSS px wide → 1074 → 1600 | At most 1408×868 CSS px; wide view up to 1408 / 2816 → 1600 / 3200. Portraits may use smaller sizes. |

- [✅] **Write the offline pins** `review: slots`, `review: blind`, `review: totals`, `review: fallback`. Assert the square phone hero uses 2400, the 16:9 phone hero flags the cap, and the blind page exposes no filename, MIME, quality, byte count or answer key. A missing or `unsure` verdict never passes.

  | Fixture | Required result |
  | --- | --- |
  | Originals 1000 + 3000 bytes, WebP 1100 + 2100 | 3200 < 4000 passes despite one larger photo |
  | Same WebP plus 800 AVIF bytes | 4000 = 4000 fails; require strict savings |
  | One AVIF size substituted; all WebPs pass | WebP-only candidate, no partial AVIF recommendation |
  | Uniform settings fail; only 800 at 70 and larger sizes at 90 pass across photos | Try one shared per-size map; a 2000 cap uses the 2400 setting once |
  | Only contradictory per-photo choices would work | `no-winner`, zero new requests |

- [✅] **Run red:** `node --test --test-name-pattern='review:' "$S/study.test.mjs"`. Expect failed slot, blind or eligibility assertions before implementing the review.
- [✅] **Build the private comparison.** Run `node "$S/study.mjs" blind` and open `S/blind/index.html` locally. Randomize Original/candidate sides behind opaque IDs. Render both at the same actual size, side by side or with a same-size toggle when two frames will not fit. Do not shrink the pair to fit a contact sheet. Match the real card, hero and viewer crops at all three targets. Use the first distinct width covering the rendered image at that DPR, otherwise the widest available and flag the shortfall. Inspect framing, motion and extra viewer zoom separately as diagnostics. Record which widths each view uses and where 3200 falls short; do not silently add a width or promise extreme-zoom fidelity.
- [ ] **Owner checkpoint:** collect and freeze verdicts for the candidates at their intended display sizes before revealing results. Include dark gradients, skin and fine detail. Flag any unreviewed size or visible gap for a decision rather than inferring a pass.
- [✅] **Implement the comparison.** First consider one quality per format across the whole set, allowing different AVIF and WebP qualities. Only if no uniform option passes, consider shared qualities per nominal size and format from the same measured rows. Never tune by photo, drop a required size, or make a new call. Require actual format, complete coverage and visual acceptance of every required file, including WebP fallback.
- [✅] **Run green:** `node --test "$S/study.test.mjs"` then `node "$S/study.mjs" compare`. Expect all offline pins passing and a reconciled result for every candidate. Show per-photo and summed storage separately from bytes delivered to a browser for each view. Report the spec's roughly 250 KB hero target at desktop 1× and the phone as local evidence, not an LCP result. If delivery trade-offs vary by view, show them rather than inventing traffic weights.
- [✅] **Record the owner's decision.** Confirm the actual ladder, eligible formats, exact quality or map, color exceptions and rationale. If nothing passes, report `no-winner`, leave the decision open and ask before any follow-up. No automatic rerun or relaxed criterion. No private files enter a commit.

## Task 4: Publish only the approved evidence

**Files:** Create private drafts `S/report/409.md` and `S/report/407.md`; update `docs/specs/2026-12-19-image-renditions-spec.md:49-50,57,97-104` and the checklist in this plan. No product files.

**Interfaces:** #409 holds the anonymized evidence and owner verdict. #407 and the spec link to that exact comment. [#417](https://github.com/jeius/sevendays/issues/417) consumes the decision, not the test guesses.

- [✅] **Check the gap first:** `sed -n '97,104p' docs/specs/2026-12-19-image-renditions-spec.md`. Expect unanswered ladder, 3200 AVIF and ICC/CMYK items. If already resolved, reconcile the newer evidence before editing.
- [✅] **Draft and inspect.** Include the procedure, versions, view sizes, anonymous photo IDs, Original bytes, requested/actual width, format and quality, returned bytes or failure per row, combined storage and delivery tables, substitutions, control findings, limits and dated owner verdict. Keep controls separate. Reconcile row counts to the private ledger. Check both drafts for private paths, identifying metadata, account information, raw media and secrets. If blocked, report the blocker to the owner; do not publish a winner or mark unresolved items complete.
- [✅] **After owner sign-off**, post `gh issue comment 409 --body-file "$S/report/409.md"`. Put the returned comment permalink and decision in `407.md`, then run `gh issue comment 407 --body-file "$S/report/407.md"`. Verify both returned URLs and bodies. State whether #417 is needed for AVIF plus WebP or unnecessary for WebP-only; do not implement or close it here.
- [✅] **Update the spec in a docs-only PR.** Replace the three measured uncertainties with the approved findings and #409 evidence link. Preserve unresolved input types and unrelated open checks. Reconcile any superseded ladder or quality proposal with the same decision. No app changes or production claims.
- [✅] **Review the allowlist:** `git status --short --untracked-files=all` must show only the spec and this plan among changes to publish. Run `git add -- docs/specs/2026-12-19-image-renditions-spec.md docs/plans/2026-12-20-409-image-rendition-bake-off.md` then `git diff --cached --check && git diff --cached --stat`. Expect no whitespace errors, scratch artifacts or unrelated paths.

## Settled Verification and Handoff

- [✅] At execution, after all tasks reconcile, run `pnpm build:packages && pnpm --filter @sevendays/api build && pnpm check` once from the task root. Require exit 0. The live binding study, browser review and owner decision are separate evidence; none runs in CI.
- [ ] Tick completed steps `- [✅]`. Restage the plan and recheck the staged allowlist and whitespace before `git commit -m "docs: record the image rendition bake-off verdict (#409)"`. Open a main-only docs PR linking both comments. No merge, deployment or production action is authorized.
- [ ] ADR-0015 disposition: **skip** the main-only plan and spec; record it in the PR and at merge in `docs/agents/v1-picks.md`. No implemented-vs-stubbed state or tracked code changes here, so no `docs/progress.md` or graph refresh.
- [ ] Return the evidence links and any held decisions to the owner. Agree on retention or removal of private working copies; never delete archive masters. No new processing without renewed approval.
