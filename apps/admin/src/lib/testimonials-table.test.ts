import { describe, expect, it } from 'vitest';
import { TESTIMONIAL_IDENTITY_CELL_CLASS } from './testimonials-table';

describe('the testimonials identity-cell class vocabulary (#357)', () => {
  it('pins the whole string: the max-w-56 (14rem) cap and the preserved cursor-pointer', () => {
    // toBe pins the WHOLE string: 14rem cap, never max-w-72, cursor affordance kept.
    expect(TESTIMONIAL_IDENTITY_CELL_CLASS).toBe('max-w-56 cursor-pointer');
  });
});
