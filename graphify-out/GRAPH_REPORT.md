# Graph Report - e2e-nightly-home-capture  (2026-12-26)

## Corpus Check
- 1158 files · ~2,019,647 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 72 file(s) not represented in the graph (top: .csv 53, (none) 9, .example 5)

## Summary
- 11764 nodes · 23244 edges · 642 communities (583 shown, 59 thin omitted)
- Extraction: 88% EXTRACTED · 12% INFERRED · 0% AMBIGUOUS · INFERRED: 2869 edges (avg confidence: 0.94)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `b83ac91c`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Sevendays Service Catalog
- with
- Three separate Cloudflare Worker deployments (landing/admin/api)
- scripts
- admin/package.json
- landing package.json devDependencies
- M2 Pre-flight — Shared API Client Spec
- api/package.json
- Button
- dependencies
- dependencies
- db/src/index.ts
- packages/config package.json scripts
- scripts
- packages/types package.json
- csv
- home-reel-card.tsx
- M5 Ticket 07, Admin screens: gallery, testimonials, lookups (UI-bearing) Implementation Plan
- Shared TS config: base.json
- admin shadcn components.json
- landing shadcn components.json
- types tsconfig.build.json
- admin tsconfig.json
- api tsconfig.build.json
- landing tsconfig.json
- Spec: M1 real data layer
- db tsconfig.build.json
- package.ts
- ui/package.json
- Biome base: formatter
- Biome vite tier: rules
- probe-home-reel-upload.mjs
- compilerOptions
- v1-db-migration-plan.test.ts
- env
- primitive
- package.json
- rules
- includes
- includes
- services/media.ts
- tasks
- v1-db-carry.mjs
- probe-home-reel.mjs
- Biome worker tier
- Shared TS config: node.json
- db biome.json
- light-entity-state.ts
- site-tab.tsx
- probe-site-tab.mjs
- $id.thumb.ts
- api biome.json
- v1-db-migration-plan.ts
- admin-entities.ts
- ci.yml
- biome/base.json
- db/package.json
- Shared TS config: react.json
- vite.config.mjs
- attire.ts
- logo/core.py
- File Structure
- validate_data.py
- ref_vitest
- Global Constraints
- src/gallery.ts
- probe-landing-loading.mjs
- ui/biome.json
- Agent docs: issue tracker & triage labels
- gray
- deploy-v1
- seed.ts
- probe-landing-payload.mjs
- types biome.json
- Root biome.json
- steps
- Biome base: source settings
- deploy-teaser
- postgres
- book.tsx
- cms-reflection.mjs
- share-your-story.tsx
- ref_tanstack_react_start
- sidebar.tsx
- typescript/base.json
- Biome node tier
- services/home-reel.ts
- input
- AGENTS rule: graphify query/update
- generate-slide.py
- main
- admin.functions.ts
- Landing README: file-based routing
- healthcheck
- CI check job
- Live systems inventory
- ref_react
- Global Constraints
- allowBuilds
- $type
- design_system.py
- landing/src/lib/api.functions.ts
- ui-styling: Tailwind utilities reference
- design-system: slide search core
- brand: guidelines starter template
- Ledger
- @tanstack/react-start
- design skill docs
- cip/core.py
- ui-styling: canvas design system
- organization-best-practices skill
- Pre-handover Polish Round Spec
- $type
- ui-ux-pro-max: prerequisites
- packages/api-client package.json
- spacing
- Workspace Task Orchestration
- Global Constraints
- admin-packages.test.ts
- pnpm/SKILL.md
- ui-styling: shadcn form & input components
- ui-styling: Tailwind responsive design
- nav-active-states: Configure Active Link States
- deploy-env-config: Configure Environment Variables Correctly
- better-auth security skill
- brand: typography specs
- color
- nav-relative-paths: Understand Relative Path Navigation
- nav-use-navigate: Use useNavigate for Programmatic Navigation
- brand: logo usage rules
- design-system: component specs
- preload-manual: Use Manual Preloading Strategically
- search-middleware: Use Search Param Middleware
- ui-styling: shadcn accessibility
- TailwindConfigGenerator
- test_core.py
- requireSession
- design-system: HTML token validator
- ssr-selective: Apply Selective SSR When Beneficial
- M9 — Admin Notifications & Search Spec
- scripts/core.py
- pnpm: performance practices
- Release Management (v11.13.0+)
- err-fallback-data: Provide Fallback Data When Appropriate
- err-retry-config: Configure Retry Logic Appropriately
- mut-error-handling: Handle Mutation Errors Gracefully
- mut-loading-states: Use isPending for Mutation Loading States
- Global Constraints
- brand: asset approval checklist
- design: logo prompt engineering
- Two-factor auth best practices skill
- brand: color palette management
- design: CIP deliverable guide
- about.tsx
- design-system: states & variants
- perf-notify-change-props: Limit Re-renders with notifyOnChangeProps
- ui-styling skill overview
- design: social photos workflow
- pf-ensure-query-data: Use ensureQueryData for Conditional Prefetching
- test_design_system_mode.py
- posthog.ts
- design-system skill overview
- radius
- ui-styling: Tailwind customization
- notification.tsx
- Migration to pnpm
- dropdown-menu.tsx
- create-auth skill
- pnpm Store
- pf-stale-time-config: Set staleTime When Prefetching
- ssr-hydration-boundary: Wrap with HydrationBoundary
- ctx-before-load: Extend Context in beforeLoad
- ADR-0004: API verifies BetterAuth sessions via shared tables, not cookies
- design: routing by task type
- v1-db-carry.test.ts
- ctx-dependency-injection: Use Context for Dependency Injection
- ui-styling: shadcn theming
- TestTailwindConfigGenerator
- vitest: core test API
- Mocking
- package-cover-renditions.ts
- Better Auth Integration Guide
- brand: asset organization
- design: logo color psychology
- design: logo types & style guide
- pnpm CI/CD Setup
- pnpm: patches
- AppType
- Root AGENTS.md conventions
- brand: consistency checklist
- design: CIP mockup prompts
- design-system: semantic colors
- json
- Override Patterns
- pnpm: peer dependencies
- vitest: vi utilities
- vitest: describe API
- Code Coverage
- ADR-0010: URL path versioning
- api-client tsconfig.build.json
- pnpm CLI Commands
- tanstack-query: quick reference
- tanstack-router: quick reference
- tanstack-start: quick reference
- admin/src/lib/nav.ts
- ShadcnInstaller
- 50
- vitest/SKILL.md
- Expect API
- Per-context CONTEXT docs
- ADRs: TS 6 pin & tiered Biome
- 800
- banner-design: sizes & styles
- design: banner sizes & styles
- icon/generate.py
- fontSize
- pnpm Workspaces
- pnpm Aliases
- load-loader-deps: Define loaderDeps for Cache Control
- padding-y
- Implementation Decisions
- book.tsx
- ui-ux-pro-max: catalog refresh tests
- vitest: test environments
- Type Testing
- Test Filtering
- home-composition.tsx
- design: CIP design reference
- design: icon design reference
- design: slides copywriting
- slides: copywriting formulas
- org-file-based-routing: Prefer File-Based Routing for Conventions
- org-pathless-layouts: Use Pathless Routes for Shared Layouts
- preload-stale-time: Configure Preload Stale Time
- Global Constraints
- Global Constraints
- Commands
- vitest: lifecycle hooks
- Snapshot Testing
- Appointment — customer's reserved time at a Branch for a Service Package
- admin README: production build
- Admin Testimonial Actions at 200% Text Implementation Plan
- Progress log & DB topology ADRs
- Catalog docs: packages
- Global Constraints
- DesignSystemGenerator
- banner-design skill overview
- brand: messaging framework
- brand: voice framework
- brand: color extraction script
- brand: asset validation script
- design: slides layout patterns
- design-system: Tailwind integration
- email & password best practices skill
- slides: layout patterns
- deploy-adapters: Choose Appropriate Deployment Adapter
- search-defaults: Provide Sensible Defaults for Search Params
- Landing Baseline Probe (#408) Implementation Plan
- vitest: concurrency
- ADR template & domain-docs guide
- ADR-0008: Integration tests against real Postgres
- brand: update guide
- design: logo design reference
- design-system: token architecture
- destructive
- Global Virtual Store, Git Worktrees, Global Packages & Shims
- search-type-inheritance: Leverage Parent Search Param Types
- Projects
- scripts
- landing package.json scripts
- Global Constraints
- Global Constraints
- Tech stack doc
- destructive-foreground
- muted
- design-system: primitive tokens
- design-system: token validator
- pnpm Hooks (.pnpmfile.mjs)
- tanstack-integration rule: SSR dehydrate/hydrate
- tanstack-integration: quick reference
- tanstack-query rule: network mode
- tanstack-query rule: query persistence
- tanstack-query rule: cancellation
- tanstack-router rule: default options
- tanstack-router rule: search serializers
- tanstack-start rule: API routes
- tanstack-start rule: env functions
- tanstack-start rule: hydration safety
- ssr-prerender: Configure Static Prerendering and ISR
- split-auto-splitting: Enable autoCodeSplitting When Possible
- auth-cookie-security: Configure Secure Cookie Settings
- err-not-found: Handle Not-Found Scenarios
- ui-styling: tailwind config gen tests
- Verified pre-plan facts (probed against the real workspace 2026-09-10)
- Global Constraints
- v1-db-media-copy.mjs
- brand: visual identity
- brand: context injection script
- design: CIP style guide
- design-system: token embedding
- pnpm Configuration
- pnpm Catalogs
- pnpm Supply-Chain Security
- tanstack-integration rule: single cache source
- tanstack-query rule: placeholder data
- tanstack-query rule: infinite page params
- tanstack-query rule: select transform
- migrateDatabase
- tanstack-router rule: ensureQueryData
- tanstack-router rule: parallel loading
- tanstack-router rule: Link component
- tanstack-router rule: route masks
- tanstack-router rule: virtual routes
- primary-foreground
- tanstack-start rule: request middleware
- tanstack-start rule: streaming SSR
- err-redirects: Use Redirects Appropriately
- ring
- secondary-foreground
- brand skill overview
- design: slide strategies
- white
- design-system: component tokens
- design-system: token generator
- Product — Sevendays (studio-wide record)
- pnpm Config Dependencies
- slides: slide strategies
- tanstack-integration rule: loader + query
- tanstack-query rule: mutation state
- tanstack-query rule: optimistic updates
- tanstack-query rule: useQueries
- tanstack-query rule: intent prefetch
- tanstack-router rule: root context
- tanstack-router rule: route loaders
- tanstack-router rule: preload on intent
- tanstack-router rule: search validation
- tanstack-router rule: lazy routes
- tanstack-router rule: useParams from
- tanstack-start rule: auth protection
- tanstack-start rule: session management
- tanstack-start rule: file separation
- tanstack-start rule: createServerFn
- tanstack-start rule: input validation
- viewer.ts
- vitest: context & fixtures
- reel-upload.ts
- Draft: v2 offer sheet prototype
- v1 picks runbook
- Product requirements doc
- Global Constraints
- File Structure
- Global Constraints
- admin-gallery.ts
- migrateDatabase
- brand: tokens sync script
- css
- tanstack-integration rule: QueryClient context
- tanstack-query rule: gcTime
- tanstack-query rule: error boundaries
- tanstack-query rule: invalidation
- tanstack-query rule: SSR dehydration
- tanstack-router rule: register router
- mw-composability: Compose Middleware Effectively
- Global Constraints
- Configuration
- vitest: reporters
- v1-db-media-copy.test.ts
- Architecture doc
- Spec hub: M1 data layer
- Spec hub: M2 preflight
- Spec hub: error seam
- Spec hub: row shaping
- Spec hub: intake deepening
- Spec hub: read-stitch
- testEnv
- cmdk
- users-tab.tsx
- react@^19.2.0
- TestWebStackFreshness
- @sevendays/db overview refs
- tanstack-query rule: targeted invalidation
- tanstack-query rule: staleTime
- tanstack-query rule: key factories
- tanstack-query rule: hierarchical keys
- tanstack-query rule: serializable keys
- api-client/src/routes/admin.ts
- Progress log hub
- @sevendays/types@workspace:*
- M5 Ticket 04, Public Reads + Trim Rules Implementation Plan
- design: slides reference
- design: HTML slide template
- slides: HTML template
- tanstack-query rule: array keys
- tanstack-query rule: key dependencies
- mw-context-flow: Properly Pass Context Through Middleware
- mw-function-middleware: Use Function Middleware for Server Functions
- Benchmarking (v5)
- vitest: test tags
- Implementation Decisions
- slides skill overview
- sec-auth-middleware: Protect Routes with Auth Middleware
- sec-sensitive-data: Keep Secrets Server-Side Only
- ssr-data-loading: Load Data Appropriately for SSR
- gallery-screen.tsx
- confirmation-email.ts
- Plan: #337, Create-button polish: Plus on every CMS create action + the New service rename
- 3. Logo Usage
- @tailwindcss/vite@^4.1.18
- button
- inf-loading-guards: Check isFetchingNextPage Before Fetching More
- cf.ts
- Plan: #352: Handover polish: sweep docs (plan, progress, architecture, rest)
- api-client biome.json
- appointment-read.ts
- home-reel-framing.ts
- inf-max-pages: Consider maxPages for Large Datasets
- mut-rollback-context: Provide Rollback Context from onMutate
- perf-placeholder-data: Use placeholderData for Instant UI
- perf-structural-sharing: Leverage Structural Sharing
- Building For Production
- Home reel motion and landing loading polish Spec
- Global Constraints
- dependencies
- studio-service.ts
- migrate.test.ts
- ref_drizzle_orm
- design: slides create guide
- pnpm: generation notes
- slides: create guide
- pf-route-prefetch: Prefetch Data During Route Transitions
- ssr-client-per-request: Create QueryClient Per Request
- AppType
- home-reel-playback.tsx
- submissions-state.ts
- Verified pre-plan facts (probed against the real workspace 2026-09-11, HEAD `b70314f`)
- File Structure
- Global Constraints
- shadcn@^4.21.0
- Implementation Decisions
- Global Constraints
- File Structure
- connect
- ServicePackageRead
- Plan: #341, Image viewer: teaser variant pass + owner reaction
- vitest: generation notes
- SiteSettings
- react@^19.2.0
- ui/components.json
- react-dom@^19.2.0
- Implementation Decisions
- Adjust Per-Photo Framing (#383) Implementation Plan
- media-routes.test.ts
- @fontsource/instrument-serif@^5.3.1
- audit.functions.ts
- Global Constraints
- err-not-found: Handle Not-Found Routes Properly
- compilerOptions
- err-server-errors: Handle Server Function Errors
- tailwindcss@^4.3.3
- @tanstack/react-devtools@latest
- unwrap
- @tanstack/react-query@^5.102.8
- Verify script: confirmation emails
- ssr-stale-time-server: Set Higher staleTime on Server
- @tanstack/react-router-ssr-query@^1.167.2
- resolveSiteSettings
- ADR-0013: one appointments table
- Global Constraints
- File Structure
- File Structure
- Verified pre-plan facts (probed against the real toolchain 2026-09-05)
- load-error-handling: Handle Loader Errors Appropriately
- sf-error-handling: Handle Errors in Server Functions
- Global Constraints
- Global Constraints
- react-dom@^19.2.0
- M3 Ticket 03, Landing Chrome + Atmosphere: Ink Bands, SiteFooter, MobileNav, Wash Ground (#97) Implementation Plan
- Plan: #338, Create-button polish: teaser variant pass + owner reaction
- filters.ts
- Branch
- src/site-settings.ts
- package-editor.tsx
- posthog-js@^1.422.5
- @sevendays/api-client@workspace:*
- scripts
- audit-v1-absence.mjs
- global-search.ts
- Admin Site Settings and Homepage Reel Implementation Plan
- studio-services-screen.tsx
- ADR-0017: Shared UI package — the shadcn monorepo pattern
- File Structure
- Plan: #349, Handover polish: sweep tool + the packages/scripts/e2e tree
- Global Constraints
- ADR-0005: Hourly slot grid with per-slot capacity
- File Structure
- Global Constraints
- radius
- landing/src/routeTree.gen.ts
- File Structure
- Plan: #350, Handover polish: sweep the apps tree
- types/src/index.ts
- src/media.ts
- Accessible Site Settings errors (#377) Implementation Plan
- Phase A: the dedicated stack (no client dependency)
- Content-Pages #223-Stale Checks Rewrite Implementation Plan
- Global Constraints
- appointment.ts
- package-thumbs.ts
- @sevendays/types@workspace:*
- metrics.functions.ts
- Global Constraints
- Testimonials table truncation: design note (#357)
- appointment.test.ts
- v1-db-media-source.ts
- design-tokens-starter.json
- Plan: #334, Service covers: teaser variant pass + owner reaction
- ADR-0018: Two-role staff model — the admin gate stays owner-held
- react-easy-crop
- ADR-0012: Exactly-one booked offering, enforced on both sides
- Global Constraints
- ADR-0016: Frontends call the API through a service binding in deployed environments
- appointments.test.ts
- src/audit.ts
- landing/src/instrument.ts
- System Architecture
- Verified pre-plan facts (probed against the real toolchain 2026-09-05)
- /public/photos — PROTOTYPE stand-ins (#111)
- hasExactlyOneAppointmentOffering
- v1-db-carry-signin.test.ts
- src/reset-email.ts
- Enable and Reorder the Homepage Reel Implementation Plan
- @fontsource-variable/geist-mono@^5.3.0
- recharts
- @tanstack/react-router-devtools@latest
- mock-api.ts
- @tanstack/react-router-ssr-query@^1.167.2
- src/home-reel.ts
- admin/src/lib/api.server.ts
- ADR-0014: Confirmation email: sent after the DB commit via waitUntil, deduped by idempotency key
- exports
- reel-gallery.test.ts
- read-cache.ts
- Global Constraints
- shared.tsx
- File Structure
- packages-pages.mjs
- ADR-0022: Standalone Playwright as the browser-E2E and visual-regression foundation
- Plan: #246, Post-flight T6: site-logo accepts PNG (site-logo purpose only)
- ADR-0023: The observability data path — admin server functions own the analytics queries
- <Short spec name> Spec
- Global Constraints
- Sevendays
- ADR-0015: Two-edition delivery: one filter-repo seed plus cherry-pick maintenance
- load-deferred-data: Split Critical and Non-Critical Data
- config/AGENTS.md
- Image Renditions: AVIF vs WebP at Indistinguishable Quality Implementation Plan
- testimonials-table.ts
- r2.ts
- primitive
- org-index-routes: Understand Index vs Layout Routes
- probe-cold-hydration.mjs
- Image Renditions Spec
- Inclusion — fixed item/privilege bundled with a Service Package at no extra charge
- fixtures.js
- tw-animate-css@^1.4.0
- branch.ts
- zod@^4.5.1
- home-reel-state.test.ts
- ADR-0020: Unpriced catalog items — nullable prices end to end, snapshots included
- ship-media-copy.mjs
- ADR-0021: Reset emails — a second email class over the API's Resend seam, via the service binding
- booking-wizard.mjs
- measure-theme-pairs.mjs
- ADR-0029: Home Reel framing is one normalized source focus
- e2e, the browser-test foundation (ADR-0022, M6 #189)
- typing.test.ts
- addon-service.ts
- probes.ts
- ADR-0005: Hourly slot grid with per-slot capacity for booking availability
- File Structure
- @sevendays/db
- print-size.ts
- packages-pages.mjs
- Seed the v1 branch, the one filter-repo pass (booking-free artifact line) (#80) Implementation Plan
- Implementation Decisions
- system-health.tsx
- signalVite
- serviceBackground
- SessionCacheStore
- org-route-tree-structure: Follow Hierarchical Route Tree Patterns
- Self-Review (recorded at plan-writing time)
- chart.tsx
- pino
- Media bucket runbook: `sevendays-media` (ADR-0019)
- admin/src/vite-env.d.ts
- landing/src/vite-env.d.ts
- redesign.spec.ts
- refresh-button.tsx
- socialLinksFor
- @posthog/react@^1.10.5
- @sevendays/ui@workspace:*
- posthog-js@^1.422.5
- File Structure
- M8 — Admin-CMS Latency Spec
- ADR-0025: Read-through edge cache on the API's public catalog reads
- card
- admin/src/router.tsx
- ADR-0026: Region placement of the api worker — the SIN hint
- split-critical-path: Keep Critical Config in Main Route File
- Create Button Polish Spec
- ts-query-options-loader: Use queryOptions in Loaders for Type Inference
- em-dash-sweep.mjs
- auth-server-functions: Verify Auth in Server Functions
- file-shared-validation: Share Validation Schemas Between Client and Server
- sec-csrf-protection: Implement CSRF Protection for Mutations
- ADR-0024: Hyperdrive connection caching (BURNED)
- sec-validate-inputs: Validate All User Inputs with Schemas
- cache-defaults: Set Sensible Defaults at QueryClient Level
- cn@^0.3.0
- ts-route-context-typing: Type Route Context with createRootRouteWithContext
- file-functions-file: Use .functions.ts Pattern for Server Functions
- sf-method-selection: Choose Appropriate HTTP Method
- sf-response-headers: Customize Response Headers When Needed
- ADR-0028: Notifications are a derived view — the queue stays the notification
- @tanstack/react-devtools@latest
- @tanstack/react-router@latest
- linter
- lucide-react@^1.37.0

## God Nodes (most connected - your core abstractions)
1. `Button()` - 88 edges
2. `GalleryScreen()` - 76 edges
3. `Ledger` - 72 edges
4. `requireSession()` - 71 edges
5. `StudioServicesScreen()` - 70 edges
6. `BranchesScreen()` - 65 edges
7. `getSessionScopedApiClient()` - 63 edges
8. `testEnv()` - 62 edges
9. `AddonsScreen()` - 62 edges
10. `UsersTab()` - 62 edges

## Surprising Connections (you probably didn't know these)
- `Content pass: what never enters `v1` even on a v1-path` --references--> `createAppointment()`  [INFERRED]
  docs/agents/v1-picks.md → apps/api/src/services/appointments.ts
- `Task 3: `apps/api`, the appointment-bearing four: any-Appointment-ever guards, cascades, cover lifecycle, name/slug freeing (TDD)` --references--> `SaveEnv`  [INFERRED]
  docs/plans/2026-10-12-213-guarded-delete.md → apps/api/src/services/admin-packages.ts
- `Context` --references--> `CreateAppointmentArgs`  [INFERRED]
  docs/adr/0015-two-edition-artifact-mechanism.md → packages/api-client/src/routes/appointments.ts
- `Problem Statement` --references--> `CreateAppointmentArgs`  [INFERRED]
  docs/specs/2026-09-11-delivery-versions-spec.md → packages/api-client/src/routes/appointments.ts
- `Task 3: Compose db + global setup + first live integration test (branches)` --references--> `Env`  [INFERRED]
  docs/plans/2026-09-01-m1.4-real-routes-integration-tests.md → apps/api/src/env.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Availability model (ADR-0005): Slots within Branch hours with remaining Slot capacity define bookable Availability** — apps_api_context_adr0005, apps_api_context_slot, apps_api_context_branch_hours, apps_api_context_slot_capacity, apps_api_context_availability [EXTRACTED 1.00]
- **Canonical domain vocabulary owned by the API context; landing and admin reference it via CONTEXT-MAP** — context_map, apps_api_context, apps_landing_context, apps_admin_context [EXTRACTED 1.00]
- **Guest booking pipeline: Branch → Service Package → Slot → contact info → Confirmation, recorded as an Appointment** — apps_landing_context_booking_flow, apps_api_context_branch, apps_api_context_service_package, apps_api_context_slot, apps_landing_context_confirmation, apps_api_context_appointment [EXTRACTED 1.00]
- **End-to-End Appointment Booking Flow (PRD -> availability -> API client -> milestones)** — docs_prd_guest_booking_flow, docs_adr_0005_hourly_slot_grid_capacity_hourly_slot_grid, docs_adr_0006_shared_api_client_hono_rpc_rpc_client, docs_plan_milestone_2_booking, docs_plan_milestone_3_availability, docs_architecture_doc [INFERRED 0.85]
- **Toolchain Consolidation (TS 6 pin, Biome tiers, Vitest per-workspace)** — docs_adr_0001_typescript_6_pin_and_biome_adoption_doc, docs_adr_0002_tiered_biome_configs_doc, docs_adr_0003_vitest_4_per_workspace_configs_doc, docs_tech_stack_doc, docs_progress_doc [INFERRED 0.85]
- **Sevendays ADR Series (ADR-0000 template through ADR-0011)** — docs_adr_0000_template_doc, docs_adr_0001_typescript_6_pin_and_biome_adoption_doc, docs_adr_0002_tiered_biome_configs_doc, docs_adr_0003_vitest_4_per_workspace_configs_doc, docs_adr_0004_betterauth_shared_tables_token_verification_adr_0004_api_verifies_betterauth_sessions_via_shared_tables_not_cookies, docs_adr_0005_hourly_slot_grid_capacity_doc, docs_adr_0006_shared_api_client_hono_rpc_doc, docs_adr_0007_database_connection_topology_doc, docs_adr_0008_integration_tests_vs_real_postgres_adr_0008_integration_tests_against_real_postgres, docs_adr_0009_normalized_catalog_lookups_doc, docs_adr_0010_url_path_versioning_adr_0010_url_path_versioning, docs_adr_0011_per_request_db_client_adr_0011_per_request_database_client [INFERRED 0.95]

## Communities (642 total, 59 thin omitted)

### Community 0 - "Sevendays Service Catalog"
Cohesion: 0.18
Nodes (15): ADR-0009: Normalized catalog lookups for Print sizes, Attires, and Inclusions, Alternatives Considered, Attire Junction (package_inclusion_attires), Consequences, Context, Decision, ADR-0009: Normalized catalog lookups for Print sizes, Attires, Inclusions, Frames Table (+7 more)

### Community 1 - "with"
Cohesion: 0.05
Nodes (38): E2E_ADMIN_URL, E2E_API_URL, E2E_BASE_URL, E2E_SMOKE_STAFF_EMAIL, E2E_SMOKE_STAFF_PASSWORD, PLAYWRIGHT_BROWSERS_PATH, default, description (+30 more)

### Community 2 - "Three separate Cloudflare Worker deployments (landing/admin/api)"
Cohesion: 0.15
Nodes (15): @sevendays/admin — internal dashboard for content + appointments (TanStack Start), @sevendays/api — shared backend API (Hono on Cloudflare Workers), @sevendays/landing — public marketing site + appointment booking (TanStack Start), @sevendays/ui — shadcn/ui design tokens (CSS variables), Test coverage status: apps/api real vitest, landing/admin no-op, Three separate Cloudflare Worker deployments (landing/admin/api), Cloudflare Worker deploy — Vite plugin + wrangler.jsonc + wrangler secret put, @sevendays/api-client — the only supported path for both apps to call the API (+7 more)

### Community 3 - "scripts"
Cohesion: 0.13
Nodes (15): scripts, build, db:generate, db:migrate, db:push, db:seed, db:studio, db:verify-seed (+7 more)

### Community 4 - "admin/package.json"
Cohesion: 0.08
Nodes (33): devDependencies, @cloudflare/vite-plugin@^1.54.2, @sevendays/config@workspace:*, @tailwindcss/typography@^0.5.16, @tanstack/devtools-vite@latest, @tanstack/router-cli@^1.167.33, @tanstack/router-plugin@latest, @types/node@^26.4.0 (+25 more)

### Community 5 - "landing package.json devDependencies"
Cohesion: 0.08
Nodes (33): devDependencies, @cloudflare/vite-plugin@^1.54.2, @sevendays/config@workspace:*, @tailwindcss/typography@^0.5.16, @tanstack/devtools-vite@latest, @tanstack/router-cli@^1.167.33, @tanstack/router-plugin@latest, @types/node@^26.4.0 (+25 more)

### Community 6 - "M2 Pre-flight — Shared API Client Spec"
Cohesion: 0.06
Nodes (36): ADR-0003 Per-Workspace Vitest Configs, ADR-0004 Auth Session Sharing, ADR-0006 Shared API Client + Hono RPC, ApiClientError typed error class (status + details), @sevendays/api-client shared package, apiErrorSchema — one uniform error envelope, M2 Pre-flight — Shared API Client Spec, TanStack Query SSR wiring in both apps (+28 more)

### Community 7 - "api/package.json"
Cohesion: 0.14
Nodes (19): devDependencies, @cloudflare/workers-types@^5, postgres@^3.4.9, @sevendays/config@workspace:*, @types/node@^26.4.0, typescript@^6.0.3, vitest@^4.1.11, wrangler@^4.127.1 (+11 more)

### Community 8 - "Button"
Cohesion: 0.03
Nodes (103): editButton(), openEdit(), editButton(), openEdit(), editButton(), editButton(), PackageExpandedContent(), editButton() (+95 more)

### Community 9 - "dependencies"
Cohesion: 0.06
Nodes (31): dependencies, better-auth@^1.7.5, class-variance-authority@^0.7.1, @dnd-kit/core@6.3.1, @dnd-kit/sortable@10.0.0, @dnd-kit/utilities@3.2.2, @fontsource-variable/instrument-sans@^5.3.1, fuse.js@^7.5.0 (+23 more)

### Community 10 - "dependencies"
Cohesion: 0.07
Nodes (28): dependencies, class-variance-authority@^0.7.1, cn@^0.3.0, dotenv-cli@^11.0.0, @fontsource-variable/geist-mono@^5.3.0, @fontsource-variable/instrument-sans@^5.3.1, lucide-react@^1.37.0, @posthog/react@^1.10.5 (+20 more)

### Community 11 - "db/src/index.ts"
Cohesion: 0.05
Nodes (74): app, ADR-0006, ADR-0016, v1, db, url, authed(), bearer() (+66 more)

### Community 12 - "packages/config package.json scripts"
Cohesion: 0.06
Nodes (35): author, description, devDependencies, @biomejs/biome@2.5.11, @types/node@^26.4.0, typescript@^6.0.3, vitest@^4.1.11, @vitest/coverage-istanbul@^4.1.10 (+27 more)

### Community 13 - "scripts"
Cohesion: 0.12
Nodes (17): scripts, build, build:packages, check, clean, dev, em-dash, fix (+9 more)

### Community 14 - "packages/types package.json"
Cohesion: 0.08
Nodes (29): devDependencies, @sevendays/config@workspace:*, @types/node@^26.4.0, typescript@^6.0.3, vitest@^4.1.11, zod@^4.5.1, exports, @sevendays/config (+21 more)

### Community 15 - "csv"
Cohesion: 0.06
Nodes (14): generate_css_for_background(), get_background_image(), get_curated_images(), get_overlay_css(), get_pexels_search_url(), load_backgrounds_config(), load_brand_colors(), main() (+6 more)

### Community 16 - "home-reel-card.tsx"
Cohesion: 0.09
Nodes (54): HomeReelCard(), PendingUpload, reelTitle(), RemovedReelRow, SortableReelRow(), stagingRowError(), applyReelDraftEdit(), applyReelFraming() (+46 more)

### Community 17 - "M5 Ticket 07, Admin screens: gallery, testimonials, lookups (UI-bearing) Implementation Plan"
Cohesion: 0.12
Nodes (30): M5 Ticket 06, Admin screens: branches, studio services + both matrices, add-ons (UI-bearing) Implementation Plan, Task 1: Ordering gate, branch, baselines, Task 2: Wrapper extensions + the admin server-fn saves/matrices + query factories, M5 Ticket 07, Admin screens: gallery, testimonials, lookups (UI-bearing) Implementation Plan, Task 1: Ordering gate, branch, baselines, Task 4: `packages/api-client`, the submission wrappers + the mock's subtree, Global Constraints, M8 ticket 03, Versioned immutable gallery thumbnails, implementation plan (+22 more)

### Community 18 - "Shared TS config: base.json"
Cohesion: 0.12
Nodes (17): compilerOptions, declaration, esModuleInterop, forceConsistentCasingInFileNames, isolatedModules, lib, module, moduleDetection (+9 more)

### Community 19 - "admin shadcn components.json"
Cohesion: 0.11
Nodes (17): aliases, components, hooks, lib, ui, utils, iconLibrary, rsc (+9 more)

### Community 20 - "landing shadcn components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 21 - "types tsconfig.build.json"
Cohesion: 0.13
Nodes (13): compilerOptions, declaration, declarationMap, noEmit, outDir, rootDir, exclude, extends (+5 more)

### Community 22 - "admin tsconfig.json"
Cohesion: 0.18
Nodes (10): compilerOptions, lib, noFallthroughCasesInSwitch, noUncheckedSideEffectImports, noUnusedLocals, noUnusedParameters, paths, extends (+2 more)

### Community 23 - "api tsconfig.build.json"
Cohesion: 0.12
Nodes (15): compilerOptions, declaration, declarationMap, noEmit, outDir, rootDir, exclude, extends (+7 more)

### Community 24 - "landing tsconfig.json"
Cohesion: 0.18
Nodes (10): compilerOptions, lib, noFallthroughCasesInSwitch, noUncheckedSideEffectImports, noUnusedLocals, noUnusedParameters, paths, extends (+2 more)

### Community 25 - "Spec: M1 real data layer"
Cohesion: 0.13
Nodes (16): GET /api/v1/addon-services, ADR-0005 Slot Capacity, ADR-0007 Database Connection Topology, ADR-0008 Integration Tests vs Real Postgres, ADR-0009 Normalized Catalog Lookups, ADR-0010 URL Path Versioning, appointment_addon_services join (price snapshot), Appointment Kind enum (scheduled|walk_in|visitation) (+8 more)

### Community 26 - "db tsconfig.build.json"
Cohesion: 0.12
Nodes (15): compilerOptions, declaration, declarationMap, noEmit, outDir, rootDir, exclude, extends (+7 more)

### Community 27 - "package.ts"
Cohesion: 0.06
Nodes (40): Task 5: Nullable package duration + the with-inclusions read schema, Task 4: Home, hero, Book-now CTA, featured strip with fallback (TDD), Task 5: packages/types, the atomic package-save payload + the canonical read shape, Task 2: The wire swap's client follow-through, the package wrapper + the landing type sweep, Task 3: The pure editor-state seam + the cover-upload loop, Task 1: Read both generations of Service Package cover, frameSchema, packageInclusionKindSchema (+32 more)

### Community 28 - "ui/package.json"
Cohesion: 0.06
Nodes (40): dependencies, @base-ui/react@^1.8.0, class-variance-authority@^0.7.1, cn@^0.3.0, lucide-react@^1.37.0, next-themes@^0.4.6, sonner@^2.0.8, devDependencies (+32 more)

### Community 29 - "Biome base: formatter"
Cohesion: 0.14
Nodes (16): formatter, attributePosition, bracketSameLine, bracketSpacing, enabled, expand, formatWithErrors, indentStyle (+8 more)

### Community 30 - "Biome vite tier: rules"
Cohesion: 0.12
Nodes (15): jsxQuoteStyle, javascript, formatter, linter, rules, useSortedClasses, noBarrelFile, noNamespaceImport (+7 more)

### Community 31 - "probe-home-reel-upload.mjs"
Cohesion: 0.04
Nodes (46): addGalleryPhotoTwo(), args, baseUrlArg, cancelReelUpload(), chooseReelFile(), clickReelAdd(), clickReelRetry(), clickSectionButton() (+38 more)

### Community 32 - "compilerOptions"
Cohesion: 0.29
Nodes (7): compilerOptions, declaration, declarationMap, noEmit, outDir, rootDir, strictNullChecks

### Community 33 - "v1-db-migration-plan.test.ts"
Cohesion: 0.08
Nodes (26): CarriedMediaReferencesInput, countDanglingMediaReferences(), DestinationAccessInventory, GateBRecord, GateURecord, JournalEntrySnapshot, parsePoolerProjectRef(), StaffCredentialCandidate (+18 more)

### Community 34 - "env"
Cohesion: 0.19
Nodes (20): env, env, API_URL, BETTER_AUTH_URL, CF_ANALYTICS_READ_TOKEN, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, DATABASE_URL (+12 more)

### Community 35 - "primitive"
Cohesion: 0.18
Nodes (19): $type, $value, $type, $value, 500, 600, blue, green (+11 more)

### Community 36 - "package.json"
Cohesion: 0.14
Nodes (17): devDependencies, @biomejs/biome@2.5.11, @sevendays/config@workspace:*, turbo@^2.10.12, typescript@^6.0.3, vitest@^4.1.11, engines, node (+9 more)

### Community 37 - "rules"
Cohesion: 0.17
Nodes (12): noUnusedVariables, rules, recommended, noBarrelFile, noNamespaceImport, noReExportAll, correctness, nursery (+4 more)

### Community 38 - "includes"
Cohesion: 0.25
Nodes (7): extends, files, includes, @sevendays/config/biome/base, @sevendays/config/biome/vite, overrides, root

### Community 39 - "includes"
Cohesion: 0.29
Nodes (6): extends, files, includes, @sevendays/config/biome/base, @sevendays/config/biome/vite, root

### Community 40 - "services/media.ts"
Cohesion: 0.05
Nodes (48): CommitUploadResult, EXTENSIONS, fetchStagingObject(), FetchStagingResult, FINAL_PREFIXES, foreignStagingKey(), MAX_THUMBNAIL_INPUT_BYTES, MAX_UPLOAD_BYTES (+40 more)

### Community 41 - "tasks"
Cohesion: 0.05
Nodes (37): dependsOn, env, inputs, outputs, cache, cache, cache, cache (+29 more)

### Community 42 - "v1-db-carry.mjs"
Cohesion: 0.07
Nodes (53): ADR-0007, assertSessionPoolerEndpoint(), blockedResult(), buildPlanContext(), clientOptionsFor(), createReadOnlySourceClientWithConnection(), decodePart(), emit() (+45 more)

### Community 43 - "probe-home-reel.mjs"
Cohesion: 0.09
Nodes (48): Task 1: Alternate the scale on real advances, not photo indices, Task 2: Ship six WebPs and migrate all app-owned images, args, ASYMMETRIC, check(), checkAlternation(), checkFramed(), checkLiveReduction() (+40 more)

### Community 44 - "Biome worker tier"
Cohesion: 0.20
Nodes (9): linter, rules, noBarrelFile, noNamespaceImport, noReExportAll, performance, style, $schema (+1 more)

### Community 45 - "Shared TS config: node.json"
Cohesion: 0.25
Nodes (7): compilerOptions, module, moduleResolution, target, types, extends, $schema

### Community 46 - "db biome.json"
Cohesion: 0.29
Nodes (6): extends, files, includes, @sevendays/config/biome/base, @sevendays/config/biome/node, root

### Community 47 - "light-entity-state.ts"
Cohesion: 0.04
Nodes (118): handleEditorSave(), openCreate(), handleEditorSave(), openCreate(), AttireFlipInput, LookupsScreen(), handleEditorSave(), openAttireCreate() (+110 more)

### Community 48 - "site-tab.tsx"
Cohesion: 0.14
Nodes (28): SECTION_FEEDBACK_ID, ICON_FIELDS, KICKER_FIELDS, PAGE_SECTIONS, Row(), SUMMARY_ERROR_LABELS, TextKeys, buildSiteSettingsSavePayload() (+20 more)

### Community 49 - "probe-site-tab.mjs"
Cohesion: 0.14
Nodes (28): caseClearAndReset(), caseClientAssociations(), caseClientRetry(), caseMixedAssociations(), caseNoSpuriousFocus(), caseScrolledVisibility(), caseServerPageOrder(), caseSummaryFallback() (+20 more)

### Community 50 - "$id.thumb.ts"
Cohesion: 0.22
Nodes (10): photo(), uuid(), THUMB_CACHE_IMMUTABLE, THUMB_CACHE_NO_STORE, ADR-0019, ADR-0025, Route, ADR-0019 (+2 more)

### Community 51 - "api biome.json"
Cohesion: 0.29
Nodes (6): extends, files, includes, @sevendays/config/biome/base, root, @sevendays/config/biome/worker

### Community 52 - "v1-db-migration-plan.ts"
Cohesion: 0.06
Nodes (65): AcceptedTargetJournalState, acceptJournalMatrix(), classifyStaffCollisions(), classifyStaffSelection(), compareJournalEntries(), compareMigrationSchemas(), DatabaseIdentityPin, DestinationDemoInventory (+57 more)

### Community 53 - "admin-entities.ts"
Cohesion: 0.07
Nodes (60): adminAddonServices, adminAttires, adminBranches, adminPrintSizes, adminStudioServices, ADDON_UNIQUE, AddonServiceRow, assembleAdminStudioServices() (+52 more)

### Community 54 - "ci.yml"
Cohesion: 0.14
Nodes (14): pnpm check gate (lint + format + typecheck + test), @sevendays/config — shared ts/biome/vitest tooling configs (built dist, gitignored), Turborepo-powered root commands (dev/build/lint/format/typecheck/test/check/fix), name, on, pull_request, push, permissions (+6 more)

### Community 55 - "biome/base.json"
Cohesion: 0.17
Nodes (10): extends, root, files, includes, javascript, $schema, vcs, clientKind (+2 more)

### Community 56 - "db/package.json"
Cohesion: 0.09
Nodes (26): dependencies, drizzle-orm@^0.45.2, postgres@^3.4.9, devDependencies, drizzle-kit@^0.31.10, @sevendays/config@workspace:*, @sevendays/types@workspace:*, tsx@^4.23.13 (+18 more)

### Community 57 - "Shared TS config: react.json"
Cohesion: 0.33
Nodes (5): compilerOptions, jsx, jsxImportSource, extends, $schema

### Community 58 - "vite.config.mjs"
Cohesion: 0.07
Nodes (22): destinationDir, workspaceDirs, workspaceRoot, dbDir, dbEnvPath, devVarsPath, repoDir, adminDir (+14 more)

### Community 59 - "attire.ts"
Cohesion: 0.53
Nodes (4): attireSchema, createAttireSchema, ADR-0009, updateAttireSchema

### Community 60 - "logo/core.py"
Cohesion: 0.12
Nodes (6): BM25, detect_domain(), _load_csv(), search(), search_all(), _search_csv()

### Community 61 - "File Structure"
Cohesion: 0.12
Nodes (14): printSize(), File Structure, Global Constraints, M1.4, Real API Routes + Integration Tests Implementation Plan, Task 1: Shared types, apiErrorSchema + resolved read shapes (TDD), Task 2: db package, programmatic migrate export (TDD), Task 3: Compose db + global setup + first live integration test (branches), Task 5: POST /api/v1/appointments, create with snapshots (TDD) (+6 more)

### Community 62 - "validate_data.py"
Cohesion: 0.06
Nodes (43): read_rows(), TestAccessibilityGuidance, TestChartsTypographyAndIcons, TestCurrentReactGuidance, TestSemanticColors, TestGeneratedCatalogContract, _catalog_date(), _check_app_interface_contract() (+35 more)

### Community 63 - "ref_vitest"
Cohesion: 0.11
Nodes (14): publicTableNames(), BODY, sendMock, ADR-0014, ADR-0021, state, TrackedClient, ADR-0011 (+6 more)

### Community 64 - "Global Constraints"
Cohesion: 0.08
Nodes (24): Global Constraints, M1.2, Catalog schema: lookups, inclusions, add-ons, Kind, Implementation Plan, Task 10: Generate and review the first migration, Task 11: ADR-0009, normalized catalog lookups, Task 12: Full verification + handoff, Task 2: Zod, the Inclusion union, Task 3: Zod, Add-on Service, Task 4: Zod, appointment Kind, package price snapshot, add-on references (+16 more)

### Community 65 - "src/gallery.ts"
Cohesion: 0.14
Nodes (23): CreateGalleryCategoryInput, createGalleryCategorySchema, createGalleryPhotoSchema, galleryCategoryOrderSchema, galleryCategorySchema, galleryPhotoOrderSchema, GalleryPhotoPageQuery, galleryPhotoPageQuerySchema (+15 more)

### Community 66 - "probe-landing-loading.mjs"
Cohesion: 0.14
Nodes (28): Context, Task 3: Share the policy without replacing the viewer renderer, bookBranchCount(), capture(), catalogLandmarks, checkFast(), checkPending(), checkResult() (+20 more)

### Community 67 - "ui/biome.json"
Cohesion: 0.33
Nodes (5): extends, @sevendays/config/biome/base, @sevendays/config/biome/vite, overrides, root

### Community 68 - "Agent docs: issue tracker & triage labels"
Cohesion: 0.17
Nodes (12): Conventions, Issue Tracker: GitHub via gh CLI, gh CLI Issue Workflow, Issue tracker: GitHub, Pull requests as a triage surface, Wayfinder Map + Child Tickets, Wayfinding operations, When a skill says "fetch the relevant ticket" (+4 more)

### Community 69 - "gray"
Cohesion: 0.11
Nodes (19): $type, $value, $type, $value, $type, $value, $type, $value (+11 more)

### Community 70 - "deploy-v1"
Cohesion: 0.18
Nodes (11): env, runs-on, environment, if, name, needs, runs-on, TEST_DATABASE_URL (+3 more)

### Community 71 - "seed.ts"
Cohesion: 0.06
Nodes (58): Self-Review, Catalog Row-Shaping Module, Implementation Plan, File Structure, Global Constraints, Task 0: Branch and environment bootstrap, Task 1: The row-shaping builders (TDD) + opt-in subpath export, Task 3: Adopt the builders in the API test fixtures, Task 4: Adopt the builders in the seeder (+50 more)

### Community 72 - "probe-landing-payload.mjs"
Cohesion: 0.07
Nodes (67): browserEnvWithoutPosthog(), buildLcpHogql(), collectResponse(), compareStrings(), computeWindow(), ConfigurationError, decodeImageDimensions(), describeLcpElement() (+59 more)

### Community 73 - "types biome.json"
Cohesion: 0.40
Nodes (4): extends, @sevendays/config/biome/base, @sevendays/config/biome/node, root

### Community 74 - "Root biome.json"
Cohesion: 0.50
Nodes (3): extends, @sevendays/config/biome/base, $schema

### Community 75 - "steps"
Cohesion: 0.36
Nodes (10): steps, steps, steps, name, run, uses, with, working-directory (+2 more)

### Community 76 - "Biome base: source settings"
Cohesion: 0.50
Nodes (4): source, assist, actions, organizeImports

### Community 77 - "deploy-teaser"
Cohesion: 0.22
Nodes (10): cancel-in-progress, group, concurrency, environment, if, name, needs, runs-on (+2 more)

### Community 78 - "postgres"
Cohesion: 0.22
Nodes (9): services, POSTGRES_DB, POSTGRES_PASSWORD, POSTGRES_USER, env, image, options, ports (+1 more)

### Community 79 - "book.tsx"
Cohesion: 0.06
Nodes (51): FlipInput, addonTotalCents(), API_REASON_MAP, applicableAddonsFor(), BookingCatalog, BookingDetails, BookingSearchInit, BookingWizard (+43 more)

### Community 80 - "cms-reflection.mjs"
Cohesion: 0.24
Nodes (12): api(), call(), request(), statusCall(), check(), JPEG, main(), peso() (+4 more)

### Community 81 - "share-your-story.tsx"
Cohesion: 0.11
Nodes (32): submitTestimonial, buildTestimonialSubmissionPayload(), canSubmitTestimonialForm(), FORM_BOUNDS, GENERIC_SEND_FAILURE_LINE, PERSON_TOO_SHORT_LINE, QUOTE_TOO_SHORT_LINE, valid (+24 more)

### Community 84 - "sidebar.tsx"
Cohesion: 0.05
Nodes (60): AdminSidebar(), AdminSidebarProps, initials(), AdminTopbar(), ADR-0028, GlobalSearch(), GlobalSearchResults(), GROUP_ICONS (+52 more)

### Community 85 - "typescript/base.json"
Cohesion: 0.22
Nodes (6): $schema, extends, $schema, exclude, extends, include

### Community 87 - "services/home-reel.ts"
Cohesion: 0.12
Nodes (28): homeReelRoutes, ADR-0006, AuditTx, publicGalleryPhotoFilter(), currentFrameState(), framingFromColumns(), invalidFailure(), readAdminHomeReel() (+20 more)

### Community 88 - "input"
Cohesion: 0.29
Nodes (8): padding-x, input, $type, $value, focus-ring, padding-x, $type, $value

### Community 94 - "generate-slide.py"
Cohesion: 0.13
Nodes (11): _e(), generate_chart_slide(), generate_cta_slide(), generate_deck(), generate_metrics_slide(), generate_problem_slide(), generate_solution_slide(), generate_testimonial_slide() (+3 more)

### Community 96 - "main"
Cohesion: 0.26
Nodes (11): check(), main(), fillContactAndConfirm(), pickDate(), peso(), phDate(), results, evaluate() (+3 more)

### Community 97 - "admin.functions.ts"
Cohesion: 0.06
Nodes (74): acceptAdminTestimonialSubmission, AdminDeleteResult, fetchAdminAddons, fetchAdminAttires, fetchAdminBranches, fetchAdminGalleryCategories, fetchAdminGalleryPhoto, fetchAdminGalleryPhotos (+66 more)

### Community 99 - "healthcheck"
Cohesion: 0.14
Nodes (13): environment, healthcheck, image, ports, POSTGRES_DB, POSTGRES_PASSWORD, POSTGRES_USER, interval (+5 more)

### Community 103 - "Live systems inventory"
Cohesion: 0.10
Nodes (19): Admin write model, guarded deletion, and unpriced catalogs, Analytics Dashboard, Application Log, Audit Log, CMS interaction system and expanded row, Dark mode, Database, catalog, and auth, Live systems inventory (+11 more)

### Community 104 - "ref_react"
Cohesion: 0.06
Nodes (47): FilterDate(), CategoryRail(), railEntryClass(), SortableCategoryEntry(), AccountTab(), changePassword(), AccountUser, ReelUpload() (+39 more)

### Community 105 - "Global Constraints"
Cohesion: 0.11
Nodes (17): A4 The fresh bucket (docs/media-bucket-runbook.md § Fresh bucket at ship), A5 Secrets + vars, the complete `v1` GitHub environment write-up, A6 The deploy under the scoped roles (the dry-run gate), A7 The CI re-point, the `v1` environment's deploy identity, B2 Domains + DNS (once the zone is Active), B3 The var flips + the cutover commit + the redeploy, B4 The production smoke, the runbook's last step, Global Constraints (+9 more)

### Community 106 - "allowBuilds"
Cohesion: 0.20
Nodes (9): allowBuilds, core-js, esbuild, lightningcss, @sentry/cli, sharp, workerd, minimumReleaseAgeExclude (+1 more)

### Community 107 - "$type"
Cohesion: 0.60
Nodes (5): $type, $value, 700, 700, 700

### Community 108 - "design_system.py"
Cohesion: 0.06
Nodes (16): ansi_ljust(), _detect_page_type(), format_ascii_box(), format_markdown(), format_master_md(), format_page_override_md(), generate_design_system(), _generate_intelligent_overrides() (+8 more)

### Community 109 - "landing/src/lib/api.functions.ts"
Cohesion: 0.06
Nodes (58): ConfirmationCard(), ConfirmationFrame(), toNotFoundError(), createAppointment, getAddonServices, getAppointment, getBranches, getGallery (+50 more)

### Community 110 - "ui-styling: Tailwind utilities reference"
Cohesion: 0.05
Nodes (43): Arbitrary Values, Aspect Ratio, Background Colors, Border Color, Border Radius, Border Style, Border Width, Borders (+35 more)

### Community 111 - "design-system: slide search core"
Cohesion: 0.08
Nodes (17): format_context(), format_result(), main(), BM25, calculate_pattern_break(), detect_domain(), get_background_config(), get_color_for_emotion() (+9 more)

### Community 112 - "brand: guidelines starter template"
Cohesion: 0.05
Nodes (37): 1. Color Palette, 2. Typography, 3. Logo Usage, 4. Voice & Tone, 5. Imagery Guidelines, 6. Design Components, Accessibility, AI Image Generation (+29 more)

### Community 113 - "Ledger"
Cohesion: 0.06
Nodes (69): logMediaFailure(), siteSettingsRoutes, ADR-0006, cleanupFreshPromotion(), CoverPromotion, CoverResolution, createAdminPackage(), Detail (+61 more)

### Community 114 - "@tanstack/react-start"
Cohesion: 0.25
Nodes (8): compilerOptions, allowJs, jsx, jsxImportSource, module, noEmit, target, types

### Community 115 - "design skill docs"
Cohesion: 0.06
Nodes (35): Banner Design (Built-in), Banner: Design Rules, Banner: Quick Size Reference, Banner: Top Art Styles, Banner: Workflow, CIP Design (Built-in), CIP: Generate Brief, CIP: Generate Mockups (+27 more)

### Community 116 - "cip/core.py"
Cohesion: 0.12
Nodes (7): BM25, detect_domain(), get_cip_brief(), _load_csv(), search(), search_all(), _search_csv()

### Community 117 - "ui-styling: canvas design system"
Cohesion: 0.06
Nodes (35): 1. Visual Communication First, 2. Minimal Text Integration, 3. Expert Craftsmanship, 4. Systematic Patterns, Analog Meditation, Approach, Canvas Boundaries, Canvas Design System (+27 more)

### Community 118 - "organization-best-practices skill"
Cohesion: 0.06
Nodes (34): Active Organizations, Adding Members (Server-Side), Assigning Multiple Roles, Checking Permissions, Client-Side Setup, Complete Configuration Example, Controlling Organization Creation, Creating Custom Roles (+26 more)

### Community 119 - "Pre-handover Polish Round Spec"
Cohesion: 0.08
Nodes (21): Global Constraints, Review Focus, Task 1: Review and finish the docs sweep, Ticket #351: Durable-reference docs sweep Implementation Plan, About Anchor Deep Links Implementation Plan, Global Constraints, Review Focus, Task 1: Ship both About anchors as one navigation change (+13 more)

### Community 120 - "$type"
Cohesion: 0.60
Nodes (5): $type, $value, border, border, border

### Community 121 - "ui-ux-pro-max: prerequisites"
Cohesion: 0.06
Nodes (34): Accessibility, Available Domains, Available Stacks, Common Rules for Professional UI, Common Sticking Points, Example Workflow, How to Use This Skill, Icons & Visual Elements (+26 more)

### Community 122 - "packages/api-client package.json"
Cohesion: 0.07
Nodes (34): dependencies, hono@^4.6.0, @sevendays/types@workspace:*, zod@^4.5.1, devDependencies, @hono/zod-validator@^0.4.0, @sevendays/api@workspace:*, @sevendays/config@workspace:* (+26 more)

### Community 123 - "spacing"
Cohesion: 0.06
Nodes (34): $type, $value, $type, $value, $type, $value, $type, $value (+26 more)

### Community 124 - "Workspace Task Orchestration"
Cohesion: 0.15
Nodes (12): Commands that ignore `tasks`, Concurrency groups (v12.5.0), Cycles, Declaring task dependencies, Inspecting groups (v12.6.0), Inspecting the graph, Other dependency-aware commands, Per-task concurrency (+4 more)

### Community 125 - "Global Constraints"
Cohesion: 0.13
Nodes (14): Global Constraints, Recon state this plan starts from (verified live 2026-10-11, pre-plan), Task 10: B4, the production smoke (smoke-green) + the r2.dev disable, Task 11: Close-out, the docs rotation, the ledger row, the issue, Task 1: Pre-flight, the readiness gate, the values file, the walk log, Task 2: A1 + A2, the Cloudflare account, the subdomain, the ship token; the Supabase org + project, Task 3: A3, the fresh database: migrations, seed, the carry, the smoke-staff, Task 4: A4, the fresh bucket: create, CORS, lifecycle, r2.dev, the rotated S3 pair (+6 more)

### Community 126 - "admin-packages.test.ts"
Cohesion: 0.08
Nodes (23): authed(), bearer(), CoverView, db, mockedDerivePackageCover, mockedWriteAuditRow, put(), RawCandidate (+15 more)

### Community 127 - "pnpm/SKILL.md"
Cohesion: 0.18
Nodes (8): Cargo, Multi-Ecosystem: Python & Cargo (v12.4.0+, experimental), pnpr acceleration, Python, Rust toolchain (v12.11.0+), Best Practices, Core, Features

### Community 128 - "ui-styling: shadcn form & input components"
Cohesion: 0.06
Nodes (32): Accordion, Alert, Alert Dialog, Avatar, Badge, Button, Card, Checkbox (+24 more)

### Community 129 - "ui-styling: Tailwind responsive design"
Cohesion: 0.06
Nodes (32): 1. Mobile-First Design, 2. Consistent Breakpoint Usage, 3. Test at Breakpoint Boundaries, 4. Use Container for Content Width, 5. Progressive Enhancement, 6. Avoid Too Many Breakpoints, Best Practices, Breakpoint System (+24 more)

### Community 130 - "nav-active-states: Configure Active Link States"
Cohesion: 0.18
Nodes (10): activeOptions Reference, Bad Example, Context, Explanation, Good Example, Good Example: activeOptions, Good Example: CSS with data-status, Good Example: Render Prop for isActive (+2 more)

### Community 131 - "deploy-env-config: Configure Environment Variables Correctly"
Cohesion: 0.18
Nodes (10): Bad Example, Context, deploy-env-config: Configure Environment Variables Correctly, .env File Loading Order, Explanation, Good Example: Environment Variable Separation, Good Example: Runtime Client Variables via Server Functions, Good Example: Runtime Validation with Zod (+2 more)

### Community 132 - "better-auth security skill"
Cohesion: 0.06
Nodes (30): Account Enumeration Prevention, Background Tasks, Complete Security Configuration Example, Configuration, Configuring the Secret, Configuring Trusted Origins, Cookie Security, Cross-Subdomain Cookies (+22 more)

### Community 133 - "brand: typography specs"
Cohesion: 0.06
Nodes (30): Accessibility, Base System, Best Practices, Clean & Modern, Common Font Pairings, Contrast Requirements, CSS Implementation, Editorial (+22 more)

### Community 134 - "color"
Cohesion: 0.11
Nodes (19): $type, $value, background, foreground, muted-foreground, primary, primary-hover, secondary (+11 more)

### Community 135 - "nav-relative-paths: Understand Relative Path Navigation"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, Good Example, Good Example: useNavigate with from, Good Example: Using Route.fullPath, nav-relative-paths: Understand Relative Path Navigation, Priority: MEDIUM (+1 more)

### Community 136 - "nav-use-navigate: Use useNavigate for Programmatic Navigation"
Cohesion: 0.22
Nodes (8): Bad Example, Explanation, Good Example, Good Example: Route-Scoped useNavigate, Good Example: With Search Params and Replace, nav-use-navigate: Use useNavigate for Programmatic Navigation, NavigateOptions Reference, Priority: MEDIUM

### Community 137 - "brand: logo usage rules"
Cohesion: 0.07
Nodes (28): Absolute Don'ts, Approved Backgrounds, Before Using Logo, Clear Space, Co-branding, Color Rules, Color Usage, Color Variants (+20 more)

### Community 138 - "design-system: component specs"
Cohesion: 0.07
Nodes (28): Alert, Anatomy, Anatomy, Anatomy, Anatomy, Anatomy, Badge, Button (+20 more)

### Community 139 - "preload-manual: Use Manual Preloading Strategically"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, Good Example: After Data Fetch, Good Example: Predictive Preloading, Good Example: Preload Only JS Chunks, preload-manual: Use Manual Preloading Strategically, Preloading API (+1 more)

### Community 140 - "search-middleware: Use Search Param Middleware"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, Good Example: Combining Middlewares, Good Example: Custom Middleware, Good Example: retainSearchParams, Good Example: stripSearchParams, Priority: HIGH (+1 more)

### Community 141 - "ui-styling: shadcn accessibility"
Cohesion: 0.07
Nodes (28): Accordion, Alert, ARIA Labels, Checkbox and Radio, Color Contrast, Command Palette Navigation, Component-Specific Patterns, Dialog/Modal Navigation (+20 more)

### Community 143 - "test_core.py"
Cohesion: 0.04
Nodes (5): TestBm25CoreBehavior, TestDiagnosticsContracts, TestDomainDetection, TestSearchDomains, TestTokenizer

### Community 144 - "requireSession"
Cohesion: 0.03
Nodes (76): authenticationRequired(), createVerificationAuth(), requireSession(), SessionData, ADR-0004, ADR-0011, ADR-0027, VerificationAuth (+68 more)

### Community 145 - "design-system: HTML token validator"
Cohesion: 0.13
Nodes (12): get_context(), is_allowed_exception(), is_allowed_rgba(), is_inside_block(), load_css_variables(), main(), print_result(), print_summary() (+4 more)

### Community 146 - "ssr-selective: Apply Selective SSR When Beneficial"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, Good Example, Good Example: Dynamic SSR with Function Form, Good Example: Global Default and Root Shell, Priority: MEDIUM, SSR Modes Reference (+1 more)

### Community 147 - "M9 — Admin Notifications & Search Spec"
Cohesion: 0.20
Nodes (9): Further Notes, Implementation Decisions, M9: Admin Notifications & Search Spec, Out of Scope, Problem Statement, Solution, Testing Decisions, User Stories (+1 more)

### Community 148 - "scripts/core.py"
Cohesion: 0.06
Nodes (31): BM25, _contains_phrase(), detect_domain(), _domain_keywords(), _exact_match_diagnostic(), _exact_row_identity(), _exact_stack_identifier(), _file_signature() (+23 more)

### Community 149 - "pnpm: performance practices"
Cohesion: 0.07
Nodes (26): Benchmarking, Compare Install Times, Configuration Summary, Filter to Changed Packages, Global Virtual Store, Install Optimizations, Lockfile-only Mode, Lockfile Optimization (+18 more)

### Community 150 - "Release Management (v11.13.0+)"
Cohesion: 0.22
Nodes (8): Configuration (`versioning` in pnpm-workspace.yaml), Epics, Lanes, Recording a change, Release Management (v11.13.0+), Release notes on pnpr, Releasing, Validation & the ledger

### Community 151 - "err-fallback-data: Provide Fallback Data When Appropriate"
Cohesion: 0.22
Nodes (8): Bad Example, Context, err-fallback-data: Provide Fallback Data When Appropriate, Explanation, Good Example: keepPreviousData for Pagination, Good Example: placeholderData from Cache, placeholderData vs initialData, Priority: MEDIUM

### Community 152 - "err-retry-config: Configure Retry Logic Appropriately"
Cohesion: 0.22
Nodes (8): Bad Example, Context, err-retry-config: Configure Retry Logic Appropriately, Explanation, Good Example, Good Example: Global Retry Defaults, Priority: HIGH, Retry Option Reference

### Community 153 - "mut-error-handling: Handle Mutation Errors Gracefully"
Cohesion: 0.22
Nodes (7): Bad Example, Context, Explanation, Good Example: mutateAsync with try/catch, Good Example: onError Callback, mut-error-handling: Handle Mutation Errors Gracefully, Priority: HIGH

### Community 154 - "mut-loading-states: Use isPending for Mutation Loading States"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example, Good Example: Inline Optimistic Item with variables, mut-loading-states: Use isPending for Mutation Loading States, Mutation Status Reference, Priority: MEDIUM

### Community 155 - "Global Constraints"
Cohesion: 0.13
Nodes (14): Global Constraints, M8 ticket 05, Exit gate, re-run the baseline, close M8, implementation plan, Not here (milestone-wide fence), Self-review notes for the executor, Task 10: post-merge, the v1 pick + the ledger row, Task 1: the pre-walk confound check + the owner ask (HITL starts), Task 2: the cold pass, capture + extraction, Task 3: the warm pass, the client arms + the verdict + the evidence comment (+6 more)

### Community 156 - "brand: asset approval checklist"
Cohesion: 0.08
Nodes (25): Accessibility, Archival, Asset Approval Checklist, Automation Support, Color Compliance, Common Issues & Fixes, Content Accessibility, Content Quality (+17 more)

### Community 157 - "design: logo prompt engineering"
Cohesion: 0.08
Nodes (25): Common Pitfalls, Core Prompt Structure, Detailed Brief, Eco/Sustainable, Effective Keywords by Style, Fashion Brand, Healthcare, Industry-Specific Prompts (+17 more)

### Community 158 - "Two-factor auth best practices skill"
Cohesion: 0.08
Nodes (25): Backup Code Configuration, Backup Codes, Client-Side Setup, Complete Configuration Example, Configuring OTP Delivery, Disabling 2FA, Displaying Backup Codes, Displaying the QR Code (+17 more)

### Community 159 - "brand: color palette management"
Cohesion: 0.08
Nodes (24): Accessibility Requirements, Brand Compliance Validation, Checking Contrast, Color Documentation Format, Color Extraction, Color Palette Examples, Color Palette Management, Color System Structure (+16 more)

### Community 160 - "design: CIP deliverable guide"
Cohesion: 0.08
Nodes (24): Apparel, Business Card, Car/Sedan, CIP Deliverable Guide, Core Identity, Digital Assets, Email Signature, Envelope (+16 more)

### Community 161 - "about.tsx"
Cohesion: 0.06
Nodes (63): fullSave(), CatalogPlates(), PendingPlate(), PlateContents(), PlateGrid(), HomeFrame(), MosaicPhotoGrid(), MosaicWall() (+55 more)

### Community 162 - "design-system: states & variants"
Cohesion: 0.08
Nodes (24): Accessibility, Accessibility Requirements, ARIA States, Color Contrast, Color Variants, Disabled States, Error Messages, Error States (+16 more)

### Community 163 - "perf-notify-change-props: Limit Re-renders with notifyOnChangeProps"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example, Good Example: Manual Override, Good Example: Prefetch Observer (No Re-renders), perf-notify-change-props: Limit Re-renders with notifyOnChangeProps, Priority: LOW

### Community 164 - "ui-styling skill overview"
Cohesion: 0.08
Nodes (24): Accessibility Patterns, Alternative: Tailwind-Only Setup, Best Practices, Common Patterns, Component Layer: shadcn/ui, Component Library Guide, Component + Styling Setup, Core Stack (+16 more)

### Community 165 - "design: social photos workflow"
Cohesion: 0.08
Nodes (23): Art Direction Styles (Reuse from Banner), Color & Contrast, Design Best Practices, HTML Design Rules, HTML Template Structure, Option A: Chrome Headless CLI (Recommended — zero dependencies), Option B: chrome-devtools skill, Option C: Playwright script (+15 more)

### Community 166 - "pf-ensure-query-data: Use ensureQueryData for Conditional Prefetching"
Cohesion: 0.22
Nodes (8): API Comparison, Bad Example, Context, Explanation, Good Example, Good Example: With revalidateIfStale, pf-ensure-query-data: Use ensureQueryData for Conditional Prefetching, Priority: MEDIUM

### Community 167 - "test_design_system_mode.py"
Cohesion: 0.07
Nodes (14): _contrast_ratio(), _derive_dark_palette(), _filter_anti_patterns_for_mode(), _palette_is_dark(), _query_wants_dark(), _relative_luminance(), _resolve_color_mode(), _select_palette_for_mode() (+6 more)

### Community 168 - "posthog.ts"
Cohesion: 0.13
Nodes (38): PosthogConfig, escapeHogqlString(), eventsFilter(), fetchTrafficMetrics(), hogqlHostList(), isoToHogqlDatetime(), mungeTopPages(), mungeTrafficSeries() (+30 more)

### Community 169 - "design-system skill overview"
Cohesion: 0.09
Nodes (22): Best Practices, Chart.js Integration, Command, Component Spec Pattern, Contextual Decision Flow, Decision System CSVs, Design System, Integration (+14 more)

### Community 170 - "radius"
Cohesion: 0.11
Nodes (27): $type, $value, lg, sm, $type, $value, $type, $value (+19 more)

### Community 171 - "ui-styling: Tailwind customization"
Cohesion: 0.09
Nodes (22): @apply Directive, Best Practices, Color Customization, Complete Tailwind Config, Configuration Examples, Content Configuration, Custom Color Palette, Custom Font Sizes (+14 more)

### Community 172 - "notification.tsx"
Cohesion: 0.05
Nodes (59): FlipInput, SUBMISSION_STATUS_META, Notification(), PENDING_SKELETON_KEYS, ADR-0028, bellStatus(), confirmBusy(), initialsFromPerson() (+51 more)

### Community 173 - "Migration to pnpm"
Cohesion: 0.09
Nodes (22): CI/CD Migration, Configuration Migration, From Lerna, From npm, From npm Workspaces, From Yarn, From Yarn Workspaces, Gradual Migration (+14 more)

### Community 175 - "create-auth skill"
Cohesion: 0.10
Nodes (20): Auth UI Implementation, Client Config (auth-client.ts), Common Plugins, Create Auth Skill, Database Adapters, Database Migrations, Drizzle Config (`drizzle.config.ts`), Drizzle + PostgreSQL Setup (+12 more)

### Community 176 - "pnpm Store"
Cohesion: 0.08
Nodes (23): Check disk usage, Configuration, Disk Space Benefits, Global Virtual Store, Hard link issues (network drives, Docker), Hoisted Mode, How It Works, Isolated Mode (Default) (+15 more)

### Community 177 - "pf-stale-time-config: Set staleTime When Prefetching"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example: Global Default for SSR/Prefetch Apps, Good Example: staleTime on useQuery, pf-stale-time-config: Set staleTime When Prefetching, Priority: MEDIUM, The Problem Visualized

### Community 178 - "ssr-hydration-boundary: Wrap with HydrationBoundary"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example: Pages Router / Remix, Good Example: Remove Boilerplate in _app.tsx, Good Example: Server Components (App Router), Priority: HIGH, ssr-hydration-boundary: Wrap with HydrationBoundary

### Community 179 - "ctx-before-load: Extend Context in beforeLoad"
Cohesion: 0.22
Nodes (8): Bad Example, Context, ctx-before-load: Extend Context in beforeLoad, Execution Order, Explanation, Good Example, Good Example: Building Context Incrementally, Priority: LOW

### Community 180 - "ADR-0004: API verifies BetterAuth sessions via shared tables, not cookies"
Cohesion: 0.14
Nodes (24): BetterAuth Staff Auth, ADR-0004: API verifies BetterAuth sessions via shared tables, not cookies, Alternatives Considered, Consequences, Context, Decision, Shared Session Tables Token Verification, ADR-0005: Hourly slot grid with per-slot capacity (+16 more)

### Community 181 - "design: routing by task type"
Cohesion: 0.10
Nodes (19): Banner Design Tasks, Brand Identity Tasks, Component Creation, Corporate Identity Program Tasks, Design Routing Guide, Design System Migration, Icon Design Tasks, Implementation Tasks (+11 more)

### Community 182 - "v1-db-carry.test.ts"
Cohesion: 0.06
Nodes (32): ALL_PUBLIC_TABLES, AuditRun, baseScriptEnv(), blockedHas(), Blocker, blockerCodes(), CARRY_SCRIPT, CarryResult (+24 more)

### Community 183 - "ctx-dependency-injection: Use Context for Dependency Injection"
Cohesion: 0.22
Nodes (8): Bad Example, Context, ctx-dependency-injection: Use Context for Dependency Injection, Explanation, Good Example, Good Example: Invalidating on Context Change, Good Example: Passing React Hook Values, Priority: LOW

### Community 184 - "ui-styling: shadcn theming"
Cohesion: 0.10
Nodes (19): Base Color Presets, Best Practices, Color Customization, Color Format, Component Customization, CSS Variable System, Customize Styles, Customize Variants (+11 more)

### Community 186 - "vitest: core test API"
Cohesion: 0.10
Nodes (20): Async Tests, Basic Test, Benchmarks (v5), Concurrent Tests, Custom Test with Fixtures, Failing Tests, Focus Tests, Key Points (+12 more)

### Community 187 - "Mocking"
Cohesion: 0.09
Nodes (23): Async Timer Methods, Auto-advancing and Tick Modes, Auto-Cleanup with `using`, Auto-mock with Spy, Clearing Mocks, Conditional Mocking with vi.when (v5), Config Auto-Reset, Dynamic Mocking (vi.doMock) (+15 more)

### Community 188 - "package-cover-renditions.ts"
Cohesion: 0.06
Nodes (45): IMMUTABLE_CACHE_CONTROL, cleanupAttemptKeys(), COVER_WEBP_QUALITY, COVER_WIDTH_LADDER, CoverDerivation, CoverDerivationEnv, CoverDerivationFailure, CoverDerivationFailureReason (+37 more)

### Community 189 - "Better Auth Integration Guide"
Cohesion: 0.10
Nodes (19): Better Auth Integration Guide, CLI Commands, Client, Common Gotchas, Core Config Options, Database, Documentation Version, Email Flows (+11 more)

### Community 190 - "brand: asset organization"
Cohesion: 0.11
Nodes (18): Asset Entry (manifest.json), Asset Organization Guide, By Campaign, By Status, By Type, Cleanup Workflow, Components, Directory Structure (+10 more)

### Community 191 - "design: logo color psychology"
Cohesion: 0.11
Nodes (18): Accessibility Considerations, Analogous, Black, Blue, Color Combinations by Industry, Color Harmony Types, Complementary, Green (+10 more)

### Community 192 - "design: logo types & style guide"
Cohesion: 0.11
Nodes (18): 1. Wordmark (Logotype), 2. Lettermark (Monogram), 3. Pictorial Mark (Brand Mark), 4. Abstract Mark, 5. Mascot, 6. Emblem, 7. Combination Mark, Aesthetic Styles (+10 more)

### Community 193 - "pnpm CI/CD Setup"
Cohesion: 0.10
Nodes (20): Basic Setup, Best Practices Summary, Build Changed Packages Only, Cache the metadata cache too, Docker, --frozen-lockfile, GitHub Actions, GitLab CI (+12 more)

### Community 194 - "pnpm: patches"
Cohesion: 0.11
Nodes (18): allowUnusedPatches, Best Practices, Creating a Patch, List Patched Packages, Managing Patches, Multiple Packages / Workspaces, Patch Configuration, Patch fails to apply (+10 more)

### Community 195 - "AppType"
Cohesion: 0.04
Nodes (65): Env, envSchema, parseEnv(), ADR-0007, ADR-0021, AppType, addonServices, ADR-0006 (+57 more)

### Community 196 - "Root AGENTS.md conventions"
Cohesion: 0.10
Nodes (18): Agent skills, Commands, Current status of `pnpm test`, Directory Structure, Domain docs, Engineering Rules, graphify, Issue tracker (+10 more)

### Community 197 - "brand: consistency checklist"
Cohesion: 0.11
Nodes (17): Audit Frequency, Brand Consistency Checklist, Channel Audit, Collateral, Colors, Common Issues, Email, Imagery (+9 more)

### Community 198 - "design: CIP mockup prompts"
Cohesion: 0.11
Nodes (17): Apparel (Polo/T-Shirt), Base Prompt Structure, Business Card, CIP Mockup Prompt Engineering, Context Modifiers, Corporate Minimal, Deliverable-Specific Modifiers, Letterhead (+9 more)

### Community 199 - "design-system: semantic colors"
Cohesion: 0.11
Nodes (17): Accent, Applying Semantic Tokens, Background & Foreground, Border & Ring, Color Semantics, Dark Mode Overrides, Destructive, Interactive States (+9 more)

### Community 200 - "json"
Cohesion: 0.05
Nodes (22): test_sync_parses_bundled_starter_template(), build_cip_prompt(), check_logo_required(), generate_cip_set(), generate_with_nano_banana(), load_env(), load_logo_image(), main() (+14 more)

### Community 201 - "Override Patterns"
Cohesion: 0.10
Nodes (19): Basic Syntax, Common Use Cases, Convergence overrides, Debugging, Deduplicate Dependencies, Dependency-type selectors and wildcards, Fix Peer Dependency Issues, Hooks Alternative (+11 more)

### Community 202 - "pnpm: peer dependencies"
Cohesion: 0.11
Nodes (17): Adding Peer Dependencies via packageExtensions, Allow Multiple Major Versions, allowAny, allowedVersions, Auto-Install Peer Dependencies, Best Practices, Common Scenarios, Debugging Peer Dependencies (+9 more)

### Community 203 - "vitest: vi utilities"
Cohesion: 0.11
Nodes (18): Assertion Helpers — vi.defineHelper (4.1+), Conditional Mocking — vi.when (v5), Dynamic Mocking, Fake Timers, Global/Env Mocking, Global Mock Management, Hoisted Code, Key Points (+10 more)

### Community 204 - "vitest: describe API"
Cohesion: 0.11
Nodes (17): Basic Usage, Concurrent Suites, Describe API, describe.each, describe.for, Focus Suites, Hooks in Suites, Key Points (+9 more)

### Community 205 - "Code Coverage"
Cohesion: 0.11
Nodes (18): CI Integration, Code Coverage, Configuration, Coverage with Sharding, Ignoring Code, Istanbul, Istanbul, Key Points (+10 more)

### Community 206 - "ADR-0010: URL path versioning"
Cohesion: 0.15
Nodes (15): ADR-0006: Shared API client via Hono RPC type-sharing, called server-to-server only, Alternatives Considered, Consequences, Context, Decision, ADR-0006: Shared API client via Hono RPC type-sharing (server-to-server only), Hono RPC Shared API Client (packages/api-client), Server-Mediated Topology (browser -> own app -> api) (+7 more)

### Community 207 - "api-client tsconfig.build.json"
Cohesion: 0.13
Nodes (13): compilerOptions, declaration, declarationMap, noEmit, outDir, rootDir, exclude, extends (+5 more)

### Community 208 - "pnpm CLI Commands"
Cohesion: 0.09
Nodes (23): Cache (registry metadata), Clean / reproducible installs, dlx / pnx — run without installing, Filter patterns, Global packages (v11 isolated installs), Inspection / registry, Installation Commands, Key Points (+15 more)

### Community 209 - "tanstack-query: quick reference"
Cohesion: 0.12
Nodes (16): Caching (Prefix: `cache-`), Error Handling (Prefix: `err-`), Full Reference, How to Use, Infinite Queries (Prefix: `inf-`), Mutations (Prefix: `mut-`), Offline Support (Prefix: `offline-`), Parallel Queries (Prefix: `parallel-`) (+8 more)

### Community 210 - "tanstack-router: quick reference"
Cohesion: 0.12
Nodes (16): Code Splitting (Prefix: `split-`), Data Loading (Prefix: `load-`), Error Handling (Prefix: `err-`), Full Reference, How to Use, Navigation (Prefix: `nav-`), Preloading (Prefix: `preload-`), Quick Reference (+8 more)

### Community 211 - "tanstack-start: quick reference"
Cohesion: 0.12
Nodes (16): API Routes (Prefix: `api-`), Authentication (Prefix: `auth-`), Deployment (Prefix: `deploy-`), Environment (Prefix: `env-`), Error Handling (Prefix: `err-`), File Organization (Prefix: `file-`), Full Reference, How to Use (+8 more)

### Community 212 - "admin/src/lib/nav.ts"
Cohesion: 0.22
Nodes (14): NavGroup, navGroups, NavItem, NavTo, taxonomy, ADR-0018, ADR-0018, visibleNavGroups() (+6 more)

### Community 213 - "ShadcnInstaller"
Cohesion: 0.05
Nodes (3): main(), ShadcnInstaller, TestShadcnInstaller

### Community 214 - "50"
Cohesion: 0.67
Nodes (4): $type, $value, 50, 50

### Community 215 - "vitest/SKILL.md"
Cohesion: 0.21
Nodes (3): Advanced, Core, Features

### Community 216 - "Expect API"
Cohesion: 0.11
Nodes (18): Assertion Count, Asymmetric Matchers, Basic Assertions, Chai-Style Spy Assertions (4.1+), Conditional Mock Exhaustion (v5), Error Assertions, Expect API, `expect.unreachable` (+10 more)

### Community 217 - "Per-context CONTEXT docs"
Cohesion: 0.13
Nodes (12): Admin, Language, Availability decision (ADR-0005), API, Availability (ADR-0005), Language, Landing, Language (+4 more)

### Community 218 - "ADRs: TS 6 pin & tiered Biome"
Cohesion: 0.14
Nodes (17): ADR-0001: Pin TypeScript to ^6.0.3 and standardize on Biome for lint + format, Alternatives Considered, Biome Replaces ESLint + Prettier, Consequences, Context, Decision, ADR-0001: Pin TypeScript to ^6.0.3, standardize on Biome, Maximal Biome Ruleset (preset all + nursery) (+9 more)

### Community 219 - "800"
Cohesion: 0.67
Nodes (4): $type, $value, 800, 800

### Community 220 - "banner-design: sizes & styles"
Cohesion: 0.12
Nodes (15): 22 Art Direction Styles, Banner Sizes & Art Direction Styles Reference, Complete Banner Sizes, CTA Rules, Design Principles, Pinterest Research Queries, Print, Print Specs (+7 more)

### Community 221 - "design: banner sizes & styles"
Cohesion: 0.12
Nodes (15): 22 Art Direction Styles, Banner Sizes & Art Direction Styles Reference, Complete Banner Sizes, CTA Rules, Design Principles, Pinterest Research Queries, Print, Print Specs (+7 more)

### Community 222 - "icon/generate.py"
Cohesion: 0.11
Nodes (13): apply_color(), apply_viewbox_size(), extract_svgs(), generate_batch(), generate_icon(), generate_sizes(), load_env(), main() (+5 more)

### Community 223 - "fontSize"
Cohesion: 0.11
Nodes (20): $type, $value, $type, $value, $type, $value, $type, $value (+12 more)

### Community 224 - "pnpm Workspaces"
Cohesion: 0.11
Nodes (18): Best Practices, Converting from `workspaces`, Cross-project task graphs, Dependency-based Filtering, Example Project Structure, Execute commands, Filtering Packages, Install dependencies (+10 more)

### Community 225 - "pnpm Aliases"
Cohesion: 0.12
Nodes (15): Add multiple versions, Add with alias, Basic Syntax, Best Practices, CLI Usage, Combined with Overrides, Git and Local Aliases, Multiple Versions of Same Package (+7 more)

### Community 226 - "load-loader-deps: Define loaderDeps for Cache Control"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example, Good Example: With TanStack Query, How the Cache Key Works, load-loader-deps: Define loaderDeps for Cache Control, Priority: HIGH

### Community 227 - "padding-y"
Cohesion: 0.67
Nodes (4): padding-y, padding-y, $type, $value

### Community 228 - "Implementation Decisions"
Cohesion: 0.11
Nodes (18): Further Notes, Implementation Decisions, Milestone 6: Production Hardening & Observability (spec), Out of Scope, Problem Statement, Sequencing (workstream order; the ticket-cut pass slices precisely), Ship-time provisioning, topology, domains, secrets (#176 + the #129 carry), Solution (+10 more)

### Community 229 - "book.tsx"
Cohesion: 0.07
Nodes (47): ChoiceCard(), HourChip(), HourChipGrid(), RejectionCard(), StepProgress(), SummaryRail(), SummaryRailFrame(), BranchStripItem() (+39 more)

### Community 231 - "vitest: test environments"
Cohesion: 0.12
Nodes (15): Available Environments, Browser Mode (Separate from Environments), Configuration, CSS and Assets, Custom Environment, Environment with VM, Fixing External Dependencies, happy-dom Environment (+7 more)

### Community 232 - "Type Testing"
Cohesion: 0.12
Nodes (16): assertType, Branded Types, Configuration, Equality vs Matching, expectTypeOf API, Function Types, Generic Types, Key Points (+8 more)

### Community 233 - "Test Filtering"
Cohesion: 0.12
Nodes (17): By File Path, By Test Name, Changed Files, CLI Filtering, Combining Filters, Environment-based Filtering, Focus Tests (.only), Include/Exclude Patterns (+9 more)

### Community 234 - "home-composition.tsx"
Cohesion: 0.05
Nodes (63): CoverPanel(), initialsOf(), ErrorComponent(), FeaturedPlates(), subline(), ServiceImageCard(), HomeComposition(), HomeCompositionProps (+55 more)

### Community 235 - "design: CIP design reference"
Cohesion: 0.13
Nodes (14): CIP Brief (Start Here), CIP Design Reference, Commands, Deliverable Categories, Design Styles, Detailed References, Generate Mockups, HTML Presentation Features (+6 more)

### Community 236 - "design: icon design reference"
Cohesion: 0.13
Nodes (14): Available Styles, CLI Options, Commands, Generate Batch Variations, Generate Multiple Sizes, Generate Single Icon, Icon Categories, Icon Design Reference (+6 more)

### Community 237 - "design: slides copywriting"
Cohesion: 0.13
Nodes (14): AIDA (Attention-Interest-Desire-Action), Before-After-Bridge, Contrast Patterns, Copywriting Formulas, Core Formulas, Cost of Inaction, FAB (Features-Advantages-Benefits), Formula-to-Slide Mapping (+6 more)

### Community 238 - "slides: copywriting formulas"
Cohesion: 0.13
Nodes (14): AIDA (Attention-Interest-Desire-Action), Before-After-Bridge, Contrast Patterns, Copywriting Formulas, Core Formulas, Cost of Inaction, FAB (Features-Advantages-Benefits), Formula-to-Slide Mapping (+6 more)

### Community 239 - "org-file-based-routing: Prefer File-Based Routing for Conventions"
Cohesion: 0.22
Nodes (8): Bad Example, Bundler Setup, Context, Explanation, File Naming Conventions, Good Example, org-file-based-routing: Prefer File-Based Routing for Conventions, Priority: CRITICAL

### Community 240 - "org-pathless-layouts: Use Pathless Routes for Shared Layouts"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Directory Style, Explanation, Good Example, Multiple Pathless Layouts, org-pathless-layouts: Use Pathless Routes for Shared Layouts, Priority: CRITICAL

### Community 241 - "preload-stale-time: Configure Preload Stale Time"
Cohesion: 0.22
Nodes (8): Bad Example, Cache Time Comparison, Context, Explanation, Good Example: Built-In Cache Tuning, Good Example: With TanStack Query, preload-stale-time: Configure Preload Stale Time, Priority: MEDIUM

### Community 243 - "Global Constraints"
Cohesion: 0.14
Nodes (13): Global Constraints, Landing redesign prototype on the live catalog (#164) Implementation Plan, Recon state this plan starts from (verified live 2026-09-30, pre-plan), Task 0: Claim the ticket, cut the branch, bring up the stack, Task 1: Owner content intake, make the catalog judgeable (HITL), Task 2: The direction contract, one ratified POV before any composition, Task 3: Composition round 1, global chrome + branded NotFound + Error, Task 4: Composition round 2, home (+5 more)

### Community 244 - "Global Constraints"
Cohesion: 0.14
Nodes (13): Global Constraints, Not here, Self-review notes (plan-time), Task 1: branch + plan commit + the lever ruling posted to #307, Task 2: the cold-load probe script + the BEFORE arm (the mismatch census), Task 3: the seam, `primeCmsQueriesForClient` (TDD), Task 4: the nine route loaders swap to the client-only seam, Task 5: ADR-0028 + the progress bullet + the AGENTS.md floor line (+5 more)

### Community 245 - "Commands"
Cohesion: 0.12
Nodes (16): Command Line Interface, Commands, Common Options, Key Points, Package.json Scripts, Sharding for CI, `vitest`, `vitest bench` (+8 more)

### Community 246 - "vitest: lifecycle hooks"
Cohesion: 0.13
Nodes (14): Around Hooks, aroundAll, Basic Hooks, Cleanup Return Pattern, Concurrent Test Hooks, Extended Test Hooks, Hook Execution Order, Hook Timeout (+6 more)

### Community 247 - "Snapshot Testing"
Cohesion: 0.13
Nodes (15): Basic Snapshot, Concurrent Test Snapshots, Custom Serializers, Custom Snapshot Matchers (4.1+), Error Snapshots, File Snapshots, Inline Snapshots, Key Points (+7 more)

### Community 248 - "Appointment — customer's reserved time at a Branch for a Service Package"
Cohesion: 0.19
Nodes (20): CMS — content-management area of the admin site, Dashboard — appointment-management view filterable by Branch and Status, Deactivate — catalog action hiding a Service Package from the landing site, Fulfillable — an Appointment staff still need to act on, Add-on Service — optional paid extra (hairstyle, makeup) attached to an Appointment at booking, Appointment — customer's reserved time at a Branch for a Service Package, Availability — Slots of a Branch on a date, within Branch hours, with remaining Slot capacity, Branch — one of the studio's three physical photography locations (+12 more)

### Community 249 - "admin README: production build"
Cohesion: 0.13
Nodes (15): Adding A Route, Adding Links, API Routes, Building For Production, Data Fetching, Deploy to Cloudflare Workers, Linting & Formatting, Optional Configuration (+7 more)

### Community 250 - "Admin Testimonial Actions at 200% Text Implementation Plan"
Cohesion: 0.14
Nodes (12): Execution record (2026-12-12), Files, Global Constraints, Review Focus, Task 1: Cap the desktop identity column at `max-w-56`, Testimonials Table Truncation Implementation Plan, Admin Testimonial Actions at 200% Text Implementation Plan, File Map (+4 more)

### Community 251 - "Progress log & DB topology ADRs"
Cohesion: 0.12
Nodes (18): Consequences, Database connection topology, ADR-0007: Database connection topology, ADR-0011: Per-request database client, Alternatives Considered, Consequences, Context, Decision (+10 more)

### Community 252 - "Catalog docs: packages"
Cohesion: 0.13
Nodes (15): Basic Package (BP), Customize Package (CP-1), Customize Package (CP-2), Discounts & Promotions, Package A, Package B, Package C, Package D (+7 more)

### Community 253 - "Global Constraints"
Cohesion: 0.15
Nodes (12): Docs-audit rotation, the free set, implementation plan, Global Constraints, Not here, Self-review notes for the executor, Task 1: file the execution issue, Task 2: `docs/architecture.md`, rotate to current reality, Task 3: `docs/tech-stack.md`, rotate to current reality, Task 4: `AGENTS.md`, the migrations literal (+4 more)

### Community 254 - "DesignSystemGenerator"
Cohesion: 0.06
Nodes (13): DesignSystemGenerator, apply_decision_rules(), _object_without_duplicates(), parse_decision_rules(), _validate_action(), TestReasoningMatch, read_rows(), split_values() (+5 more)

### Community 255 - "banner-design skill overview"
Cohesion: 0.14
Nodes (13): Art Direction Styles (Top 10), Banner Design - Multi-Format Creative Banner System, Banner Size Quick Reference, Design Rules, Prerequisites, Security, Step 1: Gather Requirements (AskUserQuestion), Step 2: Research & Art Direction (+5 more)

### Community 256 - "brand: messaging framework"
Cohesion: 0.14
Nodes (13): Core Statements, Elevator Pitches, Framework Structure, Message Architecture, Message by Audience, Message Testing, Messaging Framework, Mission Statement (+5 more)

### Community 257 - "brand: voice framework"
Cohesion: 0.14
Nodes (13): Brand Voice Framework, Character Spectrum, Emotion Spectrum, Language Spectrum, Step 1: Define Personality Traits, Step 2: Create Voice Chart, Step 3: Context Adaptation, Tone Spectrum (+5 more)

### Community 258 - "brand: color extraction script"
Cohesion: 0.20
Nodes (11): calculateCompliance(), colorDistance(), displayPalette(), extractHexColors(), findNearestBrandColor(), fs, generateImageMagickCommand(), hexToRgb() (+3 more)

### Community 259 - "brand: asset validation script"
Cohesion: 0.25
Nodes (13): checkManifest(), formatBytes(), formatOutput(), fs, main(), parseFilename(), path, RULES (+5 more)

### Community 260 - "design: slides layout patterns"
Cohesion: 0.14
Nodes (13): Card Styles, Component Variants, CSS Structures, Feature Grid (3 columns), Layout Decision Flow, Layout Patterns, Layout Selection by Use Case, Metric Styles (+5 more)

### Community 261 - "design-system: Tailwind integration"
Cohesion: 0.14
Nodes (13): Animation Tokens, Base Layer, Button Example, Component Classes, CSS Variables Setup, Dark Mode Toggle, HSL Format Benefits, shadcn/ui Alignment (+5 more)

### Community 262 - "email & password best practices skill"
Cohesion: 0.14
Nodes (13): Callback URLs, Client Side Validation, Custom Hashing Algorithm, Email Verification Setup, Password Hashing, Password Requirements, Password Reset Flows, Quick Start (+5 more)

### Community 263 - "slides: layout patterns"
Cohesion: 0.14
Nodes (13): Card Styles, Component Variants, CSS Structures, Feature Grid (3 columns), Layout Decision Flow, Layout Patterns, Layout Selection by Use Case, Metric Styles (+5 more)

### Community 264 - "deploy-adapters: Choose Appropriate Deployment Adapter"
Cohesion: 0.18
Nodes (10): Adapter Comparison, Bad Example, Context, deploy-adapters: Choose Appropriate Deployment Adapter, Explanation, Good Example: Bun, Good Example: Cloudflare Workers, Good Example: Netlify (+2 more)

### Community 265 - "search-defaults: Provide Sensible Defaults for Search Params"
Cohesion: 0.22
Nodes (7): Bad Example, Context, Explanation, Good Example: With Valibot (Standard Schema — No Adapter Needed), Good Example: With Zod Adapter (Recommended), Priority: HIGH, search-defaults: Provide Sensible Defaults for Search Params

### Community 266 - "Landing Baseline Probe (#408) Implementation Plan"
Cohesion: 0.17
Nodes (12): Execution amendments (2026-12-19), File Map, Global Constraints, Landing Baseline Probe (#408) Implementation Plan, Review Focus, Settled Verification and Handoff, Task 1: Put the branch and this plan in a worktree, Task 2: Payload subcommand (+4 more)

### Community 267 - "vitest: concurrency"
Cohesion: 0.14
Nodes (14): Bail on Failure, CI Example (GitHub Actions), Concurrency & Parallelism, Concurrent Tests, File Parallelism, Isolation, Key Points, Max Concurrency (+6 more)

### Community 268 - "ADR template & domain-docs guide"
Cohesion: 0.16
Nodes (13): ADR-XXXX: <short, decision-oriented title>, Alternatives Considered, Consequences, Context, Decision, ADR Template, Before exploring, read these, CONTEXT-MAP.md + per-context CONTEXT.md (+5 more)

### Community 269 - "ADR-0008: Integration tests against real Postgres"
Cohesion: 0.15
Nodes (13): ADR-0003: Vitest 4 with a per-workspace config requirement, Alternatives Considered, Consequences, Context, Decision, ADR-0003: Vitest 4 per-workspace config requirement, Per-Workspace Vitest Config Requirement, ADR-0008: Integration tests against real Postgres (+5 more)

### Community 270 - "brand: update guide"
Cohesion: 0.15
Nodes (12): Color Presets, Examples, Files Modified, Important, Overview, Skills Used, Step 1: Gather Brand Input, Step 2: Update Brand Guidelines (+4 more)

### Community 271 - "design: logo design reference"
Cohesion: 0.15
Nodes (12): Available Styles, Color Psychology, Commands, Design Brief (Start Here), Detailed References, Generate Logo, Industry Defaults, Logo Design Reference (+4 more)

### Community 272 - "design-system: token architecture"
Cohesion: 0.15
Nodes (12): Categories, Dark Mode, File Organization, Layer 1: Primitive Tokens, Layer 2: Semantic Tokens, Layer 3: Component Tokens, Layer Overview, Migration from Flat Tokens (+4 more)

### Community 273 - "destructive"
Cohesion: 0.67
Nodes (3): destructive, $type, $value

### Community 274 - "Global Virtual Store, Git Worktrees, Global Packages & Shims"
Cohesion: 0.20
Nodes (9): Git worktrees for multi-agent development, Global packages (v11 isolated installs), Global virtual store, Global Virtual Store, Git Worktrees, Global Packages & Shims, Key Points, Limitations, Other package managers (v12), Project-aware global bins (v12) (+1 more)

### Community 275 - "search-type-inheritance: Leverage Parent Search Param Types"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example, Good Example: Global Search Params on Root, Preserving Inherited Params During Navigation, Priority: HIGH, search-type-inheritance: Leverage Parent Search Param Types

### Community 276 - "Projects"
Cohesion: 0.14
Nodes (14): Basic Projects Setup, Browser + Node Projects, Different Environments, Global Setup per Project, Key Points, Monorepo Pattern, Per-Project Pool & Isolation (v4), Project-Specific Dependencies (+6 more)

### Community 277 - "scripts"
Cohesion: 0.14
Nodes (14): scripts, build, create-staff, deploy, dev, fix, fix:unsafe, format (+6 more)

### Community 278 - "landing package.json scripts"
Cohesion: 0.15
Nodes (13): scripts, build, deploy, dev, fix, fix:unsafe, format, generate-routes (+5 more)

### Community 279 - "Global Constraints"
Cohesion: 0.15
Nodes (12): #294, The admin Gallery rail renders full-width below `lg`, implementation plan, Global Constraints, Not here, Self-review notes for the executor, Task 1: branch + plan commit, Task 2: the rendered repro (the "before" evidence, red), Task 3: the one-token fix (green), Task 4: the rendered verification (the "after" walk, the brief's acceptance criteria) (+4 more)

### Community 280 - "Global Constraints"
Cohesion: 0.15
Nodes (12): #306, The dev admin login form's submit never fires its handler, diagnosis plan, Global Constraints, Not here, Self-review notes for the executor, Task 1: branch + plan commit, Task 2: the live repro + the discrimination ladder (P0–P4), controller-run, no commit, Task 3: the one-variable dev-only bisect (P5) + local prod parity, controller-run, no commit, Task 4: the fork, fix or document (the evidence decides) (+4 more)

### Community 281 - "Tech stack doc"
Cohesion: 0.15
Nodes (13): Auth, Backend (`apps/api`), Data Layer, Email, Frontend (`apps/landing`, `apps/admin`), Monorepo, Observability, Provisioning Postgres (done 2026-08-31 — record of how it was done) (+5 more)

### Community 282 - "destructive-foreground"
Cohesion: 0.67
Nodes (3): destructive-foreground, $type, $value

### Community 283 - "muted"
Cohesion: 0.67
Nodes (3): muted, $type, $value

### Community 284 - "design-system: primitive tokens"
Cohesion: 0.17
Nodes (11): Border Radius, Color Scales, Gray Scale, Motion / Duration, Primary Colors (Blue), Primitive Tokens, Shadows, Spacing Scale (+3 more)

### Community 285 - "design-system: token validator"
Cohesion: 0.24
Nodes (11): extensions, formatReport(), fs, getFiles(), main(), parseArgs(), path, patterns (+3 more)

### Community 286 - "pnpm Hooks (.pnpmfile.mjs)"
Cohesion: 0.12
Nodes (15): afterAllResolved, beforePacking, Custom resolvers & fetchers (advanced), Delegating to built-in fetchers, Finders (pnpm list / why), Hook reference, Hooks vs Overrides, Key Points (+7 more)

### Community 287 - "tanstack-integration rule: SSR dehydrate/hydrate"
Cohesion: 0.17
Nodes (11): Bad Example, Context, Explanation, Good Example: Custom QueryClientProvider, Good Example: Modern SSR Integration, Good Example: Vite Configuration, Good Example: With Error and NotFound Components, Priority: CRITICAL (+3 more)

### Community 288 - "tanstack-integration: quick reference"
Cohesion: 0.17
Nodes (11): Additional SSR (Prefix: `ssr-`), Caching (Prefix: `cache-`), Data Flow (Prefix: `flow-`), Full Reference, How to Use, Quick Reference, Rule Categories by Priority, Setup (Prefix: `setup-`) (+3 more)

### Community 289 - "tanstack-query rule: network mode"
Cohesion: 0.17
Nodes (11): Bad Example, Context, Explanation, Good Example: Always Mode for Offline-First, Good Example: Default Online Mode with Offline UI, Good Example: Mutation Offline Queue, Good Example: Offline-First Mode, Good Example: Online Status Detection (+3 more)

### Community 290 - "tanstack-query rule: query persistence"
Cohesion: 0.17
Nodes (11): Bad Example, Context, Explanation, Good Example: Async Persistence with IndexedDB, Good Example: Basic Persistence with localStorage, Good Example: Handling Restoration Loading, Good Example: React Native with AsyncStorage, Good Example: Selective Persistence (+3 more)

### Community 291 - "tanstack-query rule: cancellation"
Cohesion: 0.17
Nodes (11): Bad Example, Context, Explanation, Good Example: Custom Cancellable Promise, Good Example: In Mutations (Before Optimistic Update), Good Example: Manual Cancellation, Good Example: Using AbortSignal with Fetch, Good Example: With Axios (+3 more)

### Community 292 - "tanstack-router rule: default options"
Cohesion: 0.17
Nodes (11): Bad Example, Context, Explanation, Good Example: DefaultCatchBoundary Component, Good Example: DefaultNotFound Component, Good Example: Full Configuration, Good Example: Route-Level Overrides, Good Example: With Pending Component (+3 more)

### Community 293 - "tanstack-router rule: search serializers"
Cohesion: 0.17
Nodes (11): Bad Example, Context, Explanation, Good Example: Base64 for Complex State, Good Example: Hybrid Approach, Good Example: Using JSURL for Compact URLs, Good Example: Using qs for Nested Objects, Good Example: Using query-string for Flat Params (+3 more)

### Community 294 - "tanstack-start rule: API routes"
Cohesion: 0.17
Nodes (11): api-routes: Create Server Routes for External Consumers, Bad Example, Context, Explanation, Good Example: Basic Server Route, Good Example: RESTful Resource with Dynamic Params, Good Example: Using createHandlers for Handler-Specific Middleware, Good Example: Webhook Handler (+3 more)

### Community 295 - "tanstack-start rule: env functions"
Cohesion: 0.17
Nodes (11): Bad Example, Context, env-functions: Use Environment Functions for Configuration, Environment Variable Checklist, Explanation, Good Example: Environment-Specific Behavior, Good Example: Feature Flags via Environment, Good Example: Public vs Private Config (+3 more)

### Community 296 - "tanstack-start rule: hydration safety"
Cohesion: 0.17
Nodes (11): Bad Example, Common Hydration Mismatch Causes, Context, Debugging Hydration Errors, Explanation, Good Example: Client-Only Components, Good Example: Consistent Server/Client Rendering, Good Example: Handling Time Zones (+3 more)

### Community 297 - "ssr-prerender: Configure Static Prerendering and ISR"
Cohesion: 0.17
Nodes (11): Bad Example, Cache-Control Directives, Context, Explanation, Good Example: Hybrid Static/Dynamic, Good Example: ISR with Cache Headers, Good Example: On-Demand Revalidation via Server Route, Good Example: Per-Page Prerender Config (+3 more)

### Community 298 - "split-auto-splitting: Enable autoCodeSplitting When Possible"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Customizing Split Groups, Explanation, Good Example, Per-Route Overrides, Priority: MEDIUM, split-auto-splitting: Enable autoCodeSplitting When Possible

### Community 299 - "auth-cookie-security: Configure Secure Cookie Settings"
Cohesion: 0.22
Nodes (8): auth-cookie-security: Configure Secure Cookie Settings, Bad Example, Context, Cookie Security Settings Reference, Explanation, Good Example, Good Example: Session Operations, Priority: HIGH

### Community 300 - "err-not-found: Handle Not-Found Scenarios"
Cohesion: 0.22
Nodes (8): Bad Example, Context, err-not-found: Handle Not-Found Scenarios, Explanation, Good Example, Good Example: Not-Found in beforeLoad, Good Example: Targeting a Specific Route, Priority: MEDIUM

### Community 303 - "Verified pre-plan facts (probed against the real workspace 2026-09-10)"
Cohesion: 0.18
Nodes (10): Global Constraints, M2 Close-out, end-to-end verification + docs (#48) Implementation Plan, Self-Review (against issue #48 + the M2 spec), Task 1: Extend the verification harness (recipient email + notes + id tail; new Resend evidence script), Task 2: The live end-to-end gate (bookings + DB confirm + email evidence), Task 3: ADR-0013, the generalized-appointment model, Task 4: ADR-0014, the email send topology, Task 5: Docs close-out, progress.md refresh + the last plan.md tick (+2 more)

### Community 304 - "Global Constraints"
Cohesion: 0.15
Nodes (12): #310, the deployed-teaser cold-isolate hydration census, plan, Global Constraints, Not here, Self-review notes (plan-time), Task 1: branch + plan commit, Task 2: the census ruling comment on #310, Task 3: the BEFORE census (two passes) + the decision gate, Task 4: Phase B, the seam, the nine loaders, the docs (the preserved plan's Tasks 3–5, the pinned deltas) (+4 more)

### Community 305 - "v1-db-media-copy.mjs"
Cohesion: 0.14
Nodes (31): applyMediaCopy(), blockedResult(), buildMediaInventoryFromRows(), createDestinationStore(), createReadOnlySourceStore(), dryRunMediaCopy(), emit(), ENV (+23 more)

### Community 306 - "brand: visual identity"
Cohesion: 0.18
Nodes (10): Color Palette, Colors, Core Visual Elements, Logo, Logo, Quick Checks, Typography, Typography (+2 more)

### Community 307 - "brand: context injection script"
Cohesion: 0.31
Nodes (10): extractColorsFromTable(), extractCoreAttributes(), extractHexColors(), extractImageStyle(), extractTypography(), extractVoice(), fs, generatePromptAddition() (+2 more)

### Community 308 - "design: CIP style guide"
Cohesion: 0.18
Nodes (10): Bold Dynamic, CIP Design Style Guide, Classic Traditional, Color Psychology, Corporate Minimal, Fresh Modern, Luxury Premium, Modern Tech (+2 more)

### Community 309 - "design-system: token embedding"
Cohesion: 0.17
Nodes (8): args, fs, minimal, MINIMAL_TOKENS, path, projectRoot, tokensPath, wrapStyle

### Community 310 - "pnpm Configuration"
Cohesion: 0.15
Nodes (12): Environment variables, Global configuration (config.yaml), Key Points, Notable settings that changed names, .npmrc — authentication only, Package Manager / Runtime pinning (package.json), Per-project settings in a workspace (packageConfigs), pnpm Configuration (+4 more)

### Community 311 - "pnpm Catalogs"
Cohesion: 0.15
Nodes (12): Adding to a catalog from the CLI, Basic Usage, Benefits, Best Practices, Catalog vs Overrides, Keeping overrides in sync with a catalog, Migration from Overrides, Named Catalogs (+4 more)

### Community 312 - "pnpm Supply-Chain Security"
Cohesion: 0.14
Nodes (13): Approving builds, Block exotic transitive sources, Build-script approval (allowBuilds), Escape hatch (dangerous), Key Points, Lockfile integrity, Lockfile scanners: two-document lockfile, Minimum release age (+5 more)

### Community 313 - "tanstack-integration rule: single cache source"
Cohesion: 0.18
Nodes (10): Bad Example, Cache Comparison, cache-single-source: Let TanStack Query Manage Caching, Context, Explanation, Good Example, Good Example: Coordinated Caching Config, Good Example: Preload Still Works (+2 more)

### Community 314 - "tanstack-query rule: placeholder data"
Cohesion: 0.18
Nodes (10): Bad Example, cache-placeholder-vs-initial: Understand Placeholder vs Initial Data, Comparison Table, Context, Explanation, Good Example: Combining Both, Good Example: initialData for Known Good Data, Good Example: keepPreviousData Pattern (+2 more)

### Community 315 - "tanstack-query rule: infinite page params"
Cohesion: 0.18
Nodes (10): Accessing Flattened Data, Bad Example, Context, Explanation, Good Example: Bi-directional Pagination, Good Example: Cursor-Based Pagination, Good Example: Offset-Based Pagination, Good Example: With Total Count (+2 more)

### Community 316 - "tanstack-query rule: select transform"
Cohesion: 0.18
Nodes (10): Bad Example, Context, Explanation, Good Example, Good Example: Picking Single Item from List, Good Example: Selecting Specific Fields, Good Example: Stable Select with useCallback, perf-select-transform: Use Select to Transform and Filter Data (+2 more)

### Community 317 - "migrateDatabase"
Cohesion: 0.10
Nodes (21): Task 1: `packages/db`, branches gain the nullable `cover_image_key` + migration 0010, File Map, Global Constraints, Live execution record (2026-12-26), Review Focus, Settled Verification and Handoff, Task 1: Pin the guards and the read-only dry-run planner, Task 2: Build the guarded target upgrade and the gated DB carry (18 tables, one staff user) (+13 more)

### Community 318 - "tanstack-router rule: ensureQueryData"
Cohesion: 0.18
Nodes (10): Bad Example, Context, ensureQueryData vs prefetchQuery vs fetchQuery, Explanation, Good Example, Good Example: Dependent Queries, Good Example: Multiple Parallel Queries, load-ensure-query-data: Use ensureQueryData with TanStack Query (+2 more)

### Community 319 - "tanstack-router rule: parallel loading"
Cohesion: 0.18
Nodes (10): Bad Example, Context, Explanation, Good Example: Parallel in Single Loader, Good Example: Parallel Nested Routes, Good Example: Streaming Non-Critical Data, Good Example: With TanStack Query, load-parallel: Leverage Parallel Route Loading (+2 more)

### Community 320 - "tanstack-router rule: Link component"
Cohesion: 0.18
Nodes (10): Bad Example, Context, Explanation, Good Example, Good Example: With Active States, Good Example: With Preloading, Good Example: With Search Params, nav-link-component: Prefer Link Component for Navigation (+2 more)

### Community 321 - "tanstack-router rule: route masks"
Cohesion: 0.18
Nodes (10): Bad Example, Context, Explanation, Good Example: Programmatic Navigation with Mask, Good Example: Route Masks for Modal, Good Example: Unmask on Interaction, Good Example: With Search Params, nav-route-masks: Use Route Masks for Modal URLs (+2 more)

### Community 322 - "tanstack-router rule: virtual routes"
Cohesion: 0.18
Nodes (10): Bad Example, Context, Decision Guide, Explanation, Good Example: File Structure with Virtual Routes, Good Example: Generated Route Tree, Good Example: Let Virtual Routes Handle It, Good Example: When You DO Need Main Route File (+2 more)

### Community 323 - "primary-foreground"
Cohesion: 0.67
Nodes (3): primary-foreground, $type, $value

### Community 324 - "tanstack-start rule: request middleware"
Cohesion: 0.18
Nodes (10): Bad Example, Context, Explanation, Good Example: Authentication Middleware, Good Example: Global Middleware Configuration, Good Example: Logging Middleware, Good Example: Rate Limiting Middleware, Middleware Execution Order (+2 more)

### Community 325 - "tanstack-start rule: streaming SSR"
Cohesion: 0.18
Nodes (10): Bad Example, Context, Explanation, Good Example: Error Boundaries with Streaming, Good Example: Nested Suspense Boundaries, Good Example: Progressive Enhancement, Good Example: Stream Non-Critical Content, Priority: MEDIUM (+2 more)

### Community 326 - "err-redirects: Use Redirects Appropriately"
Cohesion: 0.22
Nodes (8): Bad Example, Context, err-redirects: Use Redirects Appropriately, Explanation, Good Example, Good Example: External Redirects, Good Example: Handling Redirects in try/catch, Priority: MEDIUM

### Community 327 - "ring"
Cohesion: 0.67
Nodes (3): ring, $type, $value

### Community 328 - "secondary-foreground"
Cohesion: 0.67
Nodes (3): secondary-foreground, $type, $value

### Community 329 - "brand skill overview"
Cohesion: 0.20
Nodes (9): Brand, Brand Sync Workflow, Quick Start, References, Routing, Scripts, Subcommands, Templates (+1 more)

### Community 330 - "design: slide strategies"
Cohesion: 0.20
Nodes (9): Common Structures, Duarte Sparkline Pattern, Matching Strategy to Context, Product Demo (6 slides), Sales Pitch (9 slides), Search Commands, Slide Strategies, Strategy Selection (+1 more)

### Community 331 - "white"
Cohesion: 0.67
Nodes (3): white, $type, $value

### Community 332 - "design-system: component tokens"
Cohesion: 0.20
Nodes (9): Alert Tokens, Badge Tokens, Button Tokens, Card Tokens, Component Tokens, Dialog/Modal Tokens, Input Tokens, Table Tokens (+1 more)

### Community 333 - "design-system: token generator"
Cohesion: 0.36
Nodes (9): flattenTokens(), fs, generateCSS(), generateTailwind(), main(), parseArgs(), path, resolveReference() (+1 more)

### Community 334 - "Product — Sevendays (studio-wide record)"
Cohesion: 0.07
Nodes (25): Capabilities and Constraints, Operating Context, Platform, Product, Admin (staff site), Product Principles, Product Purpose, Users, Accessibility & Inclusion (+17 more)

### Community 335 - "pnpm Config Dependencies"
Cohesion: 0.17
Nodes (11): Auto-loaded plugins, Constraints, Declaring config dependencies, Import hook logic from a shared package, Key Points, pnpm Config Dependencies, Registry and security, Share patch files (+3 more)

### Community 336 - "slides: slide strategies"
Cohesion: 0.20
Nodes (9): Common Structures, Duarte Sparkline Pattern, Matching Strategy to Context, Product Demo (6 slides), Sales Pitch (9 slides), Search Commands, Slide Strategies, Strategy Selection (+1 more)

### Community 337 - "tanstack-integration rule: loader + query"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Data Flow Summary, Explanation, flow-loader-query-pattern: Use Loaders with ensureQueryData, Good Example, Good Example: Optional Prefetch with Non-Critical Data, Good Example: Parallel Data Loading (+1 more)

### Community 338 - "tanstack-query rule: mutation state"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, Filters Reference, Good Example, Good Example: Optimistic UI in Separate Component, Good Example: Track Specific Mutations, mut-mutation-state: Use useMutationState for Cross-Component Mutation Tracking (+1 more)

### Community 339 - "tanstack-query rule: optimistic updates"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, Good Example: Optimistic Create with Temporary ID, Good Example: Via Cache Manipulation, Good Example: Via UI Variables (Simpler), mut-optimistic-updates: Implement Optimistic Updates for Responsive UI, Priority: HIGH (+1 more)

### Community 340 - "tanstack-query rule: useQueries"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, Good Example, Good Example: Dependent Parallel Queries, Good Example: With Combine Option, Good Example: With Suspense, parallel-use-queries: Use useQueries for Dynamic Parallel Queries (+1 more)

### Community 341 - "tanstack-query rule: intent prefetch"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, Good Example, Good Example: Prefetch with Delay, Good Example: With TanStack Router, pf-intent-prefetch: Prefetch on User Intent (Hover, Focus), Prefetch Triggers (+1 more)

### Community 342 - "tanstack-router rule: root context"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Context vs. Loader Data, ctx-root-context: Define Context at Root Route, Explanation, Extending Context with beforeLoad, Good Example, Good Example: Auth-Protected Routes (+1 more)

### Community 343 - "tanstack-router rule: route loaders"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, Good Example, Good Example: With Parameters, Good Example: With TanStack Query, load-use-loaders: Use Route Loaders for Data Fetching, Loader Context Properties (+1 more)

### Community 344 - "tanstack-router rule: preload on intent"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, Good Example, Good Example: With TanStack Query Integration, preload-intent: Enable Intent-Based Preloading, Preload Options, Preload Strategies (+1 more)

### Community 345 - "tanstack-router rule: search validation"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, Good Example: Manual Validation, Good Example: With Valibot, Good Example: With Zod, Priority: HIGH, search-validation: Always Validate Search Params (+1 more)

### Community 346 - "tanstack-router rule: lazy routes"
Cohesion: 0.20
Nodes (9): Automatic Code Splitting, Bad Example, Context, Explanation, Good Example, Priority: MEDIUM, split-lazy-routes: Use .lazy.tsx for Code Splitting, Using getRouteApi in Lazy Components (+1 more)

### Community 347 - "tanstack-router rule: useParams from"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, Good Example, Priority: CRITICAL, ts-use-from-param: Use `from` Parameter for Type Narrowing, Using getRouteApi for Code-Split Components, Using Route.fullPath for Type Safety (+1 more)

### Community 348 - "tanstack-start rule: auth protection"
Cohesion: 0.20
Nodes (9): auth-route-protection: Protect Routes with beforeLoad, Bad Example, Context, Explanation, Good Example: Conditional Content Based on Auth, Good Example: Preserving Redirect URL, Good Example: Role-Based Access, Good Example: Route-Level Protection (+1 more)

### Community 349 - "tanstack-start rule: session management"
Cohesion: 0.20
Nodes (9): auth-session-management: Implement Secure Session Handling, Bad Example, Context, Explanation, Good Example: Full Authentication Flow, Good Example: Secure Session Cookie, Good Example: Session with Role-Based Access, Priority: HIGH (+1 more)

### Community 350 - "tanstack-start rule: file separation"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, File Convention Summary, file-separation: Separate Server and Client Code, Good Example: Clear Separation, Good Example: Environment Variables, Good Example: Using in Components (+1 more)

### Community 351 - "tanstack-start rule: createServerFn"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, Good Example, Good Example: GET Function for Data Fetching, Good Example: With Context and Dependencies, Key Benefits, Priority: CRITICAL (+1 more)

### Community 352 - "tanstack-start rule: input validation"
Cohesion: 0.20
Nodes (9): Bad Example, Context, Explanation, Good Example: Complex Validation, Good Example: Transform and Refine, Good Example: With Zod Validation, Priority: CRITICAL, sf-input-validation: Always Validate Server Function Inputs (+1 more)

### Community 354 - "viewer.ts"
Cohesion: 0.05
Nodes (50): PhotoViewer(), paginateTestimonials(), TESTIMONIAL_PAGE_SIZE, spanFor(), COVER_CAROUSEL, COVER_RENDER, coverSlides(), GALLERY_ALT_FALLBACK (+42 more)

### Community 355 - "vitest: context & fixtures"
Cohesion: 0.20
Nodes (10): Built-in Context, Composing & Hooks, Custom Fixtures — Builder Pattern (4.1+, recommended), Fixture Options, Fixture Scopes (3.2+), Injected Fixtures (per-project values), Key Points, Object Syntax (Playwright-compatible) (+2 more)

### Community 356 - "reel-upload.ts"
Cohesion: 0.22
Nodes (13): HOME_REEL_MAX_FRAMES, isJpegSignature(), JPEG_SIGNATURE_PREFIX, REEL_JPEG_SIGNATURE_ERROR, reelFileError(), ReelFileSelection, reelFileSelectionError(), reelFileSignatureError() (+5 more)

### Community 357 - "Draft: v2 offer sheet prototype"
Cohesion: 0.22
Nodes (8): How we proceed, Part A: the sheet draft (client-facing), Part B: boundary ledger (owner-facing; NEVER part of the sheet), PROTOTYPE: v2 offer sheet draft (throwaway), Sevendays Photography: Online Booking, What it looks like when it's done, What's included, What you saw in the demo

### Community 358 - "v1 picks runbook"
Cohesion: 0.14
Nodes (13): Conflict policy on transformed surfaces, Content pass: what never enters `v1` even on a v1-path, Executing a PICK, Executing a SPLIT, Fallback: the squashed snapshot, Path pass: `scripts/v1-triage.mjs`, The locks: after every push, The loop: on every squash merge to main (+5 more)

### Community 359 - "Product requirements doc"
Cohesion: 0.20
Nodes (10): Admin site (`apps/admin`), Landing site (`apps/landing`), Out of Scope for V1 (future), Problem, Product Requirements — Sevendays, Shared / platform, Success Criteria, User Stories (+2 more)

### Community 360 - "Global Constraints"
Cohesion: 0.15
Nodes (12): Global Constraints, M7 ticket 14, M7 close-out: owner demo, exit verification, the two redesign picks, docs rotation (#225) Implementation Plan, Recon state this plan starts from (verified live 2026-11-05, pre-plan), Task 1: Branch cut, Step-0 verification, baseline floors, Task 2: The #223 v1 pick, landing redesign I on v1 (`29b4872`), Task 3: The #224 v1 pick, landing redesign II on v1 (`8e21d76`) + the superset check, Task 5: `e2e/visual/`, the redesign visual suite (teaser, both themes), Task 6: The M7 SDD deferred-minors sweep, dispositions land in-repo (+4 more)

### Community 361 - "File Structure"
Cohesion: 0.17
Nodes (11): E2E Visual Tall-Viewport Capture Implementation Plan (#255), File Structure, Global Constraints, Task 1: The Reveal seam, `data-reveal` / `data-shown` on the shared wrapper, Task 2: The spec's tall-viewport settle chain, Task 3: The e2e README, the mechanics section carries the new ordering, Task 4: The repo gates, the code PR, the teaser-redeploy probe, Task 5: The re-baseline, all 16, on intent, on `visual/255` (+3 more)

### Community 362 - "Global Constraints"
Cohesion: 0.17
Nodes (11): Global Constraints, M8 ticket 01, Region placement of the api worker, implementation plan, Not here, Self-review notes for the executor, Task 1: the `[placement]` block + dry-run proof, Task 2: ADR-0026 + the progress.md bullet, Task 3: gates, push, PR, merge, watch the CI deploy, Task 4: live verification, `cf-placement` (agent-only) (+3 more)

### Community 363 - "admin-gallery.ts"
Cohesion: 0.07
Nodes (65): adminGalleryCategories, adminTestimonials, galleryPhotos, AdminDeleteFailure, AdminDeleteResult, blocked(), deleteAdminAddonService(), deleteAdminAttire() (+57 more)

### Community 364 - "migrateDatabase"
Cohesion: 0.08
Nodes (17): fail(), failures, pass(), sql, violations(), sql, ADR-0007, parsed (+9 more)

### Community 365 - "brand: tokens sync script"
Cohesion: 0.29
Nodes (8): adjustBrightness(), { execFileSync }, extractColorsFromMarkdown(), fs, generateColorScale(), main(), path, updateDesignTokens()

### Community 366 - "css"
Cohesion: 0.67
Nodes (3): css, parser, tailwindDirectives

### Community 367 - "tanstack-integration rule: QueryClient context"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example: Modern Router Setup, Good Example: Root Route with Context, Good Example: Testing with Mock QueryClient, Priority: CRITICAL, setup-query-client-context: Pass QueryClient Through Router Context

### Community 368 - "tanstack-query rule: gcTime"
Cohesion: 0.22
Nodes (8): Bad Example, cache-gc-time: Configure gcTime for Inactive Query Retention, Context, Explanation, Good Example, Priority: CRITICAL, Recommended gcTime Values, Understanding gcTime vs staleTime

### Community 369 - "tanstack-query rule: error boundaries"
Cohesion: 0.22
Nodes (8): Bad Example, Context, err-error-boundaries: Use Error Boundaries with useQueryErrorResetBoundary, Error Boundary Placement Strategy, Explanation, Good Example, Good Example: With TanStack Router, Priority: HIGH

### Community 370 - "tanstack-query rule: invalidation"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example, mut-invalidate-queries: Always Invalidate Related Queries After Mutations, Pattern: Invalidate or Update Directly, Pattern: Mutation with Variables Access, Priority: HIGH

### Community 371 - "tanstack-query rule: SSR dehydration"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example: Manual SSR Setup, Good Example: Next.js App Router, Good Example: TanStack Start/Router, Priority: MEDIUM, ssr-dehydration: Use Dehydrate/Hydrate Pattern for SSR

### Community 372 - "tanstack-router rule: register router"
Cohesion: 0.22
Nodes (8): Bad Example, Benefits of Registration, Context, Explanation, File-Based Routing Setup, Good Example, Priority: CRITICAL, ts-register-router: Register Router Type for Global Inference

### Community 373 - "mw-composability: Compose Middleware Effectively"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example: Composable Middleware Chain, Good Example: Global Middleware in start.ts, Good Example: Middleware for Server Routes, mw-composability: Compose Middleware Effectively, Priority: HIGH

### Community 374 - "Global Constraints"
Cohesion: 0.17
Nodes (11): #309, the testimonials sortable's div-in-tbody, fix plan, Global Constraints, Not here, Self-review notes for the executor, Task 1: branch + plan commit, Task 2: stack up + the BEFORE arm, the probe must see the defect (no commit), Task 3: the fix, the desktop DndContext wraps the `<Table>` (one commit), Task 4: the AFTER arm + the full gate (no commit) (+3 more)

### Community 375 - "Configuration"
Cohesion: 0.18
Nodes (11): Basic Setup, Common Options, Conditional Configuration, Configuration, Key Points, Merging Configs, Projects (Monorepos), Using with Existing Vite Config (+3 more)

### Community 376 - "vitest: reporters"
Cohesion: 0.22
Nodes (8): Blob & Merge (CI/sharding), Built-in Reporters, Default Selection, HTML Report (v5 paths), JUnit Templating, Key Points, Output Files, Reporters

### Community 377 - "v1-db-media-copy.test.ts"
Cohesion: 0.15
Nodes (16): applyWithGate(), bytesOf(), createFakeS3(), DIRECTION, expectCountsOnly(), FakeObject, FakeS3Options, forbiddenValues() (+8 more)

### Community 378 - "Architecture doc"
Cohesion: 0.22
Nodes (9): Architecture, Auth (planned, not yet wired up), Data Flow: Booking a Shoot, Deployment Targets, Media Storage, Module Boundaries, Observability, System Overview (+1 more)

### Community 379 - "Spec hub: M1 data layer"
Cohesion: 0.22
Nodes (8): Further Notes, Implementation Decisions, Milestone 1 — Real Data Layer (spec), Out of Scope, Problem Statement, Solution, Testing Decisions, User Stories

### Community 380 - "Spec hub: M2 preflight"
Cohesion: 0.22
Nodes (8): Further Notes, Implementation Decisions, Out of Scope, Problem Statement, Solution, Spec: M2 pre-flight — shared API client (`@sevendays/api-client`) + TanStack Query wiring, Testing Decisions, User Stories

### Community 381 - "Spec hub: error seam"
Cohesion: 0.22
Nodes (8): Further Notes, Implementation Decisions, Out of Scope, Problem Statement, Solution, Spec: One acquisition/error seam for the API (architecture review, candidate D), Testing Decisions, User Stories

### Community 382 - "Spec hub: row shaping"
Cohesion: 0.22
Nodes (8): Further Notes, Implementation Decisions, Out of Scope, Problem Statement, Solution, Spec: One catalog row-shaping module, three consumers (architecture review, candidate C), Testing Decisions, User Stories

### Community 383 - "Spec hub: intake deepening"
Cohesion: 0.22
Nodes (8): Further Notes, Implementation Decisions, Out of Scope, Problem Statement, Solution, Spec: Deepen the Appointment intake module, Testing Decisions, User Stories

### Community 384 - "Spec hub: read-stitch"
Cohesion: 0.22
Nodes (8): Further Notes, Implementation Decisions, Out of Scope, Problem Statement, Solution, Spec: Extract the read-stitch module (architecture review, candidate B), Testing Decisions, User Stories

### Community 385 - "testEnv"
Cohesion: 0.05
Nodes (42): mutations(), byEvt(), parse(), testEnv(), loadGalleryFixtures(), stubRateLimiter(), adminGet(), AdminReelBody (+34 more)

### Community 387 - "users-tab.tsx"
Cohesion: 0.05
Nodes (67): AUDIT_ACTION_BADGE_CLASSES, FilterSelect(), InclusionEditorRow(), GuardedRowAction(), PENDING_ROW_KEYS, sessionWhen(), userAgentLine(), UsersTab() (+59 more)

### Community 389 - "TestWebStackFreshness"
Cohesion: 0.05
Nodes (7): _rows(), TestNativeDesktopStackFreshness, TestFixtureValidation, TestMetricMath, TestThresholdGate, _rows(), TestWebStackFreshness

### Community 390 - "@sevendays/db overview refs"
Cohesion: 0.32
Nodes (6): @sevendays/db — Drizzle schema + client (live Supabase, migrations 0000+0001 applied, catalog seeded), @sevendays/types — Zod schemas + inferred types, shared across all apps, db:generate then db:migrate for schema changes, db service — postgres:17, POSTGRES_DB sevendays_test, port 5432, pg_isready healthcheck, @sevendays/types (Zod) + @sevendays/db (Drizzle) define the shared entities, postgres service — postgres:17, POSTGRES_DB sevendays_test, port 5432, TEST_DATABASE_URL

### Community 391 - "tanstack-query rule: targeted invalidation"
Cohesion: 0.25
Nodes (7): Bad Example, cache-invalidation: Use Targeted Invalidation Over Broad Patterns, Context, Explanation, Good Example, Invalidation Patterns, Priority: CRITICAL

### Community 392 - "tanstack-query rule: staleTime"
Cohesion: 0.25
Nodes (7): Bad Example, cache-stale-time: Set Appropriate staleTime Based on Data Volatility, Context, Explanation, Good Example, Priority: CRITICAL, Recommended staleTime Values

### Community 393 - "tanstack-query rule: key factories"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example, Priority: CRITICAL, qk-factory-pattern: Use Query Key Factories for Complex Applications, Query Options Factory Pattern

### Community 394 - "tanstack-query rule: hierarchical keys"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example, Priority: CRITICAL, qk-hierarchical-organization: Organize Keys Hierarchically, Recommended Hierarchy Pattern

### Community 395 - "tanstack-query rule: serializable keys"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example, Priority: CRITICAL, qk-serializable: Ensure All Key Parts Are JSON-Serializable, Serializable Types

### Community 396 - "api-client/src/routes/admin.ts"
Cohesion: 0.03
Nodes (97): Task 2: Wrapper extensions + the binary thumb seam (`packages/api-client`), Task 4: `packages/api-client`, the nine `remove()` wrappers + loopback coverage (TDD), ADR-0006, adminHomeReel(), AdminRpc, adminSiteSettings(), CreateAddonArgs, CreateAdminAddonEndpoint (+89 more)

### Community 397 - "Progress log hub"
Cohesion: 0.25
Nodes (8): Current Milestone: 1 — Real Data Layer (complete — exit criteria verified live 2026-09-02; next up: Milestone 2 pre-flight, issue #1), Gate status (all verified live on 2026-08-30), Immediate Next Steps (in order), Known Gaps / Not Yet Done, Milestone 1 gate (verified live 2026-09-02 on feat/m1.5-exit-verification), Notes for Future Sessions, Progress, What Exists

### Community 399 - "M5 Ticket 04, Public Reads + Trim Rules Implementation Plan"
Cohesion: 0.14
Nodes (23): servicePackages, ADR-0006, fetchAddonEntries(), getAppointmentWithAddons(), groupChildren(), assemblePackageRead(), fetchPublicComposition(), getActivePackageWithInclusionsBySlug() (+15 more)

### Community 400 - "design: slides reference"
Cohesion: 0.29
Nodes (6): Key Features, Knowledge Base, Slides Reference, Usage, When to Use, Workflow

### Community 401 - "design: HTML slide template"
Cohesion: 0.29
Nodes (6): Animation Classes, Background Images, Base Structure, Chart.js Integration, CSS Variables Reference, HTML Slide Template

### Community 402 - "slides: HTML template"
Cohesion: 0.29
Nodes (6): Animation Classes, Background Images, Base Structure, Chart.js Integration, CSS Variables Reference, HTML Slide Template

### Community 403 - "tanstack-query rule: array keys"
Cohesion: 0.29
Nodes (6): Bad Example, Context, Explanation, Good Example, Priority: CRITICAL, qk-array-structure: Always Use Arrays for Query Keys

### Community 404 - "tanstack-query rule: key dependencies"
Cohesion: 0.29
Nodes (6): Bad Example, Context, Explanation, Good Example, Priority: CRITICAL, qk-include-dependencies: Include All Variables the Query Depends On

### Community 405 - "mw-context-flow: Properly Pass Context Through Middleware"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example: Client-to-Server Context with sendContext, Good Example: Server Context, Good Example: Server-to-Client Context with sendContext, mw-context-flow: Properly Pass Context Through Middleware, Priority: HIGH

### Community 406 - "mw-function-middleware: Use Function Middleware for Server Functions"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example, Good Example: Auth Token Middleware, Good Example: Input Validation in Middleware, mw-function-middleware: Use Function Middleware for Server Functions, Priority: HIGH

### Community 407 - "Benchmarking (v5)"
Cohesion: 0.25
Nodes (8): Benchmarking (v5), Comparing Implementations, Custom Provider (experimental), Defining & Running, Key Points, Stability Notes, Storing & Replaying Baselines, v5 Migration

### Community 408 - "vitest: test tags"
Cohesion: 0.29
Nodes (7): Applying Tags, Checking the Filter at Runtime, Defining Tags, Filtering by Tag, Key Points, Option conflict resolution, Test Tags (4.1+)

### Community 409 - "Implementation Decisions"
Cohesion: 0.13
Nodes (14): API surface (`/api/v1`, thin routes over service modules), Booking form (prototype variant C rulings, ticket #33), Confirmation email (content per ticket #34, mechanics per ticket #36), Confirmation read-back (`/booking/:id`), Further Notes, Implementation Decisions, Information architecture (ticket #32), Milestone 2: Public Booking Flow (spec) (+6 more)

### Community 410 - "slides skill overview"
Cohesion: 0.33
Nodes (5): References (Knowledge Base), Routing, Slides, Subcommands, When to Use

### Community 411 - "sec-auth-middleware: Protect Routes with Auth Middleware"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example: Auth Middleware for Server Functions, Good Example: Role-Based Middleware, Good Example: Route Protection with beforeLoad, Priority: CRITICAL, sec-auth-middleware: Protect Routes with Auth Middleware

### Community 412 - "sec-sensitive-data: Keep Secrets Server-Side Only"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example, Good Example: Environment Variable Boundaries, Good Example: File Organization for Server/Client Separation, Priority: CRITICAL, sec-sensitive-data: Keep Secrets Server-Side Only

### Community 413 - "ssr-data-loading: Load Data Appropriately for SSR"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Explanation, Good Example, Good Example: Using beforeLoad for Auth Context, Loading Lifecycle, Priority: MEDIUM, ssr-data-loading: Load Data Appropriately for SSR

### Community 414 - "gallery-screen.tsx"
Cohesion: 0.04
Nodes (106): CategorySaveInput, GalleryScreen(), clearTray(), commit(), enqueueFiles(), onCategoryDragEnd(), onFileDragEnter(), onFileDragOver() (+98 more)

### Community 415 - "confirmation-email.ts"
Cohesion: 0.06
Nodes (44): logAccess(), logEmail(), appLogger, createRequestLogger(), RequestLogger, RootEnv, requestLogging(), internalRoutes (+36 more)

### Community 416 - "Plan: #337, Create-button polish: Plus on every CMS create action + the New service rename"
Cohesion: 0.17
Nodes (11): Global Constraints, Owner rulings (settled at charting 2026-11-19, recorded in the spec), Plan: #337, Create-button polish: Plus on every CMS create action + the New service rename, Scope fences, Self-review checklist (controller pass, run before handoff), Task 1, studio-services: the icon ×2 + the complete "New service" rename (all five sites), Task 2, branches, testimonials, add-ons: the icon ×6 (two sites each, icon only), Task 3, packages: the icon ×2 (index route gains its first lucide import + the table's EmptyState) (+3 more)

### Community 417 - "3. Logo Usage"
Cohesion: 0.11
Nodes (17): 3. Logo Usage, 4. Voice & Tone, 5. Imagery Guidelines, Brand Guidelines Template, Brand Personality, Clear Space, Document Structure, Don'ts (+9 more)

### Community 419 - "button"
Cohesion: 0.20
Nodes (10): fg, font-size, hover-bg, button, $type, $value, $type, $value (+2 more)

### Community 420 - "inf-loading-guards: Check isFetchingNextPage Before Fetching More"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example, Good Example: Infinite Scroll, inf-loading-guards: Check isFetchingNextPage Before Fetching More, Priority: HIGH

### Community 421 - "cf.ts"
Cohesion: 0.12
Nodes (21): bucketStart(), fetchOneSeries(), InvocationsRow, METRICS_WINDOWS, metricsWindowSchema, mungeWorkerSeries(), ENV, ADR-0023 (+13 more)

### Community 422 - "Plan: #352: Handover polish: sweep docs (plan, progress, architecture, rest)"
Cohesion: 0.17
Nodes (11): Branch law, Controller pre-flight (live-run, record before Task 1), Global Constraints, Plan: #352: Handover polish: sweep docs (plan, progress, architecture, rest), Scope fences, Self-review record (written after the final append, 2026-11-23), Task 1: the eight reference docs (tree A), Task 2: the superpowers plans tree (tree B) (+3 more)

### Community 423 - "api-client biome.json"
Cohesion: 0.40
Nodes (4): extends, @sevendays/config/biome/base, @sevendays/config/biome/node, root

### Community 424 - "appointment-read.ts"
Cohesion: 0.24
Nodes (8): ADR-0013, appointmentFieldsSchema, EXACTLY_ONE_APPOINTMENT_MESSAGE, appointmentAddonEntrySchema, appointmentWithAddonsSchema, base, serviceOnly, ADR-0020

### Community 425 - "home-reel-framing.ts"
Cohesion: 0.13
Nodes (18): FramedReelImage(), Global Constraints, clamp(), focusAfterPan(), HomeReelFraming, homeReelFramingSchema, PAN_TOLERANCE_PX, Point (+10 more)

### Community 426 - "inf-max-pages: Consider maxPages for Large Datasets"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example, Good Example: Offset-Based Pagination with maxPages, inf-max-pages: Consider maxPages for Large Datasets, Priority: MEDIUM

### Community 427 - "mut-rollback-context: Provide Rollback Context from onMutate"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example, Good Example: Multiple Cache Entries, mut-rollback-context: Provide Rollback Context from onMutate, Priority: HIGH

### Community 428 - "perf-placeholder-data: Use placeholderData for Instant UI"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example: keepPreviousData for Pagination, Good Example: Placeholder from Another Cache Entry, perf-placeholder-data: Use placeholderData for Instant UI, Priority: LOW

### Community 429 - "perf-structural-sharing: Leverage Structural Sharing"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example, Good Example: Custom Structural Sharing, perf-structural-sharing: Leverage Structural Sharing, Priority: LOW

### Community 430 - "Building For Production"
Cohesion: 0.10
Nodes (18): Getting Started, Learn More, Adding A Route, Adding Links, API Routes, Building For Production, Data Fetching, Deploy to Cloudflare Workers (+10 more)

### Community 431 - "Home reel motion and landing loading polish Spec"
Cohesion: 0.17
Nodes (10): Further Notes, Home reel motion and landing loading polish Spec, Home reel per-hold motion, Implementation Decisions, Out of Scope, Pending-state structure, Problem Statement, Solution (+2 more)

### Community 432 - "Global Constraints"
Cohesion: 0.17
Nodes (11): Global Constraints, M3 Verification + Close-Out (M3 ticket #101) Implementation Plan, Self-Review, Task 2: The flip, `index.tsx` renders variant D + the ruled content-pages edit, Task 3: The serif register on inner pages (class-only), Task 4: Delete the prototype surfaces, Task 5: Main-side verification pack, stack, CDP trio, static gates, contrast, Task 6: Drain the v1 pick backlog, #110's pending SPLIT + the three skip rows (+3 more)

### Community 433 - "dependencies"
Cohesion: 0.10
Nodes (20): dependencies, better-auth@^1.7.5, drizzle-orm@^0.45.2, hono@^4.6.0, @hono/zod-validator@^0.4.0, loglayer@9.4.0, @loglayer/transport-pino@3.3.0, resend@^6.26.0 (+12 more)

### Community 434 - "studio-service.ts"
Cohesion: 0.14
Nodes (17): Global Constraints, M2 Ticket 01, Studio Services Catalog + Package Slug/Featured, Implementation Plan, Task 5: packages/types, slug/isFeatured + StudioService mirror (TDD), Task 1: packages/types, the Studio Service read shape (TDD), Scope fences, Schema changes (Drizzle migration via `db:generate`; never hand-edited), CreateStudioServiceInput, createStudioServiceSchema (+9 more)

### Community 435 - "migrate.test.ts"
Cohesion: 0.09
Nodes (18): defaultMigrationsFolder, MigrateDatabaseOptions, JournalRow, PgClient, readCatalogSnapshot(), urlForDatabase(), withDisposableDatabase(), ADR-0008 (+10 more)

### Community 436 - "ref_drizzle_orm"
Cohesion: 0.05
Nodes (56): listActiveAddonServices(), JunctionRow, MediaEnv, ADR-0019, addonServices, ADR-0020, ADR-0020, appointmentKindEnum (+48 more)

### Community 440 - "pf-route-prefetch: Prefetch Data During Route Transitions"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example, Good Example: Parallel Prefetching, pf-route-prefetch: Prefetch Data During Route Transitions, Priority: MEDIUM

### Community 441 - "ssr-client-per-request: Create QueryClient Per Request"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example: React State (Pages Router / Remix), Good Example: Server Components (App Router), Priority: CRITICAL, ssr-client-per-request: Create QueryClient Per Request

### Community 442 - "AppType"
Cohesion: 0.13
Nodes (13): Acceptance criteria mapping (for the PR description), File Structure, Global Constraints, M2 Ticket 05, Landing Packages Pages, Implementation Plan, Task 1: Land the glossary branch content (doc duty, spec precondition), Task 2: Landing data layer, server functions, query factories, `peso` (TDD), Task 3: Shared page components (presentational), Task 5: `/packages` + `/packages/:slug`, routes and the 404 mapping (TDD) (+5 more)

### Community 443 - "home-reel-playback.tsx"
Cohesion: 0.12
Nodes (25): HomeReelPlayback(), useHoldScale(), HomeReelHeroImage, loadHomeReel(), advance(), anchorLocal(), canZoom(), Hold (+17 more)

### Community 444 - "submissions-state.ts"
Cohesion: 0.08
Nodes (33): handleAccept(), visibleRow(), FOCUS_HIGHLIGHT_MS, FOCUS_ROW_CLASS, FocusSearch, focusSearchParam, focusSearchSchema, SaveContractEvent (+25 more)

### Community 445 - "Verified pre-plan facts (probed against the real workspace 2026-09-11, HEAD `b70314f`)"
Cohesion: 0.18
Nodes (10): Edition-aware pipelines, teaser live on main, v1 private-deploy leg dormant (#79) Implementation Plan, Global Constraints, Self-Review (against issue #79 + ADR-0015), Task 1: Generalize the CI triggers past `main`, Task 2: The branch-keyed continuous deploy legs, Task 3: GitHub environments `teaser` + `v1`, and their `API_URL` variables, Task 4: Owner secret gates (STOP steps, the executor never touches a secret value), Task 5: PR → CI green → the real merge reaching the teaser live (+2 more)

### Community 446 - "File Structure"
Cohesion: 0.18
Nodes (10): File Structure, Final Review (for the executor's last pass), Global Constraints, M3 Ticket 02, Token Swap: the Validated Logo-Palette Layer Goes Live (#96) Implementation Plan, Task 1: The merged token layer in packages/ui, Task 2: Both apps onto the layer, fonts self-hosted, island CSS removed, Task 3: The living token gallery at /prototype-tokens, Task 4: Full verification sweep (the ticket's AC, made runnable) (+2 more)

### Community 447 - "Global Constraints"
Cohesion: 0.18
Nodes (10): Global Constraints, M4 Ticket 02, Admin Auth Server Live (/api/auth routes, per-request instances, create-staff CLI) Implementation Plan, Self-Review (recorded at planning time), Task 1: The `/api/auth/*` catch-all route, BetterAuth's handler, per request, Task 2: The session server functions, `getSession` / `ensureSession`, Task 3: The `create-staff` script + the in-repo provisioning/reset runbook, Task 4: Local dev env values (gitignored, this task has NO commit), Task 5: The live dev verification, probe, refusal, provisioning, sign-in, Postgres rows (+2 more)

### Community 449 - "Implementation Decisions"
Cohesion: 0.10
Nodes (20): API-side session verification (ADR-0004, made concrete), Closing the public appointments reads, Environments and secrets, Implementation Decisions, Login UI + shell gate (the UI-bearing ticket), Milestone 4: Admin Auth (v1-track) (spec), Out of scope, Problem Statement (+12 more)

### Community 450 - "Global Constraints"
Cohesion: 0.18
Nodes (10): Global Constraints, M5 ticket 09, Close-out: admin test suite, seed dev-only, cms-reflection exit gate, docs, v1 picks (#143) Implementation Plan, Task 10: Full gates, the PR, the merge, #143's own v1 pick, and the milestone-exit close, Task 1: Branch cut, Step-0 verification, and the admin vitest suite seats (package-editor seam), Task 3: The matrix + gallery seam suites, and the two one-line seam fixes, Task 4: The upload-loop seam suites (cover loop + batch pool), Task 6: The `cms-reflection.mjs` exit-gate scenario, Task 7: The live gate run (operator machine) (+2 more)

### Community 451 - "File Structure"
Cohesion: 0.18
Nodes (10): File Structure, Global Constraints, M7 Ticket 06, Dark Mode from Zero Implementation Plan, Task 1: `scripts/`, the theme-pair measurement harness (the spec of record; runs red until Task 2), Task 2: `packages/ui`, the production `.dark` block + the header amendment + the dark base rules, Task 3: `packages/ui`, the ThemeProvider seam + the shared sun/moon ThemeToggle primitive, Task 4: `apps/admin`, dark wired: the root provider, the topbar toggle, the layered link base, the dark chart pair, Task 5: `apps/landing`, dark wired: the root provider + the header toggle on the ink band (+2 more)

### Community 454 - "connect"
Cohesion: 0.43
Nodes (6): check(), main(), peso(), results, connect(), jsonHttp()

### Community 455 - "ServicePackageRead"
Cohesion: 0.08
Nodes (25): FlipInput, SearchIndex, durationLineFrom(), ExpandedRowModel, expandedRowModel(), inclusionLabel(), inclusionLine(), T0 (+17 more)

### Community 456 - "Plan: #341, Image viewer: teaser variant pass + owner reaction"
Cohesion: 0.18
Nodes (10): Execution record (2026-11-21), Global Constraints, Owner rulings (recorded), Plan: #341, Image viewer: teaser variant pass + owner reaction, Scope fences, Self-review checklist (controller pass, run before handoff), Task 1, staging: deploy provenance + the rig + the caption gate (no browser), Task 2, the headless capture pass (+2 more)

### Community 458 - "SiteSettings"
Cohesion: 0.18
Nodes (13): BRAND_ROW_RAIL_CLASSES, BrandLockup, LOCKUP_MONOGRAM, LOGO_CHIP_GEOMETRY_CLASSES, LOGO_IMG_CLASSES, withLogo, AnnouncementBanner(), PageMetaEntry (+5 more)

### Community 460 - "ui/components.json"
Cohesion: 0.11
Nodes (17): aliases, components, hooks, lib, ui, utils, iconLibrary, rsc (+9 more)

### Community 462 - "Implementation Decisions"
Cohesion: 0.12
Nodes (15): Admin shell & IA (tickets #59 + #93), Brand & the token layer (tickets #90, #57, #92), Component inventory: the canonical record (ticket #58, extended by #60), Distribution: `packages/ui` as the shared library (ticket #56 → ADR-0017), Further Notes, Implementation Decisions, Landing refactor, surface by surface (ticket #60), Milestone 3: UI/UX Design System (spec) (+7 more)

### Community 463 - "Adjust Per-Photo Framing (#383) Implementation Plan"
Cohesion: 0.18
Nodes (11): reelSaveInput(), Adjust Per-Photo Framing (#383) Implementation Plan, File Map, Global Constraints, Local browser setup (Tasks 1, 4 and 5), Review Focus, Settled Verification and Handoff, Task 1: Prove the cropper works in the real admin before adopting it (+3 more)

### Community 464 - "media-routes.test.ts"
Cohesion: 0.06
Nodes (29): captureError(), ErrorCapture, resetErrorCapture(), setErrorCapture(), logError(), ResendRejectionError, MissingR2CredentialsError, listActiveTestimonials() (+21 more)

### Community 465 - "@fontsource/instrument-serif@^5.3.1"
Cohesion: 0.20
Nodes (6): @fontsource/instrument-serif@^5.3.1, @sevendays/types@workspace:*, @tanstack/react-start@latest, @fontsource/instrument-serif, @sevendays/types, @tanstack/react-start

### Community 466 - "audit.functions.ts"
Cohesion: 0.20
Nodes (16): AuditResult, fetchAuditActors, fetchAuditLogPage, readDbUrl(), requireAuditSession(), ADR-0018, ADR-0023, auditDateWindow() (+8 more)

### Community 467 - "Global Constraints"
Cohesion: 0.17
Nodes (12): AuditLogSearch, Global Constraints, M8 ticket 04, The client Warm/Cold contract, implementation plan, Not here, Self-review notes for the executor, Task 1: branch + plan commit, Task 2: the staleness law + the priming seam in cms-queries (TDD), Task 3: the hover-intent priming loaders on the nine CMS routes (+4 more)

### Community 468 - "err-not-found: Handle Not-Found Routes Properly"
Cohesion: 0.18
Nodes (10): Bad Example, Context, err-not-found: Handle Not-Found Routes Properly, Explanation, Good Example: Catch-All Route, Good Example: Nested Not Found Bubbling, Good Example: Not Found with Data, Good Example: Root-Level Not Found (+2 more)

### Community 469 - "compilerOptions"
Cohesion: 0.12
Nodes (14): compilerOptions, declaration, declarationMap, noEmit, outDir, rootDir, extends, include (+6 more)

### Community 470 - "err-server-errors: Handle Server Function Errors"
Cohesion: 0.18
Nodes (10): Bad Example, Context, err-server-errors: Handle Server Function Errors, Error Response Best Practices, Explanation, Good Example: Client-Side Error Handling, Good Example: Server Function with Error Handling, Good Example: Structured Error Handling (+2 more)

### Community 473 - "unwrap"
Cohesion: 0.09
Nodes (41): Global Constraints, M2 Pre-flight 2/5, Shared API client over Hono RPC (#22) Implementation Plan, Self-Review, Task 2: Package scaffold + client core (createApiClient, unwrap, ApiClientError), Task 3: Route wrappers + Seam 1 loopback suite (mock API, injectable fetch), Task 4: Full gates, docs, ticket close-out, Verified pre-plan facts (probed against the real toolchain 2026-09-04), Task 4: packages/api-client, the three wrappers + mock endpoints + loopback tests (TDD) (+33 more)

### Community 475 - "Verify script: confirmation emails"
Cohesion: 0.27
Nodes (10): check(), LANDING_ORIGIN, listEmails(), main(), expectation(), PH_DATE_TIME, phDateTime(), [pkgId, svcId] (+2 more)

### Community 476 - "ssr-stale-time-server: Set Higher staleTime on Server"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example, Good Example: Shared Config, Priority: HIGH, ssr-stale-time-server: Set Higher staleTime on Server

### Community 478 - "resolveSiteSettings"
Cohesion: 0.14
Nodes (18): brandLockup(), AdminLockup(), resolvedDefaults(), Global Constraints, M7 Ticket 12, The Landing Redesign I: Chrome, Home, States, Settings Consumption Implementation Plan, Self-Review Checklist (for the executor's final pass), Design (one paragraph, pinned before Task 1), Global Constraints (+10 more)

### Community 479 - "ADR-0013: one appointments table"
Cohesion: 0.33
Nodes (5): ADR-0013: One appointments table, nullable offering refs, booked-price snapshots, Alternatives Considered, Consequences, Context, Decision

### Community 480 - "Global Constraints"
Cohesion: 0.20
Nodes (9): Global Constraints, M1.1, Pre-flight Implementation Plan, Task 1: CI workflow, Task 2: Env examples + gitignore the Worker secrets file, Task 3: Turbo passthrough swap, Task 4: Manifest aligns (lucide-react, @types/node), Task 5: ADR-0007, database connection topology, Task 6: Rewrite the `docs/plan.md` Milestone 1 checklist (+1 more)

### Community 481 - "File Structure"
Cohesion: 0.12
Nodes (14): File Structure, Global Constraints, M1.5, M1 Exit Verification + Close-Out Implementation Plan, Self-Review, Task 1: Probe script, `verify-appointment-row.mjs` (TDD, unit + compose), Task 2: Rehearsal on compose, prove the probe before it touches the live DB, Task 4: Act 2, confirm the row in Postgres (probe against live), Task 5: Act 3, USER redeploys; row survives; public list read-back (+6 more)

### Community 482 - "File Structure"
Cohesion: 0.22
Nodes (9): File Structure, Task 1: Re-derive the audit's two false-positive tokens (AC 1's verdict, landed on main), Task 2: Author the seed ruleset, the record (landed on main), Task 3: The dry-run rewrite, filter the clone and prove the lineage (loop until clean), Task 5: The seed content commit, part 2, client-safe docs + AGENTS.md, then the one commit, Task 6: Local booking-free verification, the landing serves (AC 4), Task 7: Evidence pack → owner sign-off → the one-way push (AC 5 + AC 6), Task 8: Main-side close-out, the tick, the record, the graph (+1 more)

### Community 483 - "Verified pre-plan facts (probed against the real toolchain 2026-09-05)"
Cohesion: 0.20
Nodes (9): Global Constraints, M2 Pre-flight 5/5, Close-out: end-to-end verification + roadmap ticks (#25) Implementation Plan, Self-Review (against issue #25 + spec), Task 1: Fold in the carried-forward deferred minors, Task 2: Consolidated end-to-end re-verification pass (landing + admin), Task 3: Full gates + progress.md refresh, Task 4: Tick the `docs/plan.md` M2 pre-flight checkboxes (`- [✅]` + dated), Task 5: graphify update + final commit (GitGraph current) (+1 more)

### Community 484 - "load-error-handling: Handle Loader Errors Appropriately"
Cohesion: 0.22
Nodes (8): Bad Example, Context, Error Handling Callbacks, Explanation, Good Example, Good Example: With TanStack Query, load-error-handling: Handle Loader Errors Appropriately, Priority: HIGH

### Community 485 - "sf-error-handling: Handle Errors in Server Functions"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example, Good Example: Error Handling with isRedirect, Priority: CRITICAL, sf-error-handling: Handle Errors in Server Functions

### Community 486 - "Global Constraints"
Cohesion: 0.20
Nodes (9): Global Constraints, packages/ui Becomes the Shared Primitive Library (M3 ticket #95) Implementation Plan, Self-Review, Task 1: packages/ui becomes a real workspace package with a check pipeline, Task 2: The components.json trio, base-rhea/lucide/zinc, aliases routed, Task 3: Generate the `button` tracer into packages/ui (Base UI base), Task 4: Render the tracer in both apps through the shared import, Task 5: cn migration, the `cn` package replaces the hand-rolled helpers (+1 more)

### Community 487 - "Global Constraints"
Cohesion: 0.20
Nodes (9): Global Constraints, M4 Live Verify + v1 Picks + Docs Rotation (#122) Implementation Plan, Self-review record (completed at plan time), Task 1: Repair the two broken api `BETTER_AUTH_SECRET` puts, Task 2: Reset the staff user via the documented path + stage the gate fixtures, Task 3: The teaser live gate, the milestone verification, Task 4: The v1 leg, login on `sevendays-v1-admin`, 404-by-absence, cross-edition share, Task 5: Docs rotation, progress, tech-stack, AGENTS, CONTEXT glossaries, plan ticks (+1 more)

### Community 489 - "M3 Ticket 03, Landing Chrome + Atmosphere: Ink Bands, SiteFooter, MobileNav, Wash Ground (#97) Implementation Plan"
Cohesion: 0.50
Nodes (3): Final Review (for the executor's last pass), Global Constraints, M3 Ticket 03, Landing Chrome + Atmosphere: Ink Bands, SiteFooter, MobileNav, Wash Ground (#97) Implementation Plan

### Community 490 - "Plan: #338, Create-button polish: teaser variant pass + owner reaction"
Cohesion: 0.20
Nodes (9): Global Constraints, Owner rulings (recorded), Plan: #338, Create-button polish: teaser variant pass + owner reaction, Scope fences, Self-review checklist (controller pass, run before handoff), Task 1, staging: the capture rig + the plan record (no browser yet), Task 2, the headed capture pass (the go gate), Task 3, the owner reaction + disposition (+1 more)

### Community 491 - "filters.ts"
Cohesion: 0.22
Nodes (12): AUDIT_ACTION_LABELS, AUDIT_ENTITY_LABELS, AUDIT_PAGE_SIZE, auditLogSearchSchema, dateParam, dayStartUtc(), hasActiveFilters(), isCalendarDay() (+4 more)

### Community 492 - "Branch"
Cohesion: 0.06
Nodes (36): FlipInput, bookableBranchNames(), BRANCHES, CALAMBA, DIPOLOG, ILIGAN, ReadCatalog, Acceptance criteria mapping (for the PR description) (+28 more)

### Community 493 - "src/site-settings.ts"
Cohesion: 0.18
Nodes (12): SiteSettingsEditorState, File Structure, Task 1: `packages/db`, the singleton `site_settings` table + migration 0011, Task 2: `packages/types` + the api media seam, the site-settings wire + the `'site-logo'` purpose (TDD, atomic), Task 5: `apps/admin`, the site-settings seam (server fns, query, state/payload/validate), Task 7: Gates, docs rotation, PR/merge, the v1 pick, the ledger row, issue close, SaveSiteSettingsInput, saveSiteSettingsSchema (+4 more)

### Community 494 - "package-editor.tsx"
Cohesion: 0.05
Nodes (69): PACKAGE_NOT_FOUND_LINE, EditorDisplayErrors, KIND_ICONS, PackageEditor(), addPrint(), addPrivilege(), handleUploadStatus(), makeDragEnd() (+61 more)

### Community 497 - "scripts"
Cohesion: 0.18
Nodes (11): scripts, build, cf-typegen, deploy, dev, fix, fix:unsafe, format (+3 more)

### Community 498 - "audit-v1-absence.mjs"
Cohesion: 0.27
Nodes (10): argv, audit(), failUsage(), git(), makeFixture(), ADR-0015, runGit(), selfTest() (+2 more)

### Community 499 - "global-search.ts"
Cohesion: 0.12
Nodes (33): thumbUrl(), buildSearchIndex(), focusUrlFor(), GROUP_ROUTES, IndexedPhoto, runSearch(), SEARCH_BODY_WEIGHT, SEARCH_COPY (+25 more)

### Community 500 - "Admin Site Settings and Homepage Reel Implementation Plan"
Cohesion: 0.29
Nodes (7): Admin Site Settings and Homepage Reel Implementation Plan, Execution setup and evidence, File Map, Global Constraints, Review Focus, Settled Verification and Handoff, Task 3: Pick from six thumbnails or browse the whole Gallery

### Community 501 - "studio-services-screen.tsx"
Cohesion: 0.06
Nodes (118): AddonsScreen(), BulkFlipOutcome, EditingTarget, PENDING_ROW_KEYS, SaveAddonInput, SaveAddonOutcome, ADR-0020, AuditLogScreen() (+110 more)

### Community 502 - "ADR-0017: Shared UI package — the shadcn monorepo pattern"
Cohesion: 0.33
Nodes (5): ADR-0017: Shared UI package: the shadcn monorepo pattern, Alternatives Considered, Consequences, Context, Decision

### Community 503 - "File Structure"
Cohesion: 0.17
Nodes (11): #82, Pick Discipline Stood Up: Runbook + First Real Picks, Implementation Plan, File Structure, Global Constraints, Task 1: Pre-flight, SHAs, the `v1` checkout, the backlog, the branches, Task 2: The classifier, the runbook, the `AGENTS.md` pointer (PR B's first commit), Task 3: Backlog triage + the booking worked example (ledger rows), Task 4: The split drill, a synthetic mixed commit, split per the runbook (local only), Task 5: PR A, per-route page titles on the five shared landing routes (the pick source) (+3 more)

### Community 504 - "Plan: #349, Handover polish: sweep tool + the packages/scripts/e2e tree"
Cohesion: 0.18
Nodes (10): Branch law, Controller pre-flight (live-run, record before Task 1), Global Constraints, Plan: #349, Handover polish: sweep tool + the packages/scripts/e2e tree, Scope fences, Self-review record (written after the final append, 2026-11-22), Task 1, the tool: `scripts/em-dash-sweep.mjs` + the package.json entry, Task 2, the hand-rewritten strings, their pins, and the echo repairs (+2 more)

### Community 505 - "Global Constraints"
Cohesion: 0.22
Nodes (8): Global Constraints, M2 Pre-flight 3/5, Landing: TanStack Query SSR wiring + API_URL + sample branches call (#23) Implementation Plan, Self-Review (done pre-flight, 2026-09-05), Task 1: Deps + server-side API_URL seam + data layer, Task 2: Query SSR wiring + sample branches call, Task 3: End-to-end verification (dev + loud-fail + prod-shaped workerd + leak scan), Task 4: Full gates + docs cross-linking, Verified pre-plan facts (probed against the real toolchain 2026-09-05)

### Community 506 - "ADR-0005: Hourly slot grid with per-slot capacity"
Cohesion: 0.09
Nodes (20): ADR-0019: R2 media topology: presigned direct upload, public bucket, object-key storage, Alternatives Considered, Amendments, Consequences, Context, ADR-0032: v1 database hosting: PlanetScale Postgres is the preferred target; the client direction is recorded at handover, Alternatives Considered, Consequences (+12 more)

### Community 507 - "File Structure"
Cohesion: 0.22
Nodes (8): File Structure, Global Constraints, M6 Ticket 07, The Playwright pre-flight foundation Implementation Plan, Self-review record (planner), Task 1: The foundation at the root, devDep, script, config, the smoke home, Task 2: The CI leg, e2e.yml + the teaser E2E_BASE_URL, Task 3: The v1 fence, paths.txt records the three main-only paths, Task 4: Gates, the CDP-green proof, docs rotation, PR/merge, post-merge verification, ledger, close

### Community 508 - "Global Constraints"
Cohesion: 0.22
Nodes (8): Global Constraints, Recon state this plan starts from (verified live 2026-10-10, pre-plan), Task 1: The seven-assertion suite, Task 2: The workflow wiring + the config comment refresh, Task 3: The owner gate, `smoke-staff` + the teaser environment secrets, Task 4: The docs rotation + the graph refresh, Task 5: Full gates, the dispatch verification, the PR, the close-out, and the v1 pick (expected SKIP), The production smoke, the verify gate's executable leg (#190) Implementation Plan

### Community 509 - "radius"
Cohesion: 0.60
Nodes (5): radius, radius, radius, $type, $value

### Community 510 - "landing/src/routeTree.gen.ts"
Cohesion: 0.05
Nodes (35): PostHogProvider(), PostHogProviderProps, RootDocument(), RouterContext, PostHogProvider(), PostHogProviderProps, getRouter(), @tanstack/react-router (+27 more)

### Community 511 - "File Structure"
Cohesion: 0.22
Nodes (8): File Structure, Global Constraints, Post-flight T1, Landing Polish: Strip Removal, Placeholder Gradient, Mobile Toggle Implementation Plan, Task 1: The three rulings in code, one commit, all eight files, Task 2: The `content-pages.mjs` strip-coupled check, rewritten, fenced, Task 3: The quick variants round, before/after frames + DOM assertions, owner reaction, Task 4: The two-step baseline regen (teaser, deployed, never PR-gated), Task 5: Gates, the live walkthrough, docs rotation, the v1 SPLIT, issues, graphify

### Community 512 - "Plan: #350, Handover polish: sweep the apps tree"
Cohesion: 0.18
Nodes (10): Branch law, Controller pre-flight (live-run, record before Task 1), Global Constraints, Plan: #350, Handover polish: sweep the apps tree, Scope fences, Self-review record (written after the final append, 2026-11-23), Task 1, the landing: product copy, placeholder glyphs, pins, echo, Task 3, the api: visitor and staff copy, the email template, the pins, the echo (+2 more)

### Community 513 - "types/src/index.ts"
Cohesion: 0.11
Nodes (53): AdminMutationEntity, EmailPhase, logAdminMutation(), MediaFailureOp, ADR-0006, ADR-0006, ADR-0006, ADR-0006 (+45 more)

### Community 514 - "src/media.ts"
Cohesion: 0.24
Nodes (9): MEDIA_CONTENT_TYPES, MediaContentType, mediaPresignRequestSchema, mediaPresignResponseSchema, mediaPurposeSchema, MediaStagingKey, mediaStagingKeySchema, SITE_LOGO_CONTENT_TYPES (+1 more)

### Community 515 - "Accessible Site Settings errors (#377) Implementation Plan"
Cohesion: 0.25
Nodes (7): reportFieldErrors(), Accessible Site Settings errors (#377) Implementation Plan, File Map, Global Constraints, Review Focus, Settled Verification and Handoff, Task 2: Focus the first actionable error once per failed Save

### Community 516 - "Phase A: the dedicated stack (no client dependency)"
Cohesion: 0.25
Nodes (8): A1 The Cloudflare account, the subdomain, the ship token, A2 The Supabase org + project, A3 The fresh database: migrations, seed, the carry, the smoke-staff, A4 The fresh bucket (docs/media-bucket-runbook.md § Fresh bucket at ship), A5 Secrets + vars: the complete `v1` GitHub environment write-up, A6 The deploy under the scoped roles (the dry-run gate), A7 The CI re-point: the `v1` environment's deploy identity, Phase A: the dedicated stack (no client dependency)

### Community 517 - "Content-Pages #223-Stale Checks Rewrite Implementation Plan"
Cohesion: 0.20
Nodes (9): Content-Pages #223-Stale Checks Rewrite Implementation Plan, File Structure, Global Constraints, Task 1: The deep-link seam, `bookParamValues` + three param-parsed re-forms, Task 2: The hero blurb follows the live site-settings wire, Task 3: The add-ons check inverts to guard the ruling's absence, Task 5: The testimonials check matches case-insensitively, Task 6: Verification, the teaser re-check, the repo gates, the stack down (+1 more)

### Community 518 - "Global Constraints"
Cohesion: 0.20
Nodes (9): Global Constraints, Landing Surfaces onto the System, Both Variants Styled (M3 ticket #98) Implementation Plan, Self-Review, Task 1: Home, the two-CTA hero band + typed-Links sweep, Task 2: /services, neutral add-on copy + the closing call-or-visit strip, Task 3: /packages, CTA-less index, the single detail affordance, the not-found, Task 5: /about, skeleton polish, slots intact, Task 6: Verification, CDP regressions + gates (controller-run, evidence-only) (+1 more)

### Community 519 - "appointment.ts"
Cohesion: 0.25
Nodes (7): appointmentKindSchema, AppointmentStatus, appointmentStatusSchema, createAppointmentFieldsSchema, ADR-0020, UpdateAppointmentStatusInput, updateAppointmentStatusSchema

### Community 520 - "package-thumbs.ts"
Cohesion: 0.36
Nodes (6): PackageCoverCell(), PackageTableCover, packageTableCoverAfterError(), PackageTableCoverRow, packageTableCoverSource(), packageThumbUrl()

### Community 521 - "@sevendays/types@workspace:*"
Cohesion: 0.30
Nodes (5): types, @sevendays/types@workspace:*, exports, ./app, @sevendays/types

### Community 522 - "metrics.functions.ts"
Cohesion: 0.22
Nodes (15): fetchWorkerMetrics(), readMetricsEnv(), fetchMetricsContent, fetchMetricsDbProbes, fetchMetricsStorage, fetchMetricsTraffic, fetchMetricsWorkers, requireMetricsSession() (+7 more)

### Community 523 - "Global Constraints"
Cohesion: 0.29
Nodes (6): Brand → shadcn Token Unification Prototype (wayfinder #57) Implementation Plan, Global Constraints, Task 1: Apply the owner's shadcn preset to landing, Task 2: Lift the token layer into packages/ui as the single shared source, Task 3: Throwaway showcase route /prototype-tokens, Task 4: Full check, push, and ticket handover

### Community 524 - "Testimonials table truncation: design note (#357)"
Cohesion: 0.29
Nodes (6): Decision, Problem (recon, 2026-12-12), Testimonials table truncation: design note (#357), Tradeoff recorded (Q1, owner-approved as recommended), Unchanged, Verification (summary; detail in the plan)

### Community 525 - "appointment.test.ts"
Cohesion: 0.25
Nodes (7): appointmentSchema, createAppointmentSchema, baseCreate, neitherCreate, packageRow, serviceOnlyCreate, serviceRow

### Community 526 - "v1-db-media-source.ts"
Cohesion: 0.28
Nodes (8): readV1CarriedMediaRows(), requiredString(), stringOrNull(), V1CarriedMediaSourceRows, V1GalleryPhotoMediaRow, V1HomeReelFrameMediaRow, V1MediaSourceQueryClient, ImageMediaRowInput

### Community 527 - "design-tokens-starter.json"
Cohesion: 0.15
Nodes (12): component, $type, $value, dark, semantic, $schema, $type, $value (+4 more)

### Community 528 - "Plan: #334, Service covers: teaser variant pass + owner reaction"
Cohesion: 0.17
Nodes (11): Execution record (2026-11-21, what actually ran), Global Constraints, Owner rulings (recorded), Plan: #334, Service covers: teaser variant pass + owner reaction, Scope fences, Self-review checklist (controller pass, run before handoff), Task 1, staging: the api leg + the rig + the plan record (no browser yet), Task 2, the admin act: the owner's bind + the four preview states (the go gate) (+3 more)

### Community 529 - "ADR-0018: Two-role staff model — the admin gate stays owner-held"
Cohesion: 0.33
Nodes (5): ADR-0018: Two-role staff model: the admin gate stays owner-held, Alternatives Considered, Consequences, Context, Decision

### Community 530 - "react-easy-crop"
Cohesion: 0.20
Nodes (6): dotenv-cli@^11.0.0, @fontsource/instrument-serif@^5.3.1, react-easy-crop@6.2.5, dotenv-cli, @fontsource/instrument-serif, react-easy-crop

### Community 531 - "ADR-0012: Exactly-one booked offering, enforced on both sides"
Cohesion: 0.33
Nodes (5): ADR-0012: Exactly-one booked offering, enforced on both sides, Alternatives Considered, Consequences, Context, Decision

### Community 533 - "Global Constraints"
Cohesion: 0.20
Nodes (9): Execution amendments (recorded at close-out, 2026-09-25), Global Constraints, M5 Ticket 01, Catalog Schema + Shared Types Implementation Plan, Self-Review (recorded at planning, 2026-09-25), Task 1: Schema files, new tables, lookup `is_active`, position columns; generated migration 0006; live apply, Task 3: Live backfill + verify, then drop the backfill default (migration 0007), Task 6: The api schema-contract suite (a canonical entity round-trips each schema pair), Task 7: Full gates, docs rotation, PR/merge, the v1 pick + ledger row, issue close (+1 more)

### Community 534 - "ADR-0016: Frontends call the API through a service binding in deployed environments"
Cohesion: 0.33
Nodes (5): ADR-0016: Frontends call the API through a service binding in deployed environments, Alternatives Considered, Consequences, Context, Decision

### Community 535 - "appointments.test.ts"
Cohesion: 0.06
Nodes (45): appointmentProjection, createAppointment(), CreateAppointmentResult, CreateReason, fail(), listAppointments(), REJECTION_MESSAGES, ADR-0005 (+37 more)

### Community 536 - "src/audit.ts"
Cohesion: 0.31
Nodes (7): AuditWireRow, Task 1: `apps/admin`, the pure filter/pagination seam (TDD), auditActionSchema, auditEntitySchema, AuditLogRow, auditLogRowSchema, fullRow

### Community 537 - "landing/src/instrument.ts"
Cohesion: 0.38
Nodes (4): options, APP, buildSentryOptions(), SentryFrontendInit

### Community 538 - "System Architecture"
Cohesion: 0.15
Nodes (16): Dual Connection Strings (DATABASE_URL / DATABASE_MIGRATE_URL), System Architecture, R2 Object-Key Storage, Explicitly Deferred (post-v1, see PRD "Out of Scope"), Milestone 0 — Baseline (complete — exit criteria verified 2026-08-30), Milestone 1 — Real Data Layer, Milestone 2 — Public Booking Flow, Milestone 3 — Booking Availability (+8 more)

### Community 539 - "Verified pre-plan facts (probed against the real toolchain 2026-09-05)"
Cohesion: 0.22
Nodes (8): Global Constraints, M2 Pre-flight 4/5, Admin: TanStack Query SSR wiring + API_URL + sample branches call (#24) Implementation Plan, Self-Review (done pre-flight, 2026-09-05), Task 1: Deps + server-side API_URL seam + data layer, Task 2: Query SSR wiring + sample branches call, Task 3: End-to-end verification (dev + loud-fail + prod-shaped workerd + leak scan), Task 4: Full gates + docs cross-linking, Verified pre-plan facts (probed against the real toolchain 2026-09-05)

### Community 540 - "/public/photos — PROTOTYPE stand-ins (#111)"
Cohesion: 0.50
Nodes (3): Brand assets + owner photos (NOT stand-ins), /public/photos, PROTOTYPE stand-ins (#111), Source & license

### Community 541 - "hasExactlyOneAppointmentOffering"
Cohesion: 0.50
Nodes (4): Global Constraints, M2 Ticket 02, Generalize the Appointment Model (schema, Zod, call sites), Implementation Plan, Self-Review (executed at plan-writing time, re-run after any edit), hasExactlyOneAppointmentOffering()

### Community 542 - "v1-db-carry-signin.test.ts"
Cohesion: 0.04
Nodes (45): auth, ADR-0011, ADR-0027, ADR-0011, ADR-0021, ADR-0027, AuditRun, CARRY_SCRIPT (+37 more)

### Community 543 - "src/reset-email.ts"
Cohesion: 0.25
Nodes (7): resetEmailSendSchema, ADR-0006, ADR-0016, ADR-0021, ADR-0006, ADR-0016, ADR-0021

### Community 544 - "Enable and Reorder the Homepage Reel Implementation Plan"
Cohesion: 0.11
Nodes (17): Gallery-backed Homepage Lead (#380) Implementation Plan, Global Constraints, Review Focus, Enable and Reorder the Homepage Reel Implementation Plan, File Map, Global Constraints, Review Focus, Settled Verification and Handoff (+9 more)

### Community 548 - "mock-api.ts"
Cohesion: 0.05
Nodes (55): RFC-4122, Task 5: api-client loopback tests for the gallery + testimonials wrappers, toLoopbackFetch(), clientFor(), framingA, framingB, homeReelEmpty, homeReelPublicPayload (+47 more)

### Community 550 - "src/home-reel.ts"
Cohesion: 0.13
Nodes (15): AdminHomeReelFrame, adminHomeReelFrameSchema, adminHomeReelSaveResultSchema, adminHomeReelSchema, HomeReelFrame, homeReelFrameSchema, homeReelSaveFrameSchema, homeReelSchema (+7 more)

### Community 551 - "admin/src/lib/api.server.ts"
Cohesion: 0.10
Nodes (23): getBranches, getSiteSettings, getApiClient(), getApiUrl(), getInternalFetchDeps(), ADR-0004, ADR-0006, ADR-0016 (+15 more)

### Community 552 - "ADR-0014: Confirmation email: sent after the DB commit via waitUntil, deduped by idempotency key"
Cohesion: 0.33
Nodes (5): ADR-0014: Confirmation email: sent after the DB commit via waitUntil, deduped by idempotency key, Alternatives Considered, Consequences, Context, Decision

### Community 553 - "exports"
Cohesion: 0.15
Nodes (13): default, types, exports, ./catalog-rows, ./migrate, ./v1-db-media-source, ./v1-db-migration-plan, default (+5 more)

### Community 554 - "reel-gallery.test.ts"
Cohesion: 0.39
Nodes (5): ReelGalleryView, reelGalleryView(), photo(), uuid(), GalleryPhotoPage

### Community 555 - "read-cache.ts"
Cohesion: 0.09
Nodes (32): ADMIN_MUTATION_READS, adminEvictPublicReads(), CACHED_READ_PREFIXES, CachedPublicRead, defaultStore(), evictCachedReads(), getReadCacheStore(), isCachedReadPath() (+24 more)

### Community 556 - "Global Constraints"
Cohesion: 0.22
Nodes (8): architecture.md Alignment Pass (ticket #115) Implementation Plan, Global Constraints, Task 1: The System Overview diagram, the production transport on the frontend→API edge, Task 2: Deployment Targets, the table rewrite + the client-safe editions pointer line, Task 3: Data Flow: Booking a Shoot, rewrite to today's reality, Task 4: The mini re-audit, evidence for every claim, the Observability drift fix, progress rotation, and the PR, Task 5: Drain the pending `6aff692` split pick (main-order backlog, row 153), Task 6: Triage + pick this ticket's merge, locks, ledger row (the close-out loop's tail)

### Community 557 - "shared.tsx"
Cohesion: 0.08
Nodes (37): DeactivateConfirm(), GuardedConfirm(), DISCARD_COPY, HEADING_ID, SectionActions(), STATUS_SEGMENTS, rows, Global Constraints (+29 more)

### Community 558 - "File Structure"
Cohesion: 0.25
Nodes (7): Export audit script, `git log -S`/`-G` sweeps keyed to the absence inventory (#78) Implementation Plan, File Structure, Global Constraints, Task 1: The instrument, token inventory, sweeper, CLI, detection proof, Task 2: The proofs, self-test, sabotage torture, `--repo` clone sweep, Task 3: Consumer documentation, plan.md pointer + progress.md record (incl. the #80 flags), Task 4: graphify, final gates, handoff

### Community 559 - "packages-pages.mjs"
Cohesion: 0.43
Nodes (6): check(), main(), ADR-0020, peso(), results, selectFeatured()

### Community 560 - "ADR-0022: Standalone Playwright as the browser-E2E and visual-regression foundation"
Cohesion: 0.29
Nodes (6): ADR-0022: Standalone Playwright as the browser-E2E and visual-regression foundation, Alternatives Considered, Amendment (2026-11-22): CMS-content masking policy (#346), Consequences, Context, Decision

### Community 561 - "Plan: #246, Post-flight T6: site-logo accepts PNG (site-logo purpose only)"
Cohesion: 0.22
Nodes (8): Design (one paragraph, pinned before Task 1), Global Constraints, Owner rulings (ratified in this plan, 2026-11-13), Plan: #246, Post-flight T6: site-logo accepts PNG (site-logo purpose only), Scope fences, Self-review checklist (do after writing, before handoff), Task 3, api routes: presign route pins for the widened pair, Task 5, docs: ADR-0019 amendment, runbook, progress

### Community 562 - "ADR-0023: The observability data path — admin server functions own the analytics queries"
Cohesion: 0.33
Nodes (5): ADR-0023: The observability data path: admin server functions own the analytics queries, Alternatives Considered, Consequences, Context, Decision

### Community 563 - "<Short spec name> Spec"
Cohesion: 0.22
Nodes (8): Further Notes, Implementation Decisions, Out of Scope, Problem Statement, <Short spec name> Spec, Solution, Testing Decisions, User Stories

### Community 564 - "Global Constraints"
Cohesion: 0.29
Nodes (7): Global Constraints, Task 1: The browser auth client + the `/login` route (the owner-ruled hybrid composition), Task 2: The `_shell` session gate + identity in context, Task 3: Sign-out in the user card (the Option-2 inline affordance), Task 4: The live dev verification, gate matrix, provisioning, revocation, frames (controller-run), Task 5: Full gate, docs rotation, PR, merge, and the watched deploy, Task 6: v1 pick + ledger row + issue close (the runbook tail)

### Community 565 - "Sevendays"
Cohesion: 0.29
Nodes (7): Checks, Configure the apps, Further reading, Local development, Repository layout, Sevendays, Start the apps

### Community 566 - "ADR-0015: Two-edition delivery: one filter-repo seed plus cherry-pick maintenance"
Cohesion: 0.33
Nodes (5): ADR-0015: Two-edition delivery: one filter-repo seed plus cherry-pick maintenance, Alternatives Considered, Consequences, Context, Decision

### Community 567 - "load-deferred-data: Split Critical and Non-Critical Data"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example: Built-In Deferred Loading, Good Example: With TanStack Query, load-deferred-data: Split Critical and Non-Critical Data, Priority: HIGH

### Community 568 - "config/AGENTS.md"
Cohesion: 0.33
Nodes (4): packages/config — Shared Config (Biome, TypeScript, Vitest), Pointer to root, Rules, What this package exports

### Community 569 - "Image Renditions: AVIF vs WebP at Indistinguishable Quality Implementation Plan"
Cohesion: 0.22
Nodes (9): File Map, Global Constraints, Image Renditions: AVIF vs WebP at Indistinguishable Quality Implementation Plan, Review Focus, Settled Verification and Handoff, Task 1: Freeze the sample and the measurement budget, Task 2: Measure real formats, bytes and color, Task 3: Judge real display sizes before comparing costs (+1 more)

### Community 570 - "testimonials-table.ts"
Cohesion: 0.70
Nodes (3): TESTIMONIAL_DESKTOP_TABLE_CLASS, TESTIMONIAL_IDENTITY_CELL_CLASS, TESTIMONIAL_STACKED_LIST_CLASS

### Community 571 - "r2.ts"
Cohesion: 0.18
Nodes (24): CF_GRAPHQL_URL, windowToRange(), R2AnalyticsConfig, CLASS_A_ACTIONS, CLASS_B_ACTIONS, classifyActionType(), fetchR2Dataset(), fetchStorageMetrics() (+16 more)

### Community 572 - "primitive"
Cohesion: 0.20
Nodes (10): fast, normal, slow, $type, $value, $type, $value, duration (+2 more)

### Community 573 - "org-index-routes: Understand Index vs Layout Routes"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, File Naming, Good Example, org-index-routes: Understand Index vs Layout Routes, Priority: CRITICAL

### Community 574 - "probe-cold-hydration.mjs"
Cohesion: 0.20
Nodes (8): @playwright/test@1.63.0, ADR-0022, @playwright/test, hydrationByRoute, loginTimeout, ADR-0022, nestingByRoute, routes

### Community 575 - "Image Renditions Spec"
Cohesion: 0.07
Nodes (25): ADR-0030: Image Renditions derived at commit; Originals not retained, Alternatives Considered, Consequences, Context, Decision, ADR-0031: Service Package cover renditions on Workers Free (#411 only), Alternatives Considered, Consequences (+17 more)

### Community 576 - "Inclusion — fixed item/privilege bundled with a Service Package at no extra charge"
Cohesion: 0.50
Nodes (5): Attire — wardrobe context (Toga, Filipiniana, Executive, Uniform), stored atomically, Frame — physical frame bundled with a Service Package, numbered per package, Inclusion — fixed item/privilege bundled with a Service Package at no extra charge, Print finish — laminated or raw, Print size — standard print dimension lookup (1x1, 2x2, 2R, 8R)

### Community 577 - "fixtures.js"
Cohesion: 0.33
Nodes (6): currentCase(), MIXED_DETAILS, saveAdminSiteSettings(), SITE_SETTINGS_QUERY_KEY, siteSettingsQuery, STORY_DETAILS

### Community 579 - "branch.ts"
Cohesion: 0.19
Nodes (12): branchReadSchema, branchSchema, branchWriteBase, createBranchSchema, latitudeSchema, longitudeSchema, mapsLinkSchema, read (+4 more)

### Community 581 - "home-reel-state.test.ts"
Cohesion: 0.11
Nodes (18): appendReelUploadFrame(), bindReelUpload(), planHomeReelReseed(), planHomeReelReseedWithFramingSession(), emptyReel, galleryFrame(), hiddenB, idA (+10 more)

### Community 582 - "ADR-0020: Unpriced catalog items — nullable prices end to end, snapshots included"
Cohesion: 0.33
Nodes (5): ADR-0020: Unpriced catalog items: nullable prices end to end, snapshots included, Alternatives Considered, Consequences, Context, Decision

### Community 583 - "ship-media-copy.mjs"
Cohesion: 0.20
Nodes (6): aws4fetch@1.0.20, dest, ADR-0019, objects, source, aws4fetch

### Community 584 - "ADR-0021: Reset emails — a second email class over the API's Resend seam, via the service binding"
Cohesion: 0.33
Nodes (5): ADR-0021: Reset emails: a second email class over the API's Resend seam, via the service binding, Alternatives Considered, Consequences, Context, Decision

### Community 585 - "booking-wizard.mjs"
Cohesion: 0.53
Nodes (5): check(), main(), peso(), phDate(), results

### Community 586 - "measure-theme-pairs.mjs"
Cohesion: 0.13
Nodes (12): clamp01(), contrast(), css, DARK_BLOCK, DARK_PAIRS, LIGHT_PAIRS, oklchToSrgb(), rawOklch() (+4 more)

### Community 587 - "ADR-0029: Home Reel framing is one normalized source focus"
Cohesion: 0.33
Nodes (5): ADR-0029: Home Reel framing is one normalized source focus, Alternatives Considered, Consequences, Context, Decision

### Community 588 - "e2e, the browser-test foundation (ADR-0022, M6 #189)"
Cohesion: 0.33
Nodes (5): e2e, the browser-test foundation (ADR-0022, M6 #189), Rulings that bind every suite here, Running, Taxonomy, Visual regression (ADR-0022, #225)

### Community 589 - "typing.test.ts"
Cohesion: 0.33
Nodes (5): client, CreateEndpoint, CreateInput, DeleteBranchArgs, DeleteBranchEndpoint

### Community 590 - "addon-service.ts"
Cohesion: 0.53
Nodes (4): addonServiceSchema, createAddonServiceSchema, ADR-0020, updateAddonServiceSchema

### Community 591 - "probes.ts"
Cohesion: 0.10
Nodes (34): collectContentCensus(), collectDbProbes(), ADR-0011, File Structure, Task 1: `packages/db`, the probe module + the admin SQL-shape tests (TDD), Task 3: `apps/admin`, the DB result-union wrapper, the session-gated server fns, the query factories (TDD), Task 4: `apps/admin` + `packages/ui`, the dashboard screen, the app-local charts, the `--chart-*` tokens, the #93 stub's death, Task 5: The rendered variants, the owner's ratification gate (+26 more)

### Community 592 - "ADR-0005: Hourly slot grid with per-slot capacity for booking availability"
Cohesion: 0.40
Nodes (5): ADR-0005: Hourly slot grid with per-slot capacity for booking availability, Alternatives Considered, Consequences, Context, Decision

### Community 593 - "File Structure"
Cohesion: 0.40
Nodes (5): File Structure, Task 1: The pure seams + the one types default (TDD), Task 4: The states, whole-page empty lines + Back-to-home CTAs + the DEV-gated judging (UI-bearing), Task 5: The owner-reacted variants round, both themes (controller interaction), Task 6: Gates, docs rotation, PR, v1 pick, graphify

### Community 595 - "print-size.ts"
Cohesion: 0.70
Nodes (3): createPrintSizeSchema, printSizeSchema, updatePrintSizeSchema

### Community 596 - "packages-pages.mjs"
Cohesion: 0.18
Nodes (10): File Structure, Global Constraints, Packages-Pages #223-Stale Checks Rewrite Implementation Plan, Task 0: Branch + first commit (plan + glossary), Task 1: The derivation sync + the baseline gate, Task 2: The home strip checks, plate counting, detail-first both ways, the cover ⇔ over plates, Task 3: The /packages index checks, plate counting, priced-only full details, the cover ⇔ over plates, Task 4: The detail page + the uniform not-found, three flips and the deferred re-form (+2 more)

### Community 597 - "Seed the v1 branch, the one filter-repo pass (booking-free artifact line) (#80) Implementation Plan"
Cohesion: 0.50
Nodes (3): Global Constraints, Seed the v1 branch, the one filter-repo pass (booking-free artifact line) (#80) Implementation Plan, Verified pre-plan facts (probed against the real workspace 2026-09-11, HEAD `0bdfe82`)

### Community 598 - "Implementation Decisions"
Cohesion: 0.14
Nodes (14): Admin UI compositions (the #131 rulings, verbatim), Environments and setup (owner-operated runbook, one-time), Implementation Decisions, Landing integration (client-side consumption), Mutation shapes, Ordering and bulk operations (closing #131's deferred decision), Read assembly and public reads, Route topology and authorization (+6 more)

### Community 599 - "system-health.tsx"
Cohesion: 0.13
Nodes (37): TrendChart(), ContentCensusSection(), FAMILY_LABELS, formatBytes(), formatCls(), formatCount(), formatDurationMs(), formatPercent() (+29 more)

### Community 600 - "signalVite"
Cohesion: 0.50
Nodes (4): killViteSync(), signalVite(), teardown(), viteGroupAlive()

### Community 601 - "serviceBackground"
Cohesion: 0.10
Nodes (22): serviceBackground(), File Structure, Global Constraints, M5 Ticket 08, Landing Integration: /about Tabbed Gallery, Testimonials Slot, CoverPanel, Empty States, Implementation Plan, Task 2: The CoverPanel rule + the three package surfaces + their empty states, Task 3: /about, the data layer, the tabbed gallery, the testimonials slot, the empty states, Task 4: Full gates + the stays-pinned audit + docs rotation + PR/merge + v1 pick + close, Global Constraints (+14 more)

### Community 603 - "org-route-tree-structure: Follow Hierarchical Route Tree Patterns"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Directory Style Equivalent, Explanation, Good Example, org-route-tree-structure: Follow Hierarchical Route Tree Patterns, Priority: CRITICAL

### Community 604 - "Self-Review (recorded at plan-writing time)"
Cohesion: 0.67
Nodes (3): Self-Review (recorded at plan-writing time), AppointmentAddonEntry, ResolvedFrame

### Community 606 - "chart.tsx"
Cohesion: 0.15
Nodes (15): TrendDatum, ChartConfig, ChartContainer(), ChartContext, ChartContextProps, ChartLegendContent(), ChartStyle(), ChartTooltipContent() (+7 more)

### Community 608 - "pino"
Cohesion: 0.50
Nodes (3): pino@10.4.0, pino/browser, pino

### Community 609 - "Media bucket runbook: `sevendays-media` (ADR-0019)"
Cohesion: 0.29
Nodes (7): § Fresh bucket at ship (docs/ship-provisioning-runbook.md A4 + B1–B4), § Live round-trip verify, Media bucket runbook: `sevendays-media` (ADR-0019), § Owner handoff: minting the scoped R2 S3 token (owner-operated, ~5 minutes), Re-run / repair commands, Vars and secrets: where each value lives, What exists (verified 2026-09-26)

### Community 617 - "redesign.spec.ts"
Cohesion: 0.18
Nodes (9): ADR-0022, requiredEnv(), ADR-0022, MASK_SELECTORS, SENTINELS, SHARED_MASK_SELECTORS, STABILIZE_CSS, Surface (+1 more)

### Community 618 - "refresh-button.tsx"
Cohesion: 0.39
Nodes (5): isUnavailable(), refreshOutcomeMessage(), RefreshQuerySnapshot, SOURCE_LABELS, sourceLabel()

### Community 639 - "socialLinksFor"
Cohesion: 0.12
Nodes (23): NotFound(), footerContactFor(), socialLinksFor(), Task 2: The chrome, settings read path, glass bar, footer truth, banner, global NotFound/Error, the admin rider (UI-bearing), Global Constraints, Not here, Not here, Rollback (+15 more)

### Community 655 - "File Structure"
Cohesion: 0.18
Nodes (11): E2E Visual Data-Present Sentinels Implementation Plan (#259), File Structure, Global Constraints, Task 1: The spec, the per-surface sentinel map, the failure dump, the in-test evaluation, Task 2: The mis-point demo, AC3's loud-fail path, proven without a live flake, Task 3: The e2e README, the sentinel law joins the visual mechanics, Task 4: The repo gates + the 5-run stability gate (AC4), Task 5: The PR, the evidence quoted, then squash-merge (+3 more)

### Community 657 - "M8 — Admin-CMS Latency Spec"
Cohesion: 0.22
Nodes (8): Further Notes, Implementation Decisions, M8: Admin-CMS Latency Spec, Out of Scope, Problem Statement, Solution, Testing Decisions, User Stories

### Community 662 - "ADR-0025: Read-through edge cache on the API's public catalog reads"
Cohesion: 0.29
Nodes (6): ADR-0025: Read-through edge cache on the API's public catalog reads, Alternatives Considered, Consequences, Context, Decision, The invalidation contract

### Community 666 - "card"
Cohesion: 0.20
Nodes (12): $type, $value, bg, bg, padding, shadow, card, bg (+4 more)

### Community 667 - "admin/src/router.tsx"
Cohesion: 0.38
Nodes (4): options, APP, buildSentryOptions(), SentryFrontendInit

### Community 668 - "ADR-0026: Region placement of the api worker — the SIN hint"
Cohesion: 0.33
Nodes (5): ADR-0026: Region placement of the api worker: the SIN hint, Alternatives Considered, Consequences, Context, Decision

### Community 673 - "split-critical-path: Keep Critical Config in Main Route File"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example, Priority: MEDIUM, split-critical-path: Keep Critical Config in Main Route File, What Goes Where

### Community 675 - "Create Button Polish Spec"
Cohesion: 0.22
Nodes (8): Create Button Polish Spec, Further Notes, Implementation Decisions, Out of Scope, Problem Statement, Solution, Testing Decisions, User Stories

### Community 679 - "ts-query-options-loader: Use queryOptions in Loaders for Type Inference"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example, Good Example: Organizing Query Options, Priority: CRITICAL, ts-query-options-loader: Use queryOptions in Loaders for Type Inference

### Community 681 - "em-dash-sweep.mjs"
Cohesion: 0.09
Nodes (29): Branch law, Controller pre-flight (live-run, record before Task 1), Global Constraints, Plan: #353 (Handover polish: sweep the author-written root files), Scope fences, Self-review record (written after the final append, 2026-11-23), Task 1: the hand-rewritten string, Task 2: the mechanical batch, the hand fixes, and the fix-up pass (+21 more)

### Community 682 - "auth-server-functions: Verify Auth in Server Functions"
Cohesion: 0.25
Nodes (7): auth-server-functions: Verify Auth in Server Functions, Bad Example, Context, Explanation, Good Example: Auth via Middleware, Good Example: Direct Session Check, Priority: HIGH

### Community 687 - "file-shared-validation: Share Validation Schemas Between Client and Server"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, file-shared-validation: Share Validation Schemas Between Client and Server, Good Example, Good Example: Search Param Validation, Priority: LOW

### Community 688 - "sec-csrf-protection: Implement CSRF Protection for Mutations"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example, Good Example: OAuth State Parameter for CSRF in Auth Flows, Priority: CRITICAL, sec-csrf-protection: Implement CSRF Protection for Mutations

### Community 689 - "ADR-0024: Hyperdrive connection caching (BURNED)"
Cohesion: 0.50
Nodes (3): ADR-0024: Hyperdrive connection caching (BURNED), What happened, Where things stand

### Community 690 - "sec-validate-inputs: Validate All User Inputs with Schemas"
Cohesion: 0.25
Nodes (7): Bad Example, Context, Explanation, Good Example, Good Example: FormData Validation, Priority: CRITICAL, sec-validate-inputs: Validate All User Inputs with Schemas

### Community 694 - "cache-defaults: Set Sensible Defaults at QueryClient Level"
Cohesion: 0.29
Nodes (6): Bad Example, cache-defaults: Set Sensible Defaults at QueryClient Level, Context, Explanation, Good Example, Priority: CRITICAL

### Community 696 - "ts-route-context-typing: Type Route Context with createRootRouteWithContext"
Cohesion: 0.29
Nodes (6): Bad Example, Context, Explanation, Good Example, Priority: CRITICAL, ts-route-context-typing: Type Route Context with createRootRouteWithContext

### Community 697 - "file-functions-file: Use .functions.ts Pattern for Server Functions"
Cohesion: 0.29
Nodes (6): Bad Example, Context, Explanation, file-functions-file: Use .functions.ts Pattern for Server Functions, Good Example, Priority: LOW

### Community 698 - "sf-method-selection: Choose Appropriate HTTP Method"
Cohesion: 0.29
Nodes (6): Bad Example, Context, Explanation, Good Example, Priority: CRITICAL, sf-method-selection: Choose Appropriate HTTP Method

### Community 700 - "sf-response-headers: Customize Response Headers When Needed"
Cohesion: 0.29
Nodes (6): Bad Example, Context, Explanation, Good Example, Priority: MEDIUM, sf-response-headers: Customize Response Headers When Needed

### Community 702 - "ADR-0028: Notifications are a derived view — the queue stays the notification"
Cohesion: 0.33
Nodes (5): ADR-0028: Notifications are a derived view: the queue stays the notification, Alternatives Considered, Consequences, Context, Decision

### Community 713 - "linter"
Cohesion: 0.33
Nodes (6): project, qwik, solid, linter, domains, enabled

## Ambiguous Edges - Review These
- `Shadcn` → `minimumReleaseAgeExclude: lucide-react@1.37.0`  [AMBIGUOUS]
  pnpm-workspace.yaml · relation: conceptually_related_to
- `Attire Junction (package_inclusion_attires)` → `Catalog Attires & Universal Privileges`  [AMBIGUOUS]
  docs/adr/0009-normalized-catalog-lookups.md · relation: conceptually_related_to
- `@sevendays/admin — internal dashboard for content + appointments (TanStack Start)` → `PostHog analytics via VITE_POSTHOG_KEY / VITE_POSTHOG_HOST`  [AMBIGUOUS]
  apps/landing/README.md · relation: conceptually_related_to

## Knowledge Gaps
- **256 isolated node(s):** `ADR-0022`, `ADR-0011`, `ADR-0006`, `ADR-0016`, `ADR-0006` (+251 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 6157 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **59 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Ledger` connect `Ledger` to `types/src/index.ts`, `users-tab.tsx`, `Button`, `api-client/src/routes/admin.ts`, `M5 Ticket 04, Public Reads + Trim Rules Implementation Plan`, `requireSession`, `M5 Ticket 07, Admin screens: gallery, testimonials, lookups (UI-bearing) Implementation Plan`, `appointments.test.ts`, `gallery-screen.tsx`, `confirmation-email.ts`, `about.tsx`, `admin/src/lib/api.server.ts`, `posthog.ts`, `notification.tsx`, `light-entity-state.ts`, `AppType`, `r2.ts`, `AppType`, `ServicePackageRead`, `media-routes.test.ts`, `admin/src/lib/nav.ts`, `services/home-reel.ts`, `unwrap`, `resolveSiteSettings`, `admin.functions.ts`, `book.tsx`, `v1 picks runbook`, `home-composition.tsx`, `admin-gallery.ts`, `landing/src/lib/api.functions.ts`, `package-editor.tsx`, `global-search.ts`, `studio-services-screen.tsx`, `socialLinksFor`?**
  _High betweenness centrality (0.034) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `GalleryScreen()` (e.g. with `Task 7: The gallery screen, category rail + upload tray + sortable card grid + photo editor` and `Task 2: The screen wiring, drop zone, cancel, the leave guard (UI-bearing)`) actually correct?**
  _`GalleryScreen()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `ADR-0022`, `ADR-0011`, `ADR-0006` to the rest of the system?**
  _256 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `with` be split into smaller, more focused modules?**
  _Cohesion score 0.05128205128205128 - nodes in this community are weakly interconnected._
- **Why does `v1 picks: the per-PR discipline (main-only runbook)` connect `v1 picks runbook` to `Ledger`?**
  _High betweenness centrality (0.023) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Shadcn` and `minimumReleaseAgeExclude: lucide-react@1.37.0`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._
- **What is the exact relationship between `Attire Junction (package_inclusion_attires)` and `Catalog Attires & Universal Privileges`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._