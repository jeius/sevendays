# #445 Staging Default Table Privileges (Least-Privilege) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking; tick a completed step as `- [✅]` (never plain `[x]`).

**Goal:** Before any Staging migration creates application tables, revoke the creator's `public`-schema default table privileges for `anon`, `authenticated`, and `service_role` so future objects are not implicitly granted to Data-API roles, with an exact future-only rollback.

**Architecture:** Operator step only, never a Drizzle migration: `db:generate` emits schema diffs only (`packages/db/package.json:47`) and a hand-added migration would break #445's pinned 21-entry `0000`-`0020` journal parity. Defaults live in PostgreSQL catalogs, are creator-specific, and are read back with the existing `@sevendays/db/database-permission-check` checker.

**Tech Stack:** PostgreSQL 17 `ALTER DEFAULT PRIVILEGES` (https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html); Supabase Data API posture (https://supabase.com/docs/guides/api/securing-your-api); typed Drizzle only inside `packages/db` (AGENTS.md:23).

**Spec:** Parent plan `docs/plans/2026-12-27-445-non-production-migration.md:37,123` and runbook `docs/non-production-runbook.md:110-111`; ticket [#445](https://github.com/jeius/sevendays/issues/445). This plan prepares a review-only proposal; it authorizes nothing.

## Global Constraints

- "Any grant or endpoint change needs its own grant" (runbook:110); any schema change needs a separate grant recorded per parent plan:37. No apply in this plan without that fresh grant.
- No hand-written SQL outside `packages/db` and no hand-edited migrations (AGENTS.md:23); this change must never be a migration. Recorded exception (path A): the statements below document an owner-executed platform administration action run by the owner in the Supabase SQL Editor; no SQL or client is added to the repo for it. This exception to AGENTS.md:23 is recorded in a new ADR (Task 2: `docs/adr/0034-staging-least-privilege-defaults.md`, the next free number at writing, per `docs/adr/` conventions), covering the decision, scope, rollback, and this exception.
- Verified evidence: creator-aware read-only check 2026-12-28T09:22Z (grant `staging-tls-verify-20261228-0909Z`, closed): 0 current public tables; 24 default table-privilege entries for the intended migration creator in `public_schema` (`anon`, `authenticated`, `service_role` x SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN; grantOption false; no PUBLIC defaults); `defaultAclRows=6` total, other rows belonging to other creators and excluded. Data API disabled and Security Advisor clean are owner-confirmed, not independently re-verified here.
- Runtime evidence: the app connects with whatever role `DATABASE_URL` encodes, with no role switch (`packages/db/src/client.ts:13-16`); runtime uses only SELECT/INSERT/UPDATE/DELETE (e.g. `apps/api/src/services/admin-delete.ts:72,94`); zero runtime TRUNCATE/REFERENCES/TRIGGER.
- Non-goals: this is not an end-to-end anonymous-denial proof (parent plan:123 deny tests are still required before import); no sequence/function/type defaults (checker out of scope; the Advisor-clean EXECUTE-to-PUBLIC function default stays untouched); no Teaser change (explicit follow-up); no changes to existing objects (there are currently none in `public`).

## Review Focus

1. A `global`-scope default for the creator silently defeats a schema revoke: pre-apply re-read stops on any global table default (Task 1).
2. Statements run as the wrong role revoke the wrong creator's defaults: run AS the migration role and verify attribution (Task 3).
3. Future Studio/PostgREST expectations break silently: rollback is exact, recorded, and rehearsed before apply is trusted (Tasks 3-4).
4. A checker `complete` is misread as clearance: anonymous denial still needs plan:123 isolate deny tests before import (Task 4).

---

## File Map

| Responsibility | Paths |
| --- | --- |
| Read-only evidence (existing) | `packages/db/src/database-permission-check.ts`, `packages/db/package.json` (`./database-permission-check` subpath) |
| ADR (exception record, Task 2) | `docs/adr/0034-staging-least-privilege-defaults.md` (new) |
| Evidence, docs, or handoff | restricted operator record (off-repo), `docs/progress.md` |

## Task 1: Pre-apply re-read (read-only, fresh short grant)

**Files:** none modified; evidence only.

**Interfaces:**
- Existing `checkDatabasePermissions(db, { defaultAclCreatorRole })` from `@sevendays/db/database-permission-check`, creator = actual database role of the same protected session connection (value stays private).
- Expected: status `complete`; exactly the 24 `public_schema` table-default exposures for `anon`/`authenticated`/`service_role`; zero `global`-scope table defaults for that creator; record the full limitation list.

- [✅] **Record a fresh short read-only grant** for the re-read only (single-use, hard stop, no reuse). Done under grant `staging-tls-verify-20261228-0940Z`, 2026-12-28T09:44:08Z.
- [✅] **Re-read and compare.** Stop on any deviation: missing/extra entries, any global-scope default for the creator, non-`complete` status, or identity/pin mismatch. Per PostgreSQL 17 semantics, per-schema defaults are added to global defaults and cannot revoke globally granted privileges. Result matched expectation: `complete`, 24 `public_schema` entries, 0 `global`, 0 tables.
- [✅] **Checkpoint.** Record the redacted report reference off-repo; do not proceed on a stale or mismatched read. Evidence recorded in the restricted record under the grant above; pre-apply gate satisfied, global-row STOP not triggered.

## Task 2: Record decided D1/D2, the ADR, and the apply grant

**Files:** `docs/adr/0034-staging-least-privilege-defaults.md` (new, Task 2 step below); no code files under elected path A.

**Interfaces:**
- DECIDED 2026-12-28 D1 = path A: owner runs the reviewed statements in Supabase SQL Editor while authenticated as the migration role, guided step-by-step; delegated read-only verification afterwards.
- DECIDED 2026-12-28 D2: revoke all 8 defaults for `service_role` as well. Expected post-apply state is therefore unambiguous: exactly zero default table exposures for the configured creator in `public_schema` across `anon`, `authenticated`, and `service_role`.
- Deferred alternative: a delegated operator script (former path B) is not part of this plan; if later chosen (e.g. for Teaser), a separate plan is required.

- [✅] **Decisions D1=A and D2 recorded 2026-12-28** (owner choice, above).
- [✅] **Create `docs/adr/0034-staging-least-privilege-defaults.md`** per `docs/adr/` conventions, recording the decision, scope (Staging `public` schema, future objects only), the exact rollback, and the AGENTS.md:23 exception for owner-run statements documented in docs. Drafted 2026-12-28 as `docs/adr/0034-staging-least-privilege-default-table-privileges.md`.
- [✅] **Record a separate apply grant** naming target (Staging only), statements, rollback, window, and recovery contact. No grant, no apply. Apply receipt recorded 2026-12-28 in the restricted canonical record (`staging-default-privileges-apply-20261228`).

## Task 3: Apply the revokes as the migration role, with exact rollback ready

**Files:** none modified (elected path A: owner-run statements only, no repo SQL/client added).

**Interfaces:**
- Statements run AS the migration role (omitting `FOR ROLE` targets the current role), `public` schema only:

  ```sql
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM service_role;
  ```

- Exact rollback (restores the recorded originals; future objects only):

  ```sql
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES TO anon;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES TO authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES TO service_role;
  ```

- [✅] **Confirm session attribution before applying.** In the same SQL Editor session, the owner runs `SELECT current_user;` and confirms it equals the migration role used by the session-pooler connection (the part before the project suffix). Stop if different; do not paste the value in chat. Attributed via creator-aware Task 4 re-read (0 defaults for the migration creator); current_user output not reported.
- [ ] **Optional: rehearse apply + rollback on a disposable fixture** and read back both states before touching Staging.
- [✅] **Apply** exactly the three statements above, once, inside the grant window. Stop on any error or role ambiguity; do not improvise additional statements. owner-reported 2026-12-28: three REVOKE statements run in Staging SQL Editor, output 'Success. No rows returned'; current_user result not reported; Task 4 verification pending. Verified by `staging-tls-verify-20261228-0949Z`.

## Task 4: Post-apply verification and evidence

**Files:** evidence in the restricted record only.

**Interfaces:**
- Creator-aware checker re-read expecting exactly zero default table exposures for the configured creator in `public_schema` (all three recipients revoked under D2), status `complete`, 0 limitations.

- [✅] **Re-read under a fresh read grant** and compare to the expected zero state. Any remaining entry = stop and roll back or escalate; never hand-wave. Done 2026-12-28T09:51Z under `staging-tls-verify-20261228-0949Z`: 0 `public_schema` / 0 `global` creator defaults (baseline 24), checker `complete`, no limitations.
- [✅] **Record evidence** (redacted aggregate + references) in the restricted record. Only then may migration/import gates proceed, still subject to parent plan:123-125, 139 and 156. Evidence recorded 2026-12-28 in the restricted canonical record for grant `staging-tls-verify-20261228-0949Z` (0 public_schema / 0 global).

## Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Global defaults silently re-grant what the schema revoke removed | Task 1 stops on any `global`-scope creator default; schema statement only runs when none exists |
| Wrong role executes the statements | Run AS the migration role; attribution verified by creator-aware re-reads before and after |
| Future Studio/PostgREST setup expects defaults | Rollback is exact and future-only; rehearsed in Task 3 before it is trusted |
| Other creators' defaults disturbed | Creator-specific defaults only; other creators' rows are excluded and untouched |
| Shared pooler hostname does not prove tenant | Verify-full TLS + independent pin; tenant identity remains not server-proven |

## Settled Verification and Handoff

- [ ] Pre-apply creator-aware re-read recorded (Task 1).
- [ ] D1=A and D2 (revoke `service_role` too) decided 2026-12-28 (Task 2).
- [ ] Separate apply grant recorded (Task 2).
- [ ] Rollback rehearsed on a disposable fixture (optional, Task 3).
- [ ] Apply executed exactly as granted (Task 3).
- [ ] Post-apply re-read shows exactly zero creator default exposures in `public_schema`, status `complete` (Task 4).
- [ ] Evidence recorded in the restricted record (Task 4).
- [ ] Plan:123 isolated anonymous-denial test scheduled before any import.
- [ ] Teaser follow-up ticket opened under its own gate.
- [ ] ADR `docs/adr/0034-staging-least-privilege-defaults.md` recorded (Task 2).
- [ ] ADR-0015 disposition for this plan + ADR: SKIP for v1 (docs-only, main-only per `scripts/seed-v1/paths.txt`; no v1 artifact change). No code change under elected path A, so no root gate or `graphify update .` beyond what the checker branch already ran; if a future separate script plan adds code, its root gate and graph update apply there.
- [ ] After all tasks reconcile, keep local, fixture, and live evidence separate; browser smoke never joins `pnpm check` (ADR-0022). This plan file is main-only and never enters the v1 artifact.
- [ ] Update `docs/progress.md` with what is now live or deliberately not live. No release, deployment, migration, or production content action is authorised by this plan.
