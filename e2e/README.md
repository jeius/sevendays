# e2e, the browser-test foundation (ADR-0022, M6 #189)

Standalone `@playwright/test`, chromium-only, walking **deployed** environments, never local dev servers, never part of `pnpm check` (the root package is not a pnpm workspace member, so turbo's `test` task cannot see `test:e2e`; the PR gate stays `pnpm check` + `pnpm build`, browserless).

## Running

```bash
pnpm exec playwright install chromium   # once per machine (~150 MB)
E2E_ENVIRONMENT=development \
E2E_BASE_URL=https://sevendays-dev-landing.<subdomain>.workers.dev \
E2E_API_URL=https://sevendays-dev-api.<subdomain>.workers.dev \
E2E_ADMIN_URL=https://sevendays-dev-admin.<subdomain>.workers.dev \
E2E_ACCESS_CLIENT_ID=<development service token id> \
E2E_ACCESS_CLIENT_SECRET=<development service token secret> \
E2E_SMOKE_STAFF_EMAIL=<development smoke staff email> \
E2E_SMOKE_STAFF_PASSWORD=<development smoke staff password> \
pnpm test:e2e
```

`E2E_BASE_URL` has no default on purpose: the config fails fast with a curated message when it is unset or is not an explicit HTTPS origin, a smoke run against the wrong target is worse than no run. `E2E_ENVIRONMENT` is exactly `development` or `v1-staging`; the three URLs must be explicit HTTPS origins matching that environment's Worker hostnames on one shared `workers.dev` subdomain, and the workflow validates them against the pinned inventory before running. Each environment uses its own Access service token and its own smoke staff credentials, supplied from its GitHub environment (`.github/workflows/e2e.yml`). The authenticated leg wants `E2E_SMOKE_STAFF_EMAIL` + `E2E_SMOKE_STAFF_PASSWORD`; a missing value fails that leg with the curated posture, never a silent skip.

Access service-token headers are attached only to requests whose origin exactly matches one of the three allowed HTTPS origins; third-party requests and R2 PUTs receive none. API request helpers pass `maxRedirects: 0` and the visual API fetch uses `redirect: 'manual'` whenever Access headers are attached, so an allowed-host redirect is returned without following and a foreign redirect target never receives the token. Browser context routing does not intercept browser-followed redirects (Playwright does not invoke route handlers for redirected requests), so a cross-origin redirect from an allowed host can still carry headers attached to the original request; use only hosts that do not redirect to foreign origins. A credential-free browser context remains available via `createCredentialFreeContext` in `e2e/smoke/access.ts` for denial checks. Protected runs disable Playwright traces, screenshots and video, and the workflow uploads only the sanitized `playwright-report/status.json` pass/fail report, never raw failure artifacts. The smoke's booking route assertion is split by edition (`/book` wizard on Development, 404 and no booking controls on V1 Staging), and booking-specific visual baselines remain Development-only until explicitly re-enabled for V1 Staging.

## Private-environment scenarios (opt-in, spec-only)

`e2e/smoke/private-environments.spec.ts` never runs by default: without `E2E_PRIVATE_SCENARIOS=1` every scenario in it is explicitly skipped, and a skip is never a pass. It has no Production or default target. Run it only as an explicit per-environment invocation naming that file alone (never bare `pnpm test:e2e`, and never combined with the `production.spec.ts` sign-in leg in a private-only run):

```bash
E2E_PRIVATE_SCENARIOS=1 \
E2E_ENVIRONMENT=<development|v1-staging> \
E2E_BASE_URL=<approved-landing-origin> \
E2E_API_URL=<approved-api-origin> \
E2E_ADMIN_URL=<approved-admin-origin> \
E2E_INVENTORY_JSON='<pinned-inventory-json>' \
E2E_ACCESS_CLIENT_ID='<smoke-access-id>' \
E2E_ACCESS_CLIENT_SECRET='<smoke-access-secret>' \
E2E_REVIEWER_ACCESS_CLIENT_ID='<reviewer-access-id>' \
E2E_REVIEWER_ACCESS_CLIENT_SECRET='<reviewer-access-secret>' \
E2E_SMOKE_STAFF_SESSION_COOKIE='<staff-session-cookie-value>' \
E2E_SMOKE_OWNER_SESSION_COOKIE='<owner-session-cookie-value>' \
E2E_PRIVATE_DENY_URLS_JSON='[{"kind":"preview-alias","url":"<https-url>"},{"kind":"old-media","url":"<https-url>"}]' \
pnpm test:e2e e2e/smoke/private-environments.spec.ts
```

Placeholders only in docs. Supply every value from the approved, independently checked inventory and secret store for that one environment. Never put real URLs, tokens, cookies, passwords, or inventory JSON into docs, CLI arguments recorded in reports, logs, traces, screenshots, or committed files. Run separately for each approved environment; never use Production credentials or sessions. Traces, screenshots, and video stay disabled and only the sanitized status report is kept (see above).

Required inputs (preflight fails closed unless every one is present):

- `E2E_BASE_URL`, `E2E_API_URL`, `E2E_ADMIN_URL`: explicit exact HTTPS origins matching the pinned inventory for the selected environment (correct Worker hostnames on one shared `workers.dev` subdomain).
- `E2E_INVENTORY_JSON`: the full pinned non-secret inventory, including the Sentry extension (`sentryDsn`, `sentryOrg`, `sentryProject`, `sentryProjectId`). It is a protected value: never echo or commit it. The expected Sentry origin/project/key are derived from the inventory, so a candidate-supplied DSN is never trusted on its own.
- `E2E_ACCESS_CLIENT_ID` / `E2E_ACCESS_CLIENT_SECRET`: the smoke machine Access token, scoped to the exact approved origins only.
- `E2E_REVIEWER_ACCESS_CLIENT_ID` / `E2E_REVIEWER_ACCESS_CLIENT_SECRET`: a separate Landing-only reviewer machine token with a distinct client ID. Reviewer is never staff.
- `E2E_SMOKE_STAFF_SESSION_COOKIE` / `E2E_SMOKE_OWNER_SESSION_COOKIE`: the value only (no cookie name/prefix, whitespace, or semicolon) of an already-approved, operator-provisioned ephemeral session for this environment (ordinary staff, and distinct owner/admin). The spec injects each host-only for the exact Admin origin and never sends it to Landing or API. Provision each session fresh under its own separate grant and keep it younger than the configured Better Auth `updateAge` threshold (`60 * 60 * 24` seconds in `apps/admin/src/lib/auth.ts`; leave that threshold as configured) for the entire walk. The tests perform no explicit session creation or revocation, but a stale session read may refresh server session rows, so zero writes are not claimed; stop and reprovision if a session is stale or uncertain. The operator revokes or expires both after the run under its own grant. Separate approvals cover provisioning and revoking these sessions.
- `E2E_PRIVATE_DENY_URLS_JSON`: a JSON array with at least one `preview-alias` and one `old-media` entry; HTTPS only, no credentials/query/fragment, never an approved origin, and never eligible for Access headers.

Not read by the private spec: staff email/password (only the existing `production.spec.ts` sign-in leg reads those, in its own invocation) and owner email/password (no longer required). Automated smoke performs no explicit test writes (GET reads, page loads, same-origin Admin reads, read-only UI opening): no sign-in POST, password-reset request, presign/PUT, content Save, booking POST, or explicit session creation/revocation. A stale supplied session may still refresh server rows (see the session inputs above), so this is not a zero-possible-writes claim. Side-effect-prone checks are explicit manual operator scenarios at the bottom of the spec; the acceptance checklist is in `docs/non-production-runbook.md` (Task 7 section).

Behavior and limits:

- Denials: absent credentials must not read pages, static content, private API responses, images, preview aliases, or old media origins, and no application body may sit behind an Access redirect. An app JSON 401/403 is not an Access denial. Untrusted or foreign redirects are rejected without forwarding secrets, and redirect following is disabled whenever Access headers are attached. Precondition: approved hosts must not redirect to foreign origins, because browser-followed redirects bypass Playwright route handling.
- Origin isolation: Access headers and session cookies go only to their exact approved origins. A foreign session must not authorize reads (automated forged/foreign-session checks only; a real cross-environment session proof is manual). Foreign-upload-handle attachment/publication testing is manual under an approved test record; automated smoke performs no upload or attach.
- Sentry: only the pinned session-envelope transport is allowed (single `session` item, zero errors, pinned environment, full release SHA, from the inventory DSN/project/key). Error events, wrong project/key/environment/release, extra items, and any PostHog traffic fail. Real per-environment project/event correlation is manual evidence.
- Admin cache: automated smoke fails only explicit shared-cache directives and shared `cf-cache-status` hits. When unproven responses are nonzero, the spec attaches a sanitized `admin-cache-unproven` Playwright test annotation (label and count only; no headers/URLs/tokens), but the status-only reporter omits annotations, so a missing annotation in `status.json` proves nothing. Unproven responses do not fail the test: a green smoke can hide missing headers and is not acceptance. The operator must capture read-only deployed header/`cf-cache-status` evidence (see the runbook Task 7 checklist).
- The scheduled `e2e.yml` workflow supplies only the base smoke contract above; it does not set the private opt-in or the reviewer, session-cookie, or deny-set inputs. A private run is always an explicit operator invocation for one approved environment, never the bare default run, and never joins `pnpm check`. So far only static/syntax checks have run; no deployed private run is claimed.

## Taxonomy

- `smoke/`, the private-environment smoke (#190, spec #182 § The verify gate): presence/status-level assertions over the deployed stack: api health, the landing home, the CMS-fed /about surface, a live media asset URL'd from the gallery payload, the booking route assertion split by edition (Development wizard, V1 Staging 404 with no booking controls, never submitting), the admin sign-in page, and a real `smoke-staff` sign-in reaching the Analytics Dashboard. #189's one-probe foundation spec was this suite's doorway and is superseded.
- `visual/`, the redesign visual suite (#225, ADR-0022's flagship consumer): the 8 redesigned public surfaces × light + dark as 16 committed `expect.toHaveScreenshot` baselines, see the Visual regression section below.

## Visual regression (ADR-0022, #225)

`e2e/visual/redesign.spec.ts` seats the ADR-0022 flagship consumer: the 8 redesigned public surfaces (`/`, `/packages`, `/packages/<slug>`, `/services`, `/branches`, `/about`, `/share-your-story`, the global not-found) × light + dark = **16 committed baselines** in `e2e/visual/redesign.spec.ts-snapshots/`.

Mechanics that keep the baselines honest:

- **Both themes, pinned before load**, an init script seeds next-themes' default `theme` localStorage key (`light` | `dark`); the class-strategy provider (packages/ui seam, `attribute="class"`, `enableSystem` false) applies the class pre-paint. No toggle clicks, no system fallback.
- **The detail slug is never hardcoded**, the run derives `/packages/<slug>` from the LIVE `/api/v1/service-packages` payload, so the visual run wants all three explicit HTTPS `E2E_*` targets and `E2E_ENVIRONMENT` set (the smoke contract, including exact-host Access service-token headers when configured). An empty catalog is a red run with a named message, never a skip.
- **Data-present sentinels (#259)**, the images gate is vacuous on a page whose data never arrived (no images to wait for), so between the images gate and the decode gate each surface asserts its data-bearing DOM from a per-surface map in the spec: the featured strip + mosaic figures on home, the detail-linked plates (`a[href^='/packages/']`) on the packages index, the book CTA + the "What's included" h2 on the package detail, the service rows (`a[href^='/book?service=']`), the branch cards (`a[href^='/book?branch=']`), the portfolio grid + tab row + kind-words quotes (`figure blockquote`) on about, the form fields (`#story-quote` / `#story-person`) on share-your-story, and the ruled h1 + `header` chrome on the not-found. A missing seam fails the run loudly with the surface, the seam, and a page-state dump (title, readyState, scrollHeight, complete/total image counts, the body innerText head), never a skip, never a retry (the beforeAll empty-catalog law's sibling: under `--update-snapshots` a silently-written empty baseline is a false green forever). The dump identifies the render path on the next occurrence, ruled empty-state copy vs the "Something went wrong." error boundary vs a partial HTML stream vs the Cloudflare throttle page, which the `error code: 1102` body marker attributes to worker resource limits, not a data race (#255's incident).
- **Motion is deterministic**, the config's `expect.toHaveScreenshot` block (`animations: 'disabled'`, `caret: 'hide'`, `maxDiffPixelRatio: 0.01`) freezes CSS motion only; the services marquee's JS transform loop is NOT CSS-freezable, so the home capture masks the marquee's STATIC outer section (`[data-strip='services']`, its bbox is layout-stable, so the mask covers the marquee area wherever the JS track sits inside it; masking the moving track itself would move the mask box per capture, the #225 home-dark flake). Every capture follows the **tall-viewport law (#255)** ordering: goto with `waitUntil: 'load'` (networkidle can hang on beacon-heavy pages) → lazy images forced eager (below-fold `loading="lazy"` images start loading regardless of viewport, BEFORE the page height is measured) → the images gate (`document.images` all `complete && naturalWidth > 0`, 30s, the image-led sections collapse while images are unresolved, so page height itself swings without it) → the data-present sentinels (#259, each surface's data-bearing DOM asserted in-page per the bullet above; a data-less page has no images to wait for, so the images gate is vacuous without them) → the decode gate (`img.decode()` on every image, `complete` proves the bytes arrived, not that Chromium rasterized the frame; #241's about-light flake captured blank-but-complete photos) → the home-only preparations (hold the hero reel deterministically: with one Pause control, click Pause and confirm `Resume studio reel` is visible, select `Show studio frame 1`, wait for the hero `img` to load and decode, assert the whitespace-stripped counter starts `01/`, then blur and park the mouse at `(0,0)` so the active element is body; a static reel has no playback controls and its one lead image already passed the gates; the hero (`section[data-hero]`) `82vh` min-height is the one other viewport-height consumer besides the root app shell, so it is pinned inline to its computed original-viewport min-height with no fixed height or overflow, keeping real content growth visible to the guard) → **resize the viewport to the measured page height** (width unchanged; measured after the images gate because unresolved images swing it) → the post-resize assertion (the re-measured scroll height must not exceed the viewport, viewport-height-dependent content fails loudly with a curated message rather than capturing; the root app shell's `min-h-screen` and the home hero's pinned `82vh` min-height are the only viewport-height consumers, the hero's recomputed min-height must equal the pinned value, so the shell stretch is a no-op at content height) → the reveal-complete wait (`[data-reveal]:not([data-shown])` reaches zero, the shared `Reveal` wrapper's inert hooks, fired by intersection now that everything is in-viewport; `animations: 'disabled'` fast-forwards any transition still running at capture) → a ≥1s settle (the worst-case reveal tail ≈ 270ms column delay + 700ms transition) → the capture. At page height the capture is an in-viewport raster, the beyond-viewport fullPage path that intermittently dropped mid-page bands (#255's Class A flake: blank plate rows, blank portfolio tiles, page height reserved) is gone by construction, and the old scroll walk retired with it (everything intersects at page height; eager-forcing starts the loads the walk used to trigger).

```bash
E2E_ENVIRONMENT=development E2E_BASE_URL=<development-landing> E2E_API_URL=<development-api> E2E_ADMIN_URL=<development-admin> pnpm test:e2e -- e2e/visual            # compare
E2E_ENVIRONMENT=development E2E_BASE_URL=<development-landing> E2E_API_URL=<development-api> E2E_ADMIN_URL=<development-admin> pnpm test:e2e -- --update-snapshots e2e/visual   # re-baseline on INTENT, then eyeball every PNG
```

The booking-specific visual baselines stay Development-only (`test.skip` for V1 Staging) until they are explicitly re-enabled after the edition-specific sentinels are accepted. Baselines are **advisory on the nightly**, CMS content edits surface as drift in the nightly log; re-baselining (`--update-snapshots`) is the owner's deliberate act, always followed by an eyeball pass over every PNG before committing (a masked-wrong or empty-content baseline is a false green forever). Chromium-only forever; no per-engine baselines; never PR-gating.

## Rulings that bind every suite here

- **Chromium-only** at landing; firefox/webkit are a later addition for smoke breadth only, never for visual baselines (per-engine snapshot matrices are the noise to avoid).
- **Never PR-gating**, CI is nightly + `workflow_dispatch` (`.github/workflows/e2e.yml`, cached browsers); local runs are the primary loop; commit-green and smoke-green stay separate verdicts.
- **Main-only, never picked to v1**, the CDP-harness class (`scripts/seed-v1/paths.txt`).
- **Read-only plus at most the sign-in act** (#190's posture), the deployed environments hold the studio's real data. Private automated smoke performs no explicit test writes or session creation/revocation, but stale supplied sessions can refresh server rows; keep sessions fresh below the configured Better Auth `updateAge` threshold for the whole walk (see Private-environment scenarios).
