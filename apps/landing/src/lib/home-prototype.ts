import type {
  GalleryRead,
  PublicTestimonial,
  ServicePackageRead,
  SiteSettings,
  StudioServiceWithBranches,
} from '@sevendays/types';

// PROTOTYPE: structurally distinct photography-studio homepage variants
// switchable via `?variant=A|B|C|D` on `/` (see prototype/UI.md Sub-shape A).
export type HomeVariantId = 'A' | 'B' | 'C' | 'D';

export interface HomeVariantMeta {
  id: HomeVariantId;
  name: string;
  typography: string;
}

export const HOME_VARIANTS: readonly [HomeVariantMeta, ...HomeVariantMeta[]] = [
  { id: 'A', name: 'Monograph', typography: 'Bodoni Moda + Figtree' },
  { id: 'B', name: 'Darkroom', typography: 'Bricolage + Figtree' },
  { id: 'C', name: 'Atelier', typography: 'Instrument Serif + Host Grotesk' },
  { id: 'D', name: 'Darkroom × Atelier', typography: 'Instrument Serif + Host Grotesk' },
] as const;

export const DEFAULT_HOME_VARIANT: HomeVariantId = 'D';

export function getHomeVariantMeta(id: HomeVariantId): HomeVariantMeta {
  return HOME_VARIANTS.find((v) => v.id === id) ?? HOME_VARIANTS[0];
}

export function cycleHomeVariant(current: HomeVariantId, direction: -1 | 1): HomeVariantId {
  const idx = HOME_VARIANTS.findIndex((v) => v.id === current);
  const base = idx === -1 ? 0 : idx;
  const next = (base + direction + HOME_VARIANTS.length) % HOME_VARIANTS.length;
  return HOME_VARIANTS[next]?.id ?? DEFAULT_HOME_VARIANT;
}

export interface HomePrototypeProps {
  settings: SiteSettings;
  packages: ServicePackageRead[];
  services: StudioServiceWithBranches[];
  gallery: GalleryRead;
  testimonials: PublicTestimonial[];
}
