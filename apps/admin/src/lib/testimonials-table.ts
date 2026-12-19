// The testimonials identity-cell class vocabulary (#357): the max-w-56 cap
// (14rem, the audit-log max-w-56 prior art) makes the existing quote
// `truncate` effective, so a long quote collapses to one ellipsized line
// instead of widening the column and pushing Actions off-screen.
export const TESTIMONIAL_IDENTITY_CELL_CLASS = 'max-w-56 cursor-pointer';

// #375: both testimonial presentations switch at the same text-aware
// container width: the larger of the 700px floor and 28rem (28 x root, so
// 896px at a 32px root). The table is visible at equality; below that only
// the stacked list is visible. Keep each class name a static literal so
// Tailwind discovers it.
export const TESTIMONIAL_DESKTOP_TABLE_CLASS = '@max-[max(700px,28rem)]:hidden';
export const TESTIMONIAL_STACKED_LIST_CLASS = 'hidden flex-col @max-[max(700px,28rem)]:flex';
