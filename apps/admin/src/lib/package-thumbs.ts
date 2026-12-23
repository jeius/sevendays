import type { ServicePackageRead } from '@sevendays/types';

// The Service Package table's thumbnail seam (#411): ONE place builds the
// versioned same-origin proxy URL and selects the cell's image source, so a
// converted row never points the 40×30 cell at the default 1600 px body.
//
// Legacy/not-derived rows (coverImage null) carry no verified candidate set:
// their table cell uses the existing coverImageUrl directly. On a Thumbnail
// error the cell falls back once to that same coverImageUrl; a second error
// settles on the empty placeholder, so no request loop can form.

export type PackageTableCoverRow = Pick<
  ServicePackageRead,
  'id' | 'updatedAt' | 'coverImageUrl' | 'coverImage'
>;

export type PackageTableCover =
  | { kind: 'thumb'; src: string; fallbackSrc: string }
  | { kind: 'url'; src: string }
  | { kind: 'empty' };

/** The versioned proxy URL for one package row (?v= = updatedAt epoch ms). */
export function packageThumbUrl(pkg: Pick<ServicePackageRead, 'id' | 'updatedAt'>): string {
  return `/api/admin/service-packages/${pkg.id}/thumb?v=${pkg.updatedAt.getTime()}`;
}

/** The package table cell's initial image source for one wire row. */
export function packageTableCoverSource(row: PackageTableCoverRow): PackageTableCover {
  if (row.coverImageUrl === null) return { kind: 'empty' };
  if (row.coverImage) {
    return {
      kind: 'thumb',
      src: packageThumbUrl(row),
      fallbackSrc: row.coverImageUrl,
    };
  }
  return { kind: 'url', src: row.coverImageUrl };
}

/** One error transition: Thumbnail falls back once to coverImageUrl, then empty. */
export function packageTableCoverAfterError(cover: PackageTableCover): PackageTableCover {
  if (cover.kind === 'thumb') return { kind: 'url', src: cover.fallbackSrc };
  return { kind: 'empty' };
}
