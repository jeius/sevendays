# Sevendays non-production migration: move Development and establish V1 Staging

## Problem Statement

The owner needs to show the studio an up-to-date, booking-free V1 while continuing to experiment with the booking-enabled edition. The studio wants to prepare its real Service Packages, prices and photographs during review and keep that work at launch. A demo that can be reset is not a safe place to do that.

Today the booking-enabled site, historically called Teaser, runs in the owner's personal Cloudflare account alongside unrelated projects. The private V1 deployment already has a separate Cloudflare account, database and media bucket intended for handover. Simply renaming Teaser would leave the projects mixed together. Moving the client's only copy back into the owner's account would put completed migration work at risk.

The immediate reason to change course was [#411](https://github.com/jeius/sevendays/issues/411). The Service Package cover implementation shipped with conversion off. The isolated Workers Free test passed its functional checks but missed the CPU requirement, even with conversion off. That prompted a hosting decision, not a request for a different image pipeline.

## Solution

Use one new, owner-managed Cloudflare account for two independent deployments on one Workers Paid subscription. Keep the existing dedicated account for **V1 Production**. The owner can develop on one site and send the client a stable link to the other without exposing unfinished booking features or risking the client's edits.

| Environment | Who uses it | What happens to edits |
| --- | --- | --- |
| **Development** (formerly Teaser) | The owner tests the booking-enabled edition and future changes. | Uses the existing Teaser Supabase database and a verified copy of its media. Changes do not flow into V1. |
| **V1 Staging** | Authorized studio staff prepare launch content and review approved booking-free releases. | After cutover, this is the only place to edit pre-launch V1 content. Edits survive deployments and are preserved for handover. |
| **V1 Production** | The existing dedicated deployment is reserved for the client's launch. | Preserve its existing database and media. Hold deployments. A later, separately approved handover brings over the accepted release and content. |

For example, if staff change a package price and replace its cover in V1 Staging, the client sees both changes at the same review link after the next approved release. Neither change appears in Development or V1 Production. At handover, the approved price and photograph travel together. Staff do not re-enter them.

Until the new environment passes verification, keep its review link closed to the client. If any account, content or media check fails, stop the affected cutover, preserve both copies and identify the last verified place to resume editing. Never substitute empty demo data or silently point an application at another environment.

## User Stories

1. As the owner, I want a dedicated Sevendays account, so that project access and usage stay separate from my unrelated Cloudflare projects.
2. As the owner, I want Development and V1 Staging on one Workers Paid subscription, so that I can fund both without paying for the client's production plan before handover.
3. As a developer, I want the existing Teaser catalog and media available in Development, so that I can continue testing without rebuilding the catalog.
4. As a developer, I want to test booking changes in Development, so that unfinished work never appears in the client's V1 review.
5. As a developer, I want my local instance and each deployed environment clearly identifiable, so that I can tell which site produced an error.
6. As the owner, I want a successful main release to update only Development, so that ordinary development cannot change a client review in progress.
7. As a release operator, I want to publish only an approved, verified V1 build to Staging, so that the client reviews the edition they will receive.
8. As a client reviewer, I want one stable, access-controlled link, so that I can return to the latest approved V1 without asking for a new URL.
9. As a client reviewer, I want the booking-free experience on both navigation and direct visits, so that I can assess the actual V1 release.
10. As a staff member, I want to start with the studio's approved catalog, settings and photographs, so that I do not repeat work already completed in V1.
11. As a staff member, I want to know where to make real edits, so that my work is not stranded in an old copy.
12. As a staff member, I want to save a Service Package price, description and cover and see them on the review site, so that I can verify what customers will see.
13. As a staff member, I want Gallery photographs and homepage selections to survive a release, so that a visual change does not undo my preparation.
14. As a staff member, I want my Staging sign-in to grant only my assigned access there, so that I cannot accidentally edit another site.
15. As the client, I want pre-launch photographs and drafts protected from unintended public access, so that review does not amount to publication.
16. As the client, I want my approved edits carried forward at handover, so that I do not have to upload photographs or enter prices twice.
17. As the owner, I want existing V1 Production deployments held, so that a staging update cannot publish an unapproved release.
18. As a release operator, I want the target account and resources checked before any write, so that an incorrect credential or binding stops a deployment.
19. As a release operator, I want a dry run that distinguishes matching, missing and conflicting records and objects, so that I know what would change before authorizing a copy.
20. As a release operator, I want a failed transfer to resume without duplicating or overwriting content, so that recovery does not make the original problem worse.
21. As the owner, I want a recoverable backup and a rehearsed rollback, so that a failed cutover cannot erase the only good copy.
22. As a staff member, I want changes made after cutover protected during rollback, so that a deployment failure does not cost me a day's work.
23. As a maintainer, I want the release record to identify the tested edition and its destination, so that I can reproduce what the client approved.
24. As the owner, I want the next step on #411 recorded when migration succeeds, so that the team resumes the pending activation decision rather than rebuilding the feature or waiting for handover.

## Implementation Decisions

### Accounts, resources and access

- The owner creates the Cloudflare account using the exact name in [#445](https://github.com/jeius/sevendays/issues/445) (the words **Sevendays** and **Non-Production** separated by a spaced em dash), selects Workers Paid and activates R2. These are prerequisites, not actions implied by approval of this specification. Do not upgrade the personal account, enroll the client in billing or assume a new Supabase project has been provisioned.
- Deploy a separate Landing, Admin and API Worker for each non-production environment. Use the `sevendays-dev-` and `sevendays-v1-staging-` prefixes with the roles `landing`, `admin` and `api`. Use the buckets `sevendays-dev-media` and `sevendays-v1-staging-media`. Keep the dedicated production resource names unchanged.
- Use **Development**, **V1 Staging** and **V1 Production** in active deployment controls, documentation and monitoring. Preserve historical references to Teaser. Distinguish deployed Development from the existing local development mode; a resource name must not select local security defaults.
- Each frontend calls only its own API. Each API uses only its assigned database, media bucket and public media origin. Separate sign-in configuration, sessions, secrets, upload permissions, trusted origins, caches and telemetry. Preserve the existing browser-to-owning-app API boundary and direct uploads to the intended R2 bucket.
- Restrict Staging to authorized reviewers and staff before sharing it. Protect preview media as well as pages; a publicly readable alternate media URL defeats a private review link. Keep normal staff permissions in force. Test and preview activity must not deliver real customer messages or pollute production analytics.
- Supply credentials outside version control through a protected local handoff or secret store. Use an expiring token restricted to the new account for provisioning, separate bucket-scoped runtime credentials and narrower ongoing deployment access. No Global API Key, credentials in chat, copied production sessions or secrets in logs. Revoke temporary access after verification. The new account's token does not grant access to source media, Supabase or repository deployment settings.

### Release routing and authority

- Preserve the two editions and ADR-0015 pick, skip and split discipline. Development follows checked releases from `main`. V1 Staging receives only approved booking-free `v1` releases that pass the edition locks and export audit. A Development release is never a V1 approval. Record the exact release reviewed by the client.
- The existing V1 push target is the dedicated account. **Before any V1 push**, obtain the required owner permission, prove that automatic Production deployment is disabled and verify the replacement destination. A missing or ambiguous destination must stop the release, never fall back to Production. Apply the same targeting rule to scheduled checks and manual reruns.
- Respect the [#407 owner hold](https://github.com/jeius/sevendays/issues/407#issuecomment-8086260410) and the deployment work reserved for [#192](https://github.com/jeius/sevendays/issues/192). Obtain an explicit exception before changing reserved deployment controls or resuming restricted V1 picks. Do not use this issue as permission to access, change or deploy Production.
- Record the revised environment topology and pre-launch content ownership in an ADR and update the release, recovery and handover guidance. Preserve ADR-0019's separation of media ownership and ADR-0032's deferred production database decision. The client still inherits dedicated accounts; the prior assumption that no final release or content transfer would be needed no longer holds.

### Cutover and recovery

- Establish the current writer, approved source, target and rollback point separately for each move. Inventory database records, media references and stored objects. Take encrypted backups, verify checksums and prove restoration in isolation before any destructive or irreversible action. Obtain separate approval for source access, data movement, write freezes and deployment changes.
- **Development:** retain the Teaser Supabase project exclusively for Development. Copy its media into the new bucket with references intact. Reconcile changes under a bounded editing pause. Never let old and new installations write to the same database while targeting different media buckets. Verify the new site before retiring the old writer. Keep legacy resources available for recovery; deletion requires separate approval.
- **V1 Staging:** provision an independent Supabase project and bucket. Start from a separately authorized V1 export of approved studio content and referenced media, not a clone of Development. Preserve relationships, ordering, current covers, Gallery selections and applicable image metadata. Exclude production credentials, sessions, audit history and private submissions from the content transfer. Provision authorized staff separately.
- Dry-run each transfer first. Match records and media by identity and verify content, not just object counts. Reuse verified identical items, copy missing ones, and stop on conflicts, unknown writes or unresolved references. Do not overwrite conflicting bytes, silently drop rows or bulk-delete unmatched objects. Reconcile any source changes since the initial snapshot before opening Staging.
- **One place to edit:** pausing deployments does not stop staff writes. Before handing out the Staging link, confirm the old V1 editing path is quiescent under a separately approved arrangement, reconcile the final changes and tell staff which site to use. If this cannot be confirmed, keep Staging closed for real edits. After acceptance, V1 Staging is the sole pre-launch content source. Do not reset it on deployment, refresh it from Production over newer edits or synchronize both ways.
- Before the first new edit, rollback may return to the last verified source once its data and media agree. After new edits, pause writes, preserve the latest state and reconcile those edits before changing writers. Prefer rolling back a compatible release without rolling back content. If safe recovery is uncertain, keep writes paused and escalate to the owner.
- At a **later, separately authorized handover**, confirm the client's billing and hosting decision, freeze editing, verify backups, transfer the approved release and reconciled content with its media, and validate the dedicated deployment before transferring editing authority. Keep Staging recoverable until acceptance. This future transfer is not a prerequisite for resuming #411.

## Testing Decisions

- **Primary evidence: the existing deployed browser smoke and edition checks.** Test what a visitor, reviewer and staff member can observe through the real Landing and Admin sites. Use the established Playwright smoke checks and V1 export audit. Confirm that Development offers booking, V1 Staging neither displays nor serves booking, unauthenticated visitors cannot bypass review access, and staff can sign in only with the intended permissions.
- **One controlled editing walkthrough:** before client authoring begins, use authorized test content to change a Service Package, upload a cover and check the result on the matching Landing site. Verify that a subsequent approved deployment preserves the changes, the other environment is unchanged, and a foreign session or upload cannot cross environments. Check media delivery, upload origins and audit outcomes. Remove only the identified test content before acceptance. Never reset a working Staging catalog.
- **Deployment safety:** exercise the existing release checks with correct, missing and deliberately mismatched targets in a safe rehearsal. Prove that the wrong account, a failed build, an unapproved V1 release and a Production fallback all result in no deployment. Verify the intended release identity, skipped destinations and unchanged Production deployment through authorized records. No Production write is a test prerequisite.
- **Content integrity and recovery:** reuse the V1 migration's backup, isolated restore, dry-run, copy and reconciliation checks where a browser cannot establish completeness. Cover empty destinations, identical retries, a conflicting object, a missing photograph, an interrupted copy, late edits and rollback after an edit. Verify record relationships, object checksums, media headers and rendered URLs. Record discrepancies, including unexpected extras, without exposing customer data.
- Keep normal repository checks independent of hosted credentials and live resources. Under ADR-0022, report deployed browser results separately from local checks. Retain a redacted record of release identities, destinations, before-and-after counts, verification results, recovery evidence and owner acceptance. No new component test harness is needed.
- **Migration succeeds** when the owner accepts both verified non-production environments, release routing cannot deploy to Production automatically, Development uses its intended database and copied media, V1 Staging preserves the approved content across releases, the single-writer handoff is confirmed, and recovery has been demonstrated with no unexplained data changes. An account, a green build or a successful deploy alone is insufficient. Record acceptance and return to #411 at that point.

## Out of Scope

- Purchasing plans on the owner's or client's behalf, transferring account control, production DNS, production deployment, final content promotion or completing #192.
- Moving unrelated personal projects, deleting legacy resources, changing the production database provider or introducing continuous database or media replication.
- Commissioning V2, adding booking to V1, building a shared image-processing service or redesigning the package Save operation.
- Changing the #411 CPU criterion, running its activation matrix, enabling conversion, backfilling images or closing #411 as part of this migration.

## Further Notes

**Next after successful migration: resume [#411: Derive Renditions at commit for Service Package cover Images](https://github.com/jeius/sevendays/issues/411) at activation, not implementation. Do not wait for client handover.**

- [PR #433](https://github.com/jeius/sevendays/pull/433) delivered synchronous WebP cover Renditions. Both editions received the implementation and the required schema. The [reopening note](https://github.com/jeius/sevendays/issues/411#issuecomment-7989463533) leaves activation owner-held. Keep conversion off by default throughout this move.
- The isolated Workers Free run passed the functional expectations for six controls, twelve enabled Saves and one forced fallback. All 19 Save requests exceeded the 10 ms API CPU gate (50–1,186 ms). Separate diagnostic evidence showed six Saves without image changes at 33–83 ms, median 53 ms. Three upload-payload assertions were inconclusive outside that cohort. These are disposable-environment measurements, not production history or a Paid performance guarantee.
- **First action back on #411:** resolve the [existing Free-tier ruling](https://github.com/jeius/sevendays/issues/411#issuecomment-7984515878) with the owner. Paid validation requires an explicit ADR-0031 and activation-plan amendment defining the tier, CPU limit and evidence requirements before testing. A Paid subscription alone does not change the gate.
- With separate authorization, repeat the complete matrix on an isolated disposable deployment under the agreed terms, with dedicated data and storage, synthetic staff and approved fixtures. Neither Development's reused database nor real V1 Staging content is a test fixture. Preserve six conversion-off controls, six typical and six near-limit enabled Saves, one forced fallback and at least 60 seconds between Saves. Verify complete sets, Original retention on failure, deletion only after commit on success, exact writes, CPU telemetry and absence of cancellations or resource-limit errors. Obtain owner visual and staff-latency acceptance, then a separate activation decision for each intended environment.
