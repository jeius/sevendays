# ADR-0034: Staging least-privilege default table privileges

**Status:** Accepted (applied 2026-12-28 by owner; verified by read-only check 2026-12-28T09:51Z)
**Date:** 2026-12-28
**Classification:** Main-only; never pick into the booking-free `v1` artifact.

## Context

A creator-aware read-only check of the Staging project (2026-12-28T09:22Z, closed grant; re-confirmed 2026-12-28T09:44Z) found 0 current public tables and 24 default table-privilege entries for the intended migration creator in the `public_schema` scope: `anon`, `authenticated`, and `service_role` each defaulted to SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, and MAINTAIN on future tables, with no PUBLIC defaults and no global-scope entries for that creator. The Data API is disabled (owner-confirmed). The application connects as the owner role encoded in `DATABASE_URL` and uses only SELECT/INSERT/UPDATE/DELETE at runtime; it never uses the Data-API roles or TRUNCATE/REFERENCES/TRIGGER. Left in place, every table the migration creator later creates would silently inherit those defaults. The full proposal, exact statements, and rollback live in the [Staging default-privileges plan](../plans/2026-12-28-445-staging-default-privileges.md).

## Decision

1. **Revoke future-table defaults for all three Data-API roles, as the migration role.** The owner runs, in the Supabase SQL Editor authenticated as the migration role (after confirming `SELECT current_user;` in the same session), `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;` and the same for `authenticated` and `service_role`. Delegated read-only verification follows under its own grant. Expected end state: exactly zero default table exposures for the configured creator in `public_schema`.
2. **Future objects only, exact rollback.** Default privileges never touch existing objects (currently none in `public`). Rollback restores the recorded originals per role with `GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES TO <role>` (exact statements in the plan); it likewise affects future objects only.
3. **Operator step, never a migration.** `db:generate` emits schema diffs only, and a hand-added migration would break the pinned migration-journal parity. The revoke runs as a separately granted platform administration action before migrations, not as repo schema or client code.
4. **Exception to AGENTS.md:23.** The statements are documentation of an owner-executed platform administration action recorded here and in the plan; no SQL or client is added to the repo for path A. This ADR is that recorded exception. (A delegated script would need its own plan; it is deferred.)

## Alternatives Considered

- **Keep the Supabase defaults and rely on the disabled Data API**: rejected; defaults would still grant broad privileges (including TRUNCATE/REFERENCES/TRIGGER/MAINTAIN) to any future exposure path.
- **Carry the revoke as a Drizzle migration**: rejected; it breaks journal parity and conflates a platform grant with app schema.
- **Revoke only `anon`/`authenticated`**: rejected by owner decision 2026-12-28; runtime never uses `service_role` either, and the expected end state is zero defaults for the creator.

## Consequences

- Supabase Studio/PostgREST expectations for `anon`/`authenticated`/`service_role` on new Staging tables change: new tables start with no default grants to those roles. Anyone expecting implicit access must grant explicitly, per object, under its own authority.
- This is not an anonymous-denial proof: the parent plan's isolated deny tests (plan:123) are still required before import, and actual writer/exposure verification remains open.
- Sequences, functions, types, other creators' defaults, and existing objects are out of scope and untouched.
- Teaser needs the same treatment only under its own separate grant and verification; nothing here authorizes it.

## References

- [Staging default-privileges plan](../plans/2026-12-28-445-staging-default-privileges.md); [parent #445 plan](../plans/2026-12-27-445-non-production-migration.md) lines 37, 123; `docs/non-production-runbook.md` lines 110-111
- PostgreSQL 17 `ALTER DEFAULT PRIVILEGES` (https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html)
