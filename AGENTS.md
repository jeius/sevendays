## Project

Sevendays, a photography studio with 3 branches. Monorepo; each app is a separate Cloudflare Worker deployment. System map: [`docs/architecture.md`](docs/architecture.md).

- `apps/landing` public site + booking, `apps/admin` internal dashboard/CMS (both TanStack Start), `apps/api` Hono API on Workers.
- `packages/api-client` Hono RPC wrapper over the API `AppType` that Zod-parses every response (ADR-0006): the only supported frontend-to-API path.
- `packages/db` Drizzle schema/client, `packages/types` shared Zod schemas/types, `packages/ui` shared tokens + shadcn/Base-UI primitives (ADR-0017), `packages/config` shared ts/biome/vitest configs.

## Commands

Run from the repo root; Turborepo fans scripts out to every defining workspace.

- Install: `pnpm install`. Fresh clone also needs `pnpm build:packages` and `pnpm --filter @sevendays/api build` before the first `pnpm check` (built `dist/` resolves the config entry and `AppType`).
- Dev: `pnpm dev` (all apps) or `pnpm --filter @sevendays/<app> dev` (also `@sevendays/landing`, `@sevendays/admin`).
- Gates: `pnpm lint`, `pnpm format`, `pnpm typecheck`, `pnpm test`, `pnpm build`; everything: `pnpm check`. Fixes: `pnpm fix` (`pnpm fix:unsafe`).
- DB schema: `pnpm --filter @sevendays/db db:generate` then `db:migrate` (needs `DATABASE_MIGRATE_URL`, the session-mode pooler per ADR-0007).
- E2E walks a deployed environment only and never joins `pnpm check` (ADR-0022): install chromium once (`pnpm exec playwright install chromium`), then `E2E_BASE_URL=<deployment> pnpm test:e2e`.

## Rules

- Never commit secrets. Set `DATABASE_URL`, `BETTER_AUTH_SECRET`, `RESEND_API_KEY`, `SENTRY_DSN`, `POSTHOG_API_KEY` via `wrangler secret put` per environment, never in committed `wrangler.toml`/`.env` files.
- Validate external input with Zod from `packages/types`; add new shapes there, not inline in routes/components.
- Access the DB only through `packages/db` (api, plus admin/landing server functions where needed, for example auth per ADR-0004 and the ADR-0023 metrics probes and audit read); schema changes are generated Drizzle migrations (`db:generate`), never hand-edited under `packages/db/migrations`, and do not hand-write SQL or open a second Postgres client elsewhere. Frontend server functions reach the API only through `packages/api-client`; browser requests go through the owning app for API access (the API stays CORS-default-denied).
- Keep `apps/api` route handlers thin (parse/validate, call a service, respond); use `async`/`await` only.
- Put shared UI primitives and semantic tokens in `packages/ui` (`shadcn add` routes there); keep brand/composed components app-local and PascalCase; Tailwind v4 `@theme` lives per app, the `.dark` token block in `packages/ui` is the one dark source.
- UI work loads `prototype` + `ui-ux-pro-max` (plus `design`/`design-system`/`ui-styling` as relevant) at execution time; name the skill set in the ticket, and give new compositions rendered variants for the owner to react to.
- Do not commit code that fails `pnpm check` for the packages/apps you touched.
- Update `docs/progress.md` when a task changes implemented-vs-stubbed state. Keep it a short handoff (live, blockers, next); archive superseded history behind permalinks pinned to a full SHA, not append-only growth.
- Plans/specs override skill defaults: plans go to `docs/plans/YYYY-MM-DD-<ticket-or-slug>.md` from [`docs/plans/TEMPLATE.md`](docs/plans/TEMPLATE.md), specs to `docs/specs/YYYY-MM-DD-<slug>-spec.md` from [`docs/specs/TEMPLATE.md`](docs/specs/TEMPLATE.md). Both are main-only (see `scripts/seed-v1/paths.txt`); `docs/plan.md` is the roadmap, not a per-ticket plan.
- Create task worktrees inside the repo: from the primary checkout root run `git worktree add -b <branch> .worktrees/<name> HEAD` and verify `git check-ignore -v .worktrees/` before working there. A host `worktree_create` that cannot pick this path does not satisfy the rule; add no wrapper script or global config, and never move/remove others' worktrees.
- Tick `docs/*.md` checklist boxes `- [✅]`, never plain `[x]`. Log nontrivial decisions as ADRs in `docs/adr/`.

## References (load on trigger)

- Test floors, suite status, live-system inventory, milestone history: [`docs/agents/status-snapshot.md`](docs/agents/status-snapshot.md) (dated snapshot; re-verify before gating on a number). Test status anchor: [`#test-suite-status`](docs/agents/status-snapshot.md#test-suite-status).
- Architecture, module boundaries, deployment: [`docs/architecture.md`](docs/architecture.md). Roadmap/milestone boxes: `docs/plan.md`. Current handoff: `docs/progress.md`.
- v1 pick discipline (every squash-merged PR: pick/skip/split per ADR-0015; `docs/agents/v1-picks.md` is main-only, never picked): [`docs/agents/v1-picks.md`](docs/agents/v1-picks.md).
- Issues via `gh` CLI: [`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md). Triage labels: [`docs/agents/triage-labels.md`](docs/agents/triage-labels.md). Domain glossaries: [`CONTEXT-MAP.md`](CONTEXT-MAP.md) into per-context `CONTEXT.md` files (see [`docs/agents/domain.md`](docs/agents/domain.md)).
- Graphify: on `/graphify`, load the installed graphify skill before anything else. For codebase questions, first run `graphify query "<question>"` when `graphify-out/graph.json` exists; use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts.
- Graphify upkeep: use `graphify-out/wiki/index.md` for broad navigation when present, and read `GRAPH_REPORT.md` only for broad architecture review or when query/path/explain surface too little context. After modifying code, run `graphify update .`. Dirty graph files after hooks or incremental updates are expected, not a reason to skip; skip only when the task is about stale or incorrect graph output or the user explicitly opts out.
- Better Auth: use the documentation version matching the installed Better Auth version (read it from the manifest/lockfile; do not assume a version here). Find the page in the matching version index, fetch its `.md` URL for clean Markdown, and cite the canonical URL without `.md`: [v1.7 index, latest](https://better-auth.com/docs/llms.txt), [v1.6 index](https://better-auth.com/docs/1.6/llms.txt) if useful; docs MCP: [mcp.better-auth.com/mcp](https://mcp.better-auth.com/mcp).
