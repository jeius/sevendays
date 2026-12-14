import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  integer,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { galleryPhotos } from './gallery-photos.js';

// The homepage reel rotation singleton (#381): its own reel-owned settings
// row, NOT folded into Site settings. Exactly one possible row (id = 1,
// PK + check); BORN-EMPTY like Site settings: no row is inserted by the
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

// The homepage reel collection (#380, reel-only uploads #382): its own
// ordered table of up to five slots. A slot holds EITHER a Gallery Photo
// pick OR a reel-owned upload (its immutable `home-reel/…` key plus the
// staff alt); the check below requires exactly one complete source. This
// is NOT folded into Site settings. Starts EMPTY on both editions (no
// seed, no rotation-setting row): an absent row per position is simply an
// unoccupied slot. galleryPhotoId is unique among non-null values (a
// photo occupies at most one slot; Postgres unique indexes pass nulls)
// and cascades on Gallery delete (a permanently deleted pick leaves the
// saved list); visibility loss (deactivation / uncategorized) keeps the
// row, it only drops out of the public read. reelPhotoKey is unique (no
// two slots share one promoted object) and a retained reel-only frame
// keeps its id and key across Saves; only a Save that drops the frame
// retires the key. Existing Gallery rows carry both reel fields null and
// are preserved by the #382 migration untouched.
export const homeReelFrames = pgTable(
  'home_reel_frames',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    position: integer('position').notNull(),
    galleryPhotoId: uuid('gallery_photo_id').references(() => galleryPhotos.id, {
      onDelete: 'cascade',
    }),
    reelPhotoKey: text('reel_photo_key'),
    reelPhotoAlt: text('reel_photo_alt'),
    // The one source focus (#383): normalized coordinates from the top left
    // and the zoom as TICKS (displayed multiplier × 20, 20 = fit, 60 = 3×).
    // The three move together: all null (the default) or all set.
    focusX: doublePrecision('focus_x'),
    focusY: doublePrecision('focus_y'),
    zoomTicks: integer('zoom_ticks'),
  },
  (table) => [
    unique('home_reel_frames_position_unique').on(table.position),
    unique('home_reel_frames_gallery_photo_unique').on(table.galleryPhotoId),
    unique('home_reel_frames_reel_photo_key_unique').on(table.reelPhotoKey),
    check('home_reel_frames_position_range', sql`${table.position} between 1 and 5`),
    check(
      'home_reel_frames_source_shape',
      sql`(${table.galleryPhotoId} is not null and ${table.reelPhotoKey} is null and ${table.reelPhotoAlt} is null) or (${table.galleryPhotoId} is null and ${table.reelPhotoKey} is not null and ${table.reelPhotoAlt} is not null and btrim(${table.reelPhotoAlt}) <> '')`
    ),
    // The framing triple is all-or-nothing and in range: the DB is the last
    // line even for a direct Drizzle insert, the service maps the wire's
    // displayed multiplier to these ticks.
    check(
      'home_reel_frames_framing_shape',
      sql`(${table.focusX} is null and ${table.focusY} is null and ${table.zoomTicks} is null) or (${table.focusX} is not null and ${table.focusY} is not null and ${table.zoomTicks} is not null and ${table.focusX} >= 0 and ${table.focusX} <= 1 and ${table.focusY} >= 0 and ${table.focusY} <= 1 and ${table.zoomTicks} between 20 and 60)`
    ),
  ]
);
