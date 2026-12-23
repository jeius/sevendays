# ADR-0031: Service Package cover renditions on Workers Free (#411 only)

**Status:** Accepted
**Date:** 2026-12-23

## Context

ADR-0030 Decision 2 assumed the account was on Workers Paid, with 1,000 subrequests per invocation underpinning a synchronous derivation step capped at about 20 photos per Save. On 2026-12-23 the owner confirmed the active API is on **Workers Free** and ruled the scoped correction for #411 only: [owner ruling](https://github.com/jeius/sevendays/issues/411#issuecomment-7984515878). [Cloudflare's current limits](https://developers.cloudflare.com/workers/platform/limits/#subrequests) put Free at 10 ms CPU per invocation, 50 general subrequests, and 1,000 internal-service subrequests. That ruling covers one Service Package cover Save; it does not establish a Gallery batch budget for #414 or confirm another account's tier. The owner's approval covers planning, not activation, and the working WebP settings below are not a #409 visual win.

## Decision

**For #411, supersede only the Workers Paid premise of ADR-0030 Decision 2: the active API is confirmed Workers Free, and conversion ships OFF.**

- One new Service Package cover per Save derives WebP synchronously at quality 80, widths 800 / 1600 / 2400 / 3200 px capped at source width and deduplicated. Publish the complete verified set or none; delete the new Original only after commit. A recoverable conversion failure keeps the Original and marks the Image underived; a platform termination cannot be caught. Readers and cleanup understand both generations (legacy Original and derived Renditions).
- `coverImageUrl` stays for old readers and the saved editor preview (the actual WebP up to 1600 px); landing and the full-screen viewer use all candidates. The admin table only gets an on-demand 400 px Thumbnail from the smallest WebP. UI execution used `prototype` + `ui-ux-pro-max` within the approved compositions.
- Activation is future, owner-authorized work (see Consequences); nothing in this decision enables conversion on a live deployment.

## Alternatives Considered

- **Keep planning on the Workers Paid premise**: rejected. The owner confirmed the active API is Workers Free, so the 1,000-subrequest Paid default and the derived ~20-photo cap do not apply; Free's relevant limits are 10 ms CPU, 50 general, and 1,000 internal-service subrequests.
- **Enable conversion without an isolated Free-tier deployment**: rejected. Local tests and mocks are not platform metering (ADR-0022); the Free-tier CPU and latency risk must be measured on a disposable deployment before activation.
- **Async/Queue derivation or an immediate Paid upgrade to sidestep the gate**: deferred, not decided. ADR-0030 already rejected a Queue in favour of synchronous derivation, and any tier change is a separate owner decision; neither is authorized here.

## Consequences

- **Activation gates remain owner-authorized future work.** Before conversion is enabled: an isolated Free-tier deployment (disposable Worker, database, bucket and staff session); 6 controls with conversion off, 12 enabled Saves (6 typical, 6 near-limit), and 1 forced conversion failure; measured API CPU ≤10 ms on every Save with correct results and no platform terminations; owner visual and latency acceptance (portrait, detailed landscape and small covers in card and full-screen views on desktop and phone); and a separate activation decision. Missing evidence or a failed control keeps conversion off; no automatic upgrade or silent move to asynchronous conversion. Disabling new derivation must never disable reading or cleaning up previously converted covers.
- **Scope limits.** This ADR does not establish the #414 Gallery batch budget, another account's tier, or any deployed performance or visual approval. Local evidence (unit/integration suites, the loopback probe) stays separate from deployed evidence per ADR-0022 and claims neither.
- **Related records.** ADR-0030 remains Accepted: only its Workers Paid premise is superseded for #411 (its status line now says so); its synchronous derivation policy, the historical #409 trial outcome, and the separate #414 assessment are preserved. The image-renditions spec's D3 and plan-confirmation note carry the same scoped annotation. #417 (AVIF), #418 (repair/backfill) and #414 (Gallery batches) are unaffected.

---

*Keep ADRs short: a page, not an essay. If a decision changes, don't edit this file in place; write a new ADR that supersedes it and update this one's Status line. The history of "we used to do X, then switched to Y because Z" is itself useful information.*
