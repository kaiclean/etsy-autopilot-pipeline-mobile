# Etsy Autopilot

[![Application checks](https://github.com/kaiclean/etsy-autopilot-pipeline-mobile/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/kaiclean/etsy-autopilot-pipeline-mobile/actions/workflows/ci.yml)
[![CodeQL](https://github.com/kaiclean/etsy-autopilot-pipeline-mobile/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/kaiclean/etsy-autopilot-pipeline-mobile/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 22.12+](https://img.shields.io/badge/node-%3E%3D22.12-339933)

Etsy Autopilot is a self-hosted dashboard for one Etsy seller. It researches products, drafts designs and listings with AI, and puts each one in an approval queue. Nothing is published until a person approves it.

I built it for my own shop, which sells print-on-demand products and digital downloads. Most of the daily work is the same research, copywriting, fee maths and order checks, so the app does those and leaves the decisions to me.

It runs without any keys in **demo mode**: seeded demo data (flagged `is_demo`), mock image and text generation, and dry-run Etsy and Printify adapters. Each real service switches on when you add its credentials.

- **Stack:** Next.js 16 (App Router, Turbopack), TypeScript, Tailwind v4, shadcn/ui (Base UI), Drizzle ORM, Postgres (Neon in production, embedded PGlite locally), Recharts, Vitest.
- **Realtime:** Server-Sent Events (`/api/events`) with automatic fallback to 10s polling (`/api/events/poll`). New orders and items awaiting approval raise toasts and web notifications.
- **Safety:** password-protected dashboard, a kill switch that pauses all automation, per-stage pause, daily and monthly AI spend caps, and dry-run publishing by default. Nothing is published without approval in the queue.

| Home (mobile) | Approval queue | Pipeline |
| --- | --- | --- |
| ![Home screen in demo mode](docs/screenshots/home-mobile.png) | ![Approval queue in demo mode](docs/screenshots/queue-mobile.png) | ![Pipeline stages in demo mode](docs/screenshots/pipeline-mobile.png) |

![Desktop pipeline view in demo mode](docs/screenshots/pipeline-desktop.png)

*Screenshots are from local demo mode (`npm run dev`, no keys). Every order, revenue, view and listing figure in them is seeded demo data, not shop results.*

## Status and limits

**Stage:** v0.1.0, a personal single-operator project under active development. No hosted public demo; the production dashboard is password-protected.

| Works today | Demo, mock or dry-run | Known gaps |
| --- | --- | --- |
| Demo mode end to end with no keys: seeded data, mock image/text providers, dry-run Etsy and Printify adapters | Seeded demo rows (`is_demo`) are hidden once live credentials are set | No claim about sales or revenue is made here; analytics only show what Etsy actually reports |
| Etsy Open API v3 drafts, images, files and receipts, and Printify product creation, once credentials are configured | `PUBLISH_MODE=dry-run` is the default; live writes must be armed in Connections → Go live | Etsy's "How it's made" AI disclosure field, buyer messages and Ads have no API ([manual steps](#what-still-needs-a-human)) |
| Fee engine, price ladder, listing validator and quality gates, covered by the Vitest suite in `tests/` | Etsy demand data comes from an operator CSV or a labelled fixture (no scraping) | Gelato order creation and the Shopify marketplace adapter are dry-run only |
| Free hybrid hosting: Netlify dashboard plus a Mac/Linux worker | The Brain (`/brain`) shows only notes ingested into your own database; the repository ships no private vault | One server process is assumed; background runs are not a durable queue |

```mermaid
flowchart LR
  subgraph Pipeline
    R[Research] --> D[Design] --> L[Listing] --> Q{{Human approval}} --> P[Publish] --> O[Orders] --> A[Analytics]
  end
  UI[PWA dashboard] <-->|SSE / server actions| Pipeline
  Cron[GitHub Actions cron or box worker] --> Pipeline
  D -.-> IMG[(Image providers)]
  L -.-> LLM[(LLM provider)]
  P -.-> ETSY[(Etsy API)]
  P -.-> POD[(Printify)]
  Pipeline --> DB[(Postgres: Neon or PGlite)]
```

---

## Quick start (local, no keys needed)

Use Node.js **22.12 or newer** (also required by the optional pg-boss worker).

```bash
npm install
npm run dev            # http://localhost:4317
```

Sign in with the password **`autopilot`**. This dev-only fallback applies when `DASHBOARD_PASSWORD` is unset and is disabled in production.

On first request the app creates an embedded Postgres (PGlite) in `./.data/pglite`, runs migrations, and seeds 30 days of clearly labeled demo data. A **DEMO** badge shows in the header.

Try the whole loop:

1. **Pipeline → Run all.** Research scores about 144 keywords, Design generates placeholder art, and Listing writes titles and tags with fee math.
2. **Queue.** Swipe right to approve, left to reject, or tap to edit title, tags and price. Validation and net margin update live. You get an Undo toast after each decision.
3. **Pipeline → Publish → Run now.** Approved listings are sent to the dry-run Etsy and Printify adapters.
4. **Pipeline → Orders → Run now.** A simulated Etsy receipt arrives, a "New order" toast fires, and POD fulfillment status advances.
5. **Home and Analytics** update without a page refresh.

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 4317 |
| `npm run build && npm start` | Production build and server (port 4317) |
| `npm test` | Vitest: fee math, listing validator, auth, end-to-end mock pipeline |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript (run `npx next typegen` once first; it generates route types) |
| `npm run etsy:types` / `npm run etsy:contract:check` | Generate Etsy declarations from the reviewed snapshot / check reproducibility |
| `npm run db:generate` | Generate a new SQL migration after editing `src/db/schema.ts` |
| `npm run db:seed` | Wipe and reseed **demo** rows only (`is_demo = true`) |
| `npm run images:backfill` | Upload inline `data:` images to the configured S3/Blob bucket and rewrite `image_url`. `--dry-run` only counts them. The maintenance cron rewrites at most 10 rows per run when S3 is configured |

To reset local data completely, stop the server and `rm -rf .data`.

---

## Architecture

```
src/
  db/schema.ts            Drizzle tables: keywords, designs, listings, orders, job_runs, events, costs, daily_stats, settings, push_subscriptions, printify_events
  db/index.ts             Neon (DATABASE_URL) or PGlite; runs migrations from ./drizzle, seeds demo data when empty
  lib/fees.ts             Etsy fee engine for a Swiss seller (see "Fee math")
  lib/listing-validator.ts  Etsy title/tag limits, trademark blocklist, required disclosures
  lib/disclosures.ts      AI-use + production-partner disclosure text appended to every description
  lib/niches.ts           The 5 niches: seeds, style prompts, product mix, price bands
  adapters/
    image/                ImageProvider: mock | higgsfield | openai | replicate | runpod
    llm/                  LLMProvider: mock (templates) | openai
    etsy/                 EtsyAdapter: dry-run | live (Open API v3, OAuth 2 PKCE, drafts, images, files, receipts, stats)
    printify/             PrintifyAdapter: dry-run | live (upload, create product, publish to Etsy, order status)
  pipeline/
    research.ts design.ts listing.ts publish.ts orders.ts analytics.ts
    runner.ts             runStage(): kill switch, pause, concurrency guard, logs, events
  app/(app)/              Dashboard: Home, Pipeline, Queue, Products, Orders, Analytics, Settings, More
  app/api/                pipeline/[stage]/run, cron/[stage], listings/[id], settings, events (SSE), etsy/oauth/*, push/*, webhooks/printify, media/*
  proxy.ts                Auth gate (Next 16's replacement for middleware.ts)
```

Every stage is a plain async function `(ctx) => summary` that talks to adapters through interfaces. Stages can be triggered by Vercel Cron (`/api/cron/<stage>`), by the Run buttons (server actions), or by `POST /api/pipeline/<stage|all>/run`.

On the long-running Railway/Node server, `/api/cron/daily` and `/api/cron/orders` return **202 Accepted** immediately and execute after the response. GitHub Actions treats 202 as success for accepting the request, not proof that the stages finished. Follow start/progress/outcome events in the activity log and persisted stage logs at `/pipeline/live`; orders still runs maintenance afterward. Concurrent daily or orders runs (including manual and `force=1` requests) are skipped for the full run duration within the server process, not just five minutes. This guard assumes one server process/replica; use a distributed lock before scaling replicas. Background work is not a durable queue: a server restart interrupts it, so inspect the logs and trigger a new run if needed. Serverless platforms still impose their own execution limits. Publish mode, prices, and ads are unchanged.

| Stage | Real today | Mock / dry-run fallback |
| --- | --- | --- |
| Research | Seed list, local long-tail modifiers, and `KEYWORD_SEEDS`. Etsy search volume comes from an operator CSV, or `ETSY_DEMAND_SOURCE=fixture` in demo mode only (no etsy.com scraping). `ETSY_API_COMPETITION=true` reads listing counts from Open API v3. Google Trends is tried for 5 keywords per run when no Etsy volume is present. | Seed scores when Trends is blocked and no export is configured |
| Design | Higgsfield / OpenAI Images / Replicate adapters, capped by the daily and monthly AI budget | Demo only: niche-themed placeholder art. A live shop fails the stage until `IMAGE_PROVIDER` is set. |
| Listing | OpenAI JSON writer, then sanitize, validate, and price with the fee engine. Digital galleries are a downscaled render of the real artwork. | Demo only: deterministic niche templates. A live shop fails the stage until `LLM_PROVIDER=openai` and `OPENAI_API_KEY` are set. |
| Approval | Always a human gate: swipe, edit inline, undo | — |
| Publish | Etsy draft plus preview image and delivery file. Printify product create only. Activate and Publish to Etsy are human actions. | Records payloads and returns `dry-…` ids |
| Orders | Etsy `getShopReceipts`, Printify order status | Simulated receipts, fulfillment advances each sync |
| Analytics | Available Etsy listing counters, rollups, ads budget booking. Missing metrics stay unknown, not fresh zeros. | Demo-only simulated view growth |

More detail on fee maths, the Etsy integration rollout, supplier sourcing and the listing validator: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Setup and deployment

Demo mode needs no configuration. For real use, [docs/SETUP.md](docs/SETUP.md) lists every environment variable, the deployment options and where to get credentials for Etsy, Printify, web push, image storage and the image providers.

## What still needs a human

These can't be automated through Etsy's APIs today:

- **The per-listing "How it's made" / AI-tools disclosure field.** The API doesn't expose it (etsy/open-api discussion #1630). After a draft exists, open it in Shop Manager and set the field. Activation in this app is separate: verify the delivery file, then click Activate on that listing. The disclosure *text* is added to every description automatically.
- **Digital file check.** Open the real PNG (not the gallery preview). Products → Read delivery file stores the filename, pixel size, bytes and hash. **I opened this file** records that you did. Activate stays disabled until both exist, and it is refused while the image provider is the mock placeholder.
- **POD sample.** For each blueprint + print provider you intend to sell, order a physical sample and record it on the listing. Publish to Etsy stays disabled without that row.
- **Buyer messages.** Etsy has no messaging API (discussion #677). Use saved replies in the Etsy app.
- **Etsy Ads.** There is no Ads API. Set the daily budget in Etsy, and mirror it under Settings → "Etsy Ads daily budget" with "Etsy Ads running" switched on so profit accounts for it.
- IP/trademark judgment (the blocklist catches obvious terms only), sample quality checks, disputes, account verification, and taxes (AHV, income tax).
- Production-partner settings in Etsy, and the Printify ↔ Etsy store connection.

## Security notes

- Every route except `/login`, `/offline`, the manifest, the icons, `sw.js`, `/api/cron/*`, `/api/media/*`, and `POST /api/webhooks/printify` requires a signed, httpOnly session cookie (HMAC-SHA256, 30 days). Cron routes require `CRON_SECRET`. The Printify callback checks `x-pfy-signature` when `PRINTIFY_WEBHOOK_SECRET` is set, and production refuses the call when that secret is missing. Media keys are unguessable object ids, not a directory listing.
- Server actions re-check the session.
- Production refuses to start a session if `DASHBOARD_PASSWORD` or `AUTH_SECRET` is missing.
- In live mode, rows flagged `is_demo` are hidden everywhere. `npm run db:seed` touches only those rows.

See [SECURITY.md](SECURITY.md) to report a vulnerability privately.

## Contributing, changelog and license

- [CONTRIBUTING.md](CONTRIBUTING.md): local setup, the checks CI runs, and pull request rules.
- [CHANGELOG.md](CHANGELOG.md): release notes, starting with v0.1.0.
- More docs: [free hosting](docs/FREE_HOSTING.md), [Brain](docs/brain.md), [daily Reel analysis](docs/BRAIN_DAILY.md), [multi-marketplace design](docs/multi-marketplace.md), [multi-shop blueprint (proposal)](docs/MASTER_BLUEPRINT.md).
- Licensed under the [MIT License](LICENSE).

## Next steps

- Leave `PUBLISH_MODE=dry-run`. Arm live writes from Connections → Go live after the checkbox and `CONFIRM`. Digital drafts are never auto-activated. POD products are not published to Etsy until you record a sample and click Publish to Etsy on that listing.
- After a live Printify publish, confirm a webhook row links `printify_product_id` to the Etsy listing id before relying on order sync.
