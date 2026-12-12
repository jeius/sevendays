# Testimonials table truncation: design note (#357)

Status: approved 2026-12-12. Owner answered Q1 "as recommended" (the
`max-w-56` recommendation quoted below). Ticket: #357, parent #348.
Parent spec: `docs/specs/2026-11-22-pre-handover-polish-spec.md` item 3
(lines 73-78), ratified and unchanged by this note. Implementation plan:
`docs/superpowers/plans/2026-12-12-testimonials-table-truncation.md`.

## Problem (recon, 2026-12-12)

- Desktop identity cell: `apps/admin/src/components/testimonials/testimonials-screen.tsx:601`
  is `<TableCell className='cursor-pointer'>`, unconstrained under the
  table's auto layout, so a very long quote widens the column and pushes
  the Actions cell (`:637-650`) off-screen / into horizontal scroll.
- The collapsed quote (`:630`) already carries `truncate`, but without a
  width constraint on the identity column the truncate never engages.
- Prior art: `apps/admin/src/components/audit/audit-log-screen.tsx:245,252`
  caps cells with `max-w-56 truncate` / `max-w-72 truncate`.

## Decision

Cap the desktop identity column at `max-w-56` (14rem): the identity
`TableCell` (`:601`) gains the cap, making the existing `truncate` on the
collapsed quote (`:630`) effective so the quote collapses to one
ellipsized line and Actions stays visible. The class is exported as the
constant `TESTIMONIAL_IDENTITY_CELL_CLASS` from a new admin lib seam
(`apps/admin/src/lib/testimonials-table.ts`, value `'max-w-56 cursor-pointer'`)
consumed by the cell, and pinned by that seam's lib test, per the admin
suite's class-vocabulary pattern (cf. `brand-lockup.ts`).

## Tradeoff recorded (Q1, owner-approved as recommended)

Is a `max-w-56` cap (14rem) right for the desktop identity column? The
alternative is `max-w-72` (18rem), which shows more of the quote but
leaves less room for Actions near the 700px layout switch. Recommendation
approved: **14rem**, matching the tighter Audit Log precedent
(`audit-log-screen.tsx:245`). The expanded quote still wraps in full;
the stacked preview still uses its available width.

## Unchanged

- Toggle paths: `toggleExpanded` (`:394`), row-click (`:599`), actions
  cluster toggle (`:643`), stacked header button (`:692`).
- Expanded desktop panel (`:654`, `ExpandPanel colSpan={3}`) wraps the
  full quote; the collapsed line stays hidden while expanded.
- Stacked posture (`:680-710`, below the 700px container breakpoint):
  `w-full` (`:691`) and already `truncate` (`:703`); verified to obey the
  same law, no `max-w-56` on stacked, and no stacked code change unless
  browser evidence proves one is needed.
- Scope: the testimonials table only (parent spec line 78).

## Verification (summary; detail in the plan)

Class-vocabulary pin on the wired seam constant plus a grep proving the
component consumes it (the pin alone cannot prove wiring); local/fixture
browser acceptance with a deterministic 600-character quote, checked
just above the 700px container breakpoint (not only at wide viewport)
for Actions visibility and no horizontal scroll, plus expanded and
stacked behavior with toggling. No live CMS data mutation.
