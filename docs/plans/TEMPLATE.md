# <Feature or change name> Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking; tick a completed step as `- [✅]` (never plain `[x]`).

*Copy this file to `docs/plans/YYYY-MM-DD-<ticket-or-slug>.md`, replace every `<...>` placeholder, and delete these italic guidance lines. Write each task so a reviewer can check it without reconstructing your intent: name the files, the interfaces, the exact assertions or observations, and the command that proves each step.*

**Goal:** <One sentence: the externally visible outcome this plan delivers.>

**Architecture:** <How the pieces fit: where the contract lives, where state is stored, what reads and writes it, and what stays unchanged.>

**Tech Stack:** <The existing stack and seams this plan uses, with versions only where a version choice is load-bearing.>

**Spec:** [`docs/specs/YYYY-MM-DD-<slug>-spec.md`](../specs/YYYY-MM-DD-<slug>-spec.md), <section or slice reference>; ticket [#<number>](https://github.com/jeius/sevendays/issues/<number>). <Name any predecessor plan or baseline this plan builds on, with its `docs/plans/...` path.>

## Global Constraints

*Carry over the spec sentences that bind execution, quoted verbatim where the spec's wording is the constraint. Add the standing repo laws that apply (shared API client as the only frontend-to-API path, ADR-0015 v1 pick discipline, ADR-0022 commit-green versus smoke-green separation, no new test harness where the spec forbids one). State explicit non-goals: no new dependencies, no deployment, no production data mutation, unless a task says otherwise.*

- "<Spec sentence that constrains this plan, verbatim.>"
- <Standing constraint, stated plainly.>
- No <excluded neighbouring work>. <What happens instead, and under which ticket or gate.>

## Review Focus

*List the failure modes a reviewer must not wave through, each mapped to the task that pins or proves it. These are the cases where a plausible implementation still loses data, publishes half a save, leaks a raw key, or breaks an edition.*

1. <Failure mode>: <the pin, probe, or gate that catches it> (Task <n>).
2. <Failure mode>: <the pin, probe, or gate that catches it> (Task <n>).

---

## File Map

| Responsibility | Paths |
| --- | --- |
| <Contract, schema, or migration> | `<path>`, `<path>` |
| <Service, route, or client> | `<path>`, `<path>` |
| <UI surface or lib seam> | `<path>`, `<path>` |
| <Evidence, docs, or handoff> | `<path>`, `docs/progress.md` |

## Task 1: <Imperative task title, naming the outcome>

**Files:** `<path>:<line range>` (modified), `<new path>` (new), `<test path>`.

**Interfaces:**
- <Export, schema, route, or seam this task creates or changes, with its exact shape: names, types, bounds, and error behaviour.>
- <Existing interface this task must keep consuming unchanged, named so the reviewer can verify no drift.>

- [ ] **<Write the red pins first.>** <Name the test file and each test case, with the exact assertions: inputs, expected outputs, and the state that must be unchanged on failure.>
- [ ] **Run the red tests.** <Command, with any test-database or env values set inline and never pointed at a live database.>

  Expected: <The specific failure that proves the pin is red. Do not proceed past unrelated fixture or setup failures; fix the setup first and say so.>

- [ ] **Implement.** <The smallest change that turns the pins green, in dependency order. Name what must not change alongside it.>
- [ ] **Run the green tests.** <The same command as the red step, plus any focused neighbours.>

  Expected: <All named pins pass, with counts where the suite reports them.>

- [ ] **Checkpoint.** <What is committed or handed to review at this point, and what must land together with it so no intermediate commit ships a half-contract.>

## Task 2: <Imperative task title, naming the outcome>

*Repeat the Task 1 shape per task: **Files**, **Interfaces**, then checkable steps in red, implement, green, checkpoint order. Split tasks at seams a reviewer can reject independently; keep a task's contract change and its only caller in the same task when neither is safe alone.*

**Files:** `<path>:<line range>`, `<test path>`.

**Interfaces:**
- <Exact shape, as in Task 1.>

- [ ] **<First checkable step, with its assertion or observation named.>** <Detail a reviewer needs to reproduce it.>
- [ ] **Run it.** `<command>`

  Expected: <Named result.>

- [ ] **Implement.** <Detail.>
- [ ] **Run the green checks.** `<command>`

  Expected: <Named result.>

- [ ] **Commit.** <Commit subject, following the repo's conventional form, and anything that must be verified before it.>

## Settled Verification and Handoff

- [ ] After all tasks reconcile, run one root gate: `pnpm build:packages && pnpm --filter @sevendays/api build && pnpm check`. Require exit 0. Re-run affected checks after any change that follows a failure.
- [ ] Keep local, fixture, and browser evidence separate from the root gate and from deployed-environment evidence; say which is which. Browser smoke and visual suites never join `pnpm check` (ADR-0022).
- [ ] Record the v1 pick, skip, or split disposition per ADR-0015 in the PR and in `docs/agents/v1-picks.md` at merge time. This plan file is main-only and never enters the v1 artifact.
- [ ] Update `docs/progress.md` with what is now live or deliberately not live, keeping local verification distinct from deployment. Run `graphify update .` if code changed.
- [ ] Tick each completed step `- [✅]` in this file as the work lands. No release, deployment, or production content action is authorised by this plan unless a task above says so explicitly.
