# Plan: #354, Handover polish: the em-dash CI gate

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The em-dash rule becomes permanent: the repo-wide `check` runs on every PR and every push to `main` (and `v1`), a planted em dash fails the build and is named, and the vendored-skills and generated-graph exclusions stay encoded and self-tested.

**Architecture:** No new code. The existing `scripts/em-dash-sweep.mjs` (modes `check`, `fix`, `--self-test`; exclusions at `:53`) gains one consumer in the existing `check` job of `.github/workflows/ci.yml`, placed before dependency install so a dash fails in seconds and therefore before `pnpm check` and both deploy jobs that `needs: check`. Plan-time recon found one residual unswept tracked file (the #350 plan document, 102 lines / 156 occurrences), so Task 1 clears that debt first. The document's quoted evidence is preserved with `\u2014` escapes instead of being rewritten into different history.

**Tech Stack:** GitHub Actions (`ubuntu-latest`, Node 24), the plain-Node ESM sweep script, zero new dependencies, `gh` CLI.

**Spec:** [issue #354](https://github.com/jeius/sevendays/issues/354), parent [issue #348](https://github.com/jeius/sevendays/issues/348), repo copy `docs/specs/2026-11-22-pre-handover-polish-spec.md` item 1 (scope, exclusions, en-dash law, tree-state only) and its Testing Decisions (the gate script is a seam; the CI step is the enforcement).

## Global Constraints

- **This plan file is scanned by its own gate.** It is a tracked doc once committed, so it contains no U+2014; the character is written as the text `\u2014` or as "em dash" everywhere below. A literal dash in any touched file fails #354's own acceptance.
- **No change to `scripts/em-dash-sweep.mjs` or `package.json`.** `check`, `fix`, `--self-test`, and the root `pnpm em-dash` alias already exist. The exclusions are encoded at `scripts/em-dash-sweep.mjs:53` (`graphify-out/`, `.agents/skills/`) and pinned by `--self-test`.
- **CI surface only.** The gate runs inside the existing `check` job. Do not add it to `e2e.yml`, which is schedule/dispatch only and is never PR-gating (ADR-0022). Do not touch the existing triggers: `push` and `pull_request` on `main` and `v1` are already in `.github/workflows/ci.yml:7-11`.
- **Method law for the residual document.** Prose is rewritten naturally (comma, colon, parentheses; never a spaced hyphen). Evidence, before-strings, and placeholder literals inside fenced code or inline code become `\u2014` escapes, never reinterpreted. Line-end continuations are merged or split. Decorative separators are dropped.
- **Preserve everything else non-ASCII.** The residual file carries 3 en dashes (U+2013), 7 right single quotes, 12 arrows, 8 multiplication signs, 6 approximation signs, 2 peso signs, and 1 checkmark. They survive byte-identical.
- **Floors do not move.** This ticket touches CI config and docs only; no package test file changes, no suite counts change.
- **Checklist ticks in `docs/*.md` use `- [✅]`, never plain `[x]`.** No new checklist item is expected here; if one is added, use that form.
- Branch **`em-dash-ci-gate`** off current `main` (`47e8894` at plan time, 2026-12-12). One PR titled `Handover polish: the em-dash CI gate (#354)` with `Closes #354`; the planned commits plus any sanctioned generated-graph refresh land on the branch.
- **Run from the repo root.** The script enumerates `git ls-files` from the current working directory.

## Scope Fences

**In scope:** `.github/workflows/ci.yml`; `docs/superpowers/plans/2026-11-23-350-em-dash-sweep-apps-tree.md` (residual sweep debt); `docs/progress.md`; this plan file.

**Not here:**

- Any sweep-script or package code. The tool, its alias, and its self-test are already correct.
- `.github/workflows/e2e.yml`, deploy job logic, secrets, or branch protection. Required-check configuration is owner-side; no in-repo ruleset exists.
- Re-sweeping apps, packages, docs, or root files. Those closed in #349 to #353.
- The v1 pick mechanics. The workflow triggers on v1, but the gate is not active there yet: v1 at `2a14a72` has neither the new steps nor the sweep script, and 20 em-dash lines across 13 non-excluded files still carry U+2014. A pick must bring the sweep script, the `package.json` alias, and a clean baseline before enabling the gate; a workflow-only pick would fail v1 CI and block its deploy.
- Database rows, git history, en dashes, and any non-ASCII typography.

## Review Focus

Five failure modes the spec implies but no package test exercises. Each is pinned to a step below.

1. **A dash in a file that is untracked at scan time is invisible.** The contract is the tracked tree; a PR checkout tracks every committed file, so Task 2 models a PR file with `git add -N`.
2. **Exclusion or script drift.** The prefixes are exact and trailing-slash scoped, so `graphify-out-lookalike.md` must still be scanned; a future edit to the script must not silently break the exclusion or fix contract. Task 2's lookalike probe expects it named; the CI self-test pins the contract.
3. **The gate could land in a job that never runs on PRs.** `e2e.yml` is schedule/dispatch only. Task 2 places the steps in `check`; Task 3 reads their conclusions from the PR run.
4. **A failure before the gate could hide whether the gate ran.** Placing the gate before install makes its own verdict visible in seconds; Task 3 reads step-by-step conclusions, not just the job conclusion.
5. **Quoted historical evidence could be falsified by a mechanical comma.** Task 1 escapes literals in code instead of rewriting them, so the #350 record stays accurate.

---

## Task 1: Clear the residual sweep debt

The repo-wide check is the ticket's acceptance gate, and at plan time it fails on exactly one tracked file. Recon (2026-12-12): 786 lines total, 102 hit lines, 156 occurrences: 71 spaced lines / 121 occurrences, 3 line-end lines / 3 occurrences, 28 other or unspaced lines / 32 occurrences. Of the hit lines, 36 sit inside fenced code blocks and 66 in prose, inline code, or tables. The unspaced class is mostly the `'\u2014'` placeholder literal and before-string evidence in code blocks.

**Files:**
- Modify: `docs/superpowers/plans/2026-11-23-350-em-dash-sweep-apps-tree.md`

**Interfaces:**
- Consumes: `node scripts/em-dash-sweep.mjs check [paths...]` and `--self-test` (both already exist; see `docs/superpowers/plans/2026-11-22-349-em-dash-sweep-tool-and-trees.md`).
- Produces: `node scripts/em-dash-sweep.mjs check` exits 0 with `EM DASH: clean, 0 hits (repo-wide)`, the "post-sweep tree" state Task 2's gate enforces.

- [ ] **Step 1: Branch and record the baseline.**

```bash
git checkout main
git checkout -b em-dash-ci-gate
node scripts/em-dash-sweep.mjs check
```

Expected: exit 1, header `EM DASH: 102 line(s) in 1 file(s) still carry U+2014:`, and every hit in `docs/superpowers/plans/2026-11-23-350-em-dash-sweep-apps-tree.md`. Any second file means the census drifted, reconcile before editing.

- [ ] **Step 2: Clear the file by shape.** Do **not** run `fix` on this file: 36 hit lines are inside fenced blocks and 28 are unspaced literals, so the mechanical comma would alter quoted evidence. Edit the 102 lines by hand with this decision tree:

  - **Prose, headings, table prose:** rewrite naturally. A heading like `# Plan: #350 \u2014 Handover polish: sweep the apps tree` becomes `# Plan: #350, Handover polish: sweep the apps tree`. Never use ` - `.
  - **Fenced code and inline code quoting evidence or before-strings:** replace the raw character with an escape that preserves the snippet's meaning. In JS/TS/JSON and prose, use the two-character text `\u2014`; in bash, use `$'\u2014'` where the original was a literal argument; in a `grep -P` pattern, use `\x{2014}`. Example: `/** ...; '\u2014' when unresolvable. */` keeps its meaning as `'\u2014'`.
  - **Line-end continuations (3 lines):** merge into the following line or split with a period or colon, whichever reads naturally.
  - **Decorative separators:** drop the dash decoration; keep plain comment prose.
  - **Placeholder glyph literals (`'\u2014'` in code blocks):** escape, never reinterpret as a hyphen or comma. They document pre-sweep code.

- [ ] **Step 3: Scoped verdict.**

```bash
node scripts/em-dash-sweep.mjs check docs/superpowers/plans/2026-11-23-350-em-dash-sweep-apps-tree.md
```

Expected: `EM DASH: clean, 0 hits (docs/superpowers/plans/2026-11-23-350-em-dash-sweep-apps-tree.md)`, exit 0.

- [ ] **Step 4: Repo-wide verdict.**

```bash
node scripts/em-dash-sweep.mjs check
```

Expected: `EM DASH: clean, 0 hits (repo-wide)`, exit 0. This is the post-sweep tree #354 requires.

- [ ] **Step 5: Meaning and typography survived.** Review the diff and confirm the preserved inventory:

```bash
git diff --check
git diff --stat
git grep -c '–' -- docs/superpowers/plans/2026-11-23-350-em-dash-sweep-apps-tree.md
```

Expected: `git diff --check` silent; the stat shows one file changed; the en dash count is 3. Spot-read the diff for code fences whose quoted literals changed shape (they must show `\u2014`, not a comma). No rendered or executable behavior is involved.

- [ ] **Step 6: Commit.**

```bash
git add docs/superpowers/plans/2026-11-23-350-em-dash-sweep-apps-tree.md
git commit -m "docs(plans): escape the #350 plan's remaining em dashes (#354)"
```

---

## Task 2: Wire the gate and demonstrate both ways

**Files:**
- Modify: `.github/workflows/ci.yml` (insert two steps between `actions/setup-node@v4` and `Install dependencies`, currently lines 40-46)

**Interfaces:**
- Consumes: `node scripts/em-dash-sweep.mjs check` (exit 0 clean / 1 hits) and `--self-test` (exit 0 pass / 1 fail), from Task 1's clean tree.
- Produces: two steps named `Em-dash gate self-test` and `Em-dash gate` inside the `check` job. Because `deploy-teaser` and `deploy-v1` both declare `needs: check`, a dash blocks both deployments without any deploy-job edit.

- [ ] **Step 1: RED, the planted-dash failure path.** Plant two probes: one ordinary author path, one lookalike that must not be excluded. `git add -N` makes both visible to `git ls-files`, which is how a PR checkout sees a committed file.

```bash
printf 'gate probe \u2014 dash\n' > docs/gate-probe.md
printf 'lookalike \u2014 dash\n' > graphify-out-lookalike.md
git add -N docs/gate-probe.md graphify-out-lookalike.md
git ls-files -- docs/gate-probe.md graphify-out-lookalike.md
node scripts/em-dash-sweep.mjs check
```

Expected: both paths listed by `git ls-files`; the check exits 1 with `EM DASH: 2 line(s) in 2 file(s) still carry U+2014:` and names both at line 1. Record the output for the PR body. The lookalike being named proves the exclusion is the exact `graphify-out/` prefix, not a substring rule.

- [ ] **Step 2: Clean the probes.**

```bash
git reset -- docs/gate-probe.md graphify-out-lookalike.md
rm docs/gate-probe.md graphify-out-lookalike.md
git status --short
node scripts/em-dash-sweep.mjs check
```

Expected: `git status --short` empty; check back to `EM DASH: clean, 0 hits (repo-wide)`.

- [ ] **Step 3: AC3, the exclusions encoded.** Run the tool's own fixture test, which asserts both excluded prefixes hold, en dashes are preserved, binaries are skipped, the spaced form is the only rewrite, and pathless `fix` exits 2:

```bash
node scripts/em-dash-sweep.mjs --self-test
```

Expected: exit 0, last line `pathless fix exits 2; fixtures discarded.` Record it.

- [ ] **Step 4: Insert the CI steps.**

Before (`.github/workflows/ci.yml:38-46`):

```yaml
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: pnpm

      - name: Install dependencies
        run: pnpm install --frozen-lockfile
```

After:

```yaml
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: pnpm

      # The prose gate: fails fast, before install, on any em dash outside
      # the vendored-skills and generated-graph exclusions (#354). The
      # self-test pins the exclusions and the fix contract.
      - name: Em-dash gate self-test
        run: node scripts/em-dash-sweep.mjs --self-test

      - name: Em-dash gate
        run: node scripts/em-dash-sweep.mjs check

      - name: Install dependencies
        run: pnpm install --frozen-lockfile
```

Placement is deliberate: after Node setup, before any install or build, so the gate's verdict is visible in seconds and cannot be masked by a later failure.

- [ ] **Step 5: Structural check.** No YAML parser or actionlint exists in this repo (root devDependencies carry neither). Pin the shape that matters:

```bash
git diff --check
node -e "const s=require('node:fs').readFileSync('.github/workflows/ci.yml','utf8'); if(/\t/.test(s)) throw new Error('tabs'); for (const n of ['Em-dash gate self-test','Em-dash gate']) if(!s.includes('name: '+n)) throw new Error('missing '+n); console.log('ci.yml: gate steps present, no tabs')"
```

Expected: no whitespace errors; `ci.yml: gate steps present, no tabs`. GitHub parses the real workflow on push; Task 3's PR run is the authoritative validation.

- [ ] **Step 6: Local green twice.**

```bash
node scripts/em-dash-sweep.mjs --self-test
node scripts/em-dash-sweep.mjs check
```

Expected: self-test exit 0; check clean repo-wide. The workflow edit does not affect the tree scan.

- [ ] **Step 7: Commit.**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: run the em-dash gate on every PR and main (#354)"
```

---

## Task 3: Records, PR, and CI evidence

**Files:**
- Modify: `docs/progress.md` (one entry)
- Add: `docs/superpowers/plans/2026-12-12-354-em-dash-ci-gate.md` (this plan)
- Generated: `graphify-out/**` only if `graphify update .` reports a change

**Interfaces:**
- Consumes: Task 1's clean tree, Task 2's CI steps.
- Produces: the merged-gate record, the PR whose green `check` job is the ticket's acceptance evidence.

- [ ] **Step 1: The progress entry.** Append at the end of `docs/progress.md`, matching the house heading style and carrying no raw U+2014:

```md
## 2026-12-12 #354: the em-dash CI gate

Handover polish item 1's enforcement leg (spec #348): `scripts/em-dash-sweep.mjs`'s repo-wide `check` now runs in CI's `check` job on every push and PR to `main`, before dependency install, so a reintroduced em dash fails in seconds and blocks both deploy jobs that need `check`. The job also runs the tool's `--self-test`, which pins the two exclusion prefixes (`graphify-out/`, `.agents/skills/`), binary skipping, and the fix contract. Plan-time recon found one residual unswept tracked document (the #350 plan, 102 lines / 156 occurrences); this ticket cleared it with prose rewrites and `\u2014` escapes for quoted evidence, so the repo-wide check is clean. The workflow still triggers on `v1`, but the gate activates there only after the v1 pick brings the sweep tool and the `package.json` alias and a clean baseline: v1 at `2a14a72` still carries 20 em-dash lines across 13 non-excluded files, so a workflow-only pick would fail its CI and block its deploy. No package or test floors moved.
```

- [ ] **Step 2: Graphify.** Run `graphify update .` (AST-only, no API cost). CI YAML and docs are outside the AST; expect no change. Commit `graphify-out` only if the command actually modifies it.

- [ ] **Step 3: Stage, then verify the plan file itself.** Tracked-tree scanning does not see untracked files, so stage first:

```bash
git add docs/progress.md docs/superpowers/plans/2026-12-12-354-em-dash-ci-gate.md
node scripts/em-dash-sweep.mjs check docs/superpowers/plans docs/progress.md
```

Expected: `EM DASH: clean, 0 hits (docs/superpowers/plans, docs/progress.md)`, exit 0. A hit here is a literal dash in the plan or the entry: replace it with `\u2014` or rewrite the prose, then rerun.

- [ ] **Step 4: No package gate to run.** This branch changes no package source or test file, so the house `pnpm check` verdict belongs to the PR's CI run (which runs it on the same commit). Do not skip the em-dash verification above; it is the ticket-specific gate.

- [ ] **Step 5: Commit the records.**

```bash
git commit -m "docs(progress): the #354 CI-gate line and the plan"
```

- [ ] **Step 6: Push and open the PR.**

```bash
git push -u origin em-dash-ci-gate
gh pr create --title "Handover polish: the em-dash CI gate (#354)" --body-file <(cat <<'EOF'
Closes #354. Spec #348 item 1, enforcement leg.

- CI's `check` job now runs `node scripts/em-dash-sweep.mjs check` before install, on every push and PR to `main`. Both deploy jobs need `check`, so a dash blocks deploys. The workflow triggers on `v1` too, but the gate activates there only after the v1 rollout note below.
- The same job runs the tool's `--self-test`, pinning the exact exclusion prefixes (`graphify-out/`, `.agents/skills/`), binary skipping, and the fix contract.
- Failure path demonstrated locally: a planted intent-to-add dash and a lookalike path were both caught and named; the lookalike proves the exclusion is prefix-exact, not substring.
- Plan-time recon found one residual unswept tracked file (the #350 plan, 102 lines / 156 occurrences). It is cleared here, with quoted evidence preserved as `\u2014` escapes; the repo-wide check is now clean.
- A separate `chore(graphify)` commit refreshes the stale generated graph (51 files under `graphify-out/**`, including the conventional dated backup); it is isolated and can be dropped independently.

Local evidence:
- clean: `EM DASH: clean, 0 hits (repo-wide)`
- planted: `EM DASH: 2 line(s) in 2 file(s) still carry U+2014:` naming `docs/gate-probe.md:1` and `graphify-out-lookalike.md:1`
- self-test: exit 0, `pathless fix exits 2; fixtures discarded.`

No package source or test floor changed. v1 rollout note: the workflow triggers on v1, but the gate activates there only after the v1 pick brings the sweep script, the `package.json` alias, and a clean baseline. v1 at `2a14a72` still has 20 em-dash lines across 13 non-excluded files, so a workflow-only pick would fail v1 CI and block its deploy.
EOF
)
```

- [ ] **Step 7: Read the CI verdict, step by step.**

```bash
gh pr checks --watch
RUN_ID=$(gh run list --workflow=ci.yml --branch em-dash-ci-gate --limit 1 --json databaseId --jq '.[0].databaseId')
gh run view "$RUN_ID" --json conclusion --jq .conclusion
gh run view "$RUN_ID" --json jobs --jq '.jobs[] | select(.name=="check") | .steps[] | select(.name|startswith("Em-dash gate")) | "\(.name): \(.conclusion)"'
```

Expected: overall conclusion `success`; both `Em-dash gate self-test: success` and `Em-dash gate: success`. This is the ticket's "green on the post-sweep tree" evidence. After the owner merges, the push to `main` runs the same job; the trigger block already guarantees it.

---

## Self-review record (written at plan time, 2026-12-12)

**Spec coverage:** AC1 (CI on every PR and main) is Task 2 Step 4 plus Task 3 Step 7, with the trigger block untouched. AC2 (planted dash detected and named) is Task 2 Step 1. AC3 (exclusions encoded) is Task 2 Steps 1 and 3. The "green on the post-sweep tree" clause is Task 1 Step 4 and Task 3 Step 3.

**Step scan:** Every step has one checkable result. Task 1 carries the only judgment-heavy edit, with a shape census and a decision tree; Tasks 2 and 3 are commands with expected outputs. No TBD or "handle edge cases" lines.

**Name consistency:** The script path, the two mode names, the two CI step names, the branch name, and the probed paths are spelled identically everywhere. The CI step names contain a hyphen, not U+2014.

**Review Focus mapping:** (1) untracked blind spot: Task 2 Step 1's `git add -N`; (2) exclusion or script drift: Task 2 Step 1's `graphify-out-lookalike.md` plus the CI self-test; (3) wrong job: Task 2 Step 4 and Task 3 Step 7; (4) masked failure: pre-install placement plus the step-by-step read; (5) falsified evidence: Task 1's escape rule and Step 5's diff read.

**Proportion:** The plan is short because the tool already exists. The only research-driven addition is the residual sweep debt, discovered by running the check at plan time; without it, the first PR run could never be green.

**Open item for the owner:** this plan assumes `main` stays the base and the owner merges. Required checks are configured outside the repo (no in-repo ruleset exists); once this PR is green, enabling `check` as a required status is an owner-side follow-up if desired.
