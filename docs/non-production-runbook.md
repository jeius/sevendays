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

Both environments live on the one owner account (`Sevendays` + space + U+2014 + space + `Non-Production`), with distinct resources, under a single Workers Paid subscription. Use **Development**, **V1 Staging**, and **V1 Production** in deployment controls, documentation, and monitoring. Historical Teaser records keep their name and are never release targets.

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
- `inventory`: independently pinned, owner-verified record `{id, environment, accountId, workers, apiBinding, bucket, projectRef, origins, sentryProject, rateLimitNamespaces}` plus the Task 3 Sentry extension in the settling section below. Worker names and bucket must equal the table above; origins must be exact HTTPS `workers.dev` origins for the named Workers, sharing one account subdomain. Candidate deployment variables alone never define this record.
- `build`: observed candidate metadata `{environment, sha, accountId, workers, apiBindings, bucket, projectRef, origins, sentryProject, rateLimitNamespace}`; every field must equal the inventory (frontend API bindings must equal the verified `apiBinding`; the observed rate-limit namespace must equal this environment's inventory value).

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

## Task 3 release contract (settled) - Task 4 preparation

Nothing in this section claims any account, environment, credential, or resource exists yet. It records the contract Task 4 must provision and prove under separate grants.

### Inventory record (per environment, restricted)

- Base fields as above; `rateLimitNamespaces` also required (`{development, v1-staging}` positive-integer strings, distinct from each other and from Production `1001`; the build's observed `rateLimitNamespace` must equal the current environment's inventory value).
- Task 3 Sentry extension: `sentryOrg`, `sentryProjectId` (exact decimal string), and `sentryDsn` (canonical HTTPS Sentry cloud DSN whose numeric project path equals `sentryProjectId`). Keep these only in the restricted record and GitHub variable JSON; never print the DSN or any credential. Manifests and evidence carry Sentry identity `{org, project, projectId}` and the DSN SHA-256 only, never the DSN value.
- Frontend build env is a whitelist: Landing gets `VITE_SENTRY_DSN`, `VITE_SENTRY_ENVIRONMENT`, `VITE_SENTRY_PROJECT`, `VITE_SENTRY_RELEASE`; Admin adds `VITE_SENTRY_ORG`. No PostHog variables, no inherited environment values.

### Release CLI modes and sealing/verification evidence

- `release.mjs --verify --manifest ... --inventory ... --trusted ... --artifact ...`: no mutating flags accepted, never invokes Wrangler or deploys; prints candidate SHA, workflow SHA, digest, Workers, origins, checks, and run/attempt (never DSN or secret values); exit 0 only on a complete match. Other modes: `render`, `seal` (optional `--api-main`), `digest`, `verify-e2e`.
- The manifest binds source SHA, workflow SHA, run ID and attempt (`1` only), event/ref, canonical artifact digest with per-file SHA-256/size, target/build metadata, and checks, edition-lock, and export-audit evidence. Verification recomputes the digest and rejects changed, missing, extra, or symlinked files, `.env` files, stale digests, and built-config mismatches. Sealed configs are allow-listed per role with plugin noise stripped, no custom build hook, and `no_bundle` prebundled configs.
- A health check alone is not preflight: verification also checks the built effective configs for exact Worker name/account, API service bindings, R2 bucket binding, exact runtime vars, the inventory rate-limit namespace (never `1001`), Sentry release, and absence of PostHog or secret-like vars, plus required Sentry tokens in both frontend bundles.
- Approval evidence is bound to the exact run ID, attempt, SHA, artifact digest, environment, and expiry (from `V1_STAGING_APPROVAL_EXPIRES_AT`); missing, pending, expired, replayed, or unauthorized approval is rejected before any mutation. Trusted deploy steps run only after `release.mjs --verify` passes: the workflows verify first, then three separate pinned-Wrangler deploy steps (API, Landing, Admin) upload the sealed bytes; rejected mutations make zero deploy, secret-sync, or resource-creation calls.

### GitHub environments, variables, secrets, and permissions

- Environments `development` and `v1-staging` with expected-ref protection and serialized runs. V1 Staging requires sole reviewer `jeius` (self-review allowed) on every fresh dispatch; reruns are rejected. Protection parsing fails closed unless there is exactly one required-reviewers rule with nonempty User entries (no Team entries, duplicates, or malformed logins).
- Non-secret variables: `DEVELOPMENT_INVENTORY_JSON`, `V1_STAGING_INVENTORY_JSON`, per-environment `E2E_INVENTORY_JSON`, and explicit HTTPS `E2E_BASE_URL` / `E2E_API_URL` / `E2E_ADMIN_URL` matching inventory. Inventory JSON is written to `0600` temp files in workflows and never echoed. Activation switches `DEVELOPMENT_COMMISSIONED` and `V1_STAGING_COMMISSIONED` stay unset or false while preparing and are set only after commissioning.
- Secrets (names only in records): `CLOUDFLARE_API_TOKEN` scoped per environment and attached only to deploy steps; per-environment `E2E_ACCESS_CLIENT_ID`, `E2E_ACCESS_CLIENT_SECRET`, `E2E_SMOKE_STAFF_EMAIL`, `E2E_SMOKE_STAFF_PASSWORD`.
- Permissions: the privileged job token must be able to read the current run approvals and the `v1-staging` environment protection (or an approved read-only mechanism must supply them); if either read fails, the job fails closed and does not deploy.
- Worker secrets are set only through the approved per-target flow after identity verification, names only here: API `SENTRY_DSN` (must belong to the inventory Sentry project), Admin `CF_ANALYTICS_READ_TOKEN`, `DATABASE_URL`, `BETTER_AUTH_SECRET`, `INTERNAL_SEND_TOKEN`, and equivalents. Distinct `BETTER_AUTH_SECRET` values per environment are required. Secret writes can themselves create deployments, so never set secrets outside this approved flow or before identity verification.
- Artifact transport and freshness: upload and named download both use `${{ runner.temp }}/release` with `include-hidden-files: true`; only the vetted generated hidden set may seal or verify (`landing|admin/client/.assetsignore`, `landing|admin/{client,server}/.vite/manifest.json`), and any other hidden file is refused. The privileged job recomputes the digest and matches the trusted build-job output before verification. Development deploy rechecks current `main` immediately before its first deploy step (after `--verify`, before any Cloudflare token step) and fails closed on mismatch; Staging deploy tooling is checked out at the dispatch `github.sha`, never moving `main`. The Staging build job provisions the same disposable PostgreSQL 17 service and `TEST_DATABASE_URL` as the CI check job, because the API global setup requires it.

### Provisioning grants, credential-source disablement, and no-write replay

- Use an expiring provisioning token scoped to the new account only for provisioning, separately from narrower deploy credentials and bucket-scoped runtime credentials. Create both buckets with `r2.dev` disabled and no public aliases, exact Admin PUT CORS origins, and temporary-object lifecycle. Prepare all six Workers behind default-deny Access before serving any real application or data, and protect or disable preview/version URLs.
- Before any V1 push, prove the old automatic Production capability is gone at the credential source: inventory GitHub environments, inherited repository/organization credentials, in-flight and queued jobs, historical reruns, Workers Builds, scheduled checks, and manual paths, including obsolete Teaser automation. With separate authority, drain or cancel old jobs and remove fallback access from every scope while preserving runtime resources. Do not rotate unrelated Production secrets, and never run an old deploy to test it. The local `v1` branch still carries the old jobs until its `ci.yml` is split (checks only, `build`/`deploy-development` dropped); do not push `v1` before this proof.
- Evidence is a redacted revocation/permission record plus a no-write replay showing historical workflow inputs cannot obtain a usable destination credential. Environment and run listings alone do not prove revocation; pair them with the owner-side credential inventory. Without this proof there is no V1 push, including the first safety pick. If rollback is needed, keep automation blocked rather than restoring Production deployment.

### Access, API host, and database exposure checks

- Restrict direct API hosts to approved machine probes; real frontend traffic uses its own service binding. Verify Access coverage includes static assets. Separate exact-email OTP policies for humans, app-specific CI Service Auth policies, and per-environment Better Auth secrets. Keep mail, analytics, conversion, and automatic commissioning off in the prepared targets.
- For each Supabase project, inventory Data API exposure, schema grants, database roles, direct clients, jobs, pooler sessions, and storage credentials; do not assume row-level security. Require evidence of no anonymous access to application tables and no independent unapproved writers before any import, and recheck at each freeze. Use synthetic deny tests on isolated targets and authorized read-only evidence for legacy systems; any grant or endpoint change needs its own grant. Without proof, stop.
- Read-only permission evidence for the `public` schema can be gathered with the `@sevendays/db/database-permission-check` subpath export `checkDatabasePermissions(db, options?)`, passed an already independently verified, separately authorized existing `Database` handle. It reads catalog metadata in one read-only transaction and returns a redacted report (`complete`/`incomplete`/`unsupported` plus limitations), covering schema/table grants for `anon`, `authenticated`, `service_role`, and `PUBLIC`, membership/owner paths, and public-schema default ACLs. Pass `defaultAclCreatorRole` only when the intended object-creator role is known; otherwise creator applicability stays unverified. Scope is narrow only: no functions/sequences/types, column-ACL expansion, RLS effectiveness, or predefined-role implicit privileges. It takes no connection string or ad hoc SQL, reads no content, has no CLI/live wiring, and emits no safety verdict; `incomplete` is never clearance and anonymous denial still needs its own evidence.

### Freeze and recovery prerequisites

- Before pausing writes (Tasks 5-7), verify the recoverable prior stack, restricted recovery credentials, a tested schema-compatible rollback artifact, and the authority to restore it. Agree the UTC start, deadline, drain allowance, and latest safe abort time, and secure release and operation approvals in advance.
- At the abort time, on drift outside the approved inventory, or if approval expires: stop new writes and run the pre-authorized recovery (Task 5 before any new write; Task 7 otherwise). If safe restoration is uncertain, keep both paths closed and escalate immediately. A new attempt requires refreshed inventory, backup/restore proof for changed state, new approvals, and a new window.

### Restricted record template (outside Git)

Fields per operation and environment, holding names and opaque references only, never secret values:

- Account name and ID; per-environment inventory `id`, project ref, Worker names and origins, bucket, Sentry project/org/project ID and DSN SHA-256, and both rate-limit namespace IDs
- Tokens and credentials: name, type, scope, expiry, and revocation status only
- GitHub: environment protection summary, variable names present, secret names present (never values)
- Approvals: the fields in the Approval record section above, including per-attempt expiry
- Evidence references: provisioning outputs, disablement and no-write replay proof, verifier and date, backup storage reference and expiry
- Recovery contact and freeze window, where applicable

## Task 6 Staging import (settled local contract; live gates separate)

Local tooling only: fixture and unit results are not live proof. Every live operation needs its own grant recorded above, including reads (snapshot/source read, backup/export, schema change, media copy, content transfer, endpoint fence, release, and test edits).

- Built package required: run `pnpm build:packages` before operator use. The DB CLI imports `../dist/...` and the media CLI imports the built `@sevendays/db/non-production-transfer` export; neither runs correctly from a source-only tree.
- DB CLI (`packages/db/scripts/non-production-transfer.mjs`): exactly one mode - `--dry-run` (read-only preview), `--upgrade-target` (bootstrap the verified fresh Staging project under a dedicated schema grant, full reviewed `0000`-`0020` chain), `--apply` (content-grant-gated single-transaction import of the 18 pinned CMS tables), `--verify` (read-only parity proof under a fresh content gate; human authorization for verify must be separately explicit and recorded - it may name verification within the approved content window, and the CLI accepts the same fresh content gate, but neither this plan nor a bare `--apply` approval grants `--verify`; the approved content window must cover both apply and verify). Unknown, duplicate, combined, old carry/retire modes, and `--target` are refused (`usage_error`). The destination is hard-coded to V1 Staging; Development is refused by construction.
- Media CLI (Task 5, `apps/api/scripts/non-production-media.mjs`): `--target development|v1-staging` with exactly one of `--dry-run` or `--apply`. Development stays media-only single-project (database destination, schema, and non-media actions rejected); Staging requires distinct source/destination projects. It uses the frozen GET-only source store and conditional create-only destination writes, never overwriting or deleting.
- Gate actions are distinct and cannot cross-authorize: `database-schema-upgrade`, `database-content-import`, and `media-reconcile`. A gate record binds action, environment, direction (source/destination project refs and media identities), source content or media inventory digest, approval status/approver/timestamps/expiry, backup evidence, and deadline. Gates are re-read fresh before writes (static precheck runs before any DB read). CLI output is the execution witness recorded off-repo: counts, opaque digests, decisions, and blocker/error codes only, never row data, keys, refs, accounts, buckets, connection strings, or credentials.
- Explicit env contract (exported values or protected mounts only, values never logged; no `.env`, drizzle-config, or predecessor `V1_DB_*` fallback): DB CLI reads `NON_PROD_SOURCE_DATABASE_URL`, `NON_PROD_SOURCE_DATABASE_CA_FILE`, `NON_PROD_SOURCE_PROJECT_REF`, `NON_PROD_DESTINATION_DATABASE_URL`, `NON_PROD_DESTINATION_DATABASE_CA_FILE`, `NON_PROD_DESTINATION_PROJECT_REF`, source/destination media account and bucket identity pins (direction only), `NON_PROD_INVENTORY_FILE` (protected JSON mount; the independently trusted release-style inventory required for every mode), and `NON_PROD_GATE_FILE` (required for `--upgrade-target`, `--apply`, `--verify`). Media CLI reads the source DB URL/CA/project ref, `NON_PROD_DESTINATION_PROJECT_REF`, source/destination media account, bucket, endpoint URL, and R2 access-key names, plus `NON_PROD_INVENTORY_FILE` (required in dry-run and apply) and `NON_PROD_GATE_FILE` for `--apply` only.
- Verified Staging only: `--upgrade-target` accepts only a fully verified fresh destination (zero public objects/functions/types and zero journal entries) or an exact current `0020` target (no-op), under a dedicated schema grant only. Existing schema without a journal, unreadable inventory, unexpected prefixes, wrong project/CA, or an expired/mismatched gate are refused with zero writes. A schema grant never authorizes content transfer.

Exact live sequence, each step under its separate grant:

1. Snapshot: obtain explicit source-read/export and backup approval; repeat the Task 5 recovery proof (encrypted backups, checksum-verified isolated restore) for the V1 source.
2. Dry-runs: DB `--dry-run` and media `--target v1-staging --dry-run`; verify exact project, account, bucket, journal, and approved catalog scope. No writes.
3. Schema, if needed: DB `--upgrade-target` against Staging only under its dedicated schema grant, then repeat the DB dry-run. Pre-copy approved missing media only. No stale content, no human edits.
4. First release before the pause: dispatch the exact approved SHA to the schema-ready, access-restricted Staging target; verify Worker identities and deny human writes. Verify the recovery artifact and alternative-writer restrictions before starting any freeze clock.
5. Single-writer fence: under a bounded separate grant, technically restrict all old V1 endpoints by reversible access change (Admin, API, Landing, previews, alternate bindings, direct uploads, legacy public media, and the Task 4 database/direct writers, verified independently - an instruction not to edit is not closure). Drain pending writes and caches as in Task 5. If a Production change outside the grant would be necessary, stop with Staging closed.
6. Reconcile and apply: compare the final snapshot with the first by identity and content; on any difference, abort the window and re-plan under fresh approvals. Otherwise media `--apply` with checksum verification, then the single DB `--apply` transaction, then read-only `--verify` (under its separately explicit authorization and the same fresh content gate; see the ambiguous-failure note below).
7. Checkpoint: verify imported content on the deployed candidate after cache expiry, record the old path closed and the sole-writer time, disarm import authority, bootstrap fresh Staging identities, and keep real editing and client access closed through Task 7.

Ambiguous apply failures: `apply_failed` means no commit was acknowledged: a pre-commit failure, or an ambiguous failure when a connection drops after COMMIT was sent but before its acknowledgement. It does not guarantee rollback. `post_apply_verification_failed` with `applied: true, verified: false` means the transaction committed but read-only post-verification failed or could not complete: it is not a rollback trigger and must never be blindly repeated. On connection loss or any ambiguous apply failure, stop, maintain the fence, and run a separately authorized read-only `--verify` before any retry or recovery decision (that human authorization must be separately explicit and recorded - it may name verification specifically within the approved content window, and the CLI accepts the same fresh content gate, not another gate kind - but neither this plan nor a bare `--apply` approval implicitly grants `--verify`); reconcile from the verified state. On conflict, timeout, drift, or ambiguity, stop writes and follow the freeze rule above; never overwrite or open the link while uncertain.

### Obtaining the current dry-run digest (operator recipe)

Run from a built tree (`pnpm build:packages` first), with every value supplied only through explicit exported env or protected mounts (placeholders below; never real values in docs, logs, or reports) and a separate grant for each live operation, including these reads. `NON_PROD_INVENTORY_FILE` must be a protected mount of the independently trusted, release-style full inventory (validated for the target environment, including the exact bucket allowlist identity); env destination account/bucket/project pins must agree with that file and never replace it.

```bash
# DB content dry-run (read-only; destination is hard-coded to V1 Staging)
NON_PROD_INVENTORY_FILE='<protected-mount>' \
NON_PROD_SOURCE_DATABASE_URL='<protected>' NON_PROD_SOURCE_DATABASE_CA_FILE='<protected>' NON_PROD_SOURCE_PROJECT_REF='<protected>' \
NON_PROD_DESTINATION_DATABASE_URL='<protected>' NON_PROD_DESTINATION_DATABASE_CA_FILE='<protected>' NON_PROD_DESTINATION_PROJECT_REF='<protected>' \
NON_PROD_SOURCE_MEDIA_ACCOUNT_ID='<protected>' NON_PROD_SOURCE_MEDIA_BUCKET='<protected>' \
NON_PROD_DESTINATION_MEDIA_ACCOUNT_ID='<protected>' NON_PROD_DESTINATION_MEDIA_BUCKET='<protected>' \
NON_PROD_GATE_FILE='<protected-mount>' \
node packages/db/scripts/non-production-transfer.mjs --dry-run

# Media dry-run (read-only; exactly one target and mode)
NON_PROD_INVENTORY_FILE='<protected-mount>' \
NON_PROD_SOURCE_DATABASE_URL='<protected>' NON_PROD_SOURCE_DATABASE_CA_FILE='<protected>' NON_PROD_SOURCE_PROJECT_REF='<protected>' \
NON_PROD_DESTINATION_PROJECT_REF='<protected>' \
NON_PROD_SOURCE_MEDIA_ACCOUNT_ID='<protected>' NON_PROD_SOURCE_MEDIA_BUCKET='<protected>' NON_PROD_SOURCE_MEDIA_ENDPOINT_URL='<protected>' \
NON_PROD_DESTINATION_MEDIA_ACCOUNT_ID='<protected>' NON_PROD_DESTINATION_MEDIA_BUCKET='<protected>' NON_PROD_DESTINATION_MEDIA_ENDPOINT_URL='<protected>' \
NON_PROD_SOURCE_R2_ACCESS_KEY_ID='<protected>' NON_PROD_SOURCE_R2_SECRET_ACCESS_KEY='<protected>' \
NON_PROD_DESTINATION_R2_ACCESS_KEY_ID='<protected>' NON_PROD_DESTINATION_R2_SECRET_ACCESS_KEY='<protected>' \
node apps/api/scripts/non-production-media.mjs --target v1-staging --dry-run
```

1. Record the DB dry-run output in the restricted record: content digest, decisions/blockers, journal/schema state, and target state (fresh, current `0020`, or refused). A missing destination here means no verified fresh/current target exists yet (the bootstrap step in the sequence above, under its schema grant); it is never a reason to point the CLI at Development or Production.
2. Record the media dry-run output: canonical digest plus counts `{referenced, identical, missing, missingDestination, conflicting, copied, verified}`, where `missing` is source-absent and `missingDestination` is destination-absent. The digest binds canonical sorted entries `{key, size, sha256, contentType, cacheControl}` with trimmed/defaulted headers; legacy key-only approvals are rejected. Drift found against the initial approved inventory (byte, size, checksum, header, or identity) blocks apply before any destination write, with zero destination writes. Drift first detected during the multi-object copy is different: copies are conditional per-object creates with no transaction-wide rollback, so late drift, expiry, revocation, conflict, or uncertainty may leave earlier successful creates intact. Stop and maintain the fence, do not assume deletion, rollback, or overwrite, and do not retry blindly; first obtain independent reauthorization for a read-only reconciliation dry-run, then fresh evidence and a matching fresh grant before any retry or recovery.
3. Bind each approval to the exact digest(s), inventory identity, environment, and expiry/deadline just recorded. No key-only, digest-less, expired, revoked, or reused approval authorizes a mutation; if anything drifts, stop and obtain a fresh dry-run and approval.
4. Immediately before mutation, the tools re-read the gate and fresh clock: media revalidates gate, digest, direction, and inventory immediately before each conditional create (after its fresh source download), so a late failure blocks that create but does not undo earlier successful creates (see step 2); DB `--apply` re-reads gate/clock inside the transaction before the first insert and before commit (invalid means rollback with a blocked result, zero applied rows); `--upgrade-target` refreshes destination inventory after the source re-read and revalidates gate/clock immediately before `migrateDatabase`, refusing any changed or non-empty destination.
5. At completion, verify as in sequence step 6-7 above (media reread of bytes/headers after create; DB in-transaction parity plus read-only `--verify`), record digests/counts/blockers and revocation/expiry in the restricted record, and disarm the import authority. Ambiguous outcomes follow the paragraph above: stop, maintain the fence, and run a separately authorized read-only `--verify` (same fresh content gate, named in the approved content window) before any retry or recovery decision. For media, the equivalent first step is a separately reauthorized read-only reconciliation dry-run (fresh digest/counts against the now-partial destination) with a fresh matching grant before any retry or recovery; never assume a partial copy rolled back.

## Task 7 deployed proof (operator checklist; nothing here is authorized by this runbook)

Automated private smoke is read-only preparation (contract and invocation: `e2e/README.md`, Private-environment scenarios). Every live item below needs its own separate grant, including reads and any test edit/write; cross-checks that Development and V1 Production are unchanged use only explicitly authorized read-only evidence or owner attestation. No Production writes, ever, and no grant is assumed from this runbook, the plan, or a failed run. Record actual statuses, counts, discrepancies, before/after fingerprints, rollback results, and restricted-evidence locations in the restricted record; a failed scenario blocks acceptance, and a skipped probe or missing fixture/evidence is never a pass. Nothing here is AC8 sign-off.

- Identity and access: negative controls first (absent credentials cannot read pages, static content, private API responses, images, preview aliases, or old media origins; no app body behind an Access redirect); with the right Access identity, protected assets load on first visit without another host login; reviewer is not staff and owner is not ordinary staff; human reviewer OTP exact-email separation and owner Access-list review (owner-side, manual); real cross-environment session rejection with an actual other-environment session (manual; never copy Production sessions). Redirect proof (see `e2e/README.md`): Access-attached requests are reissued hop by hop with `maxRedirects: 0`; every redirect must stay on the same exact allowed HTTPS origin, and any cross-origin redirect (even to another approved origin) aborts before a second request, so credentials, cookies, bodies, and Access headers are never replayed cross-origin (untrusted/malformed/credentialed/loop/overlong redirects also abort). Service workers are blocked, and private navigations walk every hop before opening only the validated final same-origin approved URL; record cross-origin/untrusted aborts as negative proof. Production/visual canonical navigations do not pre-resolve same-origin redirects, so a same-origin redirect there is followed at the original browser URL while cross-origin redirects still abort; the Admin login sign-in leg additionally requires a no-follow direct-200 preflight and a 200 login navigation before credentials are entered. Protected diagnostics disable automatic accessibility snapshot capture and output preservation, so only the sanitized `playwright-report/status.json` is retained/uploaded. Provision fresh approved staff/owner sessions under separate grants, keep them younger than the configured Better Auth `updateAge` threshold (`60 * 60 * 24` seconds in `apps/admin/src/lib/auth.ts`; leave it as configured) for the entire walk, and revoke or expire them afterward under their own grants; automated smoke creates/revokes no session explicitly, but stale reads may refresh server rows, so no zero-writes claim is made.
- Edition, content, and media: Development shows booking and `/book` 200; Staging shows no booking controls and `/book` plus booking endpoints return application 404 after authentication, not an Access challenge (direct app-session Bearer proof, if required, is manual under separate grant). Check real content and direct image reads for every media class and rendered Admin image origins (automated smoke checks no upload/presign path). Presign origin, actual PUT origin/CORS, and direct public-media/`r2.dev` denials are manual with an approved test object (never print keys or URLs); signed PUT success is not permission to attach, and a foreign upload handle must not authorize attachment or publication (both manual under an approved test record). The Save audit outcome is manual/AC6 evidence (automated smoke checks only audit-log role access).
- Mail, analytics, Sentry, and cache: disabled-mail booking confirmation copy with zero deliveries, and direct password-reset POST/GET guards with zero deliveries (manual; side-effect-prone if a guard is wrong). PostHog zero traffic; Sentry error reporting separated per environment with real project/event correlation as restricted manual evidence (automated smoke validates only pinned session transport). Admin SSR/server-function responses must not be shared-cached: automated smoke fails only explicit shared directives/hits. Nonzero unproven responses attach a sanitized `admin-cache-unproven` Playwright annotation (label/count only), but the status-only reporter omits annotations and unproven responses do not fail the test, so green smoke or a missing annotation in status output is not proof; capture read-only deployed header/`cf-cache-status` evidence.
- AC5 release identity: match release SHA/digest to the deployed Workers and skipped destinations; exercise a checked Development-only release and the approved Staging-only path; use no-write cases only for failed builds, disallowed refs, missing approvals, swapped targets, reruns, and Production fallback (never a real misdeployment); record the release identity for each client review.
- AC6 persistence: outside the transfer pause and under separate authority for a second eligible release and a specific Staging Service Package fixture, record the initial price, description, and cover fingerprint; a named operator changes price/description, uploads a different approved cover, Saves, and confirms the audit entry; check Landing at the stable review URL; dispatch the subsequent release with fresh `jeius` approval of its exact artifact; reopen in a clean browser and confirm the same record, price, description, cover, and URL with no re-entry; confirm Development and V1 Production received neither edit. Clean up only explicitly identified test content under approval.
- AC7 recovery: rehearse on isolated restored copies before handoff and after the test Save (demonstrate last-coherent-stack recovery before writes; after writes, freeze, preserve latest DB/media, compare with the handoff snapshot, roll back compatible code without restoring old content, and prove the latest price and cover survive). Reconcile every subsequent edit and verify one active writer before changing writers; if compatibility or ownership is uncertain, remain paused and escalate. Never reset a working Staging catalog.
- Walkthrough and checkpoint: both themes and narrow layouts, including booking confirmation, disabled recovery, and login (manual visual walk; confirmation needs an approved test booking under separate authority); first visits and older origins for direct denials; when a media class is legitimately absent from the catalog, record manual rendered-origin evidence instead of treating absence as proof. Record actual command statuses, counts, discrepancies, fingerprints, rollback result, and restricted evidence locations; a failed scenario blocks client access and acceptance.
