# Ticket #351: Durable-reference docs sweep Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove all em dashes from the ADRs, specs, and agent docs without changing the facts they record.

**Architecture:** Resume the #349 mechanical sweep and review the punctuation by hand against the last unswept commit. Then integrate current `origin/main` and review its inherited records against a separate, pinned baseline. Check both the working candidate and the committed delivery.

**Tech Stack:** Markdown, Git, Node (`scripts/em-dash-sweep.mjs`), Python 3 for a one-off comparison, and pnpm.

**Spec:** [#351](https://github.com/jeius/sevendays/issues/351) and [#348](https://github.com/jeius/sevendays/issues/348), item 1; repo copy: [`docs/specs/2026-11-22-pre-handover-polish-spec.md`](../../specs/2026-11-22-pre-handover-polish-spec.md).

## Global Constraints

- Sweep scope is `docs/adr/`, `docs/specs/`, and `docs/agents/`. Ship this clean plan separately because the ticket branch already contains an older dashed version absent from `main`. #352 owns the other docs; #354 owns repo-wide CI wiring. No app code, live DB rows, generated graph files, or history rewrites. The parent spec calls for the progress entry at round end, not in this ticket.
- Preserve en dashes (U+2013), dates, ticket references, citations, and quoted identifiers. Change only punctuation and prose; do not silently update historical claims, API contracts, or examples to today's behavior.
- The scripted default is space + U+2014 + space to `, `. Use parentheses or colons for asides and colons for list intros. Do not use spaced hyphens as prose replacements.
- Work in the existing `.worktrees/docs/351-docs-sweep` checkout on `docs/351-docs-sweep`. `d21c39e` already fulfills the owner ruling to commit the round spec before sweeping it. Leave the untracked copy in the main checkout alone.
- Resume point, verified 2026-12-09: 51 unstaged doc changes; scoped check exits `0`, `git diff --check` exits `0`. Neither result proves the diff is factually faithful or reads naturally. The earlier planning record is in `2e6156d`.

## Review Focus

1. **Historical literals:** The round spec's CTA quote is evidence of the old copy, not the new CTA text. The M2 email subject and M9 rejection copy also contain quoted prose. Describe the original separator explicitly or spell it as `\u2014` and label that as escape notation. The M9 rejection line cannot be labeled “on-disk verbatim” without naming the notation change.
2. **Natural sentence boundaries:** `...on the landing, the hero is never blank` in the round spec is a comma splice. Use a semicolon or separate sentence, preserving the fallback law.
3. **Citations and en dashes:** Preserve URL targets, dates, issue numbers, run IDs, SHAs, and en-dash counts per file; scrutinize changed headings for inbound Markdown fragments.
4. **Ledger readability:** In `docs/agents/v1-picks.md`, keep the `-` placeholder and its legend in sync. Verify the row fields and verdicts are unchanged, and the lead-in before the provenance command ends with a colon.
5. **Executable and normative text:** Keep command flags, link targets, and permissions unchanged. Preserve the `Split:` heredoc payload in `docs/agents/v1-picks.md` by spelling its separator with `$(printf '\342\200\224')` inside the existing unquoted heredoc; this emits the same bytes instead of changing the example's commit message. In `docs/agents/issue-tracker.md`, keep the GraphQL error quote, its date, and the REST command intact.

---

### Task 1: Review and finish the docs sweep

**Files:**
- Modify: `docs/adr/*.md` (decision records), `docs/specs/*.md` (historical specs and the round spec), `docs/agents/*.md` (agent runbooks and pick ledger).
- Ship separately: `docs/superpowers/plans/2026-11-23-351-docs-sweep-adrs-specs-agents.md`.
- Read only: `scripts/em-dash-sweep.mjs`.

**Interfaces:**
- Consumes: `node scripts/em-dash-sweep.mjs check [paths...]` and `fix <paths...>` from #349. `check` returns 0 when clean and 1 on hits; `fix` writes only the spaced form and returns 1 if leftovers need hand edits. Both enumerate indexed paths.
- Produces: a prose-only diff in the three trees and review evidence for the three acceptance criteria.

- [ ] **Step 1: Establish the before and after.** From the ticket worktree, confirm `git status --short` shows the existing sweep and the plan only. Run the scoped check below against the working tree; expect exit 0. For a reproducible failing baseline, run the same command from a disposable worktree at `d21c39e` if baseline evidence is needed; expect exit 1 and hits including the round spec. Do not reset or stash the current edits to recreate the baseline. If reproducing the sweep from that baseline, the write command is `node scripts/em-dash-sweep.mjs fix docs/adr docs/specs docs/agents`; do not rerun it on the existing clean candidate.

- [ ] **Step 2: Skim and repair the entire diff.** Read `git diff --word-diff=plain d21c39e -- docs/adr docs/specs docs/agents` file by file. Apply all five Review Focus checks. State the round spec's method as replacing space + U+2014 + space with `, `, not comma-to-comma. Check the old CTA, M2 subject, and M9 rejection copy against their original specs, not live app sources. Inspect changed headings for inbound references before accepting any changed slug. Record the trees read and the repairs.

- [ ] **Step 3: Audit literal and executable changes.** From the same diff, compare changed relative link targets (including fragments), inline code and quoted strings, and non-comment fenced lines against `d21c39e`. Expect no changed targets or identifiers and no changed command behavior. List intentional representation-only exceptions with file and line, including the three historical copy examples and the `Split:` heredoc. Compare only the heredoc's `Split:` output with the baseline line; do not execute the example's Git commands. This audit and the prose skim are separate from the token check.

- [ ] **Step 4: Compare protected tokens against the original per file.** Run from the ticket worktree. Expect exit 0 and `Protected tokens unchanged`; inspect any failure before proceeding. Run this block again in Step 7 with `UPSTREAM` exported. After integration, every scoped file uses its upstream version as baseline except the round spec, which uses `d21c39e` if it is absent upstream.

  ```bash
  python3 - <<'PY'
  import os
  import re
  import subprocess
  from pathlib import Path

  paths = ["docs/adr", "docs/specs", "docs/agents"]
  original = "d21c39e"
  baseline = os.environ.get("UPSTREAM", original)
  round_spec = "docs/specs/2026-11-22-pre-handover-polish-spec.md"

  def git_paths(*args):
      result = subprocess.check_output(["git", *args, "-z", "--", *paths], text=True)
      return set(filter(None, result.split("\0")))

  baseline_files = git_paths("ls-tree", "-r", "--name-only", baseline)
  files = git_paths("ls-files")
  assert files == baseline_files | {round_spec}, "Unexpected scoped path changes"
  tokens = re.compile(
      r'https?://[^\s<>)`"\]]+|#[0-9]+|\bADR-[0-9]+\b|'
      r'\b[0-9]{4}-[0-9]{2}-[0-9]{2}\b|\brun [0-9]+\b|'
      r'\b[0-9a-f]{7,40}\b|\u2013'
  )
  changed = []
  for file in sorted(files):
      ref = baseline if file in baseline_files else original
      before = subprocess.check_output(["git", "show", f"{ref}:{file}"], text=True)
      after = Path(file).read_text(encoding="utf-8")
      if tokens.findall(before) != tokens.findall(after):
          changed.append(file)
  assert not changed, f"Protected tokens changed: {changed}"
  print("Protected tokens unchanged")
  PY
  ```

- [ ] **Step 5: Commit the reviewed original batch and the plan separately.** Set `PLAN=docs/superpowers/plans/2026-11-23-351-docs-sweep-adrs-specs-agents.md`. Run `node scripts/em-dash-sweep.mjs check docs/adr docs/specs docs/agents "$PLAN"` and `git diff --check d21c39e`; both must exit 0. Stage the three scoped trees only, inspect `git diff --cached --name-only`, and commit as `docs: sweep durable-reference docs for em dashes (#351)`. Then stage only `"$PLAN"` and commit as `docs: revise the #351 sweep plan`. Confirm the worktree is clean before integrating.

- [ ] **Step 6: Integrate the target and repair inherited prose.** Run `git fetch origin main`, then `export UPSTREAM=$(git rev-parse origin/main)` and record that SHA. Inspect `git diff "$(git merge-base HEAD "$UPSTREAM")" "$UPSTREAM" -- docs/adr docs/specs docs/agents` for upstream edits. At review time this included three appended `docs/agents/v1-picks.md` rows with 18 em dashes. Run `git merge --no-edit "$UPSTREAM"`; preserve all inherited rows and any newer upstream updates if resolving conflicts. Run the scoped scan again and clean inherited hits only. Compare the final ledger with `git diff --word-diff=plain "$UPSTREAM" -- docs/agents/v1-picks.md`: each inherited row must retain its order, columns, dates, IDs, verdict, and citations. Review other inherited changes the same way. Do not drop a row to make the scan pass.

- [ ] **Step 7: Verify the integrated candidate.** Rerun Step 4 with the pinned `UPSTREAM` and rerun the focused literal audit for any new hunks. Run `node scripts/em-dash-sweep.mjs check docs/adr docs/specs docs/agents "$PLAN"` (exit 0, `EM DASH: clean, 0 hits`) and `git diff --check "$UPSTREAM"` (exit 0, no output). Ensure the only paths in `git diff --name-status "$UPSTREAM"` are the scoped docs and this plan.

- [ ] **Step 8: Run the house check against the dedicated local test DB.** Start `sevendays-test-db-5433` if stopped. Require `docker port sevendays-test-db-5433 5432/tcp` to confirm host port 5433 and `docker exec sevendays-test-db-5433 pg_isready -U postgres -d sevendays_test` to confirm readiness. Stop if either check fails. Run `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5433/sevendays_test pnpm check` once on the settled candidate, capturing exit status and summary; expect exit 0. Never use the default port 5432 or a deployed DB; the suite migrates and truncates its target.

- [ ] **Step 9: Verify what will ship.** Commit any inherited punctuation fixes, staging only the reviewed scoped paths. Require a clean `git status --short`, confirm `git cat-file -e "HEAD:$PLAN"` exits 0, and run `git grep -n -F $'\u2014' HEAD -- docs/adr docs/specs docs/agents "$PLAN"`: expect no output and exit 1 (exit 0 means hits; any other exit is an error). Verify `git diff --name-status "$UPSTREAM" HEAD` has only the three scoped trees and the plan. If the PR target moves, repeat the integration and settled-state checks against the new tip before calling it ready. Report the committed-tree scan, fidelity checks, full-diff skim, and house check separately. Follow the v1 pick runbook after merge; do not automatically carry `docs/agents/` into v1.
