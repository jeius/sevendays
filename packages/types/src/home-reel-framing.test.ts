import { describe, expect, it } from 'vitest';
import {
  focusAfterPan,
  type HomeReelFraming,
  homeReelFramingSchema,
  projectCover,
} from './home-reel-framing.js';

// The one framing value from the brief: a source focus near the top right.
const f: HomeReelFraming = { x: 0.9, y: 0.2, zoom: 1 };
const square = { width: 100, height: 100 };
const phone = { width: 100, height: 200 };
const desktop = { width: 200, height: 100 };
const center = { x: 0.5, y: 0.5 };
const ticks = Array.from({ length: 41 }, (_, index) => (20 + index) / 20);

describe('homeReelFramingSchema (strict normalized source focus)', () => {
  it('accepts the normalized corners and all 41 zoom ticks', () => {
    expect(homeReelFramingSchema.safeParse({ x: 0, y: 1, zoom: 1 }).success).toBe(true);
    for (const zoom of ticks) {
      expect(homeReelFramingSchema.safeParse({ x: 0.25, y: 0.75, zoom }).success).toBe(true);
    }
    expect(ticks).toHaveLength(41);
    expect(ticks[0]).toBe(1);
    expect(ticks[40]).toBe(3);
  });

  it('rejects ambiguous framing', () => {
    const values: unknown[] = [
      // Missing y.
      { x: 0.5, zoom: 1 },
      // Out of the normalized source range.
      { x: -0.01, y: 0.5, zoom: 1 },
      { x: 0.5, y: 1.01, zoom: 1 },
      // Nonfinite values.
      { x: Number.NaN, y: 0.5, zoom: 1 },
      { x: Number.POSITIVE_INFINITY, y: 0.5, zoom: 1 },
      { x: 0.5, y: Number.NEGATIVE_INFINITY, zoom: 1 },
      // String numbers: no coercion.
      { x: '0.5', y: 0.5, zoom: 1 },
      // Not one of the 41 ticks (0.95 is 19/20, 1.01 is off-grid, 3.05 is 61/20).
      { x: 0.5, y: 0.5, zoom: 0.95 },
      { x: 0.5, y: 0.5, zoom: 1.01 },
      { x: 0.5, y: 0.5, zoom: 3.05 },
      // Per-layout crops are not part of the one source value.
      { x: 0.5, y: 0.5, zoom: 1, phone: { width: 1, height: 1 } },
      { x: 0.5, y: 0.5, zoom: 1, desktop: { width: 1, height: 1 } },
    ];
    for (const value of values) {
      expect(homeReelFramingSchema.safeParse(value).success).toBe(false);
    }
  });
});

describe('projectCover (one source focus, any box)', () => {
  it('keeps the focus inside the covered image', () => {
    const at1xPhone = projectCover(square, phone, f, center);
    expect(at1xPhone.size).toEqual({ width: 200, height: 200 });
    expect(at1xPhone.offset.x).toBeCloseTo(-50);
    expect(at1xPhone.offset.y).toBeCloseTo(0);

    const at1xDesktop = projectCover(square, desktop, f, center);
    expect(at1xDesktop.size).toEqual({ width: 200, height: 200 });
    expect(at1xDesktop.offset.x).toBeCloseTo(0);
    expect(at1xDesktop.offset.y).toBeCloseTo(50);

    const zoomed: HomeReelFraming = { ...f, zoom: 2 };
    const at2xPhone = projectCover(square, phone, zoomed, center);
    expect(at2xPhone.size).toEqual({ width: 400, height: 400 });
    expect(at2xPhone.offset.x).toBeCloseTo(-150);
    expect(at2xPhone.offset.y).toBeCloseTo(100);

    const at2xDesktop = projectCover(square, desktop, zoomed, center);
    expect(at2xDesktop.size).toEqual({ width: 400, height: 400 });
    expect(at2xDesktop.offset.x).toBeCloseTo(-100);
    expect(at2xDesktop.offset.y).toBeCloseTo(120);

    // Real inverse: project focus A and a different focus B into an
    // unclamped box, then feed the offset delta through the pan helper. The
    // recovered focus must be B (not merely "projection is pure").
    const source = { width: 1000, height: 500 };
    const box = { width: 400, height: 400 };
    const focusA: HomeReelFraming = { x: 0.6, y: 0.4, zoom: 1.5 };
    const focusB: HomeReelFraming = { x: 0.3, y: 0.65, zoom: 1.5 };
    const projectedA = projectCover(source, box, focusA, center);
    const projectedB = projectCover(source, box, focusB, center);
    const recovered = focusAfterPan(
      { x: focusA.x, y: focusA.y },
      projectedA.size,
      projectedA.offset,
      projectedB.offset
    );
    expect(recovered.x).toBeCloseTo(focusB.x, 10);
    expect(recovered.y).toBeCloseTo(focusB.y, 10);
  });

  it('ignores clamped-axis floating-point noise and blocked input', () => {
    // 1200x800 source in a 385px-high Phone box at 1.05x: our projection's
    // vertical limit is 9.625000000000028 while the cropper clamps to 9.625.
    const source = { width: 1200, height: 800 };
    const box = { width: (385 * 390) / (844 * 0.82), height: 385 };
    const framing: HomeReelFraming = { x: 0.6, y: 0.35, zoom: 1.05 };
    const projected = projectCover(source, box, framing, center);
    expect(projected.offset.y).toBeCloseTo(9.625, 12);
    const noisy = focusAfterPan(
      { x: framing.x, y: framing.y },
      projected.size,
      { x: projected.offset.x, y: projected.offset.y + 2.8e-14 },
      { x: projected.offset.x + 8, y: projected.offset.y }
    );
    // The untouched axis keeps its canonical value instead of drifting to
    // 0.5 - 9.625 / size.height.
    expect(noisy.y).toBe(framing.y);
    expect(noisy.y).not.toBeCloseTo(0.5 - projected.offset.y / projected.size.height, 4);
    expect(noisy.x).toBeCloseTo(0.5 - (projected.offset.x + 8) / projected.size.width, 10);

    // A completely blocked input (same offset both times) returns the
    // previous focus unchanged: callers can detect "nothing moved" and
    // never seed a custom focus from it.
    const blocked = focusAfterPan({ x: 0.42, y: 0.77 }, projected.size, projected.offset, {
      ...projected.offset,
    });
    expect(blocked).toEqual({ x: 0.42, y: 0.77 });
  });

  it('keeps defaults distinct from an explicit focus', () => {
    const phoneDefault = projectCover(square, phone, null, { x: 1, y: 0.5 });
    expect(phoneDefault.offset.x).toBeCloseTo(-50);
    expect(phoneDefault.offset.y).toBeCloseTo(0);

    const desktopDefault = projectCover(square, desktop, null, { x: 0.5, y: 0.2 });
    expect(desktopDefault.offset.x).toBeCloseTo(0);
    expect(desktopDefault.offset.y).toBeCloseTo(30);

    // Panning (-50,0) → (-20,0) on a 200×200 image inverts x only: the
    // untouched y keeps its source coordinate (0.2, not the centre 0.5).
    const panned = focusAfterPan(
      { x: 0.9, y: 0.2 },
      { width: 200, height: 200 },
      { x: -50, y: 0 },
      { x: -20, y: 0 }
    );
    expect(panned.x).toBeCloseTo(0.6);
    expect(panned.y).toBeCloseTo(0.2);
    expect(panned).not.toEqual({ x: 0.6, y: 0.5 });
  });
});
