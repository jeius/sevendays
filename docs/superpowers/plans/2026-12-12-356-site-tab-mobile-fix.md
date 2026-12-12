# Site Tab Mobile Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Mark completed steps with `- [✅]` per `AGENTS.md`.

**Goal:** Make admin Site settings usable on phones without changing the Site tab from `sm` up or affecting any other screen.

**Architecture:** Keep the existing `SiteTab` and its shared field `Row`. Apply breakpoint classes only at those call sites and pin the class vocabulary in the existing Site settings lib seam. A local fix avoids changing the shared Card size or shell spacing, both of which would affect other surfaces or the desktop layout.

**Tech Stack:** React, Tailwind CSS v4, shared Card/Input primitives, Vitest, pnpm.

**Spec:** [#356](https://github.com/jeius/sevendays/issues/356), [parent #348](https://github.com/jeius/sevendays/issues/348), and [the approved pre-handover polish spec](../../specs/2026-11-22-pre-handover-polish-spec.md#implementation-decisions), Item 5 and Testing Decisions.

## Global Constraints

- “The shared Site-tab field Row stacks below `sm`: label above input, input full-width; from `sm` up the side-by-side layout (fixed label column) is unchanged.”
- “Inputs keep their compact height for consistency with every other admin screen.”
- “Mobile spacing tightening is scoped to the Site tab only: its cards' padding/gaps at small sizes. The global shell padding and the shared Card primitive are untouched.”
- “The responsive posture and the spacing vocabulary are pinned as class vocabulary.” Extend the existing admin lib suite; no component/DOM tests or new dependencies.
- Clarification Q1: The logo field follows the shared `Row` posture. Keep its inner preview and buttons in the current order and side-by-side when they fit; allow them to wrap only below `sm` and only under width pressure. No upload, form state, Save, copy, API, or schema changes. Hero editing (#358) is separate.
- Execute in `.worktrees/356-site-tab-mobile-fix`, branch `356-site-tab-mobile-fix`. Clean admin baseline at `dbbed534`: 34 test files and 364 passing tests after `pnpm install --frozen-lockfile` and `pnpm build:packages`.
- For UI execution, load `prototype` and `ui-ux-pro-max`, plus `ui-styling` and `design-system` as relevant. Designer recon found `prototype` unavailable; record that if still true. This adjusts an existing, approved layout; no new composition or variants round.

## Review Focus

1. At 320px, the row must not recreate a second column or cause horizontal scrolling. Check a narrow input, a long value, and the Brand controls in Step 5.
2. A field error must sit immediately below its own input on phones and in column two at `sm` and up. Step 1 pins the responsive placement; Step 5 checks the rendered errors.
3. Tightened padding must move each card heading and its fields together, not shift other tabs. Step 5 compares both at the breakpoint and on a neighboring tab.
4. At exactly `sm`, the old label width, alignment, and vertical/horizontal card spacing must be back. Step 1 pins the restoring classes; Step 5 checks 639px against 640px at the default browser font size.
5. Long textarea content and logo actions must stay usable without shrinking compact inputs or changing tab order. Step 5 checks wrapping, input height, and keyboard order.

## File Structure

| File | Responsibility |
| --- | --- |
| `apps/admin/src/lib/site-settings-state.ts` | Export the Site-tab class vocabulary alongside the existing Site settings seams. |
| `apps/admin/src/lib/site-settings-state.test.ts` | Pin the vocabulary with four plain-node tests. |
| `apps/admin/src/components/settings/site-tab.tsx` | Consume the vocabulary in the shared row, validation messages, five card instances, and inner logo controls. |
| `docs/progress.md` | Record the shipped behavior after verification, not during planning. |

---

### Task 1: Stack Site-tab rows and tighten phone spacing

**Files:** Modify the three admin files above. In `site-tab.tsx`, the current anchors are `Row` at lines 114–121, field errors at 245 and 273, the form stack and Brand card around 289–296, and the remaining cards around 373–439.

**Interfaces:** `site-settings-state.ts` exports the seven string constants in Step 1. `SiteTab` and its private `Row` consume them; no public interfaces change.

- [ ] **Step 0: Capture the browser baseline if a local staff fixture is available.** Before editing, use the local dev setup in Step 5 to capture the Site tab and one neighboring settings tab at 375px, 640px, and 768px. Keep captures out of the commit; record a missing fixture instead of testing on production.
- [ ] **Step 1: Write the failing class-vocabulary tests.** Add these four cases to `site-settings-state.test.ts`, using named imports from the existing module. The error and logo constants are layout modifiers only; the component retains the surrounding typography and flex styles.

  ```ts
  it('stacks settings rows below sm and restores the fixed label column at sm', () => {
    expect(SITE_TAB_ROW_CLASSES).toBe(
      'grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-[10rem_1fr] sm:items-center',
    )
    expect(SITE_TAB_ROW_LABEL_CLASSES).toBe('text-muted-foreground text-left text-xs sm:text-right')
  })

  it('places field errors in the second column only at sm and above', () => {
    expect(SITE_TAB_FIELD_ERROR_CLASSES).toBe('sm:col-start-2')
  })

  it('tightens card spacing below sm without replacing the desktop card token', () => {
    expect(SITE_TAB_STACK_CLASSES).toBe('space-y-4 sm:space-y-6')
    expect(SITE_TAB_CARD_CLASSES).toBe('py-4 sm:py-(--card-spacing)')
    expect(SITE_TAB_CARD_CONTENT_CLASSES).toBe('space-y-1.5 px-4 sm:px-(--card-spacing)')
  })

  it('allows the inner logo controls to wrap only below sm', () => {
    expect(SITE_TAB_LOGO_ROW_CLASSES).toBe('flex-wrap sm:flex-nowrap')
  })
  ```

- [ ] **Step 2: Verify red.** From the worktree root, run `pnpm --filter @sevendays/admin exec vitest run src/lib/site-settings-state.test.ts`. Expect a nonzero exit attributable to the not-yet-exported vocabulary, not an environment or unrelated failure.
- [ ] **Step 3: Export and wire the vocabulary.** Export the exact strings from Step 1. In `Row`, use the grid and label constants; preserve label associations and existing Input and Textarea props. Replace bare `col-start-2` on both validation messages with the error modifier. Apply the stack class and the Card/CardContent classes to all five instances. All five headings are already inside CardContent, so no header override is needed. Keep the Card's default size so its `--card-spacing` stays at the original value on desktop. Add the wrap modifier only to the inner logo flex container; preserve its preview, button order, gaps, and upload behavior.
- [ ] **Step 4: Verify green.** Re-run the Step 2 command; expect the entire file to pass. Run `pnpm --filter @sevendays/admin test`; expect 34 files and 368 passing tests on the recorded baseline. Investigate differences; do not weaken pins to match the count.
- [ ] **Step 5: Check the rendered form with a local staff session.** Run `pnpm --filter @sevendays/admin dev` and open `/settings` → Site on a local stack. The route redirects unauthenticated users, so use a local staff account; report a missing local fixture as a verification blocker, never substitute production. Compare the same fixture with the pre-change view:
  - At **320px and 375px**, confirm labels stack above full-width controls, text inputs remain `h-8`, card headings and fields share a tighter inset, and the document has no horizontal scroll. Paste a long value into a URL input and a long paragraph into About story; the input stays within its card and the textarea wraps.
  - Verify the logo preview and buttons keep their order and stay together when they fit, wrapping without clipping if they run out of room. Tab through the field to check keyboard order and visible focus.
  - On the **local** form only, enter `instagram.com/x` and an invalid email and press Save. Confirm the client-side validation errors sit below their controls without a phantom column and no mutation is sent. Reload to discard edits. Do not upload, remove, or perform a valid Save.
  - At **639px and 640px**, confirm the exact transition and repeat the error placement check. At **640px and 768px**, compare the restored `10rem` right-aligned label column, original 20px card padding, and original inter-card gap. Confirm a neighboring settings tab and the shell are unchanged. No baseline refresh is expected.
- [ ] **Step 6: Record delivery and run the final gates.** Record #356 in `docs/progress.md` without marking the entire polish round complete. Run `graphify update .` after the code change. At the settled state run `pnpm check`; expect exit 0. Check `git diff --check` and review the changed paths for scope. Record exact commands, exit statuses, test counts, and browser results or blockers. No shared UI, shell, or visual baseline changes should land.
- [ ] **Step 7: Commit the verified ticket changes.** Stage the scoped files, including this plan, but exclude unrelated generated churn. Use `git commit -m "fix(admin): make Site settings usable on mobile (#356)"`. Keep v1 pick triage in the post-merge process.
