import { describe, expect, it } from 'vitest';
import {
  TESTIMONIAL_DESKTOP_TABLE_CLASS,
  TESTIMONIAL_IDENTITY_CELL_CLASS,
  TESTIMONIAL_STACKED_LIST_CLASS,
} from './testimonials-table';

describe('the testimonials identity-cell class vocabulary (#357)', () => {
  it('pins the whole string: the max-w-56 (14rem) cap and the preserved cursor-pointer', () => {
    // toBe pins the WHOLE string: 14rem cap, never max-w-72, cursor affordance kept.
    expect(TESTIMONIAL_IDENTITY_CELL_CLASS).toBe('max-w-56 cursor-pointer');
  });
});

describe('the testimonials layout transition vocabulary (#375)', () => {
  it('switches both testimonial layouts at the same text-aware width', () => {
    expect(TESTIMONIAL_DESKTOP_TABLE_CLASS).toBe('@max-[max(700px,28rem)]:hidden');
    expect(TESTIMONIAL_STACKED_LIST_CLASS).toBe('hidden flex-col @max-[max(700px,28rem)]:flex');
  });
});
