# Offline Access application field diagnostic Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking; tick a completed step as `- [✅]` (never plain `[x]`).

**Goal:** Distinguish documented allowlist gaps from unknown fields without disclosing names or values.

**Architecture:** Build a standalone companion outside Sevendays. Compare reviewed common and self-hosted documentation against the applicable static allowlist. After synthetic tests pass, optionally classify an owner-cleared names-only specimen in memory, separately from static coverage.

**Tech Stack:** Private Node.js 24 ESM, `node:test`, built-in assertions, an isolated offline runner. No packages or CLI.

**Spec:** [#449](https://github.com/jeius/sevendays/issues/449) and the [#445 stop record](https://github.com/jeius/sevendays/issues/445#issuecomment-8185823850). Parent: [non-production migration spec](../specs/2026-12-26-sevendays-non-production-migration-spec.md) and [#445 plan, Task 4](2026-12-27-445-non-production-migration.md). Reference: [Access applications list, common and self-hosted](https://developers.cloudflare.com/api/zero-trust/access/applications/methods/list/) (citation, not a fetch step).

## Global Constraints

- Both runs stopped at GET 8 with `INCOMPLETE / apps / shape / app_unknown_field`. Neither receipt names a field. Do not infer the same cause, a misconfiguration or a match to current references.
- “Distinguish reviewed known/documented fields vs absent from the local allowlist vs unknown, with actionable fixed safe categories for local review.”
- “Scope: a local-only/offline structural comparison for the operator-maintained private verifier (not tracked in this repo; no uploads). Start with synthetic fixtures and an owner-provided, already sanitized, top-level structure-only specimen if available.”
- “Outputs and receipts may reveal only approved static classifications/counts — never unknown raw field names, data/values, credentials, IDs, emails, domains, request/response contents, hashes of unknown keys, or stack traces in logs, chat, or issues. No copying or exporting real payloads.”
- “Zero network and zero real operator state used in preparation and tests”. Do not read the verifier, credentials, configuration, historical receipts or ledger for fixtures. No live calls, retries, account changes, allowlist edits, deployment or production work.
- “Fail closed: no weakening guards or altering permissions; preserve existing budgets, abort, one-shot, and redaction behavior.” Both grants are spent. The companion neither imports nor invokes the verifier. The #192 and #407 holds stand.
- No new dependencies, no Sevendays package code, no CLI, and no files written by the companion. Synthetic fixtures use single letters and `CANARY`-labelled invented strings only.

## Review Focus

1. A field in both documentation sections must count once; self-hosted coverage must not become a global permission (Task 1, `surface partition`).
2. A missing or malformed reference must not look unknown or covered, and inspecting it must not throw (Task 1, `references unavailable`, `reference invalid`).
3. One specimen may hold several gaps. Two unknowns do not explain two historical stops (Task 2, `mixed specimen`).
4. Missing, non-comparable or value-bearing input must not become a clean or partial diagnosis (Task 2, `specimen unavailable`, `specimen with unusable references`, `malformed specimen`).
5. Canary names, values and exceptions must not escape through results, serialization, logs, network or a failing reporter (Task 2, `closed outputs`; the gate serves both tasks).

---

## File Map

| Responsibility | Paths |
| --- | --- |
| Two pure exports, no imports or ambient state | `access-diagnostic/diagnostic.mjs` (new, operator-private) |
| Synthetic fixtures, contract assertions and output traps | `access-diagnostic/diagnostic.test.mjs` (new, operator-private) |
| Safe disposition | Existing restricted #445 operator ledger, owner entry only; no new evidence file |
| Sevendays | `docs/plans/2026-12-29-449-access-diagnostic.md` only, main-only |

The companion lives **outside** this repo and the verifier directory, in the owner's private workspace; its path is recorded only in the restricted operator ledger, never here. It was developed at an ephemeral path and relocated on 2026-12-29 with hashes and private modes verified and the gate green at the new location. Only the two named files belong there. No loader, telemetry, file writer, network client, or code copied from the verifier.

### Test command for both tasks

Define `check449` in the current bash shell only (it uses an array); never under `set -x`. Run it from the private `access-diagnostic/` directory on Linux with Node 24 and isolated user/network namespaces. `check449 N` requires exactly `N` tests in the file; `check449 1 '<name>'` runs one named test. It prints one static label and returns `0` green, `1` true red, or `2` infrastructure, count or skip mismatch. Reporter text, including assertion operands and stacks, stays in a shell variable and is never printed.

```bash
check449() (
  expected=$1; pattern=${2:-}; args=()
  case "$expected" in ''|*[!0-9]*) echo STATIC_INFRA_OR_COUNT_MISMATCH; exit 2;; esac
  if [ -n "$pattern" ]; then args+=("--test-name-pattern=$pattern"); fi
  out=$(unshare -Urn env -i PATH="$PATH" "$(command -v node)" \
    --permission --allow-fs-read=. --test --test-isolation=none "${args[@]}" \
    --test-reporter=tap diagnostic.test.mjs 2>/dev/null); rc=$?
  passes=$(printf '%s\n' "$out" | grep -c '^ok ' || true)
  fails=$(printf '%s\n' "$out" | grep -c '^not ok ' || true)
  skips=$(printf '%s\n' "$out" | grep -cE '# (SKIP|TODO)' || true)
  filefails=$(printf '%s\n' "$out" | grep -cE '^not ok [0-9]+ - [^ ]*\.mjs' || true)
  total=$((passes + fails))
  if [ "$rc" -eq 0 ] && [ "$fails" -eq 0 ] && [ "$skips" -eq 0 ] && [ "$total" -eq "$expected" ]; then echo STATIC_PASS; exit 0
  elif [ "$rc" -ne 0 ] && [ "$fails" -gt 0 ] && [ "$filefails" -eq 0 ] && [ "$skips" -eq 0 ] && [ "$total" -eq "$expected" ]; then echo STATIC_FAIL; exit 1
  else echo STATIC_INFRA_OR_COUNT_MISMATCH; exit 2; fi
)
```

Keep tests flat, with fixed names containing no `# SKIP`/`# TODO`. Only `STATIC_FAIL` (1) is a red pin; `2` means fix the setup first and say so. Node permissions alone do **not** block networking: if `unshare -Urn` is unavailable, stop until the operator provides an equivalent network-disabled sandbox. Use constant assertion messages and never interpolate input.

## Task 1: Separate documentation coverage from allowlist gaps

**Files:** Create `access-diagnostic/diagnostic.mjs` and `access-diagnostic/diagnostic.test.mjs`.

**Interfaces:**

- Consumes `Refs = { common: string[], selfHosted: string[], allowlist: string[] }` or `null`. Plain data only: each list nonempty, elements distinct nonblank strings, compared exactly without trimming or case folding. Overlap **between** lists is valid.
- Produces synchronous `compareSurface(refs: Refs | null): StaticReport`. `covered` is documented and allowed, bucketed by documentation membership: `common`-only, `selfHosted`-only or `both`. `documentedNotAllowlisted` uses the same three buckets. `allowlistOnly` is allowed but in neither reference. Counts are nonnegative safe integers; every call returns a fresh object.
- Failure: `{kind:'static', status:'insufficient_evidence', reason, counts:null}`. `null`, `undefined`, a missing list or an empty list → `references_unavailable`. Anything else not matching `Refs`: extra properties, within-list duplicates, non-string elements or an inspection that throws → `reference_invalid`. Never a partial tally, never a throw.

- [✅] **Establish a red/green control.** In the test file add only `runner control` with a deliberately false `assert.ok(false, 'control')`. Run `check449 1` → `STATIC_FAIL` (1), nothing else printed. Change only that assertion to `true`; rerun → `STATIC_PASS` (0). Keep the control until the last Task 1 step.

- [✅] **Write three flat tests.** Use `isDeepStrictEqual` from `node:util`, the frozen `R1` and the fixed `FAIL` helper. `R1` is invented: two documented surfaces of four names each sharing `x` and `y`, against an allowlist of four.

  ```js
  const R1 = Object.freeze({common:['a','b','x','y'], selfHosted:['c','d','x','y'], allowlist:['a','c','x','z']})
  const FAIL = reason => ({kind:'static',status:'insufficient_evidence',reason,counts:null})
  // references unavailable
  for (const refs of [null, undefined, {common:['a'],selfHosted:['c']}, {...R1,allowlist:[]}])
    assert.ok(isDeepStrictEqual(compareSurface(refs), FAIL('references_unavailable')), 'unavailable')
  // reference invalid
  for (const refs of [{...R1,allowlist:['a','a']}, {...R1,raw:'CANARY_VALUE'}, {...R1,common:['a',7]},
    {get common(){throw Error('CANARY_VALUE')},selfHosted:['c'],allowlist:['a']}, 'CANARY_VALUE'])
    assert.ok(isDeepStrictEqual(compareSurface(refs), FAIL('reference_invalid')) && !JSON.stringify(compareSurface(refs)).includes('CANARY_VALUE'), 'invalid')
  // surface partition
  const s = compareSurface(R1)
  assert.ok(isDeepStrictEqual(s, {kind:'static',status:'ok',reason:'ok',counts:{
    covered:{common:1,selfHosted:1,both:1}, documentedNotAllowlisted:{common:1,selfHosted:1,both:1}, allowlistOnly:1}}), 'partition')
  assert.ok(JSON.stringify(s) === JSON.stringify(compareSurface({...R1,common:[...R1.common].reverse()})), 'order')
  assert.ok(compareSurface(R1) !== s, 'fresh')
  ```

- [✅] **Run red.** Export `compareSurface` returning only `FAIL('references_unavailable')`. Run `check449 1 '^references unavailable$'` → `STATIC_PASS` (0). Run `check449 1 '^reference invalid$'` and `check449 1 '^surface partition$'` → `STATIC_FAIL` (1) each: the stub cannot reject malformed input or count.

- [✅] **Implement `compareSurface` in `diagnostic.mjs`.** Validate the closed reference shape inside a `try`/`catch` that maps any throw to `reference_invalid`. Partition distinct names by documentation membership and exact allowlist membership. No name-level diff and no suggestion that a documented field is safe to accept.

- [✅] **Run green.** Repeat the three filtered commands → `STATIC_PASS` (0) each. Remove the control, then run `check449 3` → `STATIC_PASS` (0).

- [✅] **Checkpoint.** Review both private files together as `test and compare static Access coverage`. No Sevendays code commit, upload or publication of the private work.

## Task 2: Produce a closed, non-attributing specimen receipt

**Files:** Extend `access-diagnostic/diagnostic.mjs` and `access-diagnostic/diagnostic.test.mjs`.

**Interfaces:**

- Consumes Task 1's `Refs`, validation and buckets. `approvedTopLevelNames` is a nonempty list of distinct nonblank strings attested by the owner as top-level names only, **not** an application object. Pass `null` for unavailable, unapproved or non-comparable evidence, including counts, substitutions or hashes. Nothing here extracts a list from a payload.
- Produces synchronous `reduceSpecimen(refs: Refs | null, approvedTopLevelNames: string[] | null): SpecimenReceipt`. Counts cover only names in the specimen. `unmodeled` is in neither reference nor the allowlist. `total` equals the sum of the eight disjoint counts. `attribution` is always `'unproven'`. Every call returns a fresh object.
- Reject references first with Task 1's reasons. Then `null` or `undefined` specimen → `specimen_unavailable`; empty, duplicate, non-string or object elements, or an inspection that throws → `specimen_invalid`. Failure is `{kind:'specimen', status:'insufficient_evidence', reason, counts:null, total:null, attribution:'unproven'}`. No thrown errors, identifiers, dynamic keys or extra metadata.

- [✅] **Write five flat tests.** Reuse `R1`; add `S1` (every `R1` name plus two unknowns), the zero-count `Z` and the fixed `FAIL2` helper. Each comment below is one `test()` name. `closed outputs` is a synchronous body with no `await`: it first replaces `console.{log,info,warn,error,debug,trace}` and `process.stdout.write`/`process.stderr.write` with no-ops that increment `writes` and return `true`, and `globalThis.fetch` with a function that increments `requests` and throws. It restores every trap in `finally` before asserting, so the reporter never writes inside the trap window.

  ```js
  const S1 = ['a','b','c','d','x','y','z','u','v']
  const Z = {covered:{common:0,selfHosted:0,both:0}, documentedNotAllowlisted:{common:0,selfHosted:0,both:0}, allowlistOnly:0, unmodeled:0}
  const FAIL2 = reason => ({kind:'specimen',status:'insufficient_evidence',reason,counts:null,total:null,attribution:'unproven'})
  // specimen unavailable
  for (const names of [null, undefined])
    assert.ok(isDeepStrictEqual(reduceSpecimen(R1, names), FAIL2('specimen_unavailable')), 'unavailable')
  // specimen with unusable references
  for (const refs of [null, {common:['a'],selfHosted:['c']}, {...R1,allowlist:[]}])
    assert.ok(isDeepStrictEqual(reduceSpecimen(refs, S1), FAIL2('references_unavailable')), 'refs unavailable')
  for (const refs of [{...R1,allowlist:['a','a']}, {get common(){throw Error('CANARY_VALUE')},selfHosted:['c'],allowlist:['a']}])
    assert.ok(isDeepStrictEqual(reduceSpecimen(refs, S1), FAIL2('reference_invalid')) && !JSON.stringify(reduceSpecimen(refs, S1)).includes('CANARY_VALUE'), 'refs invalid')
  // malformed specimen
  for (const names of [[], ['a','a'], ['a',7], {raw:'CANARY_VALUE'}, [{name:'zz_canary_name',value:'CANARY_VALUE'}], [{get raw(){throw Error('CANARY_VALUE')}}]])
    assert.ok(isDeepStrictEqual(reduceSpecimen(R1, names), FAIL2('specimen_invalid')) && !JSON.stringify(reduceSpecimen(R1, names)).includes('CANARY_VALUE'), 'malformed')
  // mixed specimen
  const r = reduceSpecimen(R1, S1)
  assert.ok(isDeepStrictEqual(r, {kind:'specimen',status:'ok',reason:'ok',counts:{
    covered:{common:1,selfHosted:1,both:1}, documentedNotAllowlisted:{common:1,selfHosted:1,both:1}, allowlistOnly:1, unmodeled:2},
    total:9, attribution:'unproven'}), 'mixed')
  assert.ok(JSON.stringify(r) === JSON.stringify(reduceSpecimen(R1, [...S1].reverse())), 'order')
  assert.ok(isDeepStrictEqual(reduceSpecimen(R1,['u','v']), {kind:'specimen',status:'ok',reason:'ok',counts:{...Z,unmodeled:2},total:2,attribution:'unproven'}), 'unknown only')
  assert.ok(isDeepStrictEqual(reduceSpecimen(R1,['a']), {kind:'specimen',status:'ok',reason:'ok',counts:{...Z,covered:{common:1,selfHosted:0,both:0}},total:1,attribution:'unproven'}), 'single covered')
  assert.ok(isDeepStrictEqual(reduceSpecimen(R1,['A']), {kind:'specimen',status:'ok',reason:'ok',counts:{...Z,unmodeled:1},total:1,attribution:'unproven'}), 'exact match')
  // closed outputs: inside the trap scope, before restore in finally
  compareSurface(R1); compareSurface(null); reduceSpecimen(R1, null)
  const sd = JSON.stringify(reduceSpecimen(R1, ['zz_canary_name', 'TOKEN_CANARY_PRIVATE']))
  const sc = JSON.stringify(reduceSpecimen(R1, ['u', 'v']))
  // after restore
  assert.ok(sd === sc && JSON.parse(sc).total === 2 && JSON.parse(sc).counts.unmodeled === 2 && writes === 0 && requests === 0, 'closed')
  assert.ok(!sd.includes('zz_canary_name') && !sd.includes('TOKEN_CANARY_PRIVATE'), 'no canary')
  ```

- [✅] **Run red.** Export `reduceSpecimen` returning only `FAIL2('specimen_unavailable')`. Run `check449 1 '^specimen unavailable$'` → `STATIC_PASS` (0). Run `check449 1 '^specimen with unusable references$'`, `check449 1 '^malformed specimen$'`, `check449 1 '^mixed specimen$'` and `check449 1 '^closed outputs$'` → `STATIC_FAIL` (1) each; for `closed outputs` because the stub's `counts: null` cannot satisfy the count check, and a leaky implementation could not satisfy the traps. `check449 1 '^surface partition$'` must still be `STATIC_PASS` (0).

- [✅] **Implement `reduceSpecimen` in `diagnostic.mjs`.** Reuse Task 1's validation and membership rules over observed names only, inside the same `try`/`catch` mapped to the stage-specific reason. Build fresh fixed-shape results; never reflect input or exception text. Keep the module synchronous and side-effect free: no imports, environment reads, retained inputs or verifier calls.

- [✅] **Run green.** Repeat the five Task 2 filtered commands → `STATIC_PASS` (0) each; then run `check449 8` → `STATIC_PASS` (0). Read the module once more for hidden I/O; reject the checkpoint if any exists even with all traps silent.

- [✅] **Checkpoint.** Hand both private files to the operator together as `classify sanitized Access structure without disclosure`. Only the report vocabulary, integer counts and `null` markers above are proposed for approval. Do not process operator evidence or release a receipt until the owner approves that vocabulary.

## Settled Verification and Handoff

- [✅] **Verify offline.** Run `check449 8` on the settled pair → `STATIC_PASS` (0), no other output or new files. This is fixture evidence only. No repo code changes: `pnpm check`, browser smoke and `graphify update .` are not companion gates.
- [ ] **Compare only after approval.** The operator may use both exports in an isolated, non-logging, in-memory caller. Supply already-reviewed offline references for the same scope and, optionally, an already-sanitized specimen. If unavailable or incompatible pass `null`; never fetch, guess, or pass evidence via shell history, files, chat or issues.
- [ ] **Interpret separately.** `documentedNotAllowlisted` calls for scoped compatibility review, `allowlistOnly` for reference review, `unmodeled` for documentation review. Neither `ok` nor full coverage means clearance. Missing evidence stays unresolved.
- [✅] **Record the handoff.** The owner records only approved reports/counts or `insufficient_evidence`, synthetic pass/fail and **`attribution: unproven` · `#445 Access verification: OPEN` · `live retry: NOT AUTHORIZED`** in the existing restricted ledger. Verify there without exporting. If unavailable, leave this step and #449 open.
- [✅] **If unresolved, document, do not execute:** a separate owner grant for one application, one comparable read, existing abort and one-shot controls. Stop without a grant, comparable list shape or safe output path. Reduce in memory at source, discard input, retain only approved classes/counts. No enumeration, retries, permission expansion or full-verifier rerun.
- [ ] **Keep the repo boundary.** Tick completed steps `- [✅]`. Record **SKIP** under ADR-0015 if this plan alone merges. No v1 action, `docs/progress.md` change for planning, deployment or #445 closure.

**Execution record (2026-12-29, synthetic only).** Both tasks were implemented subagent-driven in `/tmp/opencode/access-diagnostic/` and reviewed with no findings. Red was observed per test against the stub, then green: `check449 8` → `STATIC_PASS` (0), re-run independently by the probe and the reviewer. Scratch mutation probes of `closed outputs` each gave `STATIC_FAIL` (1) with zero canary lines printed: stub, leaked result key, `stderr` write, swallowed `fetch`. Three plan defects found during execution were corrected in this file (fixture bracket, `Z` missing `unmodeled:0`, `closed outputs` not red against the stub). No comparison, evidence processing, ledger entry or network occurred during implementation. Afterwards, on the owner's approval of the vocabulary, the companion was relocated to the owner's private workspace (hashes and private modes verified, `check449 8` green there) and the handoff was recorded in the restricted operator ledger with evidence state `insufficient_evidence`. The comparison remains unexecuted: no reviewed offline references or sanitized specimen were supplied.
