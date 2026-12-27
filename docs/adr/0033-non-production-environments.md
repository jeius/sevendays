# ADR-0033: Non-production environments: Development and V1 Staging on one owner account

**Status:** Accepted (owner decisions Q1-Q17 confirmed in the #445 planning interview, 2026-12-27; target policy implemented in `scripts/non-production/target.mjs`)
**Date:** 2026-12-27
**Classification:** Main-only; never pick into the booking-free `v1` artifact.

## Context

The booking-enabled edition (historically called Teaser) needs a private place to keep changing, and the booking-free V1 needs a stable private review link whose content survives approved releases. Today the existing `v1` push targets the dedicated V1 Production account, and public media is readable at alternate URLs. Renaming Teaser in place would leave unrelated personal projects mixed with Sevendays resources, and moving the client's only copy would put completed work at risk (see the [spec](../specs/2026-12-26-sevendays-non-production-migration-spec.md)).

This ADR records the topology and release-target policy only. It does not claim that any account, Worker, bucket, database, or credential has been created or verified, and it authorizes no live operation.

## Decision

1. **Two environments, one owner account, no shared data.** The owner account (exact name recorded in #445) hosts two distinct sets of resources on one Workers Paid subscription: **Development** (`sevendays-dev-landing`, `sevendays-dev-admin`, `sevendays-dev-api`; bucket `sevendays-dev-media`; the existing Teaser Supabase project retained exclusively) and **V1 Staging** (`sevendays-v1-staging-landing`, `sevendays-v1-staging-admin`, `sevendays-v1-staging-api`; bucket `sevendays-v1-staging-media`; a fresh Supabase project holding approved V1 content only). Environments share an account, not data, credentials, sessions, caches, origins, or telemetry. Active controls, documentation, and monitoring use Development, V1 Staging, and V1 Production; historical Teaser records keep their name.
2. **Releases resolve to exactly one destination, or refuse.** `resolveTarget` in `scripts/non-production/target.mjs` is the fail-closed guard. Development follows checked `main` pushes only; V1 Staging receives only a manual, approved `v1` release bound to an exact SHA by `jeius`, passing the edition locks and export audit (Task 3). A Development release is never a V1 approval. The allowlist comes from the owner decision table plus independently pinned, owner-verified inventory (account ID, Worker names, API binding, bucket, project ref, exact HTTPS `workers.dev` origins on one account subdomain, Sentry project); candidate build metadata is compared against that inventory field-for-field and never defines the allowlist itself. Origins must match exactly, never by suffix. There is no default target: any blank, swapped, foreign, legacy (`sevendays-v1-api`), Production, rerun, schedule, pull-request, or otherwise unverified value throws before any mutation, and the result carries no credentials.
3. **Automatic V1 deployment ends.** Because the current `v1` push target is the dedicated V1 Production account, no V1 push happens until owner permission is obtained, automatic Production deployment is proven disabled (including historical rerun capability), and the replacement Staging destination is verified. A missing or ambiguous destination stops the release; it never falls back to Production. The same rule covers scheduled checks and manual reruns (`runAttempt` must be 1).
4. **Private media reads are a non-production-only replacement for the public `r2.dev` read path.** Both environments sit behind default-deny Access on their stable `workers.dev` URLs, preview/version URLs included. A publicly readable alternate media URL would defeat the private review link, so here only, each frontend serves private images on its own origin through its own API (Task 2), instead of linking the public bucket read path. This changes nothing about V1 Production's topology and preserves ADR-0019's media ownership and verified-upload separation.
5. **Pre-launch content has one owner and one writer.** `jeius` owns billing, access lists, and acceptance. Development edits never flow into V1. After the single-writer handoff (Task 6), V1 Staging is the only place to edit pre-launch V1 content, and those edits survive approved releases. V1 Production deployments stay held; a later, separately authorized handover brings the accepted release and content there. ADR-0032's deferred production hosting decision stands, and the client still inherits dedicated accounts.
6. **A release cannot migrate data.** Releases deploy code to the already-assigned resources of one environment only. There is no replication, recurring import, reset, or demo-data substitution on deploy, and no application is ever silently repointed at another environment. Data moves once, under separate approvals, backups, and reconciliation gates (Tasks 5-7), never as a side effect of a release.
7. **Existing holds stand.** The #407 hold and the #192 reservation are respected: reserved controls change only under separately recorded exceptions, and nothing here is permission to access, modify, or deploy Production.

## Alternatives Considered

- **Rename Teaser in place**: rejected; it would leave mixed ownership and risk the client's only copy.
- **Keep a public media read path behind a private page**: rejected; the alternate URL defeats the review restriction.
- **Let `v1` pushes deploy automatically to Staging**: rejected; an unapproved or misbound push must be impossible, not merely discouraged.
- **Synchronize content during releases**: rejected; releases are code-only, and content moves under its own gates.

## Consequences

- Deployment mistakes fail closed at target resolution, before any remote write, provided callers invoke `resolveTarget` first (Task 3 wiring) and old Production capabilities are actually revoked (Task 4 proof). The policy tests use synthetic fixtures only; no real inventory exists in code, and Task 4 must supply independently verified inventory before any real release.
- Operators record approvals and evidence in a restricted record outside Git (see `docs/non-production-runbook.md`); only redacted summaries and opaque run IDs belong in the repo.
- Staff must be told, at handoff, that V1 Staging is the single place to edit; until then real Staging edits and client access stay closed.

## References

- [Non-production migration spec](../specs/2026-12-26-sevendays-non-production-migration-spec.md), especially lines 54-103; [#445](https://github.com/jeius/sevendays/issues/445)
- [ADR-0019](0019-r2-media-topology.md) (media ownership), [ADR-0032](0032-v1-database-hosting-deferred-to-handover.md) (hosting undecided)
- `scripts/non-production/target.mjs` and `target.test.mjs`; `docs/non-production-runbook.md`
