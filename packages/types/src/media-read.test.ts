import { describe, expect, it } from 'vitest';
import {
  mediaReadFromUrl,
  mediaReadParamSchema,
  mediaReadPath,
  mediaReadQuerySchema,
  mediaReadSchema,
  mediaReadUrl,
} from './media-read.js';

const ID = '00000000-0000-4000-8000-000000000000';
const SITE = 'https://sevendays-dev-landing.sevendays-nonprod.workers.dev';
const ADMIN = 'https://sevendays-dev-admin.sevendays-nonprod.workers.dev';

describe('mediaReadSchema (#445 Task 2)', () => {
  it('accepts site-logo alone', () => {
    expect(mediaReadSchema.parse({ kind: 'site-logo' })).toEqual({ kind: 'site-logo' });
  });

  it('accepts each entity selector kind with a UUID id and no width', () => {
    for (const kind of [
      'gallery-photo',
      'branch-cover',
      'service-cover',
      'home-reel-frame',
      'package-cover',
    ] as const) {
      expect(mediaReadSchema.parse({ kind, id: ID })).toEqual({ kind, id: ID });
    }
  });

  it('accepts an optional positive integer width only on package-cover', () => {
    expect(mediaReadSchema.parse({ kind: 'package-cover', id: ID, width: 1600 })).toEqual({
      kind: 'package-cover',
      id: ID,
      width: 1600,
    });
    for (const width of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(mediaReadSchema.safeParse({ kind: 'package-cover', id: ID, width }).success).toBe(
        false
      );
    }
    expect(
      mediaReadSchema.safeParse({ kind: 'package-cover', id: ID, width: '1600' }).success
    ).toBe(false);
    for (const kind of [
      'gallery-photo',
      'branch-cover',
      'service-cover',
      'home-reel-frame',
    ] as const) {
      expect(mediaReadSchema.safeParse({ kind, id: ID, width: 800 }).success).toBe(false);
    }
    expect(mediaReadSchema.safeParse({ kind: 'site-logo', width: 800 }).success).toBe(false);
    expect(mediaReadSchema.safeParse({ kind: 'site-logo', id: ID }).success).toBe(false);
  });

  it('rejects malformed kinds, ids, traversal and any object-key/url input', () => {
    for (const input of [
      { kind: 'site-logo', key: 'brand/logo.jpg' },
      { kind: 'site-logo', objectKey: 'brand/logo.jpg' },
      { kind: 'site-logo', url: 'https://evil.example/x' },
      { kind: 'gallery-photo', id: 'not-a-uuid' },
      { kind: 'gallery-photo', id: '../site-logo' },
      { kind: 'gallery-photo', id: ID, key: 'gallery/a.jpg' },
      { kind: 'gallery-photo', id: ID, r2Key: 'gallery/a.jpg' },
      { kind: 'gallery-photo', id: ID, url: 'https://signed.example/object' },
      { kind: 'package-cover', id: ID, objectKey: 'covers/a.jpg' },
      { kind: 'unknown', id: ID },
      { id: ID },
    ]) {
      expect(mediaReadSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe('mediaReadPath / mediaReadUrl', () => {
  it('builds the same-origin selectors with width only for package-cover renditions', () => {
    expect(mediaReadPath({ kind: 'site-logo' })).toBe('/media/site-logo');
    expect(mediaReadPath({ kind: 'gallery-photo', id: ID })).toBe(`/media/gallery-photo/${ID}`);
    expect(mediaReadPath({ kind: 'branch-cover', id: ID })).toBe(`/media/branch-cover/${ID}`);
    expect(mediaReadPath({ kind: 'service-cover', id: ID })).toBe(`/media/service-cover/${ID}`);
    expect(mediaReadPath({ kind: 'home-reel-frame', id: ID })).toBe(`/media/home-reel-frame/${ID}`);
    expect(mediaReadPath({ kind: 'package-cover', id: ID })).toBe(`/media/package-cover/${ID}`);
    expect(mediaReadPath({ kind: 'package-cover', id: ID, width: 1600 })).toBe(
      `/media/package-cover/${ID}?width=1600`
    );
  });

  it('exposes absolute URLs at the exact consuming-app origin', () => {
    expect(mediaReadUrl(SITE, { kind: 'site-logo' })).toBe(`${SITE}/media/site-logo`);
    expect(mediaReadUrl(ADMIN, { kind: 'site-logo' })).toBe(`${ADMIN}/media/site-logo`);
    expect(mediaReadUrl(SITE, { kind: 'package-cover', id: ID, width: 800 })).toBe(
      `${SITE}/media/package-cover/${ID}?width=800`
    );
  });
});

describe('mediaReadParamSchema / mediaReadQuerySchema (#445 Task 2 fix)', () => {
  it('param schema accepts only non-site-logo kinds with UUID ids', () => {
    for (const kind of [
      'gallery-photo',
      'branch-cover',
      'service-cover',
      'home-reel-frame',
      'package-cover',
    ] as const) {
      expect(mediaReadParamSchema.parse({ kind, id: ID })).toEqual({ kind, id: ID });
    }
    expect(mediaReadParamSchema.safeParse({ kind: 'site-logo', id: ID }).success).toBe(false);
    expect(mediaReadParamSchema.safeParse({ kind: 'unknown', id: ID }).success).toBe(false);
    expect(
      mediaReadParamSchema.safeParse({ kind: 'gallery-photo', id: 'not-a-uuid' }).success
    ).toBe(false);
  });

  it('query schema allows only a positive integer width string and is strict', () => {
    expect(mediaReadQuerySchema.parse({})).toEqual({});
    expect(mediaReadQuerySchema.parse({ width: '1600' })).toEqual({ width: '1600' });
    for (const query of [
      { width: '0' },
      { width: '-1' },
      { width: '1.5' },
      { width: 'abc' },
      { width: '' },
      { width: '1234567890' },
      { width: '1600', key: 'covers/a.jpg' },
      { key: 'covers/a.jpg' },
    ]) {
      expect(mediaReadQuerySchema.safeParse(query).success).toBe(false);
    }
  });
});

describe('mediaReadFromUrl (#445 Task 2 fix)', () => {
  const from = (path: string) => mediaReadFromUrl(new URL(path, 'https://site.example'));

  it('parses the singleton logo and every entity selector with optional package width', () => {
    expect(from('/media/site-logo')).toEqual({ ok: true, selector: { kind: 'site-logo' } });
    expect(from(`/media/gallery-photo/${ID}`)).toEqual({
      ok: true,
      selector: { kind: 'gallery-photo', id: ID },
    });
    expect(from(`/media/branch-cover/${ID}`)).toEqual({
      ok: true,
      selector: { kind: 'branch-cover', id: ID },
    });
    expect(from(`/media/service-cover/${ID}`)).toEqual({
      ok: true,
      selector: { kind: 'service-cover', id: ID },
    });
    expect(from(`/media/home-reel-frame/${ID}`)).toEqual({
      ok: true,
      selector: { kind: 'home-reel-frame', id: ID },
    });
    expect(from(`/media/package-cover/${ID}?width=1600`)).toEqual({
      ok: true,
      selector: { kind: 'package-cover', id: ID, width: 1600 },
    });
    expect(from(`/media/package-cover/${ID}`)).toEqual({
      ok: true,
      selector: { kind: 'package-cover', id: ID },
    });
  });

  it('returns 404 outside /media/ and 400 for malformed selectors/queries/traversal', () => {
    expect(from('/api/v1/media/site-logo')).toEqual({ ok: false, status: 404 });
    expect(from('/media')).toEqual({ ok: false, status: 404 });
    for (const path of [
      '/media/',
      `/media/gallery-photo/${ID}/extra`,
      '/media/unknown/00000000-0000-4000-8000-000000000000',
      '/media/gallery-photo/not-a-uuid',
      '/media/gallery-photo/..%2F..%2Fbrand%2Flogo.jpg',
      '/media/gallery-photo/https%3A%2F%2Fr2.example%2Fobject%3FX-Amz-Signature%3Dabc',
      '/media/site-logo?width=800',
      '/media/site-logo?key=brand/logo.jpg',
      '/media/branch-cover/00000000-0000-4000-8000-000000000000?width=800',
      '/media/package-cover/00000000-0000-4000-8000-000000000000?width=abc',
      '/media/package-cover/00000000-0000-4000-8000-000000000000?width=0',
      '/media/package-cover/00000000-0000-4000-8000-000000000000?width=-1',
      '/media/package-cover/00000000-0000-4000-8000-000000000000?width=1.5',
      '/media/package-cover/00000000-0000-4000-8000-000000000000?key=covers/secret.jpg',
    ]) {
      expect(from(path), path).toEqual({ ok: false, status: 400 });
    }
  });
});
