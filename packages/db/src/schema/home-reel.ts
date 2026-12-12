import { sql } from 'drizzle-orm';
import { check, integer, pgTable, unique, uuid } from 'drizzle-orm/pg-core';
import { galleryPhotos } from './gallery-photos.js';

// The homepage reel collection (#380): its own ordered table of up to five
// slots referencing Gallery Photos. This is NOT folded into Site settings.
// Starts EMPTY on both editions (no seed, no rotation-setting row): an
// absent row per position is simply an unoccupied slot. galleryPhotoId is
// unique (a photo occupies at most one slot) and cascades on Gallery
// delete (a permanently deleted pick leaves the saved list); visibility
// loss (deactivation / uncategorized) keeps the row, it only drops out of
// the public read.
export const homeReelFrames = pgTable(
  'home_reel_frames',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    position: integer('position').notNull(),
    galleryPhotoId: uuid('gallery_photo_id')
      .notNull()
      .references(() => galleryPhotos.id, { onDelete: 'cascade' }),
  },
  (table) => [
    unique('home_reel_frames_position_unique').on(table.position),
    unique('home_reel_frames_gallery_photo_unique').on(table.galleryPhotoId),
    check('home_reel_frames_position_range', sql`${table.position} between 1 and 5`),
  ]
);
