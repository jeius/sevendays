// The browser-facing landing image contract (#410, task 1): an internal
// rendering policy, NOT a wire schema. Callers supply either a plain URL
// (optionally with a complete intrinsic size pair) or a responsive set
// whose default `src` belongs to the set itself. This module never invents
// URLs, never hardcodes a width ladder, and never emits an Original
// fallback for a mismatched responsive default.

export interface ImgCandidate {
  src: string;
  width: number;
  height: number;
}

export type PlainImageInput = {
  src: string;
  width?: number;
  height?: number;
};

export type ResponsiveImageSetInput = {
  src: string;
  candidates: readonly [ImgCandidate, ...ImgCandidate[]];
  sizes: string;
};

export type ResponsiveImageInput = PlainImageInput | ResponsiveImageSetInput;

// The shipped local fallbacks (#410 task 2): exact-path intrinsic sizes for
// the six WebP stand-ins and the unchanged logo, so a local render reserves
// its real box instead of shifting. Exact paths only — a remote or CMS URL
// that merely shares a basename gets no invented dimensions.
const KNOWN_LOCAL_IMAGE_SIZES: Readonly<Record<string, { width: number; height: number }>> = {
  '/photos/cover_photo.webp': { width: 2000, height: 1333 },
  '/photos/service-recovery.webp': { width: 1600, height: 1063 },
  '/photos/service-framing.webp': { width: 1600, height: 1067 },
  '/photos/service-id.webp': { width: 1600, height: 2400 },
  '/photos/service-printing.webp': { width: 1600, height: 1067 },
  '/photos/cover-portrait.webp': { width: 1600, height: 2000 },
  '/photos/sd.png': { width: 751, height: 492 },
};

export function imageForUrl(src: string): ResponsiveImageInput {
  const known = KNOWN_LOCAL_IMAGE_SIZES[src];
  return known ? { src, width: known.width, height: known.height } : { src };
}

export interface ResponsiveImageAttrs {
  src: string;
  srcSet?: string;
  sizes?: string;
  width?: number;
  height?: number;
  loading: 'eager' | 'lazy';
  fetchPriority?: 'high';
}

function isPositivePixelDimension(value: number | undefined): value is number {
  return (
    typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value > 0
  );
}

function assertNonBlankSrc(src: string, label: string): void {
  if (typeof src !== 'string' || src.trim() === '') {
    throw new Error(`landing image ${label} src must be a nonblank string`);
  }
}

export function responsiveImageAttrs(
  image: ResponsiveImageInput,
  priority?: boolean
): ResponsiveImageAttrs {
  const loading: ResponsiveImageAttrs['loading'] = priority ? 'eager' : 'lazy';
  const priorityAttrs = priority ? ({ fetchPriority: 'high' } as const) : {};

  assertNonBlankSrc(image.src, 'default');

  if ('candidates' in image && image.candidates !== undefined) {
    const { candidates, sizes } = image;
    if (!Array.isArray(candidates) || candidates.length === 0) {
      throw new Error('landing image candidates must be a non-empty responsive set');
    }
    if (typeof sizes !== 'string' || sizes.trim() === '') {
      throw new Error('landing image sizes must be a nonblank display size');
    }

    const seenWidths = new Set<number>();
    for (const candidate of candidates) {
      assertNonBlankSrc(candidate.src, 'candidate');
      if (
        !isPositivePixelDimension(candidate.width) ||
        !isPositivePixelDimension(candidate.height)
      ) {
        throw new Error('landing image candidate dimensions must be positive pixel sizes');
      }
      if (seenWidths.has(candidate.width)) {
        throw new Error('landing image candidate widths must be distinct');
      }
      seenWidths.add(candidate.width);
    }

    const match = candidates.find((candidate) => candidate.src === image.src);
    if (!match) {
      throw new Error('landing image src must match a candidate in its responsive set');
    }

    return {
      src: image.src,
      srcSet: candidates.map((candidate) => `${candidate.src} ${candidate.width}w`).join(', '),
      sizes,
      width: match.width,
      height: match.height,
      loading,
      ...priorityAttrs,
    };
  }

  const width = 'width' in image ? image.width : undefined;
  const height = 'height' in image ? image.height : undefined;
  const completePair = isPositivePixelDimension(width) && isPositivePixelDimension(height);

  return {
    src: image.src,
    ...(completePair ? { width, height } : {}),
    loading,
    ...priorityAttrs,
  };
}
