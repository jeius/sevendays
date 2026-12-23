# Image Renditions Spec

## Problem Statement

A visitor's first load on the landing site pays for full-size Originals. The hero is a raw `<img>` with no `srcset`, `sizes`, intrinsic `width`/`height`, or `fetchpriority`, and the
other landing images are raw lazy-loaded `<img>` elements; there is no shared image component. Every
viewport downloads the same JPEG, the hero competes with everything else on the page, and the layout
shifts while images arrive without dimensions. The cost lands on visitors (slow first load), and
leaving it alone keeps the site on JPEG-only delivery even though WebP-class formats are available.

The constraint is structural, not cosmetic: uploads are presigned straight from the browser to R2
and the API commits them inside entity Saves (ADR-0019, kept), the database stores object keys only
with no dimensions, and the one place a key becomes a URL is the API's read path. Any fix has to
derive smaller renditions inside that existing commit flow, not relay bytes through the Worker or
convert in the browser.

## Solution

Every photo-type upload gets derived Renditions when its upload is committed, and the landing site
renders those Renditions instead of Originals. A staff member uploads exactly as today; the Save
that commits the staged upload now also derives the Rendition ladder with the Images binding and
stores the Renditions as new immutable objects. Landing then serves responsive candidates
(`src`/`srcset`, plus `<picture>` sources when AVIF is chosen) with real intrinsic dimensions, a
high-priority hero and lazy loading elsewhere, so each viewport downloads only the rung it needs.

Failure is a non-event for the uploader: a failed derivation never fails the Save, and the Original
stays as the fallback until the repair command succeeds. For converted uploads the Original is
deleted once its Renditions exist; the site logo and other non-photo assets are unchanged, and
admin thumbnails keep deriving on demand. Existing media is backfilled by the same repair command
in two steps: derive everything, the owner reviews the live site, then prune the converted
Originals. The still-referenced local fallback JPEGs on the landing site get WebP/AVIF copies too.

## User Stories

1. As a staff member, I want to upload a photo once, so that the site gets fast images automatically with no extra step.
2. As a staff member, I want a Save to succeed even when derivation fails, so that my work is never lost to an image problem.
3. As a visitor, I want the hero to load fast on my device, so that the page is usable almost immediately.
4. As a visitor, I want every image to render in a format my browser supports, so that I never see a blank image.
5. As a visitor, I want images to occupy their final space immediately, so that the layout does not shift while the page loads.
6. As the owner, I want storage to stay bounded, so that Renditions do not multiply what we store without limit.
7. As the owner, I want to review the live site before old JPEGs are pruned, so that no conversion mistake goes live unnoticed.
8. As the owner, I want the home-route LCP target visibly met, so that the performance work is provably done.
9. As a developer, I want one repair command and one record per Image, so that backfill and repair are a single query rather than two mechanisms.

## Implementation Decisions

- Scope (D2): every photo-type upload: Service Package cover, Branch cover, Studio Service cover, Gallery Photos including batch upload, and home-reel photos. The site logo and other non-photo assets are unchanged.
- Derivation at commit (D3): derivation happens in the commit step, when an entity Save commits the staged upload; never in the browser, and never as an on-demand transform on the public path. The API reads the committed Original from R2, transforms it with the `IMAGES` binding, and stores Renditions as new immutable objects. It runs synchronously inside the Save with bounded concurrency and a per-Save cap of about 20 photos (the account is on Workers Paid; a typical gallery batch is a handful). There is no Queue. **2026-12-23 owner correction (#411 only):** the owner confirmed the active API is on Workers Free (10 ms CPU, 50 general, 1,000 internal-service subrequests per [Cloudflare's limits](https://developers.cloudflare.com/workers/platform/limits/#subrequests)); the Workers Paid premise above is superseded for the single Service Package cover Save in #411 only — see the [owner ruling](https://github.com/jeius/sevendays/issues/411#issuecomment-7984515878) and [ADR-0031](../adr/0031-package-cover-free-tier.md). The synchronous policy is unchanged, and any Gallery batch budget remains a separate #414 assessment.
- Ladder (D4): four proposed rungs: 800 / 1600 / 2400 / 3200 px wide, each capped at the uploaded width. The #409 bake-off measured these widths against the layout's real slot widths but did not confirm them: the outcome was no winner (see D5), and the only source at least 3200 px wide was the one approved supplemental public stock photo, as the studio originals reach at most 2048 px. The ladder decision remains open. Evidence: [#409 evidence comment](https://github.com/jeius/sevendays/issues/409#issuecomment-7885784016).
- Format (D5): to be decided by a bake-off on 3–5 representative photos (as run: 3 studio originals plus one owner-approved supplemental public stock photo; AVIF vs WebP at two or three qualities; the owner's side-by-side verdict; the bar is visually indistinguishable at display size). Rules above the measurement: AVIF is only ever shipped with a WebP fallback per rung (no blank images); when smaller storage and smaller delivery conflict, delivery wins, bounded by "total Rendition bytes stay below the Originals they replaced" (library average); the commit step verifies the returned content type. The bake-off ran and the owner recorded no winner on 2026-12-20: 0 of 6,654 candidates qualified because 81 of 138 required blind comparisons were unreviewed (39 at desktop 2× and 42 at phone 3×), missing verdicts never pass, and no criteria were relaxed. No format set or quality was selected by the bake-off; ladder and quality remain open. Owner direction (2026-12-20): serve AVIF with a complete WebP fallback per rung. This is an owner direction, not a qualifying bake-off result or completed visual approval: 81 of 138 required blind verdicts remain unreviewed (39 at desktop 2×, 42 at phone 3×), 21 of 36 photo AVIF requests returned WebP, and missing verdicts are still not counted as passes. With AVIF plus WebP fallback, #417 is applicable; it is not implemented or closed here. Evidence: [#409 evidence comment](https://github.com/jeius/sevendays/issues/409#issuecomment-7885784016); owner direction: [#409 owner-direction comment](https://github.com/jeius/sevendays/issues/409#issuecomment-7887944590).
- Original lifecycle (D6): for converted uploads the Original exists only from upload until its Renditions exist, then it is deleted. A failed derivation never fails the Save: the Original stays as the fallback until the repair command succeeds. The widest WebP Rendition is the source for anything derived later; anything larger or cleaner requires re-upload (the owner holds the masters outside the CMS).
- Backfill is repair (D7): one idempotent admin command, "derive missing Renditions", runs over existing media in two steps: derive everything, the owner reviews the live site, then prune the converted Originals. It is re-runnable, and exempt uploads are untouched.
- Data model (D8): one record per Image (intrinsic width/height, a Rendition key per rung and format, derived status, and the Original key while it exists), referenced by key from the existing entity tables; the schema change lands as a generated Drizzle migration in `packages/db`. Backfill and repair become a single query.
- Read model and API (D9): landing needs `src` / `srcset` (plus `<picture>` sources when AVIF is chosen) and intrinsic `width` / `height`. New shapes go in `packages/types`; existing URL fields keep working during migration, and the compatibility strategy for existing URL fields is a plan decision.
- Landing rendering (D10): a shared landing image component emits `srcset`/`sizes`, real `width`/`height`, `fetchpriority="high"` on the hero and lazy loading elsewhere; the still-referenced local fallbacks get WebP/AVIF copies; it falls back to the Original only while Renditions are missing. Invariant: landing never renders an Original where a Rendition exists.
- Admin thumbnails (D11): unchanged: still derived on demand, now from the 800 px WebP Rendition; the logo's thumbnail still derives from its PNG.
- Metadata (D12): Renditions carry no EXIF GPS or camera data (the binding's default keeps only C2PA and the EXIF copyright tag); in the #409 real-output controls, tagged Display P3 and CMYK inputs returned untagged but matched the managed sRGB references within the measured tolerance, with no visible shift, no inconclusive or unresolved findings, and no unexpected metadata flags. That covers the measured synthetic controls (and, for metadata flags, all 84 returned files in the sample), not universal behaviour. Evidence: [#409 evidence comment](https://github.com/jeius/sevendays/issues/409#issuecomment-7885784016).

## Testing Decisions

- Derive-service unit tests with a mocked `IMAGES` binding: the ladder rungs, the width cap at the uploaded width, the content-type verification, and the format rules (AVIF only with a WebP fallback per rung) are pinned without a real bucket or live binding.
- Commit-step tests: a successful Save derives and stores its Renditions; a failed derivation still saves successfully and leaves the Original as fallback; the per-Save cap of about 20 photos bounds synchronous work.
- Read-model tests: landing reads carry `src`/`srcset`, intrinsic `width`/`height`, and `<picture>` sources when AVIF is chosen, while existing URL fields keep working during migration.
- Landing component tests: the shared component emits `srcset`/`sizes`, real `width`/`height`, and `fetchpriority="high"` on the hero with lazy loading elsewhere; the D10 invariant is pinned: landing never renders an Original where a Rendition exists.
- Existing admin pins stay green: upload maturation, cover-PNG, and gallery-thumbnail behaviour (admin thumbnails derive unchanged, and the logo's thumbnail still derives from its PNG).
- Success criteria (D14), measured on a deployed environment separate from `pnpm check` (ADR-0022): home-route LCP p75 ≤ 2.5 s in PostHog web-vitals at three points (baseline, after the #192 flip, after Renditions); hero payload ≤ about 250 KB at a 1440 px viewport at 1×, also checked at a 390 px phone; the D10 invariant test. No test requires a real R2 bucket, live credentials, or the Images binding.

## Out of Scope

- Entry-bundle weight (≈675 KB JS): a sibling ticket; this spec is about image delivery, not the JS bundle.
- The SSR API fan-out on the home route: a sibling ticket.
- Converting the site logo or other non-photo assets: they are unchanged (D2).
- The JPG-only / 10 MiB upload policy: unchanged.
- AVIF-only delivery: AVIF is only ever shipped with a WebP fallback per rung (D5).
- Queues: derivation is synchronous inside the Save, capped per Save (D3); no asynchronous derivation pipeline.
- Staff export guidance: not part of this work.

## Further Notes

- Approval: owner-confirmed in a grilling session on 2026-12-19; ADR-0030 records the decision.
- Critical-path dependency (D13): the #192 custom-domain flip (`media.<domain>`, `MEDIA_PUBLIC_BASE_URL` in the `v1` GitHub environment, then disabling r2.dev) is independent of the code work and on the critical path for the LCP target.
- Delivery (D15): lands on main first, then is split into v1 per ADR-0015 (as #145, #171 and #391 were).
- Terminology follows `apps/api/CONTEXT.md`: Image, Original, Rendition, Thumbnail in their glossary senses.

Platform facts:

- Native sharp does not run on Workers: https://developers.cloudflare.com/workers/static-assets/migration-guides/vercel-to-workers/
- Worker limits: 128 MB isolate memory; Workers Paid allows 1,000 subrequests per invocation: https://developers.cloudflare.com/workers/platform/limits/
- Safari cannot encode WebP via canvas, and canvas drops ICC: https://caniuse.com/mdn-api_htmlcanvaselement_toblob_type_parameter_webp
- Images binding pricing: 5,000 unique transformations/month included, billed per unique source+parameters with format/quality excluded: https://developers.cloudflare.com/images/pricing/ and https://developers.cloudflare.com/changelog/post/2026-07-01-binding-unique-transformations
- Images binding inputs: 20 MB input cap, default quality 85: https://developers.cloudflare.com/images/optimization/features/
- Binding output keeps only C2PA + the EXIF copyright tag, applies orientation, caps AVIF input at 1,200 px, and may fall back to WebP/JPEG for large AVIF encodes: https://developers.cloudflare.com/images/get-started/limits/
- AVIF is decodable by ≈96.7 % of global usage (Oct 2026): https://caniuse.com/avif
- R2 includes 10 GB-month free storage: https://developers.cloudflare.com/r2/pricing/
- `r2.dev` is rate-limited and not edge-cached: https://developers.cloudflare.com/r2/platform/limits/

To confirm in plan:

- That the Workers account is on the Paid plan (1,000 subrequests per invocation) before relying on the per-Save cap (D3). (2026-12-23 correction for #411 only: the owner confirmed the active API is Workers Free; the Paid premise is superseded for #411 per the [owner ruling](https://github.com/jeius/sevendays/issues/411#issuecomment-7984515878) and [ADR-0031](../adr/0031-package-cover-free-tier.md); conversion ships off pending the plan's activation gates.)
- API compatibility strategy for existing URL fields (D9).
- The three-point LCP measurement: baseline, after the #192 flip, after Renditions (D14).

Measured in the [#409 evidence comment](https://github.com/jeius/sevendays/issues/409#issuecomment-7885784016) (2026-12-20; outcome: no winner):

- Ladder numbers (800 / 1600 / 2400 / 3200 px) were measured against the layout's real slot widths but remain unconfirmed (D4): no candidate qualified, and the only source at least 3200 px wide was the one approved supplemental public stock photo (studio originals at most 2048 px). The ladder, format and quality decision remains open.
- ICC/CMYK handling on real output (D12): for the measured synthetic controls, tagged Display P3 and CMYK controls returned untagged but matched the managed sRGB references within the measured tolerance, with no visible shift or unresolved findings and no unexpected metadata flags in the measured sample.
- 3200 px AVIF output: in the measured sample, all three 3200 px AVIF requests returned as WebP rather than AVIF. This is a sample finding for the widest rung on the supplemental source, not a universal guarantee.
