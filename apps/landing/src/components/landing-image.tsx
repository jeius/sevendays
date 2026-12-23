import type { ComponentPropsWithRef, ReactElement } from 'react';
import { type ResponsiveImageInput, responsiveImageAttrs } from '../lib/landing-image';

// Attributes the image policy owns outright. Callers cannot supply them
// through the remaining img props; the policy's values win last on the
// single rendered <img>, with no wrapper element and no <picture>.
type ManagedImgAttributes =
  | 'src'
  | 'srcSet'
  | 'sizes'
  | 'width'
  | 'height'
  | 'loading'
  | 'fetchPriority';

export type LandingImageProps = Omit<ComponentPropsWithRef<'img'>, ManagedImgAttributes> & {
  image: ResponsiveImageInput;
  alt: string;
  priority?: boolean;
};

export function LandingImage({
  image,
  priority,
  alt,
  ref,
  ...rest
}: LandingImageProps): ReactElement {
  const attrs = responsiveImageAttrs(image, priority);
  return (
    <img
      {...rest}
      alt={alt}
      ref={ref}
      src={attrs.src}
      srcSet={attrs.srcSet}
      sizes={attrs.sizes}
      width={attrs.width}
      height={attrs.height}
      loading={attrs.loading}
      fetchPriority={attrs.fetchPriority}
    />
  );
}
