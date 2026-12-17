export type Hold = {
  direction: 'in' | 'out';
  elapsedMs: number;
  running: boolean;
};

export function advance<T extends string | number>(h: Hold, from: T, to: T): Hold {
  if (from === to) return h;
  return {
    direction: h.direction === 'in' ? 'out' : 'in',
    elapsedMs: 0,
    running: h.running,
  };
}

export function pause(h: Hold, elapsedMs: number): Hold {
  return { ...h, elapsedMs, running: false };
}

export function resume(h: Hold): Hold {
  return { ...h, running: true };
}

export function scaleFor(direction: Hold['direction'], elapsedMs: number): number {
  const t = Math.min(1, Math.max(0, elapsedMs / 5000));
  // Smoothstep eases to rest at each cut without reversing within a hold.
  const eased = t * t * (3 - 2 * t);
  return 1 + 0.03 * (direction === 'in' ? eased : 1 - eased);
}

export function canZoom(
  rotating: boolean,
  count: number,
  failed: boolean,
  reduced: boolean
): boolean {
  return rotating && count > 1 && !failed && !reduced;
}

export function anchorLocal(
  box: { width: number; height: number },
  focus: { x: number; y: number }
): { x: number; y: number } {
  return { x: box.width * focus.x, y: box.height * focus.y };
}
