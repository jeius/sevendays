# Sevendays

Sevendays is the website and staff dashboard for a photography studio with three branches. Customers can browse packages, view the portfolio, and book a shoot. Staff manage appointments, the catalog, and website content from the dashboard. The `v1` edition omits booking.

## Repository layout

| Path | Purpose |
| --- | --- |
| [`apps/landing`](apps/landing) | Public site and booking, built with TanStack Start |
| [`apps/admin`](apps/admin) | Staff dashboard and content management, built with TanStack Start |
| [`apps/api`](apps/api) | Hono API for catalog, bookings, and staff operations |
| [`packages/api-client`](packages/api-client) | Typed API client that validates responses with Zod |
| [`packages/db`](packages/db) | Drizzle schema, Postgres client, migrations, and catalog seed |
| [`packages/types`](packages/types) | Shared Zod schemas and TypeScript types |
| [`packages/ui`](packages/ui) | Shared UI components and theme tokens |
| [`packages/config`](packages/config) | Shared TypeScript, Biome, and Vitest configuration |

Each app deploys as a separate Cloudflare Worker. The frontends call the API from their servers through the shared client, not from the browser. Postgres stores application data, and Cloudflare R2 stores photos and other uploaded media.

## Local development

Use Node.js 24 or later and pnpm 11.24.0, the version pinned in [`package.json`](package.json). Run commands from the repository root.

```sh
pnpm install
pnpm build:packages
pnpm --filter @sevendays/api build
```

Build the API before checking the frontends: the shared client reads the API's generated type declarations.

### Configure the apps

Copy these templates on a fresh checkout, then fill in the local copies. Use development credentials and keep the files out of Git.

```sh
cp apps/api/.dev.vars.example apps/api/.dev.vars
cp apps/landing/.env.example apps/landing/.env.local
cp apps/admin/.env.example apps/admin/.env.local
cp packages/db/.env.example packages/db/.env
```

- **API:** Set `DATABASE_URL`, `LANDING_ORIGIN`, `RESEND_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, and `MEDIA_PUBLIC_BASE_URL`. Use `http://localhost:3000` for `LANDING_ORIGIN` when the landing app runs on its default port. See the [media runbook](docs/media-bucket-runbook.md) if you need uploads.
- **Frontends:** Set `API_URL=http://127.0.0.1:8787` in both `.env.local` files. Point admin's `DATABASE_URL` at the same development database as the API. Set the same `BETTER_AUTH_SECRET` in admin and API, and set `BETTER_AUTH_URL` to the exact origin where admin runs.
- **Database:** For a fresh development database, set `DATABASE_MIGRATE_URL` in `packages/db/.env` and export the same value in your shell before running `pnpm --filter @sevendays/db db:migrate`. To populate the catalog, run `pnpm --filter @sevendays/db db:seed`. Seed only development databases; reseeding overwrites catalog edits. To sign in to a fresh admin instance, follow the [staff provisioning guide](docs/staff-provisioning.md).

### Start the apps

Run the API in one terminal:

```sh
pnpm --filter @sevendays/api dev
```

Run the frontend you need in another:

```sh
pnpm --filter @sevendays/landing dev
# Or:
pnpm --filter @sevendays/admin dev
```

The API listens on port `8787`. Both frontends default to port `3000`. If you run them together, check the printed URLs and update `LANDING_ORIGIN` and `BETTER_AUTH_URL` to match.

## Checks

```sh
docker compose up -d db
pnpm check
pnpm build
```

`pnpm check` runs lint, formatting checks, type checks, and tests. The API integration tests migrate and truncate the Compose test database. If you override `TEST_DATABASE_URL`, point it only at a disposable database, never at a shared or production instance.

[Playwright smoke and visual tests](e2e/README.md) run separately against a deployed environment.

## Further reading

- [Architecture](docs/architecture.md) and [decision records](docs/adr)
- [Database connection topology](docs/adr/0007-database-connection-topology.md)
- [Deployment and provisioning](docs/ship-provisioning-runbook.md)
- [Project progress](docs/progress.md)
