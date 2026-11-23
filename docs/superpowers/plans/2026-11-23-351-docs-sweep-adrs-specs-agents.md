# Plan: #351, Handover polish: sweep docs (adrs, specs, agents)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The em-dash sweep (spec #348 item 1) reaches its durable-reference docs: `docs/adr/**`, `docs/specs/**`, and `docs/agents/**`. The #349 tool's fix mode provides the scripted default (every spaced em dash becomes `, `); the hand fix-up pass repairs the classes where a comma reads wrong (list intros, titles, and definition dashes take colons; paired asides take parentheses) and replaces the v1-picks ledger's empty-value placeholder cells with the `-` glyph in lockstep with the line that defines it. The ledger's record semantics (SHAs, run IDs, dates, ticket references, verdicts) stay byte-intact. The round's own spec file lands as a tracked file first (owner ruling 2026-11-23), so the sweep and the future #354 gate cover it. `pnpm check` stays green with every floor unmoved; zero code files touched.

**Architecture:** No new code. The tool is `scripts/em-dash-sweep.mjs` (landed by #349, merged in `bf30d54`): `check [paths...]` is each sweep ticket's verdict (exit 0 clean / 1 hits), `fix <paths...>` is the write mode (rewrites exactly the spaced form `space U+2014 space` to `, `, then reports every leftover line and exits 1 when hands are needed), `--self-test` proves the contracts. Enumeration is `git ls-files`, so tracked files only: that is why Task 1 commits the untracked round spec before the sweep. En dashes (U+2013) are never touched; binaries are skipped; `graphify-out/` and `.agents/skills/` are excluded by construction.

**Tech Stack:** zero new dependencies; plain Node for the tool; no test file touched (no floor moves); pnpm + Turborepo for the final gate; `gh` CLI for the PR.

**Spec:** [GitHub issue #351](https://github.com/jeius/sevendays/issues/351), authoritatively settled by its parent spec, [issue #348](https://github.com/jeius/sevendays/issues/348), repo copy `docs/specs/2026-11-22-pre-handover-polish-spec.md` (item 1: method, exclusions, en-dash law, placeholder-glyph law, no-DB-pass ruling Q5; Testing Decisions: the gate script + copy-pinning suites; this ticket is docs-only, so no pin suite changes).

## Branch law

- Branch **`docs/351-docs-sweep`** off `main` at `573f608`, already created at plan time (2026-11-23) in the worktree `.worktrees/docs/351-docs-sweep` (deps installed via `pnpm install`). All tasks commit there; one PR to `main` titled `Handover polish: sweep docs (adrs, specs, agents) (#351)` (Closes #351).
- The sibling sweeps run on their own branches: #350 (apps), #352 (the remaining docs: plan, progress, PRD, architecture, tech-stack, `docs/superpowers/plans/`, and the rest), #353 (root files). #354 (the CI gate) lands **last**, after every sweep; until then the script's unscoped check is *expected* to fail on the unswept trees, and each ticket's verdict is the **scoped** check.
- This plan file lives under `docs/superpowers/plans/`, which is **#352's tree**: this ticket does not sweep it (and #352's later mechanical pass may comma-ize the dashed Before-examples quoted below; they are the historical record of the pre-sweep tree).
- Post-merge, the standard v1 pick per the runbook (`docs/agents/v1-picks.md`, itself main-only by construction): the classifier decides; expect SKIP or SPLIT since v1 carries only the client-safe ADR subset. Post-merge ceremony, not a task.

## Controller pre-flight (live-run, record before Task 1)

- **Floors (must not move anywhere in this ticket):** api 34 files / 482 passed + 3 skipped; types 18 files / 197 passed; api-client 5 files / 45; landing 19 files / 152; admin 34 files / 364; db 4 files / **30 passed + 0 skipped with `TEST_DATABASE_URL` set** (the with-var form, ruling #349-R4). Live-run each and record; drift means something merged: reconcile before starting.
- **Dash census (tracked files, the three trees, measured 2026-11-23 on this branch):** **2145 occurrences on 1109 lines across 50 files** (adr 371 occ / 29 files; specs 1019 occ / 18 files; agents 755 occ / 3 files). Spaced occurrences (fix mode's targets): **2143** (adr 371, specs 1019, agents 753). Re-run and record; drift means something merged: reconcile.
- **Hand-class census (all named, all in `docs/agents` unless noted):**
  - 1 line-end continuation: `docs/agents/v1-picks.md:103` (`...names a commit reachable from \`origin/main\` —`, the fenced command block follows).
  - 1 unspaced dash: `docs/agents/v1-picks.md:134` (`(— for skips)`, the ledger's own glyph definition).
  - 23 placeholder-cell lines in `docs/agents/v1-picks.md`: 18 pure `| — |` cells + 5 led `| — (` cells.
  - 48 dashed heading lines (adr 13, specs 28, agents 7), e.g. `docs/specs/2026-09-22-m4-admin-auth-spec.md:1` (`# Milestone 4 — Admin Auth (v1-track) (spec)`).
  - 3 dashes inside fenced code, all in comments (never in a string literal, verified 2026-11-23): `docs/specs/2026-09-07-m2-booking-flow-spec.md:93`, `docs/specs/2026-09-22-m4-admin-auth-spec.md:58`, `docs/specs/2026-09-22-m4-admin-auth-spec.md:75`.
  - 1 line each in `docs/agents/domain.md:34` and `docs/agents/issue-tracker.md:8` (prose, worked examples below).
  - Zero dashes inside inline code spans (verified 2026-11-23, three trees).
- **En-dash inventory: exactly 72 across 16 files** (table below). They survive every task byte-identical.

| File | en dashes |
|---|---|
| `docs/agents/v1-picks.md` | 25 |
| `docs/adr/0026-api-region-placement.md` | 11 |
| `docs/specs/2026-11-14-m8-admin-cms-latency-spec.md` | 9 |
| `docs/specs/2026-08-30-m1-real-data-layer-spec.md` | 5 |
| `docs/specs/2026-10-02-m7-experience-cms-maturation-spec.md` | 3 |
| `docs/specs/2026-09-11-delivery-versions-spec.md` | 3 |
| `docs/adr/0025-api-public-read-edge-cache.md` | 3 |
| `docs/specs/2026-11-19-services-cover-photos-spec.md` | 2 |
| `docs/specs/2026-10-05-m6-production-hardening-observability-spec.md` | 2 |
| `docs/specs/2026-09-14-ui-ux-design-system-spec.md` | 2 |
| `docs/adr/0027-session-verify-amortization.md` | 2 |
| `docs/specs/2026-11-19-landing-image-viewer-spec.md` | 1 |
| `docs/specs/2026-11-16-m9-admin-notifications-search-spec.md` | 1 |
| `docs/specs/2026-09-24-m5-admin-cms-spec.md` | 1 |
| `docs/adr/0013-generalized-appointment-model.md` | 1 |
| `docs/adr/0012-exactly-one-booked-offering.md` | 1 |

- **Tool baseline:** `node scripts/em-dash-sweep.mjs --self-test` exits 0 (verified 2026-11-23 on this branch); `node scripts/em-dash-sweep.mjs check docs/adr docs/specs docs/agents` exits 1 with `EM DASH: 1109 line(s) in 50 file(s) still carry U+2014:`.
- **Round spec file:** `docs/specs/2026-11-22-pre-handover-polish-spec.md` is **untracked in the main checkout** and absent from this worktree: 15 occurrences (all spaced) on 14 lines. Task 1 lands it.
- **Test DB:** `docker start sevendays-test-db-5433` if down (the final `pnpm check`).

## Scope fences

**In scope:** `docs/adr/**` (29 dash-carrying files), `docs/specs/**` (18 tracked dash-carrying files + the round spec file landing in Task 1), `docs/agents/**` (3 dash-carrying files: `v1-picks.md`, `domain.md`, `issue-tracker.md`); `docs/progress.md` (one appended entry in Task 3, em-dash-free prose; the file's existing dashes stay for #352); `graphify-out/**` re-derived by `graphify update .` (excluded from the gate by construction).

**NOT here (siblings / out of scope):**

- **#350, the apps tree.** No app file is touched.
- **#352, the remaining docs:** `docs/plan.md`, `docs/progress.md`'s existing prose, `docs/PRD.md`, `docs/architecture.md`, `docs/tech-stack.md`, `docs/catalog.md`, `docs/drafts/`, `docs/media-bucket-runbook.md`, `docs/ship-provisioning-runbook.md`, `docs/staff-provisioning.md`, `docs/superpowers/plans/**` (including this plan file). The CI workflow echo lines naming `docs/media-bucket-runbook.md` are outside the three trees and stay dashed until #352.
- **#353, the root files** (AGENTS.md, PRODUCT.md, CONTEXT-MAP.md, root config comments). AGENTS.md's floors are not touched (no test count moves).
- **#354, CI wiring.** The unscoped check stays red repo-wide until every sweep lands; this ticket's verdict is the scoped check only.
- **Git history:** tree-state only, no rewrite. The ledger quotes no commit subjects; backticked SHAs are citations and stay byte-intact.
- **Live DB rows (Q5):** no data pass; the sweep is files-only.
- **En dashes:** preserved everywhere, 72, by script construction and by the fix-up rules.
- **The ledger's record content:** SHAs, run IDs, dates, ticket references, classifier verdicts, and the factual prose of `docs/agents/v1-picks.md` are record semantics: only punctuation changes (Global Constraints).
- **`pnpm-lock.yaml`, `.superpowers/`, vendored skills:** outside the trees (untracked or excluded by construction).

## Global Constraints

- **Method law:** fix mode is the scripted default for the spaced dash; everything else is the hand fix-up pass. Spaced hyphens (` - `) are never used as replacements. Product copy does not exist in these trees, so no string is hand-rewritten for voice; the fix-up is punctuation-shaped only.
- **The fix-up decision table (apply in order, per site):**
  1. **List intro / definition dash** (`- **Term** — definition`, `X — for skips`): colon.
  2. **Parenthetical aside pair** (`A — aside — B` inside one sentence): parentheses around the aside.
  3. **Heading dash** (`# Milestone 4 — Admin Auth`): colon.
  4. **Explanation-intro dash** where the mechanical comma splices (`...domains — decisions that affect them...`): colon.
  5. **Verdict/apposition dash** (`— rejected:`, `— deferred:`, trailing appositions): keep the mechanical comma when it reads naturally.
  6. **Line-end continuation:** merge with the next line, or a colon/semicolon where the next block is a command or list; never a comma at line end.
  7. **Placeholder glyph** (empty-value cells): `-`, never a word where the cell is a value slot.
- **The ledger's record law (`docs/agents/v1-picks.md`):** backticked SHAs, run IDs, dates, ticket references (`#NNN`), classifier verdicts, and factual prose stay byte-intact; only punctuation changes. The glyph definition at line 134 and the 23 placeholder cells change **in lockstep** (the definition names the glyph the cells use).
- **The task's arithmetic:** fix mode replaces **2158** spaced occurrences (Task 1's landed spec adds 15 to the tracked 2143); the 2 leftovers (line-end + unspaced) are the hand classes; 2158 + 1 + 1 = **2160** = the post-Task-1 census. A gap means drift: stop and reconcile.
- **En dashes:** 72 before = 72 after, per the pre-flight table. The tool's self-test proves fix mode never rewrites one; the Task 2 gate confirms the tree.
- **Record-law checks are runnable:** the SHA/run-ID/ticket-ref/ISO-date multisets extracted from the three trees must be identical before and after the sweep (Task 2, commands pinned).
- **No test floors move.** Docs-only: no test file is touched; every suite's count is identical before and after. Biome does not lint Markdown, so the sweep cannot create format drift in the trees it touches; the final `pnpm check` is the house commit-green insurance.
- **Dist consumers:** nothing (no package source is touched); no `build:packages` step is needed.
- **Test DB:** the final `pnpm check` prefixes `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5433/sevendays_test` (start the standalone container first if down: `docker start sevendays-test-db-5433`). Port 5432 belongs to another project: never fall back.
- **Checklist ticks** in `docs/*.md` use `- [✅]`, never plain `[x]` (not triggered this ticket: no checklist lives in the three trees).
- **Commits** reference #351. Prefixes: `docs(specs):` (Task 1), `docs(sweep):` (Task 2), `docs(progress):` + `chore(graphify):` (Task 3). Run from the repo root (the branch checkout's root); the tool reads `git ls-files` from cwd.
- **Owner ruling (2026-11-23, AskUserQuestion):** the round spec file is committed first, then swept with the batch. Recorded here and in the Task 1 commit.

---

## Task 1: the round spec file lands

**Files:**
- Add: `docs/specs/2026-11-22-pre-handover-polish-spec.md` (copied byte-identical from the main checkout, where it is untracked; it does not exist in this worktree)

**Interfaces:**
- Consumes: the main checkout's untracked file (the only copy on disk).
- Produces: the file as a tracked member of `docs/specs/`, so Task 2's fix mode (which enumerates `git ls-files`) covers it and the future #354 gate scans it. The sweep edits it in Task 2 like every other spec.

- [ ] **Step 1: Confirm the workspace and re-run the census.** From the worktree root, on `docs/351-docs-sweep` at `573f608`:

```bash
git branch --show-current && git log --oneline -1
node scripts/em-dash-sweep.mjs check docs/adr docs/specs docs/agents 2>&1 | head -1
git ls-files docs/adr docs/specs docs/agents | xargs grep -o $'\u2014' | wc -l
git ls-files docs/adr docs/specs docs/agents | xargs grep -o $' \u2014 ' | wc -l
```

Expected: the branch line, then `EM DASH: 1109 line(s) in 50 file(s) still carry U+2014:`, `2145`, `2143`. Any drift means something merged: stop and reconcile against the pre-flight.

- [ ] **Step 2: Land the file byte-identical.** Copy it from the main checkout and prove the copy before committing:

```bash
cp /home/jeius/Projects/sevendays/docs/specs/2026-11-22-pre-handover-polish-spec.md docs/specs/
sha256sum /home/jeius/Projects/sevendays/docs/specs/2026-11-22-pre-handover-polish-spec.md docs/specs/2026-11-22-pre-handover-polish-spec.md
```

Expected: identical hashes. Then commit it as-is (dashes included; Task 2 sweeps it with the batch):

```bash
git add docs/specs/2026-11-22-pre-handover-polish-spec.md
git commit -m "docs(specs): land the pre-handover polish round spec (#351)"
```

(`git status` first: this file is the only change. The commit body, if written, records: lands the parent spec of the polish round (#348) so the #351 sweep covers it; owner ruling 2026-11-23, commit-first.)

- [ ] **Step 3: Verify the post-landing census.**

```bash
node scripts/em-dash-sweep.mjs check docs/adr docs/specs docs/agents 2>&1 | head -1
git ls-files docs/adr docs/specs docs/agents | xargs grep -o $'\u2014' | wc -l
git ls-files docs/adr docs/specs docs/agents | xargs grep -o $' \u2014 ' | wc -l
```

Expected: `EM DASH: 1123 line(s) in 51 file(s) still carry U+2014:`, `2160`, `2158`. These are Task 2's arithmetic base.

---

## Task 2: the mechanical sweep + the fix-up pass

Fix mode runs over the three trees; the hand classes it deliberately leaves (line-end, unspaced) plus the artifacts it creates (placeholder cells) get the fix-up pass until the scoped check is green and the record-law multisets are unchanged.

**Files:** every dash-carrying file under `docs/adr/`, `docs/specs/` (including the Task 1 spec), `docs/agents/` per the census (51 files post-Task-1). No app file, no root file, no `docs/superpowers/` file.

**Interfaces:**
- Consumes: Task 1's landed spec, the #349 tool.
- Produces: `node scripts/em-dash-sweep.mjs check docs/adr docs/specs docs/agents` exit 0: this ticket's acceptance verdict, and the same command #354 wires repo-wide once every sweep lands.

- [ ] **Step 1: Run the batch.** From the repo root:

```bash
node scripts/em-dash-sweep.mjs fix docs/adr docs/specs docs/agents
```

Expected: per-file `fixed N:` lines, then `FIX: 2158 replacement(s) across N file(s)`, then the leftover list naming exactly **2 lines** (`docs/agents/v1-picks.md:103` and `docs/agents/v1-picks.md:134`) and **exit 1** (leftovers need hands; that is the contract, not a failure). Check the arithmetic: 2158 replacements + 1 line-end + 1 unspaced = 2160 = the census. A gap means drift: stop and reconcile before continuing.

- [ ] **Step 2: The placeholder cells.** Fix mode turned the 23 glyph cells into artifacts; enumerate and repair every one:

```bash
git grep -nE '\|, ' -- docs/agents
```

Expected: exactly 23 lines, all in `docs/agents/v1-picks.md` (18 pure cells now reading `|, |`, 5 led cells now reading `|, (`). Rewrite each cell's glyph to the dash placeholder `-`:

Before (pure, `v1-picks.md:139`):
```md
| 2026-09-11 | #86 | `fb92ef9` | skip | — | seed PR: ruleset + audit token fix + docs/graph — 18 paths, all main-only |
```
After (the glyph cell; the note prose already took the mechanical comma):
```md
| 2026-09-11 | #86 | `fb92ef9` | skip | - | seed PR: ruleset + audit token fix + docs/graph, 18 paths, all main-only |
```
Before (led, `v1-picks.md:145`):
```md
| 2026-09-15 (backfill) | #91 | `fd94164` | split | — (reconciled empty) | missed at merge (2026-09-12) — no row existed; ...
```
After:
```md
| 2026-09-15 (backfill) | #91 | `fd94164` | split | - (reconciled empty) | missed at merge (2026-09-12), no row existed; ...
```
(The cell value after the glyph is record prose: it takes the mechanical comma like every other spaced dash. The SHA, ticket ref, date, and verdict columns are untouched.)

- [ ] **Step 3: The glyph definition, in lockstep.** `docs/agents/v1-picks.md:134` is the ledger's own definition of the glyph the cells use:

Before:
```md
One row per squash merge to main since the seed point, in main order. `v1 SHA` is the pick/split commit (— for skips). Drills are marked.
```
After:
```md
One row per squash merge to main since the seed point, in main order. `v1 SHA` is the pick/split commit (`-` for skips). Drills are marked.
```

- [ ] **Step 4: The line-end continuation.** `docs/agents/v1-picks.md:103` ends with the dash; the next block is a fenced command, so the decision table says a colon:

Before:
```md
- Superset check (any time): every `(cherry picked from commit <sha>)` on `v1` after the seed names a commit reachable from `origin/main` —
```
After:
```md
- Superset check (any time): every `(cherry picked from commit <sha>)` on `v1` after the seed names a commit reachable from `origin/main`:
```

- [ ] **Step 5: The headings.** Enumerate the dashed heading lines and give each a colon:

```bash
git ls-files docs/adr docs/specs docs/agents | xargs grep -nE '^#+ .*' 2>/dev/null | grep -F "$(printf '\u2014')"
```

Expected: 48 lines (adr 13, specs 28, agents 7). Worked example, `docs/specs/2026-09-22-m4-admin-auth-spec.md:1`:

Before:
```md
# Milestone 4 — Admin Auth (v1-track) (spec)
```
After:
```md
# Milestone 4: Admin Auth (v1-track) (spec)
```

- [ ] **Step 6: The fenced-comment dashes.** Three lines, all comments inside code fences (a string literal never carries a dash in these trees; if the executor finds one, hand-judge it against the decision table, never mechanically):

`docs/specs/2026-09-07-m2-booking-flow-spec.md:93` (explanation-intro, colon):
```js
// From the prototype (wayfinder #33): the rejection contract the form renders.
```
`docs/specs/2026-09-22-m4-admin-auth-spec.md:58` (apposition, the mechanical comma reads):
```js
// Shape, not final code, the ticket owns the file.
```
`docs/specs/2026-09-22-m4-admin-auth-spec.md:75` (apposition, the mechanical comma reads):
```js
     rateLimit: { enabled: true, storage: 'database' },         // memory is per-isolate on Workers, ineffective
```

- [ ] **Step 7: The single-file prose classes.** `docs/agents/domain.md:34` (explanation-intro, colon):

Before:
```md
Shared packages (`db`, `types`, `ui`, `config`) are not domains — decisions that affect them land in the root `docs/adr/`.
```
After:
```md
Shared packages (`db`, `types`, `ui`, `config`) are not domains: decisions that affect them land in the root `docs/adr/`.
```
`docs/agents/issue-tracker.md:8` (apposition inside italics; the mechanical comma reads, keep it): `...currently fails with a GraphQL error, "Projects (classic) is being deprecated", via...`.

- [ ] **Step 8: The read-through fix-up.** Page through the full diff (`git diff -- docs/adr docs/specs docs/agents`) and apply the decision table to every mechanical comma that reads wrong. The shapes to hunt, with worked examples from the tree (after fix mode has run, the Before lines below read with `, ` already; the fix-up reshapes them):

List intro (decision 1), `docs/adr/0000-template.md:16`:
```md
- **Option A**: why it was rejected (or deferred)
```
Parenthetical aside pair (decision 2), `docs/adr/0023-observability-data-path-admin-server-functions.md:12`, the sentence becomes:
```md
The API stays domain-pure (no metrics routes join `/api/v1`) and no platform token touches the API Worker.
```
Verdict apposition (decision 5, keep the comma), `docs/adr/0023-observability-data-path-admin-server-functions.md:18`:
```md
- **Metrics routes on the API** (`/api/v1/metrics…` or an admin-scoped sibling), rejected: platform tokens and a query surface on the domain-pure Worker; a fourth concern in an env deliberately shed lean (ADR-0015); one consumer does not justify the route family.
```
The bulk of the 2158 mechanical commas (date-and-fact appositions like `**Status:** Accepted, 2026-09-01`, subject-continuation dashes in prose) read naturally and stay as landed. The skim's law: no comma splice, no dash, natural prose; dates, ticket references, issue numbers, and quoted identifiers byte-intact.

- [ ] **Step 9: The record-law checks.** The multisets of record tokens must be identical before and after the sweep. The baseline is **HEAD, which must be Task 1's commit** (the landed, unswept spec: its own ticket references and dates are part of the tree the sweep touches; `main` would false-fail on them):

```bash
git log --oneline -1   # confirm HEAD is "docs(specs): land the pre-handover polish round spec (#351)"
BT=$(printf '\x60')
for pat in "${BT}[0-9a-f]{7,40}${BT}" 'run [0-9]{6,}' '#[0-9]{2,}' '20[0-9]{2}-[0-9]{2}-[0-9]{2}'; do
  git grep -hoE "$pat" HEAD -- docs/adr docs/specs docs/agents | sort > /tmp/351-before.txt
  git grep -hoE "$pat" -- docs/adr docs/specs docs/agents | sort > /tmp/351-after.txt
  diff /tmp/351-before.txt /tmp/351-after.txt && echo "IDENTICAL: $pat"
done
```

Expected: four `IDENTICAL` lines (backticked SHAs and long hex-ish IDs, `run NNN` run IDs, `#NNN` ticket references, ISO dates). (The SHA pattern also catches long numeric run IDs: harmless, both sides extract identically. `BT` holds the backtick via `printf`, since a literal backtick inside a double-quoted pattern is awkward.) Any diff is a record-law violation: find it in `git diff`, repair, re-run. Step 9 runs before Step 11's commit; a fix-round re-run must first reset the baseline to the pre-sweep state (`git stash` or compare against the pre-sweep SHA).

- [ ] **Step 10: The verdict + the en dashes.**

```bash
node scripts/em-dash-sweep.mjs check docs/adr docs/specs docs/agents
git ls-files docs/adr docs/specs docs/agents | xargs grep -o $'\u2013' | wc -l
```

Expected: `EM DASH: clean, 0 hits (docs/adr, docs/specs, docs/agents)`, exit 0 (the ticket's acceptance verdict), and `72` (the en-dash multiset, unchanged; the per-file table in the pre-flight must also reproduce exactly).

- [ ] **Step 11: Commit.** `git status` first: only the three trees' files changed (51 files + the Task 1 spec's sweep edits; no app/root/superpowers strays). Then:

```bash
git add docs/adr docs/specs docs/agents
git commit -m "docs(sweep): docs (adrs, specs, and agents) em-dash-free (#351)"
```

---

## Task 3: the closeout: skim, full gate, records, PR

**Files:**
- Modify: `docs/progress.md` (one appended entry, em-dash-free prose; the file's existing dashes stay for #352)
- Generated: `graphify-out/**` (via `graphify update .`; the docs tree is indexed there, so the update re-derives those nodes from the cleaned sources)

- [ ] **Step 1: The end-to-end skim.** The ticket's third acceptance criterion, made explicit: page through the whole ticket diff and read it:

```bash
git diff 573f608..HEAD -- docs/adr docs/specs docs/agents
```

The skim's bar: no factual drift introduced (dates, ticket references, issue numbers, quoted identifiers, SHAs, run IDs, floors, and command lines all read exactly as before, modulo punctuation); every reshaped sentence reads naturally per the decision table; the ledger's rows still parse (same column count, same verdict words). Any finding is fixed here at the source line, not annotated.

- [ ] **Step 2: The full gate.** With the test container up:

```bash
docker start sevendays-test-db-5433 2>/dev/null || true
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5433/sevendays_test pnpm check
```

Expected: green across lint + format + typecheck + test for every workspace member, with every floor **identical** to the pre-flight record: api 34 files / 482 passed + 3 skipped; types 18 files / 197; api-client 5 files / 45; landing 19 files / 152; admin 34 files / 364; db 4 files / 30 passed + 0 skipped (with-var form, ruling #349-R4). Docs-only: nothing should move; a count drift means something else merged: stop and reconcile.

- [ ] **Step 3: The progress.md entry.** Append at the end of `docs/progress.md` (matching the house entry format; the text is em-dash-free by construction and names the placeholder in words where the glyph would sit):

```md
## 2026-11-23 #351: the docs sweep (adrs, specs, agents) de-dashed

Handover polish item 1 (spec #348) docs leg: the ADRs, the specs, and the agent docs swept via the #349 tool's fix mode (the spaced em dash becomes a comma) plus the hand fix-up pass (list intros, headings, and definition dashes take colons; paired asides take parentheses; one line-end continuation takes a colon; the v1-picks ledger's 18 empty placeholder cells and 5 led cells take the dash placeholder `-` with the line-134 glyph definition in lockstep). 2160 occurrences across 51 files swept at the 2026-11-23 census; the round's own spec file landed first (owner ruling: commit-first, 2026-11-23) and swept with the batch. The ledger's record semantics held byte-intact (SHAs, run IDs, dates, ticket references, verdicts; the four multiset checks ran IDENTICAL). En dashes preserved (72 across the three trees). The scoped check is green (`node scripts/em-dash-sweep.mjs check docs/adr docs/specs docs/agents`); the repo-wide gate is #354, which lands last. Floors unchanged everywhere; zero code files touched. Siblings: #350 (apps), #352 (the remaining docs, including docs/superpowers/plans), #353 (root files).
```

- [ ] **Step 4: Graphify.** `graphify update .` (AST-only, no API cost) so the indexed docs nodes re-derive from the cleaned sources. Then commit both records:

```bash
git add docs/progress.md && git commit -m "docs(progress): the #351 docs-sweep line"
git add graphify-out && git commit -m "chore(graphify): graph update for #351"
```

- [ ] **Step 5: Push + PR.**

```bash
git push -u origin docs/351-docs-sweep
gh pr create --title "Handover polish: sweep docs (adrs, specs, agents) (#351)" \
  --body-file <(cat <<'EOF'
Closes #351. Spec #348 item 1, the docs leg.

- `docs/adr`, `docs/specs`, `docs/agents` swept via `scripts/em-dash-sweep.mjs` fix mode (the spaced em dash becomes a comma) plus the hand fix-up pass: list intros, headings, and definition dashes take colons; paired asides take parentheses; one line-end continuation takes a colon.
- The v1-picks ledger's 18 empty-value cells and 5 led cells take the `-` glyph, with the ledger's own glyph definition (line 134) updated in lockstep. Record semantics held byte-intact: the SHA/run-ID/ticket-ref/date multisets ran IDENTICAL before and after.
- Census: 2160 occurrences across 51 files (2026-11-23). The round's own spec file (`docs/specs/2026-11-22-pre-handover-polish-spec.md`) landed first per the owner's ruling (commit-first, 2026-11-23) and swept with the batch.
- En dashes preserved: 72 across the three trees, per-file table in the plan (docs/superpowers/plans/2026-11-23-351-docs-sweep-adrs-specs-agents.md).
- The scoped check is green: `node scripts/em-dash-sweep.mjs check docs/adr docs/specs docs/agents`. The unscoped check stays red repo-wide until the sibling sweeps (#350 apps, #352 the remaining docs, #353 root files) land; the CI wiring is #354, last.

Floors unchanged; zero code files touched. No DB pass (Q5).
EOF
)
```

- [ ] **Step 6: Post-merge (house pattern, not part of this branch).** On merge: tick the issue's three acceptance criteria with the evidence (the scoped-check output, the four IDENTICAL lines, the skim), close #351, run the v1 triage per the runbook (the classifier decides; `docs/agents/` is main-only by construction, v1 carries only the client-safe ADR subset, so expect SKIP or SPLIT; ledger row in a main PR, itself a skip). #352 and #353 proceed on their own branches; #354 lands last.



---

## Self-review record (written after the final append, 2026-11-23)

- Placeholder sweep: no `<!-- APPEND:` anchors remain; no TODO/placeholder markers; every code block's Before lines are byte-exact quotes read from the tree at plan time (recon probes 2026-11-23, recorded in the pre-flight).
- Step-checkbox count: Task 1 has 3, Task 2 has 11, Task 3 has 6 (20 total, all `- [ ] **Step`).
- Cross-task names: `em-dash-sweep.mjs check docs/adr docs/specs docs/agents` appears 7 times, `fix docs/adr docs/specs docs/agents` once; the scoped-check verdict strings, the commit messages, and the PR title are spelled identically everywhere they appear.
- Counts re-derived from the probes, not from memory: 2145 occ / 1109 lines / 50 files (tool check + grep); spaced 2143 (371 + 1019 + 753); post-Task-1 base 2160 / 1123 / 51 and spaced 2158 (the spec's 15 spaced occurrences on 14 lines); Task 2 arithmetic 2158 + 1 + 1 = 2160; cells 18 pure + 5 led = 23; headings 13 + 28 + 7 = 48; en dashes 16-file table summing to 72; fenced-comment dashes 3, all in comments; inline-code-span dashes 0.
- Baseline-derivation check: the record-law multisets compare against HEAD at Task 1's commit (not `main`), because the landed spec contributes its own ticket references and dates to the tree; `main` would false-fail. Disclosed in Step 9 with the re-run caveat.
- The plan's own prose is em-dash-free; the 19 lines carrying the character are the census quotes, the decision-table shape examples, and the fenced Before lines, all byte-exact quotes of the pre-sweep tree.
- The one owner question (the untracked round spec file) was asked and answered (commit-first, 2026-11-23); the ruling is recorded in Global Constraints, Task 1, the progress entry, and the PR body rather than silently assumed.
