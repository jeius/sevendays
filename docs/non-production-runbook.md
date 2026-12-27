# Non-production runbook: release target approvals, evidence, and recovery stops

Scope: the Task 1 target policy in `scripts/non-production/target.mjs` - how a release destination is approved, what evidence is recorded, and when work must stop. This runbook does not claim that any account, resource, or credential has been provisioned or verified. Live provisioning, transfers, and deployment gates follow Tasks 4-8 of the plan under their own separate approvals.

## Destinations

| Role | Development | V1 Staging |
| --- | --- | --- |
| Workers | `sevendays-dev-landing`, `sevendays-dev-admin`, `sevendays-dev-api` | `sevendays-v1-staging-landing`, `sevendays-v1-staging-admin`, `sevendays-v1-staging-api` |
| Private R2 bucket | `sevendays-dev-media` | `sevendays-v1-staging-media` |
| Database | Existing Teaser Supabase project, exclusively | Fresh Supabase project, approved V1 content only |
| Release trigger | Checked `main` push | Manual dispatch of an exact `v1` SHA, approved by `jeius` each attempt |
| Booking | Available after Access | No controls, route, or booking API |

Both environments live on the one owner account named in #445, with distinct resources. Use **Development**, **V1 Staging**, and **V1 Production** in deployment controls, documentation, and monitoring. Historical Teaser records keep their name and are never release targets.

## Resolving a target before any mutation

Call `resolveTarget(input)` (`scripts/non-production/target.mjs`) before any deploy, secret sync, or resource creation. It throws on the first unverified field; there is no default target.

Required input:

- `event`: `push` for Development, `workflow_dispatch` for V1 Staging. Schedule and pull-request events have no target.
- `ref`: the trusted workflow ref `refs/heads/main` for both routes. For Staging, the approved `v1` source commit is `sha`, not the workflow ref.
- `environment`: exactly `development` or `v1-staging`.
- `sha`: full 40-character lowercase hex source SHA.
- `runAttempt`: `1` only. Historical reruns are rejected, including push reruns.
- `checks`: `{status: "success"}`.
- `approval`: required for V1 Staging (`{status: "approved", identity: "jeius", environment: "v1-staging", sha}` bound to the exact destination and SHA); ignored for Development.
- `inventory`: independently pinned, owner-verified record `{id, environment, accountId, workers, apiBinding, bucket, projectRef, origins, sentryProject}`. Worker names and bucket must equal the table above; origins must be exact HTTPS `workers.dev` origins for the named Workers, sharing one account subdomain. Candidate deployment variables alone never define this record.
- `build`: observed candidate metadata `{environment, sha, accountId, workers, apiBindings, bucket, projectRef, origins, sentryProject}`; every field must equal the inventory (frontend API bindings must equal the verified `apiBinding`).

Result: `{environment, sha, accountId, workers, apiBinding, bucket, projectRef, origins, sentryProject}`, with Worker names and origins keyed by `landing | admin | api`. The result contains no credentials. Exact origins only: suffix or lookalike hostnames are refusals, not matches.

## Approval record (restricted, outside Git)

The operator records each approval in a restricted record outside this repo, with separate grants per operation (provisioning, source reads, backup/export, schema change, transfer, endpoint restrictions, pauses, releases, test edits). Fields:

- Operation and permitted source
- Permitted destination (environment plus inventory identity)
- Release SHA, or inventory identity for non-release operations
- Approver identity and approval status
- Expiry (and freeze deadline, where a pause is involved)
- Recovery contact

`jeius` may both initiate and approve a Staging release. An independent verifier checks destinations and evidence; that review is not a second GitHub approval. Stop on absent, expired, reused, or mismatched authorization.

## Evidence record (per release attempt)

Publish only a redacted summary with opaque run IDs. Never record customer data, tokens, signed URLs, raw object keys, database URLs, unredacted dumps, or secrets in Git, Actions outputs, screenshots, or issues. Fields:

- Environment and source SHA
- Inventory identity (`id`) that was resolved against
- Resolved Worker names, API binding target, bucket, and Sentry project (names only)
- Checks status and run attempt
- Approval identity and status (V1 Staging)
- Outcome: resolved, or refused with the refusal reason category
- Verifier result and location of the restricted full evidence

Private evidence stays off-repo. Green CI alone is not completion evidence (see the plan's settled verification section).

## Recovery stops

Stop before any remote write, and never fall back to another environment:

1. `resolveTarget` throws, or any input field is blank, swapped, foreign, legacy, or Production-valued: stop. Do not guess or repair values from candidate variables.
2. Destination is missing or ambiguous: stop the release. Never fall back to V1 Production.
3. Event is a rerun (`runAttempt` other than 1), a schedule, or a pull request: no target exists. Use a fresh run under a fresh approval; never rerun a historical push.
4. Inventory and build metadata disagree on account, Workers, bindings, bucket, project, origins, or Sentry project: stop and reconcile against independently verified inventory.
5. Checks are not successful, or the Staging approval is missing, expired, reused, or bound to a different environment or SHA: stop and obtain a fresh approval for the exact release.
6. Origin is not an exact HTTPS `workers.dev` origin for the named Worker on the inventory subdomain: stop.

The policy throws before any mutation call, so a refusal needs no rollback. Recovery for live operations beyond this guard (pauses, cutovers, rollbacks) is governed by the Task 4-7 gates and their own approvals; this runbook alone authorizes no recovery action.
