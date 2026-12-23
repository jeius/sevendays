import type { PublicGalleryPhoto, ServicePackageRead } from '@sevendays/types';
import type {
  CarouselSettings,
  ControllerSettings,
  DeepPartialValue,
  Labels,
  Render,
  Slide,
  SlideImage,
} from 'yet-another-react-lightbox';
// Type-only: loads the Captions plugin's SlideImage.description module
// augmentation into the type graph (erased at runtime, the plain-node
// vitest graph never loads the plugin; the captions law typechecks without it).
import type {} from 'yet-another-react-lightbox/plugins/captions';
import { imageForUrl, type ResponsiveImageInput, responsiveImageAttrs } from './landing-image';
import { packageCoverImage } from './package-cover';

// The landing image viewer's pure seam (#336 D5): the slide mapping and the
// pinned option vocabulary, in the gallery-tabs.ts lib-seam shape. The wall
// and the viewer share ONE alt law, the fallback constant below is the
// single source both the grid's img and the slides map through.
export const GALLERY_ALT_FALLBACK = 'Studio gallery photograph';

// The cache win (D5, pinned): the slide src is the SAME photoUrl the wall
// already rendered (photoUrl has no variants on the public wire), so the
// first viewer open is served from the browser cache, no second download
// of a "full-size" variant that doesn't exist. The accepted trade-off: the
// public gallery payload carries no image dimensions, so the library
// discovers them on load (its loading placeholder covers the gap).

// The adapter onto the shared landing image policy (#410 task 3): Task 1's
// validator owns the selected URL and the real dimensions, this seam only
// re-expresses them in the library's slide vocabulary. A responsive set
// becomes a candidate ARRAY (never an HTML srcset string, and never a
// sizes string: the library derives viewer sizes itself); a plain URL
// keeps its URL and carries dimensions ONLY as a complete validated pair,
// so dimensions are never invented for a remote/CMS photo.
export function slideAttrs(
  image: ResponsiveImageInput
): Pick<SlideImage, 'src' | 'width' | 'height' | 'srcSet'> {
  const attrs = responsiveImageAttrs(image);
  if ('candidates' in image && image.candidates !== undefined) {
    return {
      src: attrs.src,
      width: attrs.width,
      height: attrs.height,
      srcSet: image.candidates.map((candidate) => ({
        src: candidate.src,
        width: candidate.width,
        height: candidate.height,
      })),
    };
  }
  return {
    src: attrs.src,
    ...(attrs.width !== undefined ? { width: attrs.width } : {}),
    ...(attrs.height !== undefined ? { height: attrs.height } : {}),
  };
}

export function photoSlides(
  photos: PublicGalleryPhoto[],
  { captions = false }: { captions?: boolean } = {}
): Slide[] {
  return photos.map((photo) => ({
    // The wall URL through the shared policy (imageForUrl): known locals
    // arrive with their real size, remote/CMS URLs stay dimensionless.
    ...slideAttrs(imageForUrl(photo.photoUrl)),
    alt: photo.title ?? GALLERY_ALT_FALLBACK,
    // D3: the caption follows the surface's law, mapped ONLY where the
    // surface asks AND the photo carries one; the key stays absent
    // otherwise (the plugin renders the line only when a slide has one).
    ...(captions && photo.caption ? { description: photo.caption } : {}),
  }));
}

// The mosaic variant's pinned option vocabulary (D6). #340's cover variant
// adds its own constants beside these; nothing here is a variant switch.
export const MOSAIC_CONTROLLER: DeepPartialValue<ControllerSettings, 'ref'> = {
  closeOnEscape: true, // the library default, set explicit to name the gesture
  closeOnBackdropClick: true, // ruled ON, defaults FALSE upstream (D6)
  closeOnPullUp: false, // pull-close stays out of the ruled gesture set
  closeOnPullDown: false,
};

// No imageProps loading on either carousel: the library mounts slides in
// [index - preload, index + preload], and loading="lazy" can defer those
// preload neighbours in some browsers/viewports, so a fast swipe could
// land on a blank slide. Eagerness is the library default (absent key).
export const MOSAIC_CAROUSEL: DeepPartialValue<CarouselSettings, 'imageProps'> = {
  finite: false, // the wall loops
  preload: 2,
  padding: '16px',
  spacing: '30%',
  imageFit: 'contain',
};

export const VIEWER_LABELS: Labels = {
  Previous: 'Previous photo',
  Next: 'Next photo',
  Close: 'Close photo viewer',
};

// The cover variant (#336 D4/D5): the package-detail cover zooms as a LONE
// image. The mapping carries D4's law itself, a null cover maps to ZERO
// slides (the initials placeholder is not a photograph and does not zoom),
// so the inertness is structural, not a render-site convention. The slide
// carries the package name as its alt (the CoverPanel img's own alt law,
// one source) and never a title or description: a lone image has no
// caption law. A converted cover goes through the shared package adapter
// (#411), with the widest Rendition as the slide's default src so zoom has
// every width; a URL-only legacy cover keeps the same-URL cache win.
export function coverSlides(
  pkg: { name: string } & Pick<ServicePackageRead, 'coverImageUrl' | 'coverImage'>
): Slide[] {
  const image = packageCoverImage(pkg, 'viewer');
  if (!image) return [];
  return [{ ...slideAttrs(largestCandidateAsSrc(image)), alt: pkg.name }];
}

function largestCandidateAsSrc(image: ResponsiveImageInput): ResponsiveImageInput {
  if (!('candidates' in image)) return image;
  const largest = image.candidates.reduce((widest, candidate) =>
    candidate.width > widest.width ? candidate : widest
  );
  return { ...image, src: largest.src };
}

// The lone-image option vocabulary (D4): the single slide cannot loop, and
// the arrows are hidden by the library's named render slots (no arrows
// render at all). No Counter joins the cover variant's plugins, that
// lives in PhotoViewer's variant branch. The controller (Esc / backdrop /
// × close, pull-close off) and the labels are SHARED with the mosaic
// variant (D5's "the shared labels strings").
export const COVER_CAROUSEL: DeepPartialValue<CarouselSettings, 'imageProps'> = {
  finite: true,
  preload: 2,
  padding: '16px',
  spacing: '30%',
  imageFit: 'contain',
};

export const COVER_RENDER: Render = {
  buttonPrev: () => null,
  buttonNext: () => null,
};
