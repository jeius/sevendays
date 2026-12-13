import { sql } from 'drizzle-orm';
import { boolean, check, integer, pgTable, unique, uuid } from 'drizzle-orm/pg-core';
import { galleryPhotos } from './gallery-photos.js';

// The homepage reel rotation singleton (#381): its own reel-owned settings
// row, NOT folded into Site settings. Exactly one possible row (id = 1,
// PK + check); BORN-EMPTY like Site settings — no row is inserted by the
// migration, an absent row reads rotation Off, and the first Save upserts
// id 1. Legacy #380 frames therefore read Off until the first toggle Save.
export const homeReelSettings = pgTable(
  'home_reel_settings',
  {
    id: integer('id').primaryKey(),
    rotationEnabled: boolean('rotation_enabled').notNull().default(false),
  },
  (table) => [check('home_reel_settings_singleton', sql`${table.id} = 1`)]
);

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
