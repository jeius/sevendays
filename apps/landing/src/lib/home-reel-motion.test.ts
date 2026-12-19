import { describe, expect, it } from 'vitest';
import {
  advance,
  anchorLocal,
  canZoom,
  type Hold,
  pause,
  resume,
  scaleFor,
} from './home-reel-motion';

const h: Hold = { direction: 'in', elapsedMs: 0, running: true };

describe('Home Reel hold motion (#400)', () => {
  it('counts an odd wrap and a manual skip as advances, but not the same segment', () => {
    const b = advance(h, 0, 1);
    const c = advance(b, 1, 2);
    const a = advance(c, 2, 0);
    expect([h, b, c, a].map((v) => v.direction)).toEqual(['in', 'out', 'in', 'out']);
    expect(advance(h, 0, 2).direction).toBe('out');
    expect(advance(b, 1, 1)).toBe(b);
  });

  it('meets at clamped endpoints without reversing mid-hold', () => {
    for (const d of ['in', 'out'] as const) {
      const s = [-1, 0, 1250, 2500, 3750, 5000, 6000].map((t) => scaleFor(d, t));
      expect([s[0], s[1], s[5], s[6]]).toEqual(
        d === 'in' ? [1, 1, 1.03, 1.03] : [1.03, 1.03, 1, 1]
      );
      expect(
        s.slice(1, 5).every((v, i) => {
          const next = s[i + 2];
          return next !== undefined && (d === 'in' ? v < next : v > next);
        })
      ).toBe(true);
    }
  });

  it('retargets while still paused and retains elapsed time on ordinary resume', () => {
    const frozen = pause(h, 2100);
    expect(resume(frozen)).toEqual({ ...h, elapsedMs: 2100 });
    expect(advance(frozen, 0, 2)).toEqual({ direction: 'out', elapsedMs: 0, running: false });
    expect(advance(frozen, 0, 0)).toBe(frozen);
  });

  it('gates zoom and derives the local anchor without changing saved focus or zoom', () => {
    expect(canZoom(true, 3, false, false)).toBe(true);
    expect([
      canZoom(false, 3, false, false),
      canZoom(true, 1, false, false),
      canZoom(true, 3, true, false),
      canZoom(true, 3, false, true),
    ]).toEqual([false, false, false, false]);
    const crop = Object.freeze({ x: 0.25, y: 0.75, zoom: 2 });
    expect(anchorLocal({ width: 800, height: 400 }, crop)).toEqual({ x: 200, y: 300 });
    expect(crop).toEqual({ x: 0.25, y: 0.75, zoom: 2 });
  });
});
