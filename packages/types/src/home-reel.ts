import { z } from 'zod';

// The homepage reel (#380): the dedicated ordered-collection wire. This is
// NOT the Site settings singleton and NOT the Gallery wire: reads resolve
// each saved Gallery pick to a public frame (id + resolved photoUrl +
// title, no storage keys, no positions). Every read in slice 1 returns
// rotationEnabled false; #381 adds persistence without changing this type.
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

// Slice-1 Save (set or clear one Gallery-backed lead): [] clears,
// [galleryPhotoId] sets/replaces position 1. Duplicates, multiple slots,
// an omitted field, and a stray rotationEnabled are not valid writes.
export const saveHomeReelSchema = z.strictObject({
  galleryPhotoIds: z.array(z.uuid()).max(1),
});

export type SaveHomeReelInput = z.infer<typeof saveHomeReelSchema>;
