import { integer, jsonb, pgEnum, pgTable, text } from 'drizzle-orm/pg-core';

export const imagePurposeEnum = pgEnum('image_purpose', ['package-cover']);

export const imageStatusEnum = pgEnum('image_status', ['derived', 'underived']);

// Image (ADR-0030, #411): one record per uploaded photo, keyed by the unique
// promoted object key that existing entity columns already hold (the stable
// join handle). Once converted, the handle is not a readable object address:
// `originalKey` is the only pointer to the JPEG pending pruning (null after),
// and `renditions` stores the verified WebP outputs as JSONB.
export const images = pgTable('images', {
  imageKey: text('image_key').primaryKey(),
  purpose: imagePurposeEnum('purpose').notNull(),
  status: imageStatusEnum('status').notNull(),
  originalKey: text('original_key'),
  width: integer('width'),
  height: integer('height'),
  renditions: jsonb('renditions').notNull(),
});
