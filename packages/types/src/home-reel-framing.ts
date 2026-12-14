import { z } from 'zod';

// The Home Reel framing (#383): ONE normalized source focus shared by every
// layout. x/y are fractions of the source image measured from the top left;
// zoom is one of 41 ticks from 20/20 (fit) to 60/20 (3×). No per-layout crop
// is stored: phone, desktop and the cropper all project this same value.
const zoomTicks = Array.from({ length: 41 }, (_, index) => (20 + index) / 20);
const zoomTickSet = new Set(zoomTicks);

// Strict: no coercion, no rounding, no extra keys. min/max also reject the
// nonfinite values (NaN, ±Infinity), and zoom must be an exact tick.
export const homeReelFramingSchema = z.strictObject({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  zoom: z.number().refine((zoom) => zoomTickSet.has(zoom), {
    message: 'Zoom must be one of the 41 ticks from 20/20 through 60/20.',
  }),
});

export type HomeReelFraming = z.infer<typeof homeReelFramingSchema>;

export type Size = { width: number; height: number };
export type Point = { x: number; y: number };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// Project the one source focus into a box. The image covers the box (scale
// is the larger ratio) then framing shifts it. A custom focus pins the source
// point under the box centre, clamped to the covered edge; the default is the
// alignment (object-position) rule. Offsets are centre-relative CSS pixels.
export const projectCover = (
  source: Size,
  box: Size,
  framing: HomeReelFraming | null,
  alignment: Point
): { size: Size; offset: Point } => {
  const scale =
    Math.max(box.width / source.width, box.height / source.height) * (framing?.zoom ?? 1);
  const size = { width: source.width * scale, height: source.height * scale };
  const axis = (rendered: number, boxLength: number, focus: number | undefined, align: number) => {
    const halfOverflow = (rendered - boxLength) / 2;
    return focus === undefined
      ? (0.5 - align) * 2 * halfOverflow
      : clamp((0.5 - focus) * rendered, -halfOverflow, halfOverflow);
  };
  return {
    size,
    offset: {
      x: axis(size.width, box.width, framing?.x, alignment.x),
      y: axis(size.height, box.height, framing?.y, alignment.y),
    },
  };
};

// One rendered pixel is the smallest movement staff can intend; anything
// below this is the cropper's own clamp/rounding noise (for example
// 9.625000000000028 vs 9.625), never a pan.
export const PAN_TOLERANCE_PX = 0.5;

// Turn real pan movement back into source coordinates. Only an axis the user
// actually moved (by more than the pixel tolerance) is inverted
// (0.5 − offset / rendered); the untouched coordinate is kept, so a clamped
// edge, fractional rendered size or a rounded crop rectangle can never
// rewrite the canonical focus. A completely blocked input returns `previous`
// unchanged, letting callers detect that nothing moved and avoid seeding a
// custom focus from it.
export const focusAfterPan = (
  previous: Point,
  size: Size,
  before: Point,
  after: Point,
  tolerance: number = PAN_TOLERANCE_PX
): Point => {
  const movedX = Math.abs(after.x - before.x) > tolerance;
  const movedY = Math.abs(after.y - before.y) > tolerance;
  if (!movedX && !movedY) {
    return previous;
  }
  return {
    x: movedX ? 0.5 - after.x / size.width : previous.x,
    y: movedY ? 0.5 - after.y / size.height : previous.y,
  };
};
