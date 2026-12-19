# Landing Baseline Probe (#408) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking; tick a completed step as `- [✅]` (never plain `[x]`).

**Goal:** Record the "before" numbers for the Image Renditions epic (home-route LCP p75 for desktop and mobile from PostHog, hero image bytes at a 1440 px viewport at 1× and on a 390 px phone, entry JS and CSS bytes) on #408, linked from #407, with one reusable probe that the two later measurement points and the sibling tickets rerun.

**Architecture:** One owner-tooling script at the repo root, `scripts/probe-landing-payload.mjs`, in the existing `scripts/probe-*.mjs` class. Its `payload` subcommand drives a cold Chromium through Playwright against a deployed landing host and prints Markdown tables; its `posthog` subcommand runs one pinned HogQL query against the PostHog Query API with the owner's personal key read from the environment; its `self-test` subcommand pins the date, threshold, validation and redaction logic without network or credentials. It never joins `pnpm check` (ADR-0022), is main-only (`scripts/seed-v1/paths.txt:25`), touches no site code, and deploys nothing. The numbers live in one comment on #408 (canonical) plus a linking comment on #407; the protocol lives in this file, the script header, and the #408 comment.

**Tech Stack:** Node ≥ 24 as ESM `.mjs`; `@playwright/test` 1.63.0 with the installed Chromium 1243 (`~/.cache/ms-playwright`), no new dependency and no browser download; PostHog Query API (`HogQLQuery`, US region); `gh`; pnpm/Turborepo; Biome.

**Spec:** [`docs/specs/2026-12-19-image-renditions-spec.md`](../specs/2026-12-19-image-renditions-spec.md) § Testing Decisions (D14) and § Further Notes, "To confirm in plan: The three-point LCP measurement"; ticket [#408](https://github.com/jeius/sevendays/issues/408); epic [#407](https://github.com/jeius/sevendays/issues/407); point-2 and point-3 owner [#420](https://github.com/jeius/sevendays/issues/420). Governing ADRs: 0022 (deployed-only browser tooling), 0023 (PostHog reads are never browser-side), 0015 (v1 pick discipline), 0030.

## Global Constraints

- "Nothing on the site changes." No file under `apps/` or `packages/` is modified; the only code change is `scripts/probe-landing-payload.mjs`.
- "measured on a deployed environment separate from `pnpm check` (ADR-0022)": the probe is never added to `pnpm check`, `test:e2e`, or any `package.json` script; it is run with `node`, like the other probes.
- ADR-0022 classification: owner tooling, Chromium-only, main-only, never picked to `v1`.
- ADR-0023: PostHog is read with a personal key from a local Node process only, never from a browser page. The browser that `payload` launches runs without any `POSTHOG_*` variable.
- Never commit or publish secrets. `POSTHOG_PERSONAL_API_KEY` and `POSTHOG_PROJECT_ID` are both CI secrets (`.github/workflows/ci.yml:108-109`): they are read from the environment at run time and never appear in a file in the repo, a log, an issue comment, or a command-line argument. The agent never asks for their values in chat. Reports name a project only as "teaser" or "v1".
- The repo rejects U+2014 in tracked files (`scripts/em-dash-sweep.mjs:48`, run by `pnpm em-dash check` and by CI at `.github/workflows/ci.yml:48-52`). Nothing this plan writes, including the script's printed output, contains that character.
- No new dependency, no browser download, no lab LCP, no internal-traffic exclusion beyond the admin query, no edit to the spec or an ADR.
- Hosts (live, verified 2026-12-19). Headline: teaser `https://sevendays-landing.pahamajulius.workers.dev`. Secondary: v1 `https://sevendays-v1-landing.sevendays-studio.workers.dev` (verified live on 2026-12-19: its deploy printed this URL, `/` answers 200 and `/book` 404). The editions are separate PostHog projects (different `VITE_POSTHOG_KEY` per GitHub environment). `sevendays-v1-landing.pahamajulius.workers.dev` (the value at `.github/workflows/ci.yml:289`) is dead (404) and is never used.
- Non-goal: fixing `.github/workflows/ci.yml:289`. The #408 comment names it as a follow-up.
- Non-goal: ticking the epic's three success-criteria checkboxes; only #408's own task line is ticked.
- One window for every LCP row of a measurement: `NOW` is captured once and passed to every `posthog` run.
- No release, content change, or production action. Merging the PR lets CI deploy the teaser with identical site code; that deploy is CI's, not a step of this plan.

## Review Focus

1. Cross-origin hero bytes read as 0 (in-page resource timing is zeroed for `r2.dev` images without `Timing-Allow-Origin`): wire bytes come from Playwright's `request.sizes()`, frame bytes from an identity GET, and the numbers must match curl's within the tolerance Task 2 states (Task 2).
2. A "cold" load that is not cold: a new context per load, service workers blocked, an empty cache; two separate runs agree on every per-file byte count (Task 2).
3. The phone profile is not what was approved: Playwright's `iPhone 13` descriptor has a 390×664 viewport, so the viewport is overridden to 390×844 and each section header prints what the page really got (Task 2).
4. Reel frames undercounted: frames are keyed per id (the `<img>` node is replaced on every rotation) and their URLs mix `/gallery/` and `/home-reel/`; the count must equal the reel's own frame controls (Task 2).
5. Key or project ID leaks into output: every `posthog` output line is redacted, reports carry no project ID, and the leak check reads secrets without putting them in a command argument (Tasks 3 and 4).
6. Window drift or mixed windows across the two projects: `toDateTime(…, 'UTC')`, a required `--now`, one captured `NOW`, and widening applied to every project (Tasks 3 and 4).
7. Measuring a different deployment than the window describes, or a deploy slipping in during the measurement: every landing deploy step's completion time is listed before and after the probe, and any deploy between the window's end and the probe's completion stops the task for the owner (Task 4).
8. `pnpm check` truncates whatever database `TEST_DATABASE_URL` points at: the gate runs against the compose database only (Task 5).

## Three-Point Protocol (D14)

This plan takes point 1. Points 2 and 3 are verified by #420 under the same rules:

- Point 2 ("after the #192 flip") is taken once a whole window has passed after the flip deploys, by the session that lands #192 or, if none did, by #420 as early as it can (stating the delay), and always before any Renditions ticket deploys: work that is ready first waits, and an owner who merges the points records the deviation on #407. Point 3 ("after Renditions") is taken by #420 once the Renditions tickets are deployed and a whole window has passed. A window that straddles the deploy is not used.
- Every point uses this probe unchanged: the same two profiles, the same HogQL, the same window rule (7 complete UTC days, widened to 28 when a required row is below 100), and both editions, each with its own PostHog project. A change deployed on one edition is proven on that edition; the other edition's rows are recorded for comparison. Each point measures the host its edition's latest deploy printed and records it; a host that changed since the previous point is stated as a possible confounder.
- Each point posts a comment on the owning ticket (#420 for points 2 and 3) with the section structure of the baseline comment and links it on #407, stating LCP p75 per host and device against 2.5 s and against the previous point, and the first-painted hero bytes per profile against "about 250 KB at 1440 px at 1×, checked at 390 px".

---

## File Map

| Responsibility | Paths |
| --- | --- |
| Probe: payload tables, PostHog LCP mode, self-test, protocol header | `scripts/probe-landing-payload.mjs` (new) |
| Handoff | `docs/progress.md:5-16` (one bullet), this file |
| Evidence outside the repo | `/tmp/opencode/408/*`, comments on #408 and #407, the #407 body checkbox |
| Read-only references | `scripts/probe-home-reel.mjs:351-352` (hero locator, import pattern); `apps/admin/src/lib/metrics/posthog.ts:45-64,107-120,192-223` (HogQL helpers, request shape); `apps/landing/src/components/home-reel-playback.tsx:85,140,226-278` (clip wrapper, keyed `<img>`, frame controls, 5 s rotation); `apps/landing/src/lib/home-reel.ts:43-45` (rotation condition) |

All commands run from the task worktree root unless a step says "primary checkout root".

## Task 1: Put the branch and this plan in a worktree

**Files:** this file (moved, then committed on the branch). No other file.

**Interfaces:** none.

- [✅] **Verify the base and create the worktree (primary checkout root).**

  ```bash
  git fetch origin main
  [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] && git worktree add -b 408-landing-baseline .worktrees/408-landing-baseline HEAD && git check-ignore -v .worktrees/
  ```

  Expected: the worktree is created and `check-ignore` prints a matching rule, which only happens when `HEAD` equals `origin/main` (AGENTS.md pins `HEAD` as the base). If the chain stops at the comparison, nothing was created: stop and report instead of branching from something else.
- [✅] **Move this plan onto the branch and commit it.**

  ```bash
  mv docs/plans/2026-12-19-408-landing-baseline.md .worktrees/408-landing-baseline/docs/plans/
  cd .worktrees/408-landing-baseline
  git add docs/plans/2026-12-19-408-landing-baseline.md
  git commit -m "docs: add the #408 landing baseline plan"
  pnpm em-dash check
  ```

  Expected: one commit on `408-landing-baseline`; `git status --short` in the primary checkout shows no plan file; `em-dash check` exits 0 (the sweep reads tracked files, `scripts/em-dash-sweep.mjs:65-71`).
- [✅] **Install and build the prerequisites in the worktree:** `pnpm install --frozen-lockfile && pnpm build:packages && pnpm --filter @sevendays/api build`.

  Expected: exit 0 (a fresh checkout needs these before its first `pnpm check`).

## Task 2: Payload subcommand

**Files:** Create `scripts/probe-landing-payload.mjs`. Test: none in a test runner (owner tooling outside every test umbrella, ADR-0022); the pins are the command-level checks below.

**Interfaces:**
- Consumes: `chromium` and `devices` from `@playwright/test` (imported as in `scripts/probe-home-reel.mjs:27`); a deployed origin, read-only.
- Produces: `node scripts/probe-landing-payload.mjs payload --base <https-origin> [--now <ISO-8601 UTC>]` with the Markdown report on stdout; exit 0 on success, 1 on a measurement failure, 2 on a usage error. `--now` only stamps the report time.
- Hero locator, identical to `scripts/probe-home-reel.mjs:351-352`: the first match of `[data-home-composition="darkroom-atelier"] section img`. The slot is its nearest ancestor whose computed `overflow` is not `visible` (today the wrapper `absolute inset-0 overflow-hidden`, `home-reel-playback.tsx:228-232`; walking up keeps working if a `<picture>` element is ever inserted).
- Report, in this order. Each profile section starts with `Measured <UTC ISO time, or --now> · viewport <w>×<h> · DPR <d> · mobile <true|false> · UA <navigator.userAgent>`; the desktop section adds `Browser Accept-Encoding: <the header Chromium sent>`:
  - `## Desktop (1440×900, DPR 1)`, then `## Phone (390×844, DPR 3)`.
  - In both, `### Hero`: a line `Slot: <w>×<h> CSS px · image box: <w>×<h> CSS px · LCP element: <the first-painted hero frame | IMG <url> | non-image <tag>>`, a line `Reel mode: rotating (<N> frames)` or `Reel mode: static (1 frame)`, then a table with columns `frame | url | format (header) | format (bytes) | natural px | bytes | source | etag | last-modified`, one row per frame in order of first appearance with the first-painted frame first and marked `(first-painted)`; then `Total first-load image bytes: <n> bytes across <k> images`.
  - Desktop only: `### Entry JS` and `### Entry CSS`: tables with columns `url | content-encoding | wire bytes | decoded bytes`, sorted by wire bytes descending, each followed by `JS total: <wire> wire / <decoded> decoded bytes` (resp. `CSS total`).
  - In both: `### Server response time (context for #416)`: `TTFB median of 5 cold loads: <ms> ms (min <ms>, max <ms>)`.
  - Last line: `Real iOS Safari was not measured (Chromium emulation only).`

- [✅] **Run the red pin.** `node scripts/probe-landing-payload.mjs payload --base https://sevendays-landing.pahamajulius.workers.dev`

  Expected: `Cannot find module …/scripts/probe-landing-payload.mjs`, exit 1.
- [✅] **Implement `payload`.**
  - Header comment: the purpose (baseline for the Image Renditions epic, #408/#407), the three measurement points and the rule that later points rerun it unchanged, both profiles, "deployed-only owner tooling: never in `pnpm check`, main-only", and "the canonical record is the #408 comment".
  - Chromium is launched with an `env` that omits every `POSTHOG_*` variable (`LaunchOptions.env`, `playwright-core/types/types.d.ts:25414`).
  - Desktop context: `browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: 'block' })`. Phone context: `devices['iPhone 13']` with `defaultBrowserType` removed and `viewport` overridden to `{ width: 390, height: 844 }` (the descriptor's viewport is 390×664, its screen 390×844), plus `serviceWorkers: 'block'`. A new context per load; no throttling; the cache starts empty.
  - Instrumented load: before navigating, `page.addInitScript` registers a `largest-contentful-paint` PerformanceObserver (`buffered: true`) that keeps the latest entry's `url` and element tag name in `window.__probeLcp`; `page.on('response')` pushes one promise per response (url, `request().resourceType()`, status, the request's `accept-encoding` header, wire bytes = `(await request.sizes()).responseBodySize`, decoded bytes = the length of `response.body()` when available, and the `content-type`, `content-encoding`, `etag`, `last-modified` headers). Then `page.goto(base + '/', { waitUntil: 'domcontentloaded' })`, wait up to 15 s for the hero locator, and record its `currentSrc` as the first-painted frame once that image has loaded (`complete` with a natural width above 0; a failed load exits 1). Then `page.waitForLoadState('networkidle', { timeout: 60000 })` freezes the response list and closes the first-load window. If the hero's `currentSrc` changed before that point, exit 1 with `rotation before first network idle`: the sample is contaminated, and the executor may rerun up to three times, recording the retries. Every collected promise is then awaited; any rejection exits 1 naming the URL. Required measurements must exist or the run exits 1 with `missing required measurement`: the first-painted frame's browser response and, on desktop, at least one script and one stylesheet. The observer exists only to name the LCP element; its timing is never printed.
  - Guards after that load: `window.innerWidth`, `window.innerHeight`, `window.devicePixelRatio` must be 1440×900 at 1 (desktop) and 390×844 at 3 (phone), else exit 1 naming the values.
  - Slot: `clientWidth`×`clientHeight` of the clip ancestor (layout size, no transforms); image box: the hero `<img>`'s own `getBoundingClientRect()` (includes the reel's transform).
  - Frames: the expected count is the number of `button[aria-label^="Show studio frame"]` (rendered only when rotating with more than one frame, `home-reel-playback.tsx:85,263-273`). Zero means static: frames = the first-painted frame. Otherwise poll the hero locator's `currentSrc` every 250 ms, recording distinct URLs in order of first appearance, until the first URL returns (after at least two distinct URLs) or 90 s pass; exit 1 with `Reel frames observed (<n>) differ from the frame controls (<m>)` when the counts differ.
  - Each frame: `context.request.get(url, { headers: { 'accept-encoding': 'identity' } })`; status ≥ 400 exits 1 naming URL and status, except 429, which is retried once after 30 s. `bytes` is the body length; `source` is `identity GET`, except the first-painted frame, whose `bytes` is the browser-observed wire bytes with `source` = `browser load` (when the two differ, the row shows both as `<browser> / <identity GET>`). Decode dimensions inside a page of the same context (`page.evaluate` with `createImageBitmap` on the bytes passed as base64), never in Node. A frame response that carries a `content-encoding` header exits 1: the identity GET would not be the visitor's representation.
  - Format (bytes): magic-number sniff, JPEG `FF D8 FF`, PNG `89 50 4E 47`, WebP `RIFF…WEBP`, AVIF `…ftypavif`, GIF `47 49 46`; otherwise `unknown`.
  - Entry JS/CSS: from the desktop instrumented load, the responses inside the first-load window whose resource type is `script` or `stylesheet`.
  - TTFB: `performance.getEntriesByType('navigation')[0].responseStart` in ms to one decimal, over five cold loads per profile (the instrumented load is the first); median, min, max.
- [✅] **Run the green pin.** The same command as the red step.

  Expected: exit 0 and every section above; the headers read `viewport 1440×900 · DPR 1 · mobile false` and `viewport 390×844 · DPR 3 · mobile true`; the first hero row is marked `(first-painted)`; `Reel mode: rotating (N frames)` with N equal to the controls.
- [✅] **Cross-check bytes with curl** (validation owner: the executor). Take the first-painted frame's URL, the largest JS URL and the CSS URL from the report and run, for each:

  ```bash
  mkdir -p /tmp/opencode/408
  curl -fsS --compressed '<url>' | wc -c
  curl -fsS -H "Accept-Encoding: <the report's Browser Accept-Encoding value>" -D /tmp/opencode/408/headers.txt -o /dev/null -w '%{http_code} %{size_download}\n' '<url>'
  ```

  Expected: the hero's first number equals its `bytes` (no encoding is involved); for JS and CSS the first equals decoded bytes. Before the second number is compared, the `content-encoding` line in `headers.txt` must equal the report's `content-encoding` for that file (the same representation); it then equals wire bytes. A different encoding chosen for the same request is a finding to note, not a probe failure.
- [✅] **Prove the run is repeatable.** Run the probe a second time and diff the two reports, ignoring the `Measured` lines and the TTFB sections.

  Expected: identical hero rows, JS/CSS tables and totals.
- [✅] **Lint, then stage before the sweep.** `pnpm exec biome check --write scripts/probe-landing-payload.mjs && pnpm lint:root && git add scripts/probe-landing-payload.mjs && pnpm em-dash check`

  Expected: exit 0 for each command except `pnpm lint:root`, which exits 0 or names no diagnostic in the script (it fails on `main` in untouched files; `scripts/` is covered by the root Biome scripts only, `package.json:10`; the sweep reads tracked files, so the new script must be staged first).
- [✅] **Checkpoint.** `git commit -m "chore(scripts): add landing payload probe"`. The script is referenced from no `package.json`.

## Task 3: PostHog subcommand and self-test

**Files:** Modify `scripts/probe-landing-payload.mjs`. Test: `self-test`, in the same file.

**Interfaces:**
- Consumes: environment variables `POSTHOG_PERSONAL_API_KEY` and `POSTHOG_PROJECT_ID` (required), optional `POSTHOG_API_HOST` (default `https://us.i.posthog.com`, the admin's `POSTHOG_DEFAULT_API_HOST` at `apps/admin/src/lib/metrics/env.ts:29`; PostHog documents `https://us.posthog.com` for private queries, so the failure line for 401, 403 or 404 suggests overriding it, and Task 4 sets it explicitly).
- Produces: `node scripts/probe-landing-payload.mjs posthog --host <hostname> [--host <hostname>…] --now <ISO-8601 UTC> --window-days <7|28>` with Markdown on stdout; exit 0, 1 (query failed or response malformed), 2 (usage error or missing variable). With a missing variable it exits 2, names the missing names on stderr, and still prints the query it would run. The subcommand spelling `posthog` is what the decisions call the `--posthog` mode.
- Produces: `node scripts/probe-landing-payload.mjs self-test` with no network and no environment; prints `self-test ok (<k> checks)`, exit 0; any failed check exits 1 naming it.
- Kept unchanged: the admin `vitalsQuery` and its helpers (`apps/admin/src/lib/metrics/posthog.ts:45-64,107-120`) and the landing PostHog provider are read-only references.
- The HogQL, with `{since}` and `{until}` as `YYYY-MM-DD HH:MM:SS` and `{hosts}` as `'a', 'b'`:

  ```sql
  select properties.$host as host, properties.$device_type as device_type,
    quantile(0.75)(properties.$web_vitals_LCP_value) as lcp_p75,
    count(properties.$web_vitals_LCP_value) as n
  from events
  where event = '$web_vitals'
    and timestamp >= toDateTime('{since}', 'UTC')
    and timestamp < toDateTime('{until}', 'UTC')
    and properties.$host in ({hosts})
    and properties.$pathname = '/'
  group by host, device_type
  order by lcp_p75 desc
  ```

  Two deliberate differences from the admin filter: the upper bound is `<` (a half-open window), and `toDateTime` is given `'UTC'` because the bare form is read in the project's timezone.
- Window: `until` = `--now` truncated to 00:00:00 UTC of that date; `since` = `until` minus `--window-days` days. The subcommand does not widen on its own; the rule lives in Task 4 so that every project gets the same window.
- Request: `POST {POSTHOG_API_HOST}/api/projects/{POSTHOG_PROJECT_ID}/query/`, headers `authorization: Bearer <key>` and `content-type: application/json`, body `{ "query": { "kind": "HogQLQuery", "query": "<hogql>" } }` (the `runHogql` shape, `posthog.ts:192-223`, without its query name).
- Response validation, before anything is printed: HTTP 2xx; the JSON carries no `error` (or a null one); `columns` deep-equals `['host', 'device_type', 'lcp_p75', 'n']`; `results` is an array whose every entry is an array of four; `lcp_p75` is null or a finite number; `n` is an integer ≥ 0; a null `lcp_p75` goes only with `n = 0`. Anything else exits 1 with `Unexpected PostHog response` and no body.
- Failure line: `PostHog query failed: HTTP <status>` plus the body's `code` string when it has one, and nothing else from the body. Every line the subcommand prints passes a redaction that replaces any occurrence of the key's value or of the project ID's value with `<redacted>`.
- Report:

  ```text
  ## Home-route LCP p75 (PostHog web-vitals)
  Hosts: <hosts>
  Window: {since} to {until} UTC (<N> complete days)
  <the HogQL, in a fenced block>
  | Host | Device | LCP p75 (ms) | LCP p75 (s) | n |
  | --- | --- | --- | --- | --- |
  | <host> | Desktop | <rounded to ms> | <ms / 1000, 2 decimals> | <n> |
  | <host> | Mobile | <…> | <…> | <…> |
  Excluded device types (<host>): <device_type>: n = <n>; …
  ```

  One Desktop and one Mobile row per `--host`, in that order; a row missing from the response prints `- | - | 0`; an `n` below 100 prints with ` ⚠ low sample` appended. The excluded line lists every other device type with n > 0 for that host and is omitted when there is none.

- [✅] **Run the red pins.** No real credentials are involved.
  1. `env -u POSTHOG_PERSONAL_API_KEY -u POSTHOG_PROJECT_ID -u POSTHOG_API_HOST node scripts/probe-landing-payload.mjs posthog --host sevendays-landing.pahamajulius.workers.dev --now 2026-12-19T15:00:00Z --window-days 7 > /tmp/opencode/408/posthog-red-1.txt 2>&1; echo "exit=$?"`. Expected: `exit=2`; the capture names exactly `POSTHOG_PERSONAL_API_KEY` and `POSTHOG_PROJECT_ID` and holds the query.
  2. `env -u POSTHOG_API_HOST POSTHOG_PERSONAL_API_KEY=not-a-real-key POSTHOG_PROJECT_ID=123456789 node scripts/probe-landing-payload.mjs posthog --host sevendays-landing.pahamajulius.workers.dev --now 2026-12-19T15:00:00Z --window-days 7 > /tmp/opencode/408/posthog-red-2.txt 2>&1; echo "exit=$?"`. Expected: `exit=1`; a line `PostHog query failed: HTTP <status>` (for 401, 403 or 404 it is followed by the `POSTHOG_API_HOST` hint); `grep -c not-a-real-key /tmp/opencode/408/posthog-red-2.txt` is 0.
  3. `node scripts/probe-landing-payload.mjs self-test`. Expected: `self-test ok (<k> checks)`, exit 0.

  Before implementation all three fail (no `posthog` or `self-test` subcommand exists).
- [✅] **Implement `posthog`** to the interfaces above, and **`self-test`** with these checks:
  1. `window('2026-12-19T15:00:00Z', 7)` gives `2026-12-12 00:00:00` and `2026-12-19 00:00:00`; with `28`, `2026-11-21 00:00:00`.
  2. The HogQL for hosts `a.example` and `b.example` contains `toDateTime('2026-12-12 00:00:00', 'UTC')`, `< toDateTime('2026-12-19 00:00:00', 'UTC')`, `properties.$host in ('a.example', 'b.example')` and `properties.$pathname = '/'`.
  3. Report rendering: n = 99 gets ` ⚠ low sample`, n = 100 does not; a missing Mobile row renders `- | - | 0`; a Tablet row with n = 3 appears on the excluded line and not as a table row.
  4. Response validation: `{ columns: ['host'], results: [[1]] }`, `{ columns: <the four>, results: [['h', 'Desktop', 'x', 3]] }`, `{ columns: <the four>, results: [['h', 'Desktop', null, 5]] }` and `{ columns: <the four>, results: [['h', 'Desktop', 900, 5]], error: 'boom' }` are rejected; a well-formed body is accepted.
  5. Redaction: with key `k123` and project ID `987`, the line `HTTP 401 k123 /projects/987` prints as `HTTP 401 <redacted> /projects/<redacted>`.
  6. Format sniff: the five magic numbers map to their names; `[0, 1, 2]` maps to `unknown`.
- [✅] **Run the green pins.** Re-run the three commands.

  Expected: all three behave as stated.
- [✅] **Lint and sweep.** `pnpm exec biome check --write scripts/probe-landing-payload.mjs && pnpm lint:root && git add scripts/probe-landing-payload.mjs && pnpm em-dash check`: exit 0 for each command except `pnpm lint:root`, which exits 0 or names no diagnostic in the script.
- [✅] **Checkpoint.** `git commit -m "chore(scripts): add the PostHog LCP mode and self-test to the landing payload probe"`.

## Task 4: Record the baseline on #408 and #407

**Owner checkpoint before this task:** `POSTHOG_PERSONAL_API_KEY` (read-only scope) and `POSTHOG_PROJECT_ID` of the teaser project must be in the environment of the process that runs the `posthog` commands, together with `POSTHOG_API_HOST=https://us.posthog.com` (the documented host for private queries) unless the owner has verified that the script's default answers: the admin reads through that default but tolerates query failures (`apps/admin/src/lib/metrics/posthog.ts:253-259`), so its configuration is no proof. The owner either starts the executing session with them exported or runs that one command themselves and hands over the output file; the v1 pair cannot sit in the same variables, so the v1 LCP is measured only when the owner runs its command. If the variables are missing, the agent stops and reports the names; it never asks for the values.

**Files:** none in the repo. Outputs under `/tmp/opencode/408/` (`mkdir -p` first), comments on #408 and #407, one checkbox in the #407 body.

**Interfaces:** consumes `payload`, `posthog` and `self-test` unchanged.

- [✅] **Capture the context once.**

  ```bash
  NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ); echo "$NOW"
  UNTIL=$(date -u -d "$NOW" +%Y-%m-%dT00:00:00Z); echo "$UNTIL"
  SINCE_7=$(date -u -d "$UNTIL - 7 days" +%Y-%m-%dT00:00:00Z); echo "$SINCE_7"
  git fetch origin main
  MAIN=$(git rev-parse origin/main); git log -1 --format='%H %cI %s' origin/main
  git diff --quiet origin/main -- apps packages package.json pnpm-lock.yaml turbo.json && echo "site inputs identical to origin/main"
  ```

  Expected: the UTC time, the window end, the 7-day window start (the 28-day start is the same command with `- 28 days`), the `main` SHA and subject, and `site inputs identical to origin/main`. A missing last line means stop: the worktree holds a site change.
- [✅] **Deployment gate.** The owner's rule is that no landing deploy happens between the window's end and the probe run. Check it on the landing *step* of each deploy job, for teaser and v1 alike (v1: `--branch v1`, job `Deploy v1 (private)`, step `Deploy landing (sevendays-v1-landing)`).

  ```bash
  gh run list --branch main --workflow ci.yml --limit 30 --json databaseId,createdAt,conclusion,headSha
  gh api repos/jeius/sevendays/actions/runs/<run id>/jobs --jq '.jobs[] | select(.name=="Deploy teaser (main)") | .steps[] | select(.name=="Deploy landing (sevendays-landing)") | [.conclusion, .completed_at] | @tsv'
  ```

  Take every landing step whose own `conclusion` is `success`, whatever the run's overall conclusion (a later failure in the same run, such as the admin deploy, does not undo the landing deploy), with its `completed_at` and the run's `headSha`; raise `--limit` when the oldest run listed is newer than the window's start. Sort them into three groups: inside the window (window start ≤ time < `$UNTIL`), intervening (`$UNTIL` ≤ time ≤ the probe's completion), and later. The comment records the first group as `Deploys during the window: <SHA subject>; …` and never claims one deployment throughout the window. Any intervening deploy means stop for the owner: their rule is broken, and they choose between waiting for a clean window and proceeding with `Deployment state: <SHA subject> deployed between the window end and the measurement`. Run this listing again after the probe, so a deploy during the measurement is caught the same way.
- [✅] **Run the probe.** Each command writes its own file (no pipe, so the exit code is the script's). Any non-zero exit stops the task: nothing is composed from partial output.

  ```bash
  node scripts/probe-landing-payload.mjs payload --base https://sevendays-landing.pahamajulius.workers.dev --now "$NOW" > /tmp/opencode/408/payload-teaser.md
  node scripts/probe-landing-payload.mjs payload --base https://sevendays-v1-landing.sevendays-studio.workers.dev --now "$NOW" > /tmp/opencode/408/payload-v1.md
  node scripts/probe-landing-payload.mjs posthog --host sevendays-landing.pahamajulius.workers.dev --now "$NOW" --window-days 7 > /tmp/opencode/408/lcp-teaser-7d.md
  ```

  The owner's v1 command (when the owner runs it; the agent hands it over with the literal `$NOW` value): `node scripts/probe-landing-payload.mjs posthog --host sevendays-v1-landing.sevendays-studio.workers.dev --now "$NOW" --window-days 7 > /tmp/opencode/408/lcp-v1-7d.md`.

  Expected: exit 0 each; both payload reports end with the iOS note; every `Reel mode` line matches the frame count.
- [✅] **Apply the window rule across every measured project.** If any Desktop or Mobile row in the 7-day reports shows ` ⚠ low sample` or is missing, rerun the same `posthog` commands with `--window-days 28` into `lcp-<edition>-28d.md` (the owner's command for v1) and use the 28-day reports for all rows. If a teaser row is still low or missing at 28 days, stop for the owner's disposition.

  Expected: one `Window:` line, identical in every LCP report used.
- [✅] **Take the local-build line** (the secondary figure for #415).

  ```bash
  pnpm --filter @sevendays/landing build
  find apps/landing/dist/client -type f -name '*.js'  -printf '%s\n' | awk '{s+=$1} END {printf "JS %d bytes (%d files)\n", s, NR}'
  find apps/landing/dist/client -type f -name '*.css' -printf '%s\n' | awk '{s+=$1} END {printf "CSS %d bytes (%d files)\n", s, NR}'
  ```

  Expected: two lines, labelled `Local build at <branch SHA>; site inputs identical to origin/main <MAIN>; built without the Vite vars CI injects (.github/workflows/ci.yml:101-106), so it is not the deployed bundle`.
- [✅] **Cross-check both hosts.** Repeat Task 2's two curl commands for each host's first-painted frame and keep the outputs.

  Expected: each equals its report's hero `bytes`.
- [✅] **Compose `/tmp/opencode/408/comment-408.md`** by `cat`-ing the saved files into this shape; the only hand-written lines are the header, the deployment state and the three notes:

  ```text
  ## Baseline: <UTC date>
  Measured <NOW> · main <MAIN> (<subject>) · probe at <branch SHA>
  Deployment state: <from the gate>
  ### Teaser, https://sevendays-landing.pahamajulius.workers.dev (headline)
  <lcp-teaser report> then <payload-teaser.md>
  ### v1, https://sevendays-v1-landing.sevendays-studio.workers.dev (secondary)
  <lcp-v1 report, or: v1 LCP: not measured (the v1 project's credentials were not supplied)> then <payload-v1.md>
  ### Entry JS and CSS: local build (secondary)
  <the labelled lines>
  ### Cross-checks
  <the curl outputs, one line per URL>
  ### Notes
  - Real iOS Safari was not measured (Chromium emulation only).
  - Follow-up, not part of #408: .github/workflows/ci.yml:289 gives the v1 admin POSTHOG_LANDING_HOSTS: sevendays-v1-landing.pahamajulius.workers.dev, a dead host (404); the live v1 landing is sevendays-v1-landing.sevendays-studio.workers.dev.
  - Method and decisions: docs/plans/2026-12-19-408-landing-baseline.md (on the #408 branch until merge); points 2 and 3 follow its Three-Point Protocol.
  ```

  No project ID appears anywhere in the file.
- [✅] **Prove no secret is in any composed file**, reading each value inside the shell so that it never becomes a command argument:

  ```bash
  if [ -n "${POSTHOG_PERSONAL_API_KEY:-}" ]; then grep -rlwF -f <(printf %s "$POSTHOG_PERSONAL_API_KEY") /tmp/opencode/408/; [ $? -eq 1 ]; else echo "key not in this environment"; fi
  if [ -n "${POSTHOG_PROJECT_ID:-}" ]; then grep -rlwF -f <(printf %s "$POSTHOG_PROJECT_ID") /tmp/opencode/408/; [ $? -eq 1 ]; else echo "project id not in this environment"; fi
  ```

  Expected: exit 0 for both and no file name printed (`grep` exit 1 is "no match"; exit 2, an error, fails the step; `-w` stops a short project ID from matching inside a byte count). When the owner ran the `posthog` commands elsewhere, the `not in this environment` line proves nothing about the files they supplied: before anything is posted, the owner runs these same two checks in the environment that holds the values and confirms the result to the agent, and the agent waits for that confirmation.
- [✅] **Post on #408.** `gh issue comment 408 --body-file /tmp/opencode/408/comment-408.md`

  Expected: the comment URL. Keep it: this is the canonical record.
- [✅] **Tick #408's line in the epic without touching anything else.** `gh issue view --json body --jq .body` appends a newline, so go through the JSON body and verify the result:

  ```bash
  gh api repos/jeius/sevendays/issues/407 > /tmp/opencode/408/epic-407.json
  node -e 'const fs=require("fs");const b=JSON.parse(fs.readFileSync("/tmp/opencode/408/epic-407.json","utf8")).body;const f="- [ ] #408: Record baseline landing LCP and hero payload before any image work";if(b.split(f).length!==2){console.error("expected exactly one unticked #408 line");process.exit(1)}fs.writeFileSync("/tmp/opencode/408/epic-407.after.md",b.replace(f,f.replace("[ ]","[x]")))'
  gh api repos/jeius/sevendays/issues/407 > /tmp/opencode/408/epic-407.pre.json && node -e 'const fs=require("fs");const a=JSON.parse(fs.readFileSync("/tmp/opencode/408/epic-407.json","utf8")).body,b=JSON.parse(fs.readFileSync("/tmp/opencode/408/epic-407.pre.json","utf8")).body;process.exit(a===b?0:(console.error("epic body changed since it was read; restart this step"),1))' && gh issue edit 407 --body-file /tmp/opencode/408/epic-407.after.md
  gh api repos/jeius/sevendays/issues/407 > /tmp/opencode/408/epic-407.verify.json
  node -e 'const fs=require("fs");const l=JSON.parse(fs.readFileSync("/tmp/opencode/408/epic-407.verify.json","utf8")).body;process.exit(l===fs.readFileSync("/tmp/opencode/408/epic-407.after.md","utf8")?0:(console.error("epic body differs from the intended text"),1))'
  ```

  Expected: the first `node` exits 0 (its assertion guarantees that exactly one line is replaced and the rest of the body is carried over byte for byte); the pre-edit comparison exits 0 (the body is unchanged since it was read; otherwise the chain stops before the edit and the step restarts); the last `node` exits 0; if it fails, the body changed underneath the edit: do not edit again, fetch the body, diff it against `epic-407.after.md`, and stop for the owner. GitHub task lists need `- [x]`; the `- [✅]` rule is for files under `docs/`. The three success-criteria checkboxes stay unticked.
- [✅] **Link from the epic.** Build a short comment from the saved files, not from memory: `Baseline recorded on #408: <comment URL>`, then the `Window:` line and the Desktop and Mobile rows taken with `grep -h -E '^(Window:|\| .* \| (Desktop|Mobile) \|)' <the LCP reports used>`. Post it with `gh issue comment 407 --body-file`.

  Expected: one comment on #407 whose numbers are byte-identical to the #408 comment's.
- [✅] **Checkpoint.** Stop for the owner's review of the numbers. Nothing is committed in this task.

## Task 5: Handoff, PR and gates

**Files:** `docs/progress.md:5-16` (one bullet), `graphify-out/` (regenerated), this file (ticks).

**Interfaces:** none new.

- [✅] **Add one bullet to `## Current state` in `docs/progress.md`**, verbatim: "Landing performance baseline is recorded on #408 (home-route LCP p75 for desktop and mobile from PostHog, hero bytes at 1440×900 DPR 1 and 390×844 DPR 3, entry JS/CSS) with the reusable owner probe `scripts/probe-landing-payload.mjs` (main-only, never in `pnpm check`). Next measurement points: after #192, after Renditions."
- [✅] **Update the graph:** `graphify update .`: dirty graph files are expected and are committed with this branch.
- [✅] **Tick this file's completed steps for Tasks 1 to 5** as `- [✅]`.
- [ ] **Stage everything, then sweep.** `git add -A docs/progress.md docs/plans graphify-out scripts/probe-landing-payload.mjs && pnpm em-dash check`

  Expected: exit 0.
- [ ] **Run the gates against the disposable database.** The api test setup migrates and truncates whatever `TEST_DATABASE_URL` points at (`apps/api/test/global-setup.ts:6-8,24-31`), so point it at the compose database and nothing else:

  ```bash
  docker compose up -d --wait db && pnpm build:packages && pnpm --filter @sevendays/api build && TEST_DATABASE_URL='postgres://postgres:postgres@localhost:5432/sevendays_test' pnpm check && pnpm build && pnpm exec biome check scripts/probe-landing-payload.mjs
  ```

  Expected: the chain stops at its first failure and nothing after it runs; every command exits 0. Setting `TEST_DATABASE_URL` explicitly overrides any ambient value, so the api tests can only reach the compose database. Re-run the affected check after any fix.
- [ ] **Commit and push:** `git commit -m "docs: record the #408 baseline handoff"`, then `git push -u origin 408-landing-baseline`.
- [ ] **Open the PR.** Title `chore(scripts): landing payload probe and #408 baseline (#408)`. Body: what the probe measures, the link to the #408 comment, the gate results, the line `v1 verdict: skip (scripts/, docs/plans, docs/progress.md and graphify-out are main-only, scripts/seed-v1/paths.txt:25)`, and `Baseline for #408`. The body must not contain `Closes #408` or `Fixes #408`: the owner closes the issue after review.
- [ ] **Checkpoint.** Stop. The owner reviews the numbers and the PR; Task 6 runs only on the owner's explicit OK.

## Task 6: Merge, v1 ledger row, close #408 (owner-gated)

**Files:** `docs/agents/v1-picks.md:268` (one ledger row after the last row, in its own docs PR), this file (Task 6 and verification ticks, same PR).

**Interfaces:** none new.

- [ ] **Merge on the owner's OK and record the identity.** `gh pr merge <PR number> --squash`, then `gh pr view <PR number> --json state,mergeCommit --jq '.state + " " + .mergeCommit.oid'`

  Expected: `MERGED <merge SHA>`. The ledger takes the PR number and this SHA; the squash subject ends in the PR number, not in #408.
- [ ] **Remove the worktree safely (primary checkout root).** `git fetch origin main && git -C .worktrees/408-landing-baseline status --short` (must print nothing) and `[ "$(git -C .worktrees/408-landing-baseline rev-parse HEAD)" = "$(git rev-parse origin/408-landing-baseline)" ]`; only then:

  ```bash
  git push origin --delete 408-landing-baseline
  git worktree remove .worktrees/408-landing-baseline
  git branch -D 408-landing-baseline
  ```

  Expected: `git worktree list` no longer shows it.
- [ ] **Triage for v1** (primary checkout root; the script needs the fetched commit, `scripts/v1-triage.mjs:81`): `node scripts/v1-triage.mjs <merge SHA>`

  Expected: `SKIP`, every path main-only.
- [ ] **Record the ledger row.** Bring the primary checkout's `main` up to date with a fast-forward only (primary checkout root): `git fetch origin main && git merge --ff-only origin/main`. If it is not a fast-forward, or tracked files other than `graphify-out/` are dirty, stop and report. Then follow AGENTS.md to the letter: `git worktree add -b 408-v1-ledger .worktrees/408-v1-ledger HEAD && git check-ignore -v .worktrees/`. In that worktree add one row after `docs/agents/v1-picks.md:268`, `| <merge date> | #<PR number> | \`<merge SHA>\` | skip | - | owner tooling: scripts/probe-landing-payload.mjs + plan + progress + graph, all main-only (classifier) |`, and tick the remaining steps of this file. `pnpm em-dash check` after staging; commit `docs: v1 ledger row for #408`; open the PR with that title; squash-merge it (it is itself a skip); remove that worktree and branch the same way.
- [ ] **Close the ticket on the owner's OK.** `gh issue close 408 --comment "Baseline recorded above; probe merged in #<PR number>."`

  Expected: #408 closed; #410, #415 and #416 are unblocked.

## Execution amendments (2026-12-19)

Decisions taken while executing this plan, recorded because points 2 and 3 rerun the probe from this file. The steps above keep their original wording; where they differ from the list below, the list is what was done.

- Wire bytes keep the plan's expression, `(await request.sizes()).responseBodySize`. The desktop report prints one note line after `CSS total` saying what that figure is. The curl cross-check and the repeatability step are judged with tolerances: decoded bytes equal; the curl body-only number lies above 0 and at most 1 KB below the report's wire bytes; between two runs every decoded count is identical, per-file wire bytes stay within 10% or 100 bytes (whichever is larger) and the JS and CSS wire totals within 1%. Chromium's figure is an encoded length, not a body-only size, and it varies slightly from request to request.
- `pnpm lint:root` fails on `main` with three errors in files this plan does not touch and is not part of `pnpm check` or CI. The gate is that its output names no diagnostic in the probe script.
- The project ID is redacted as a whole token (not adjacent to another digit), the key as a substring; an ID inside another number is not a leak and redacting it would corrupt a data cell.
- `self-test` has 8 checks: the six above, a stubbed-fetch check over the failure paths and a 2xx path, and a network-retry check.
- `posthog` retries a rejected fetch or a rejected body read up to 3 attempts, 5 s apart, with a 60 s timeout per attempt, and never retries an HTTP status or a malformed body. The script raises Node's connect-attempt timeout to 5 s, because a network whose connect time exceeds the 250 ms default makes `fetch` fail with `fetch failed`.
- Hardening beyond the text above: `--host` accepts valid hostnames only and rejects repeats; `POSTHOG_API_HOST` must be `https`; the key and project ID are trimmed and the ID is URL-encoded; the query has a 60 s timeout; `--now` must be an ISO-8601 UTC timestamp ending in `Z`; the frame controls are polled for up to 5 s before a reel is called static; the hero's `currentSrc` is read with `page.evaluate`, which avoids locator auto-waiting; a blank line separates each table from the content that follows it within a report; a desktop entry script or stylesheet whose decoded size cannot be read fails the run.
- Known limitation, not guarded: if the hero image loads more slowly than hydration plus the first 5 s rotation, the frame labelled first-painted can be a later one. The tell is an `LCP element:` line that names a different frame's URL. Record it if it appears.
- Under the owner's autonomy grant an intervening landing deploy does not stop Task 4. The comment carries, per edition, the `Deploys during the window:` line, one `Deployment state:` line per intervening deploy, and a line derived from git naming the inputs that changed between the last landing deploy at or before the window's end and the measured deploy.
- The teaser LCP p75 is not measurable: no samples at 7 or at 28 complete days, and the project holds no `$web_vitals` events in 28 days (the landing's PostHog init enables web vitals, so the cause is open). By the owner's decision the baseline records that result and `v1 LCP: not measured`, the comment carries the diagnostic, and the handoff bullet in `docs/progress.md` says so instead of the LCP p75 wording above.

## Settled Verification and Handoff

- [ ] Gates run before the merge, in the worktree, against the compose database: `docker compose up -d --wait db && pnpm build:packages && pnpm --filter @sevendays/api build && TEST_DATABASE_URL='postgres://postgres:postgres@localhost:5432/sevendays_test' pnpm check && pnpm build`. Exit 0 required. Re-run affected checks after any change that follows a failure.
- [ ] Evidence stays apart: the probe and curl outputs are deployed-environment evidence, kept under `/tmp/opencode/408/` and in the #408 comment; the local-build line is local evidence and says so; nothing from the probe joins `pnpm check` (ADR-0022).
- [ ] The v1 disposition (expected skip) is recorded in the PR and in `docs/agents/v1-picks.md` at merge time. This plan file is main-only and never enters the v1 artifact.
- [ ] `docs/progress.md` carries the one-line handoff; local verification stays distinct from deployment. `graphify update .` has run.
- [ ] Each completed step is ticked `- [✅]` in this file as the work lands (Tasks 1 to 5 on the branch, the rest in the ledger PR). No release, deployment, or production content action is authorised by this plan.
