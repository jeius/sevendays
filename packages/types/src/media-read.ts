import { z } from 'zod';

// #445 Task 2: the shared media-read selector. Callers name an eligible
// entity by kind + UUID (or the singleton site-logo); they never supply an
// object key, a URL or a storage path. Only package-cover accepts an optional
// rendition width, and the API checks that width against the cover's own
// candidates before touching the bucket.
export const mediaReadKindSchema = z.enum([
  'site-logo',
  'gallery-photo',
  'branch-cover',
  'service-cover',
  'home-reel-frame',
  'package-cover',
]);

export type MediaReadKind = z.infer<typeof mediaReadKindSchema>;

export type MediaRead =
  | { kind: 'site-logo' }
  | { kind: 'gallery-photo'; id: string }
  | { kind: 'branch-cover'; id: string }
  | { kind: 'service-cover'; id: string }
  | { kind: 'home-reel-frame'; id: string }
  | { kind: 'package-cover'; id: string; width?: number };

// Strict objects: extra fields (key/objectKey/r2Key/url) are rejected, not
// stripped, so an attempted object-key or signed-URL forwarding fails 400.
export const mediaReadSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('site-logo') }),
  z.strictObject({ kind: z.literal('gallery-photo'), id: z.uuid() }),
  z.strictObject({ kind: z.literal('branch-cover'), id: z.uuid() }),
  z.strictObject({ kind: z.literal('service-cover'), id: z.uuid() }),
  z.strictObject({ kind: z.literal('home-reel-frame'), id: z.uuid() }),
  z.strictObject({
    kind: z.literal('package-cover'),
    id: z.uuid(),
    width: z.number().int().positive().optional(),
  }),
]);

export function mediaReadPath(selector: {
  kind: MediaReadKind;
  id?: string;
  width?: number;
}): string {
  if (selector.kind === 'site-logo') return '/media/site-logo';
  const base = `/media/${selector.kind}/${selector.id ?? ''}`;
  return selector.kind === 'package-cover' && selector.width !== undefined
    ? `${base}?width=${selector.width}`
    : base;
}

/** The absolute same-origin selector URL at the consuming app's configured origin. */
export function mediaReadUrl(origin: string, selector: MediaRead): string {
  return `${origin.replace(/\/+$/, '')}${mediaReadPath(selector)}`;
}
