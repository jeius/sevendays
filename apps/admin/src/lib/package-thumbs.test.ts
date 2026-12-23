import { servicePackageReadSchema } from '@sevendays/types';
import { describe, expect, it } from 'vitest';
import {
  packageTableCoverAfterError,
  packageTableCoverSource,
  packageThumbUrl,
} from './package-thumbs';

const ID = '00000000-0000-4000-8000-000000000011';
const STAMP = '2026-08-31T00:00:00.000Z';
const BASE = 'https://pub-test.r2.dev';

// Fixtures parse through the WIRE schema (the gallery-thumbs.test.ts
// posture): the table consumes exactly what the admin list read delivers,
// Date instances included.
function pkg(overrides: Record<string, unknown> = {}) {
  return servicePackageReadSchema.parse({
    id: ID,
    name: 'Basic Package',
    description: 'A package.',
    priceCents: 1000,
    durationMinutes: null,
    isActive: true,
    slug: 'basic-package',
    isFeatured: false,
    createdAt: STAMP,
    updatedAt: STAMP,
    coverImageUrl: `${BASE}/renditions/package-cover/cover-1600.webp`,
    coverImage: {
      src: `${BASE}/renditions/package-cover/cover-1600.webp`,
      width: 1600,
      height: 1200,
      srcset: [
        {
          src: `${BASE}/renditions/package-cover/cover-800.webp`,
          width: 800,
          height: 600,
        },
        {
          src: `${BASE}/renditions/package-cover/cover-1600.webp`,
          width: 1600,
          height: 1200,
        },
      ],
    },
    inclusions: [],
    frames: [],
    ...overrides,
  });
}

describe('packageThumbUrl, the versioned table proxy URL (#411)', () => {
  it('derives ?v= from the package updatedAt (epoch ms)', () => {
    const id = 'package-row-1';
    expect(packageThumbUrl({ id, updatedAt: new Date(1234) })).toBe(
      `/api/admin/service-packages/${id}/thumb?v=1234`
    );
  });

  it('advancing updatedAt changes the URL (structural invalidation)', () => {
    const before = packageThumbUrl({ id: ID, updatedAt: new Date(1234) });
    const after = packageThumbUrl({ id: ID, updatedAt: new Date(1235) });
    expect(after).not.toBe(before);
    expect(after).toBe(`/api/admin/service-packages/${ID}/thumb?v=1235`);
  });

  it('stable per unchanged updatedAt, the same row always yields the same URL', () => {
    expect(packageThumbUrl({ id: ID, updatedAt: new Date(1234) })).toBe(
      packageThumbUrl({ id: ID, updatedAt: new Date(1234) })
    );
  });
});

describe('the package table cover source (#411)', () => {
  it('converted (derived) rows serve the private thumbnail with coverImageUrl as fallback', () => {
    const row = pkg();
    expect(packageTableCoverSource(row)).toEqual({
      kind: 'thumb',
      src: `/api/admin/service-packages/${row.id}/thumb?v=${row.updatedAt.getTime()}`,
      fallbackSrc: row.coverImageUrl,
    });
  });

  it('legacy and not-derived rows use the single coverImageUrl directly, never the thumbnail route', () => {
    const legacyUrl = `${BASE}/covers/legacy-cover.jpg`;
    const legacy = pkg({ coverImageUrl: legacyUrl, coverImage: null });
    expect(packageTableCoverSource(legacy)).toEqual({ kind: 'url', src: legacyUrl });

    const omitted = pkg({ coverImageUrl: legacyUrl });
    const { coverImage: _omitted, ...withoutCoverImage } = omitted;
    expect(packageTableCoverSource(withoutCoverImage as typeof omitted)).toEqual({
      kind: 'url',
      src: legacyUrl,
    });
  });

  it('no cover keeps the empty cell', () => {
    expect(packageTableCoverSource(pkg({ coverImageUrl: null, coverImage: null }))).toEqual({
      kind: 'empty',
    });
  });

  it('a thumbnail error falls back once to the working coverImageUrl, then stops without a request loop', () => {
    const row = pkg();
    const initial = packageTableCoverSource(row);
    expect(initial.kind).toBe('thumb');
    const fallback = packageTableCoverAfterError(initial);
    expect(fallback).toEqual({ kind: 'url', src: row.coverImageUrl });
    expect(packageTableCoverAfterError(fallback)).toEqual({ kind: 'empty' });
    expect(packageTableCoverAfterError({ kind: 'empty' })).toEqual({ kind: 'empty' });
  });

  it('a failed single-URL legacy cover also settles on the empty cell without retrying', () => {
    expect(packageTableCoverAfterError({ kind: 'url', src: `${BASE}/covers/legacy.jpg` })).toEqual({
      kind: 'empty',
    });
  });
});
