import type { ServicePackageRead } from '@sevendays/types';
import {
  type ImgCandidate,
  imageForUrl,
  type ResponsiveImageInput,
  type ResponsiveImageSetInput,
} from './landing-image';

export type PackageCoverSlot = 'catalog' | 'detail' | 'home' | 'viewer';

// Display-slot estimates (#411 task 4), pinned against the real CSS:
// catalog max-w-5xl px-6 two-col gap-6 (476px at 1440 / 342px at 390),
// detail max-w-5xl px-6 md:col-span-3 (586px / 342px), home max-w-6xl px-6
// 12-col gap-12 col-span-8 (720px / ~342px), viewer lets YARL size slides.
const SLOT_SIZES: Readonly<Record<PackageCoverSlot, string>> = {
  catalog: '(min-width: 1024px) 476px, (min-width: 640px) calc(50vw - 36px), calc(100vw - 48px)',
  detail: '(min-width: 1024px) 586px, (min-width: 768px) calc(60vw - 29px), calc(100vw - 48px)',
  home: '(min-width: 1152px) 720px, (min-width: 1024px) calc(66.67vw - 48px), calc(100vw - 48px)',
  viewer: '100vw',
};

type PackageCoverSource = Pick<ServicePackageRead, 'coverImageUrl' | 'coverImage'>;

// The Service Package cover adapter (#411): Task 1's structured candidates
// feed the shared landing image policy as-is, so there is no second srcset
// serializer. A converted cover always wins over its compatibility URL (D10:
// never render an Original while a Rendition exists); URL-only legacy rows
// keep imageForUrl's existing behavior without invented dimensions, and empty
// rows are null (the CoverPanel placeholder).
export function packageCoverImage(
  pkg: PackageCoverSource,
  slot: PackageCoverSlot
): ResponsiveImageInput | null {
  const cover = pkg.coverImage;
  if (cover && cover.srcset.length > 0) {
    const [first, ...rest] = cover.srcset;
    if (first) {
      const candidates: [ImgCandidate, ...ImgCandidate[]] = [first, ...rest];
      const image: ResponsiveImageSetInput = {
        src: cover.src,
        candidates,
        sizes: SLOT_SIZES[slot],
      };
      return image;
    }
  }
  if (pkg.coverImageUrl && pkg.coverImageUrl.trim() !== '') {
    return imageForUrl(pkg.coverImageUrl);
  }
  return null;
}
