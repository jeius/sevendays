import { z } from 'zod';

// #445 Task 2: the shared media-read selector. Callers name an eligible
// entity by kind + UUID (or the singleton site-logo); they never supply an
// object key, a URL or a storage path. Only package-cover accepts an optional
// rendition width, and the API checks that width against the cover's own
// candidates before touching the bucket.
const MEDIA_READ_ENTITY_KINDS = [
  'gallery-photo',
  'branch-cover',
  'service-cover',
  'home-reel-frame',
  'package-cover',
] as const;
const MEDIA_READ_KINDS = ['site-logo', ...MEDIA_READ_ENTITY_KINDS] as const;
const [SITE_LOGO, GALLERY_PHOTO, BRANCH_COVER, SERVICE_COVER, HOME_REEL_FRAME, PACKAGE_COVER] =
  MEDIA_READ_KINDS;
const MEDIA_READ_WIDTH_PATTERN = /^[1-9][0-9]{0,8}$/;

export const mediaReadKindSchema = z.enum(MEDIA_READ_KINDS);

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
  z.strictObject({ kind: z.literal(SITE_LOGO) }),
  z.strictObject({ kind: z.literal(GALLERY_PHOTO), id: z.uuid() }),
  z.strictObject({ kind: z.literal(BRANCH_COVER), id: z.uuid() }),
  z.strictObject({ kind: z.literal(SERVICE_COVER), id: z.uuid() }),
  z.strictObject({ kind: z.literal(HOME_REEL_FRAME), id: z.uuid() }),
  z.strictObject({
    kind: z.literal(PACKAGE_COVER),
    id: z.uuid(),
    width: z.number().int().positive().optional(),
  }),
]);

// The API route's param/query validators and both frontend proxies share
// these schemas; the kind list and width grammar live here once.
export const mediaReadParamSchema = z.object({
  kind: z.enum(MEDIA_READ_ENTITY_KINDS),
  id: z.uuid(),
});

export const mediaReadQuerySchema = z.strictObject({
  width: z.string().regex(MEDIA_READ_WIDTH_PATTERN).optional(),
});

export type MediaReadFromUrlResult =
  | { ok: true; selector: MediaRead }
  | { ok: false; status: 400 | 404 };

/** Parse a same-origin /media/... request URL into the shared selector. */
export function mediaReadFromUrl(url: URL | string): MediaReadFromUrlResult {
  let parsedUrl: URL;
  if (url instanceof URL) {
    parsedUrl = url;
  } else {
    try {
      parsedUrl = new URL(url, 'http://media.local');
    } catch {
      return { ok: false, status: 400 };
    }
  }
  const prefix = '/media/';
  if (!parsedUrl.pathname.startsWith(prefix)) return { ok: false, status: 404 };
  const segments = parsedUrl.pathname.slice(prefix.length).split('/');
  const keys = [...parsedUrl.searchParams.keys()];
  if (segments.length === 1 && segments[0] === SITE_LOGO) {
    if (keys.length > 0) return { ok: false, status: 400 };
    return { ok: true, selector: { kind: SITE_LOGO } };
  }
  if (segments.length !== 2) return { ok: false, status: 400 };
  const [kind, id] = segments;
  if (!kind || !id) return { ok: false, status: 400 };
  if (keys.some((key) => key !== 'width')) return { ok: false, status: 400 };
  const widthRaw = parsedUrl.searchParams.get('width');
  let width: number | undefined;
  if (widthRaw !== null) {
    if (!MEDIA_READ_WIDTH_PATTERN.test(widthRaw)) return { ok: false, status: 400 };
    width = Number(widthRaw);
  }
  const parsed = mediaReadSchema.safeParse({
    kind,
    id,
    ...(width !== undefined ? { width } : {}),
  });
  if (!parsed.success) return { ok: false, status: 400 };
  return { ok: true, selector: parsed.data };
}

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
