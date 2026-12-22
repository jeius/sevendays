import type { PublicGalleryPhoto } from '@sevendays/types';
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

// The viewer's loading is the shared NON-hero policy (Task 1's attrs with
// no priority): only `.loading` is read here, the probe src never renders.
const VIEWER_LOADING = responsiveImageAttrs({ src: 'viewer' }).loading;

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

export const MOSAIC_CAROUSEL: DeepPartialValue<CarouselSettings, 'imageProps'> = {
  finite: false, // the wall loops
  preload: 2,
  padding: '16px',
  spacing: '30%',
  imageFit: 'contain',
  // Loading ONLY (the library owns src/srcSet/sizes): the shared lazy policy.
  imageProps: { loading: VIEWER_LOADING },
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
// caption law, and the same-URL cache win rides here too (the slide src IS
// the coverImageUrl the panel already rendered).
export function coverSlides(pkg: { name: string; coverImageUrl: string | null }): Slide[] {
  if (!pkg.coverImageUrl) return [];
  return [{ ...slideAttrs(imageForUrl(pkg.coverImageUrl)), alt: pkg.name }];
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
  imageProps: { loading: VIEWER_LOADING },
};

export const COVER_RENDER: Render = {
  buttonPrev: () => null,
  buttonNext: () => null,
};
