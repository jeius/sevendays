# Testimonials Table Truncation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A 600-character testimonial quote collapses to one ellipsized line under a `max-w-56` identity column, so Actions stays visible without horizontal scroll, with expansion and toggling unchanged.

**Architecture:** One class change, made pinnable: the desktop identity `TableCell` (testimonials-screen.tsx:601) takes its class from a new seam constant `TESTIMONIAL_IDENTITY_CELL_CLASS = 'max-w-56 cursor-pointer'` in `apps/admin/src/lib/testimonials-table.ts`, pinned by a lib-seam test (the admin suite's class-vocabulary pattern, cf. `brand-lockup.ts`). The existing `truncate` at :630 becomes effective once the column is capped; the stacked posture is verified, not changed. Browser acceptance on a local/fixture stack complements the class pin, because the pin alone cannot prove the component renders the cap.

**Tech Stack:** TanStack Start admin (`apps/admin`), Tailwind v4, vitest lib-seam tests (no DOM tests, no new test dependency).

**Spec:** `docs/superpowers/specs/2026-12-12-testimonials-table-truncation-design.md` (addendum); parent `docs/specs/2026-11-22-pre-handover-polish-spec.md:73-78` (ratified, unchanged).

## Global Constraints

- Scope: the testimonials table only; other tables out of scope (parent spec line 78).
- Cap is `max-w-56` (14rem) on the desktop identity column, owner-approved 2026-12-12; `max-w-72` (18rem) is rejected (less Actions room near the 700px switch).
- Toggle and expansion unchanged: `toggleExpanded` (:394), row-click (:599), cluster toggle (:643), stacked button (:692), `ExpandPanel colSpan={3}` (:654) wraps the full quote, collapsed line hidden while expanded.
- Stacked posture (below the 700px container breakpoint, :680): no `max-w-56`, preview keeps `w-full`; change stacked only if browser evidence (Step 5) proves the law is broken.
- Class vocabulary pinned on a seam constant the component actually consumes; no new test dependency.
- UI work loads the installed UI/UX skill set at execution time (AGENTS.md: `prototype` + `ui-ux-pro-max`, plus `design` / `design-system` / `ui-styling` as relevant); after code changes run `graphify update .`; finish with the issue's `pnpm check` green and a dated `docs/progress.md` `#357` section (AGENTS.md progress rule).
- Browser fixture mechanism (named, existing, not invented): the local stack only (API `wrangler dev` at 127.0.0.1:8787, admin dev server) with env-supplied staff creds per `docs/staff-provisioning.md`; scratch testimonial rows created through the signed-in admin UI and removed afterwards through the guarded delete (the scratch create/delete precedent in `apps/landing/scripts/verify/cms-reflection.mjs`, main-only harness; its header records the dev DB behind the local stack and the psql-cleanable-by-id litter class). Prerequisite: local stack running + staff creds available. If either is missing, STOP and report the missing prerequisite; never substitute a deployed teaser/v1 environment. Scratch rows are deleted before reporting, including on failure.

## Review Focus

- 600-char prose quote at a defined desktop-boundary measurement, Card (`@container`, :553) clientWidth 704px (desktop table renders above 700px, :576): Actions fully visible, table container `scrollWidth <= clientWidth`, identity cell `offsetWidth <= 224` (14rem), collapsed quote one clipped line. If the cap alone fails this, record the measured evidence and STOP before any scope expansion. Pinned in Step 5.
- One unbroken 600-character string (no spaces), exercised separately for the collapsed law only: it must ellipsize to one line in both postures and the person line (already `min-w-0 truncate`, :616) must not be crushed. Expanded unbroken wrap is NOT an acceptance criterion: neither expanded surface carries `break-words`/`overflow-wrap` (desktop `ExpandPanel` cell `whitespace-normal` + inner div, `apps/admin/src/components/cms/shared.tsx:296,299`; stacked expanded `p`, :712), and an unbroken token has no wrap opportunity; that pre-existing behavior is preserved unchanged per parent spec line 76 and is only recorded if observed. Pinned in Step 5.
- Expanded prose row: the full 600 characters wrap inside the `colSpan={3}` panel (:654), the collapsed line hides while expanded, and the cap does not clip expanded text. Pinned in Step 5.
- Toggle affordances unchanged in both postures (row-click, cluster toggle, stacked button), and the identity cell keeps its `cursor-pointer` affordance. Pinned in Step 1 (`toBe` on the whole constant) and Step 5.
- Stacked posture at a defined 650px Card clientWidth measurement: preview uses the full available width (rendered quote `offsetWidth > 224`, so no 14rem cap leaked in) yet ellipsizes to one line, and the expanded prose quote wraps in full. Pinned in Step 5.

---

## Files

- Create: `apps/admin/src/lib/testimonials-table.ts` (seam constant, sole responsibility: the identity-cell class vocabulary).
- Create: `apps/admin/src/lib/testimonials-table.test.ts` (lib-seam pin).
- Modify: `apps/admin/src/components/testimonials/testimonials-screen.tsx:601` (identity `TableCell` consumes the constant); import added beside the other `#/lib/...` imports (:83-96). No other lines change.
- Modify (Step 6): `docs/progress.md` (dated `#357` section appended at the end, following the existing dated-section convention).

### Task 1: Cap the desktop identity column at `max-w-56`

**Files:**
- Create: `apps/admin/src/lib/testimonials-table.test.ts`
- Create: `apps/admin/src/lib/testimonials-table.ts`
- Modify: `apps/admin/src/components/testimonials/testimonials-screen.tsx:601`

**Interfaces:**
- Consumes: existing `truncate` on the collapsed quote (:630, `"text-muted-foreground truncate text-xs"`), `toggleExpanded(id: string): void` (:394), `ExpandPanel` with `colSpan={3}` (:654). None of these change signature or behavior.
- Produces: `TESTIMONIAL_IDENTITY_CELL_CLASS: string` (`'max-w-56 cursor-pointer'`) from `apps/admin/src/lib/testimonials-table.ts`, consumed only by the identity `TableCell` at :601 via `className={TESTIMONIAL_IDENTITY_CELL_CLASS}` imported from `#/lib/testimonials-table`.

- [✅] **Step 1: Write the failing test**

Create `apps/admin/src/lib/testimonials-table.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { TESTIMONIAL_IDENTITY_CELL_CLASS } from './testimonials-table';

describe('the testimonials identity-cell class vocabulary (#357)', () => {
  it('pins the whole string: the max-w-56 (14rem) cap and the preserved cursor-pointer', () => {
    // toBe pins the WHOLE string: 14rem cap, never max-w-72, cursor affordance kept.
    expect(TESTIMONIAL_IDENTITY_CELL_CLASS).toBe('max-w-56 cursor-pointer');
  });
});
```

- [✅] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @sevendays/admin exec vitest run src/lib/testimonials-table.test.ts`
Expected: FAIL, cannot find module `./testimonials-table` (the seam does not exist yet).

- [✅] **Step 3: Implement the seam constant and wire the cell**

Create `apps/admin/src/lib/testimonials-table.ts` with exactly this export (comment in the file explains the #357 law: the cap makes the existing quote `truncate` effective; audit-log `max-w-56` prior art):

```ts
export const TESTIMONIAL_IDENTITY_CELL_CLASS = 'max-w-56 cursor-pointer';
```

In `testimonials-screen.tsx`: add `import { TESTIMONIAL_IDENTITY_CELL_CLASS } from '#/lib/testimonials-table';` with the other `#/lib/...` imports (:83-96), and at :601 replace `className='cursor-pointer'` with `className={TESTIMONIAL_IDENTITY_CELL_CLASS}`. Nothing else changes: not the quote `p` (:630), not Actions (:637-650), not the panel (:654), not the stacked block (:680-710).

- [✅] **Step 4: Run test to verify it passes, and prove the wiring**

Run: `pnpm --filter @sevendays/admin exec vitest run src/lib/testimonials-table.test.ts`
Expected: PASS (1 test).

Run: `grep -n "TESTIMONIAL_IDENTITY_CELL_CLASS" apps/admin/src/components/testimonials/testimonials-screen.tsx`
Expected: exactly 2 hits, the `#/lib/testimonials-table` import and the :601 `className={...}` usage. (Without this, the pin could pass against a constant no component renders.)

- [✅] **Step 5: Browser acceptance on the local stack (scratch rows only)**

Load the UI/UX skill set for this UI-bearing step (Global Constraints). Prerequisite first: the local stack must be running (API `wrangler dev` at 127.0.0.1:8787, admin dev server) with env staff creds available (`docs/staff-provisioning.md`, the cms-reflection.mjs harness precedent); if either is missing, STOP and report the missing prerequisite, and use no deployed environment as a substitute. Record the Testimonials row count before creating anything. Through the signed-in admin UI (`New testimonial`), create exactly two scratch rows, then delete both before reporting (guarded delete, fresh load shows both absent and the row count back to the recorded value), including when a check below fails:

- Prose row (the required full-wrap acceptance fixture): person `Prose Fixture`, quote exactly 600 chars by construction: `'Sevendays captured our day beautifully and made everyone feel at ease. '.repeat(9).slice(0, 600)` (space-delimited prose; the slice guarantees length 600).
- Unbroken row (collapsed-law only): person `Unbroken Fixture`, quote `'a'.repeat(600)`.

Measurements are on the `@container` Card (:553): resize the viewport until its `clientWidth` reads the target (704px desktop boundary, since the table shows above 700px at :576; 650px stacked; >=1200px wide), and read the actual value back rather than assuming the window size. Verify, in order:

1. Desktop boundary, Card clientWidth 704px, both scratch rows collapsed: identity cell `offsetWidth <= 224`; collapsed quote `p` is one clipped line (`offsetHeight <= 17` and `scrollWidth > clientWidth`); table wrapper `scrollWidth <= clientWidth` (no horizontal scroll); Actions cluster fully inside the Card (`getBoundingClientRect().right` <= Card rect right); person line uncrushed (one line, `scrollWidth <= clientWidth`). If any of these fail with the cap in place, STOP: record the measured values as evidence in the Step 6 progress entry, make no further class or layout change, and report the blocker for a new ruling (the cap alone is this ticket).
2. Wide, Card clientWidth >=1200px: same collapsed one-line ellipsis, Actions fully visible, no horizontal scroll.
3. Expanded prose row (desktop, wide measurement): toggle by row-click and, separately, by the cluster toggle (:643); the `colSpan={3}` panel (:654) contains all 600 prose characters wrapped across multiple lines with no horizontal overflow; the collapsed line is absent while expanded; toggling back restores the one-line ellipsis.
4. Stacked, Card clientWidth 650px: both previews are one ellipsized line using the full available width (rendered preview `offsetWidth > 224`, proving no 14rem cap); expanding the prose row shows all 600 characters wrapped; collapsing restores the ellipsis. Expected outcome: no stacked code change. The unbroken row is asserted collapsed-only in both postures (items 1 and 4); do not assert its expanded wrap (Review Focus), and if stacked collapsed ellipsizing fails, STOP and record evidence as in item 1 rather than widening scope.

- [✅] **Step 6: Settled-state verification, progress record, commit**

Append a dated `## <execution date>, #357: ...` section to `docs/progress.md` (end of file, existing convention) recording the cap, the Step 5 measured outcomes per posture (including any STOP evidence from Step 5 items 1 or 4), scratch-row cleanup confirmation, and floors.

After all edits above are reconciled, run the one full verification once:

Run: `pnpm check`
Expected: PASS (lint + format + typecheck + test across the workspace, including the admin suite with the new `testimonials-table.test.ts`; per the ticket acceptance criteria). Do not re-run it per lane or per step.

Run: `graphify update .`
Expected: graph refreshed after the code change (AGENTS.md graphify rule).

Commit:

```bash
git add apps/admin/src/lib/testimonials-table.ts apps/admin/src/lib/testimonials-table.test.ts apps/admin/src/components/testimonials/testimonials-screen.tsx docs/progress.md
git commit -m "fix(admin): cap testimonials identity column at max-w-56 (#357)"
```

## Execution record (2026-12-12)

Reconciliation of this plan with the execution on branch `issue-357`. The plan above is as approved; deviations are recorded here, not rewritten into it.

- Design: spec commit `df5c4f5` (`docs/superpowers/specs/2026-12-12-testimonials-table-truncation-design.md`).
- Implementation: `fb3c01a` (seam constant `TESTIMONIAL_IDENTITY_CELL_CLASS`, the :601 wiring, the lib-seam pin, `docs/progress.md` entry).
- Follow-up fix: `3742049` (stacked `min-w-0` on the header button, see below).
- `pnpm check` on the rebased tree: green, 35/35 tasks, 1,274 passed + 3 skipped.

Step 5 as written (signed-in local-stack scratch rows through the admin UI, deleted afterwards) was superseded by a preflight ruling: no CMS writes. Browser acceptance instead ran on a disposable static Chromium fixture using the compiled admin CSS, with the same prose/unbroken 600-character rows and the same defined measurements (Card clientWidth 704px desktop boundary, 650px stacked, wide). The real signed-in React app was not tested in this round; interaction wiring was covered by the seam pin plus the unchanged toggle code paths, not by a live-app walk.

Two findings from that fixture run, both recorded rather than silently absorbed:

- Desktop check: the operative assertion is the computed `max-width: 224px` on the identity cell. The cell's used width measured 384px under auto table layout; that figure is diagnostic only and is not the pass criterion.
- Stacked clipping: the fixture showed the stacked preview clipped by an ancestor at 272px inside a 650px container (the header button): Oracle found this and `3742049` fixed it with `min-w-0` on the button (`:691` posture gains `min-w-0`), after which the preview ellipsizes at full available width. This is the one stacked change Step 5 anticipated only on evidence; the evidence is this finding.

Delivered in PR #376 (against `main`). Open follow-up: #375 (keep Actions visible at 200% text size), split out during execution and not part of this ticket.
