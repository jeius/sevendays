import { z } from 'zod';

// The homepage reel (#380/#381): the dedicated ordered-collection wire.
// This is NOT the Site settings singleton and NOT the Gallery wire: reads
// resolve each saved Gallery pick to a public frame (id + resolved
// photoUrl + title, no storage keys, no positions). rotationEnabled is
// persisted since #381 (absent settings row = Off).
export const homeReelFrameSchema = z.strictObject({
  id: z.uuid(),
  photoUrl: z.url(),
  title: z.string().nullable(),
});

export type HomeReelFrame = z.infer<typeof homeReelFrameSchema>;

export const adminHomeReelFrameSchema = z.strictObject({
  id: z.uuid(),
  photoUrl: z.url(),
  title: z.string().nullable(),
  galleryPhotoId: z.uuid(),
  isPublic: z.boolean(),
});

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

// Slice-2 Save (#381): the whole ordered list plus the required rotation
// toggle, atomically. 0-5 unique UUIDs (order = rotation order), the
// toggle present and strictly boolean (no coercion). Retained picks may
// be currently ineligible; that is a service rule, not a wire rule.
// UUIDs canonicalize to lowercase (Postgres returns lowercase) so the
// uniqueness check and the API's map lookup see one form: uppercase picks
// resolve, case-variant duplicates reject.
const lowercaseUuid = z.uuid().transform((id) => id.toLowerCase());

export const saveHomeReelSchema = z.strictObject({
  rotationEnabled: z.boolean(),
  galleryPhotoIds: z
    .array(lowercaseUuid)
    .max(5)
    .refine((ids) => new Set(ids).size === ids.length, {
      error: 'Duplicate gallery photo ids are not allowed.',
    }),
});

export type SaveHomeReelInput = z.infer<typeof saveHomeReelSchema>;
