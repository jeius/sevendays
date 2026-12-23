# ADR-0030: Image Renditions derived at commit; Originals not retained

**Status:** Accepted — scoped correction: only the Workers Paid premise in Decision 2 is superseded for #411 by [ADR-0031](0031-package-cover-free-tier.md) per the [2026-12-23 owner ruling](https://github.com/jeius/sevendays/issues/411#issuecomment-7984515878); the synchronous derivation policy and the separate #414 assessment are unchanged
**Date:** 2026-12-19

## Context

The landing site serves Originals directly: its images are plain `<img>` elements with no responsive candidates, no intrinsic dimensions, and no priority hint on the hero, so first load pays for full-size JPEGs at every viewport. Uploads already follow ADR-0019's topology: the browser PUTs straight to R2 on a presigned URL, and the API commits the staged upload inside the entity Save that references it. The Images binding already derives the admin's 400 px WebP thumbnails on demand, which proves the binding path inside the API but leaves the public site on Originals. The goal is both a fast first load on the landing site and WebP-class formats: every photo-type upload gets derived Renditions when its upload is committed, and landing renders those instead of Originals.

## Decision

1. **Scope.** Every photo-type upload is converted: Service Package covers, Branch covers, Studio Service covers, Gallery Photos (including batch upload), and home-reel photos. The site logo and other non-photo assets are unchanged.
2. **Derivation at commit.** Renditions are derived in the commit step, when an entity Save commits the staged upload; never in the browser, and never as an on-demand transform on the public path. The API reads the committed Original from R2, transforms it with the Images binding, and stores the Renditions as new immutable objects. Derivation is synchronous inside the Save with bounded concurrency and a per-Save cap of about 20 photos (the account is on Workers Paid; a typical gallery batch is a handful). There is no Queue.
3. **Ladder.** Four rungs: 800 / 1600 / 2400 / 3200 px wide, each capped at the uploaded width. The exact numbers are a plan decision, confirmed against the layout's real slot widths.
4. **Format.** The shipped format is decided by a bake-off on 3–5 representative owner photos (AVIF vs WebP at two or three qualities; the owner's side-by-side verdict; the bar is visually indistinguishable at display size). Rules above the measurement: AVIF is only ever shipped with a WebP fallback per rung (no blank images); when smaller storage and smaller delivery conflict, delivery wins, bounded by "total Rendition bytes stay below the Originals they replaced" (library average); and the commit step verifies the returned content type.
5. **Original lifecycle.** For converted uploads, the Original exists only from upload until its Renditions exist, then it is deleted. A failed derivation never fails the Save: the Original stays as the fallback until the repair command succeeds. The widest WebP Rendition is the source for anything derived later; anything larger or cleaner requires re-upload (the owner holds the masters outside the CMS).
6. **Backfill is repair.** One idempotent admin command, "derive missing Renditions", runs over existing media in two steps: derive everything, the owner reviews the live site, then prune the converted Originals. It is re-runnable, and exempt uploads are untouched.
7. **Data model.** One record per Image (intrinsic width/height, a Rendition key per rung and format, derived status, and the Original key while it exists), referenced by key from the existing entity tables. The schema change lands as a generated Drizzle migration in `packages/db`. Backfill and repair become a single query.
8. **Admin thumbnails.** Unchanged: still derived on demand, now from the 800 px WebP Rendition; the logo's thumbnail still derives from its PNG.
9. **Metadata.** Renditions carry no EXIF GPS or camera data (the binding's default keeps only C2PA and the EXIF copyright tag). Colour handling (ICC/CMYK) is verified on real output in the plan.

## Alternatives Considered

- **Native sharp in the Worker**: rejected. Sharp does not run on Workers.
- **WASM libraries in the Worker (photon, wasm-vips)**: rejected. Memory and compatibility limits inside the Worker.
- **Browser-side canvas conversion**: rejected. Safari cannot encode WebP via canvas, and canvas drops ICC profiles.
- **On-demand transforms on the public path**: rejected. First-view latency on every cold image, and the public path would depend on the binding.
- **Queue-based asynchronous derivation**: rejected in favour of synchronous derivation inside the Save, with bounded concurrency and a per-Save cap.
- **Keeping Originals**: rejected. Converted uploads do not retain their Original; the owner holds the masters outside the CMS, and storage stays bounded by the Renditions alone.

## Consequences

- Larger or cleaner outputs require re-upload: once an Original is pruned, the widest WebP Rendition is the best available source, and the owner holds the masters outside the CMS.
- The Images binding becomes load-bearing for public media (platform lock-in, already present for admin thumbnails).
- AVIF input to the binding is capped at 1,200 px, so the widest WebP Rendition is the derivation source for anything derived later.
- One more binding call set per Save: derivation adds an Images-binding call set to every committing Save, inside the existing synchronous request.
- A failed derivation never fails the Save; the Original remains the fallback until the repair command succeeds, and pruning of backfilled Originals waits for the owner's review of the live site.
