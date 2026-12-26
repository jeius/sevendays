# ADR-0032: v1 database hosting: PlanetScale Postgres is the preferred target; the client direction is recorded at handover

**Status:** Accepted (interim owner note; owner update 2026-12-23; owner-confirmation correction 2026-12-26)
**Date:** 2026-12-23
**Classification:** Main-only owner note; never pick into the booking-free `v1` artifact.

## Context

Owner update, 2026-12-23: **PlanetScale Postgres is the preferred v1 database target for now.** This supersedes the same-day tentative fresh-Supabase-Free choice as the chosen direction; the earlier expectation it replaced is removed as too expensive: a $5–$15/month database beats it. This is a planned target, not a deployed state: nothing here claims PlanetScale is live, and no live verification, provisioning, copying, migration, or billing is authorized by this note. Historic facts stand as source, not target: per the owner, the current setup is still a shared database with the teaser and separate R2 storage on separate Cloudflare accounts, and [docs/progress.md](../progress.md) item 1 (#192) records an already prepared Supabase project and copied media for the dedicated accounts. Verify account isolation, connections, contents, and R2 keys before any reuse or copy; assume no project is truly empty; keep the teaser safe; the scope of data to carry and the sync policy remain unresolved. That current/shared shape sits against [ADR-0019](0019-r2-media-topology.md) decision 5 ("one bucket, one DB, both editions"); this note flags that assumption and does not rewrite ADR-0019's accepted history. The goal is inexpensive, client-owned infrastructure, ideally in the client's Cloudflare account.

**Owner-confirmation correction, 2026-12-26:** the owner confirmed that v1 is now deployed on a separate Cloudflare Workers account, a separate R2 bucket, and a separate Supabase database from the teaser. The 2026-12-23 sentence above describing the then-current setup as still a shared database with the teaser is superseded as a statement of current state and is preserved only as historical record; PlanetScale remains a planned and unprovisioned future target, not deployed. This correction records the owner confirmation; it does not claim live verification of secret values.

## Decision

1. **Preferred target (now).** PlanetScale Postgres for v1, reached via Hyperdrive as the connector. PlanetScale is a distinct hosted/managed account and service, separate from Cloudflare; billing via Cloudflare is an option only if created through its integration. No purchase, provisioning, or migration is authorized here, and no irreversible action is taken.
2. **Pricing (verified 2026-12-23 on PlanetScale's official pages, both AWS Singapore `ap-southeast` and N. Virginia `us-east`).** PS-5 Postgres EBS lists at **$5 USD/month single-node** (no automatic failover) or **$15 USD/month three-node high availability** (automatic failover). These are cluster base prices (not limits and not all-in quotes), with the normal region, storage, and usage caveats; no region or tier is chosen here. Cloudflare Workers Paid adds its $5/month base on top (not bundled), so roughly **$10/month** (single-node) or **$20/month** (HA) before extras. Workers Free is also possible within its limits (Hyperdrive free quota 100k queries/day).
3. **At handover, before any purchase or migration.** Ask the client and record their direction on the actual plan, tier, region, cost, backups, and ownership/control first. Recheck current prices, availability, quotas, and traffic fit then; there is no guaranteed all-in cost, and external services are not assumed to move.
4. **D1 remains an alternative, not chosen.** It can be revisited with the client as the lower-cost Cloudflare-native option (SQLite semantics; requires a v1 port of the Postgres schema, transactional writes, auth, and migrations; D1 is also on Workers Free; the $5 is the Workers base, not a D1 fee).
5. **Responsibilities follow what is in use.** While Supabase remains in use, its invite/accept and Owner-ownership steps in M10 stay applicable unchanged. If PlanetScale is adopted, client ownership/control is settled and recorded at handover under Decision 3.

## Alternatives Considered

- **Fresh Supabase Free as the chosen target**: superseded by this update; its prepared project remains a source fact to verify (Context), not the planned target.
- **D1**: retained as a lower-cost alternative to revisit with the client; not chosen.
- **Decide the database at handover-day cutover**: rejected: the client's direction is asked for and recorded before any purchase or migration.

## Consequences

- Planned target ≠ current state: until a recorded client direction and a separately authorized migration to PlanetScale, v1's database remains whatever the verified source state is, and any separation from ADR-0019's shared-DB/shared-bucket expectation must be recorded when it actually happens, not backdated by this note. Owner-confirmation correction, 2026-12-26: that separation has now happened for current operations (v1 on its own Cloudflare Workers account, R2 bucket, and Supabase database, per owner confirmation, with no live verification of secret values claimed here), while PlanetScale remains a planned, unprovisioned future target, not deployed.
- PlanetScale means a second provider account/hosting reached via Hyperdrive; the Postgres path has lower migration impact than D1, not zero.
- **Future v2 gate (not commissioned).** v2 would use fixed hourly Slots with per-Branch capacity, one Slot per Appointment ([ADR-0005](0005-hourly-slot-grid-capacity.md); Booking Availability in [docs/plan.md](../plan.md)). D1 is not inherently a blocker, but it has no Postgres row locks or interactive transactions, and existing appointment intake does not enforce capacity yet. Before any D1 adoption for v2, first prove atomic capacity enforcement and multi-record integrity with an isolated race test (e.g. 100 requests for capacity 3, no overbooking), retries without duplicates, cancellation restoring capacity, failed saves leaving no partial data, and branches staying independent: the [conditional atomic updates](https://developers.cloudflare.com/d1/best-practices/query-d1/#conditional-atomic-updates) pattern. A common engine on both editions was discussed to avoid drift; it is not authorized here. Testing, data comparison, R2 verification, and rollback remain future safeguards, with no handover-day assumption.

## References (pricing verified 2026-12-23; recheck at handover)

- PlanetScale pricing, AWS Singapore (ap-southeast): <https://planetscale.com/pricing.md?region=ap-southeast>
- PlanetScale pricing, N. Virginia (us-east): <https://planetscale.com/pricing.md?region=us-east>
- PlanetScale for Cloudflare (Hyperdrive): <https://developers.cloudflare.com/hyperdrive/planetscale/>
- Cloudflare Hyperdrive pricing (free quota): <https://developers.cloudflare.com/hyperdrive/platform/pricing/>
- Cloudflare Workers pricing: <https://developers.cloudflare.com/workers/platform/pricing/>
- Cloudflare D1 pricing: <https://developers.cloudflare.com/d1/platform/pricing/>
