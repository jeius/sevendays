import { z } from 'zod';
import { homeReelFramingSchema } from './home-reel-framing.js';
import { mediaStagingKeySchema } from './media.js';

// The homepage reel (#380/#381, mixed uploads #382): the dedicated
// ordered-collection wire. This is NOT the Site settings singleton and NOT
// the Gallery wire: reads resolve each saved pick to a public frame
// (id + resolved photoUrl + title, no storage keys, no positions).
// rotationEnabled is persisted since #381 (absent settings row = Off).
// A saved Gallery pick and a saved reel-only upload sit in ONE ordered
// list; the public projection is identical for both (the stored alt of a
// reel-only frame surfaces through `title`), so the landing resolver never
// learns a frame's source.
export const homeReelFrameSchema = z.strictObject({
  id: z.uuid(),
  photoUrl: z.url(),
  title: z.string().nullable(),
  // The one source focus (#383); absent at the default.
  framing: homeReelFramingSchema.optional(),
});

export type HomeReelFrame = z.infer<typeof homeReelFrameSchema>;

// The staff frame: a discriminated union on `source`. A Gallery frame
// carries its pick's id and the pick's live public-ness; a reel-only
// frame carries the saved alt as its title and is always public. Neither
// shape exposes storage keys.
export const adminHomeReelFrameSchema = z.discriminatedUnion('source', [
  z.strictObject({
    id: z.uuid(),
    photoUrl: z.url(),
    title: z.string().nullable(),
    galleryPhotoId: z.uuid(),
    isPublic: z.boolean(),
    source: z.literal('gallery'),
    framing: homeReelFramingSchema.optional(),
  }),
  z.strictObject({
    id: z.uuid(),
    photoUrl: z.url(),
    title: z.string(),
    isPublic: z.literal(true),
    source: z.literal('reel-only'),
    framing: homeReelFramingSchema.optional(),
  }),
]);

export type AdminHomeReelFrame = z.infer<typeof adminHomeReelFrameSchema>;

export const homeReelSchema = z.strictObject({
  rotationEnabled: z.boolean(),
  frames: z.array(homeReelFrameSchema).max(5),
});

export type HomeReel = z.infer<typeof homeReelSchema>;

export const adminHomeReelSchema = z.strictObject({
  rotationEnabled: z.boolean(),
  frames: z.array(adminHomeReelFrameSchema).max(5),
});

export type AdminHomeReel = z.infer<typeof adminHomeReelSchema>;

// The Save result (#382): the staff read after publication PLUS the
// post-commit cleanup verdict. Both committed outcomes answer HTTP 200
// (cache eviction and the mutation log follow publication either way);
// only `complete` earns the editor's normal confirmation.
export const adminHomeReelSaveResultSchema = adminHomeReelSchema.extend({
  photoCleanup: z.enum(['complete', 'unconfirmed']),
});

export type AdminHomeReelSaveResult = z.infer<typeof adminHomeReelSaveResultSchema>;

// The mixed Save (#382): the whole ordered list plus the required rotation
// toggle, atomically. 0-5 frames in staff order, the toggle present and
// strictly boolean (no coercion). Each frame names its source: an
// existing Gallery pick, a fresh staging upload (promoted by this Save,
// the only publication point), or a saved reel-only frame retained by id
// (its alt may be edited). UUIDs canonicalize to lowercase (Postgres
// returns lowercase) so the uniqueness check and the API's map lookup see
// one form: uppercase ids resolve, case-variant duplicates reject. Alt
// is trimmed and must be nonblank after trimming. Removals of published
// reel-only frames are acknowledged explicitly in
// `removedReelOnlyFrameIds` (lowercase UUIDs, unique, max five, never a
// frame also retained): the service refuses a Save that omits a currently
// saved reel-only frame it does not acknowledge, so a stale tab can never
// silently retire a photo another session published. Ids that are already
// gone are ignored by the service.
// Framing (#383) is one normalized source focus: omitted preserves a
// retained frame's framing (or defaults a new row), an object sets it, and
// null resets it.
const lowercaseUuid = z.uuid().transform((id) => id.toLowerCase());

const reelAltSchema = z.string().trim().min(1, 'Alt description is required.');

export const homeReelSaveFrameSchema = z.discriminatedUnion('source', [
  z.strictObject({
    source: z.literal('gallery'),
    galleryPhotoId: lowercaseUuid,
    framing: homeReelFramingSchema.nullable().optional(),
  }),
  z.strictObject({
    source: z.literal('reel-upload'),
    stagingKey: mediaStagingKeySchema,
    alt: reelAltSchema,
    framing: homeReelFramingSchema.nullable().optional(),
  }),
  z.strictObject({
    source: z.literal('reel-only'),
    frameId: lowercaseUuid,
    alt: reelAltSchema,
    framing: homeReelFramingSchema.nullable().optional(),
  }),
]);

export type HomeReelSaveFrame = z.infer<typeof homeReelSaveFrameSchema>;

export const saveHomeReelSchema = z
  .strictObject({
    rotationEnabled: z.boolean(),
    frames: z.array(homeReelSaveFrameSchema).max(5),
    removedReelOnlyFrameIds: z.array(lowercaseUuid).max(5),
  })
  .superRefine((input, ctx) => {
    // A repeated reference of any source rejects on the SECOND
    // occurrence's own field (the published order is staff order, so the
    // duplicate is the later entry).
    const seen = {
      gallery: new Set<string>(),
      'reel-upload': new Set<string>(),
      'reel-only': new Set<string>(),
    } as const;
    const refOf = (frame: HomeReelSaveFrame): { key: string; field: string } =>
      frame.source === 'gallery'
        ? { key: frame.galleryPhotoId, field: 'galleryPhotoId' }
        : frame.source === 'reel-upload'
          ? { key: frame.stagingKey, field: 'stagingKey' }
          : { key: frame.frameId, field: 'frameId' };
    input.frames.forEach((frame, index) => {
      const { key, field } = refOf(frame);
      const bucket = seen[frame.source];
      if (bucket.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['frames', String(index), field],
          message: 'Duplicate reel frames are not allowed.',
        });
        return;
      }
      bucket.add(key);
    });
    // The removal acknowledgement: unique, and never a frame this same
    // Save also retains (a contradictory payload rejects on the removed
    // entry's own index).
    const retainedIds = new Set(
      input.frames.flatMap((f) => (f.source === 'reel-only' ? [f.frameId] : []))
    );
    const seenRemoved = new Set<string>();
    input.removedReelOnlyFrameIds.forEach((id, index) => {
      if (seenRemoved.has(id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['removedReelOnlyFrameIds', String(index)],
          message: 'Duplicate removed reel photo ids are not allowed.',
        });
        return;
      }
      seenRemoved.add(id);
      if (retainedIds.has(id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['removedReelOnlyFrameIds', String(index)],
          message: 'A reel photo cannot be both retained and removed.',
        });
      }
    });
  });

export type SaveHomeReelInput = z.infer<typeof saveHomeReelSchema>;
