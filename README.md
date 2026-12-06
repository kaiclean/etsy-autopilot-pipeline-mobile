# Etsy Autopilot

[![Application checks](https://github.com/kaiclean/etsy-autopilot-pipeline-mobile/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/kaiclean/etsy-autopilot-pipeline-mobile/actions/workflows/ci.yml)
[![CodeQL](https://github.com/kaiclean/etsy-autopilot-pipeline-mobile/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/kaiclean/etsy-autopilot-pipeline-mobile/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 22.12+](https://img.shields.io/badge/node-%3E%3D22.12-339933)

A self-hosted, mobile-first dashboard that drafts Etsy listings with AI and keeps a human approval step before anything is published. It is built for one seller and runs in a no-keys **demo mode** out of the box.

**Why:** running a small print-on-demand and digital-download shop means repeating the same research, design, copywriting, fee math and order checks every day. This project automates the repetitive parts and leaves the decisions (what to publish, at what price) to the seller.

Command center for Kai's Etsy shop ("Designed by Kai", Switzerland, CHF), which sells AI-designed digital downloads and print-on-demand (POD) products. It runs a six-stage pipeline (research → design → listing → **your approval** → publish → orders → analytics) on a schedule. You control all of it from a mobile-first, installable dark-mode PWA that also works on desktop.

**Free hybrid deployment:** run the dashboard on Netlify and the scheduled pipeline on an existing Mac with `AUTOPILOT_EXECUTION=box` and `FREE_ONLY_MODE=true`. See [the complete setup and migration guide](docs/FREE_HOSTING.md). Jobs are persisted before the web request returns; the Mac executes them without an inbound home port. Free-tier quotas and provider subscriptions must be checked separately.

Everything runs out of the box in **demo mode**: seeded demo data (flagged `is_demo`), mock image and text generation, and dry-run Etsy/Printify adapters. As you add credentials, each piece switches to the real service on its own.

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

### Fee math

`src/lib/fees.ts` uses USD 0.20 listing fee (at 0.8278 CHF/USD), 6.5% transaction, 4% + CHF 0.50 processing, 8.1% VAT on those fees, and an optional 15% Offsite Ads fee. POD base and shipping cost are subtracted too. Rounding happens only at the output. Worked examples (computed by `tests/fees.test.ts`, not sales data):

- A digital download at CHF 8.00 nets **CHF 6.37** (79.7%), or **CHF 5.17** if the sale is attributed to Offsite Ads.
- A POD A3 poster at CHF 29.00 (Printful USD 10.90 + 4.99) nets **CHF 11.84** (40.8%), or **CHF 7.49** with Offsite Ads.

`suggestPrice()` prices in CHF (`.90` retail rounding). Margins are per product type, set in Settings:

- **Print-on-demand** targets **30%** net (clamped to 25–35%). A competitor anchor in CHF (mug 19.90, A3 poster 24.90) wins when it is lower than the margin price and still clears print cost, so listings are not pinned to the niche ceiling.
- **Digital downloads** target **75%** or more. Niche floors still apply. Offsite Ads makes 75% unreachable (fees approach ~26%), so those prices stay on the floor instead of the cap.

Before this change a global 55% target, with Offsite Ads on, solved near CHF 54 (mug) and CHF 74 (poster) and then clamped to the band max: mugs CHF 49.90 and gothic posters CHF 44.90. At the 30% default, the same products land in the competitive bands (mug about CHF 15–25, poster about CHF 18–33). Covered in `tests/fees.test.ts`.

Digital publish defaults to **one verified artwork file**. Optional export packs must be explicitly generated and verified before approval; they never promise unproduced sizes, new aspect ratios, editable templates, or invented print resolution. POD queue images use a template mockup at `/api/mockup/{preset}`; the print file stays the design artwork.

### Etsy integration reliability and rollout

The official [`etsy/open-api`](https://github.com/etsy/open-api) project is a contract/announcements source, not an SDK installed by this app. `data/etsy-openapi.snapshot.json` is the reviewed October 5, 2026 snapshot; `data/etsy-openapi.provenance.json` records its canonical URL, pinned mirror, retrieval date, and SHA-256. Etsy's canonical documentation host was unreachable during implementation, so this is **not** a claim that the live contract has remained unchanged. Regenerate with `npm run etsy:types`; review changes before replacing the snapshot. The scheduled **Etsy contract compatibility** workflow compares the canonical schema with `oasdiff`; it never updates code or deploys automatically.

- Publishing, receipts, competition research, and Etsy hot signals share the fixed-origin transport: deadlines, bounded response sizes, safe errors, read-only retries, quota cooldowns, and a small operational quota reserve. Quota observations are process-local; this does not promise cluster-wide quota enforcement. Etsy HTML scraping is disabled regardless of `HOT_SCRAPE_ENABLED`.
- Token refresh is serialized per shop with a database lease and compare-and-swap persistence. A shop cannot borrow another shop's tokens. To rotate the application shared secret, obtain the replacement through Etsy, update every deployment/worker's `ETSY_SHARED_SECRET`, restart them, and verify an authenticated read and token refresh before revoking the old secret. Follow Etsy's actual overlap/rotation policy; never commit either value. Webhook endpoint signing secrets are a different credential.
- Receipts filter by modification time and paginate by immutable receipt IDs, persist redacted source observations, and advance an overlapping watermark only after a complete batch succeeds. Edits cannot reorder already-matching receipts between pages; newly eligible older IDs are recovered by the next overlapping run. Late payment, cancellation, and refund observations reconcile existing orders without creating a second supplier-fulfillment path. Canceled/refund-pending orders remain auditable but are excluded from revenue and conversion aggregates.
- Original money amounts, divisors, and currencies are preserved. Non-CHF receipts require explicit fresh `ETSY_FX_RATES_JSON` conversion evidence; no currency or `/100` assumption is substituted. Unconvertible batches fail visibly without advancing the cursor.
- Missing listing counters preserve previous observations but invalidate analytics freshness. The reviewed API schema does not promise listing views, keyword search volume, competitor sales, or complete advertising analytics. Do not infer those from competition counts.
- Live draft creation requires an explicitly configured, verified leaf seller taxonomy and a verified CHF shop before sending CHF prices. Automatic foreign-currency draft pricing is not enabled. Variation-scale validation helpers are available for reviewed future mappings; **there are no direct inventory writes** competing with Printify.
- Ambiguous Etsy writes are not retried automatically. An uncertain draft creation or interrupted publish is held for operator reconciliation; first inspect Etsy and attach/resolve the existing resource rather than clearing the hold blindly.

**Durable reconciliation:** pg-boss is the single queue implementation. Opt in with `ETSY_EVENTS_ENABLED=true` and a TCP Postgres URL (`ETSY_QUEUE_DATABASE_URL`, otherwise `DATABASE_URL`) pointing to the **same application database**. Embedded PGlite remains the demo/test store, not the production queue. Schedule authenticated `GET /api/cron/etsy-events` at a suitable cadence using `CRON_SECRET`; the endpoint drains bounded work without relying on a background process surviving a serverless request.

An operator can enqueue a read-only repair with authenticated `POST /api/cron/etsy-events`, a UUID `Idempotency-Key`, and JSON fields `shopId` (local shop UUID), `resourceType` (`receipt` or `listing`), and `resourceId` (numeric Etsy identifier). Accepted work is durably recorded before **202**. Queue dispatch recovery, retry limits, dead-letter state, and shop-scoped replay survive restarts. Keep the existing orders polling schedule enabled.

**Public webhook limitation:** `/api/webhooks/etsy` is separate from Printify and intentionally returns **503** even if `ETSY_WEBHOOK_ENABLED=true`. Current Etsy signature-entry syntax and a genuine signed delivery could not be independently verified. Do not register or enable production delivery until the raw-body/signature contract is verified and implemented, replay/forgery tests pass, and a portal delivery succeeds. An environment switch cannot bypass this gate. No unverified public events are accepted.

**Artwork and copy evidence:** Sharp validates PNG/JPEG/WebP with byte/pixel/time limits, orientation handling and sRGB previews. Designs record provider, workflow fingerprint and available seed/model references; listings retain gallery metadata and a versioned copy-input hash. This does not establish a model's commercial-use licence. Pin and review ComfyUI workers, models and custom nodes separately.

Print-ready output uses per-product pixel targets, prefers Printify placeholder dimensions, and records the measured source/output pixels and upscale method. Real-ESRGAN x4plus runs with ONNX Runtime CPU tiles when `REALESRGAN_MODEL_PATH` or an S3 `REALESRGAN_MODEL_KEY` is configured, or downloads the pinned x4plus ONNX from `REALESRGAN_MODEL_URL` (default Hugging Face revision 899dc1e, SHA-256 verified via `REALESRGAN_MODEL_SHA256`, cached in tmp, 250 MiB cap; `off` disables). The dashboard Integrations panel shows whether Real-ESRGAN is ready or on Lanczos fallback. Without the BSD-3-Clause ONNX weights, Lanczos output is held for posters/apparel and large digital files; standard digital and mugs remain eligible only after their pixel gates pass. `CLOUDFLARE_IMAGE_MODEL` defaults to the existing FLUX.1 schnell; the opt-in FLUX.2 klein-4b model generates up to 1920×1920 and reserves an estimated 1,000 neurons per request against the daily 10,000-neuron allowance.

For an owned, unsent digital draft, `POST /api/listings/{id}/exports` prepares explicit same-aspect, no-upscale exports through configured permanent storage. At most four exports plus the original are allowed, each at most 20 MiB. Stored bytes are read back and SHA-256 checked. Changing the pack clears prior approval and delivery verification; approve and verify every promised file again before activation. Pack activation also requires a successfully completed Etsy publish whose recorded attachment fingerprint matches the current files; failed or in-flight uploads cannot be activated. Existing single-file listings remain supported.

**Financial evidence:** Analytics accepts authorized seller exports through `POST /api/etsy/finance/import` and its authenticated import control. Imports preserve original money, open-ended ledger categories, provenance and immutable deduplication keys without retaining buyer/contact data or raw exports. Observed fee/refund/supplier components remain distinct from existing fee estimates; partial evidence does **not** become reconciled actual profit. Payment processing fees alone are not all Etsy fees. Automatic ledger ingestion and complete profit reconciliation remain gated on verified endpoint/divisor/coverage contracts.

Health recommendations are evidence-based, human-approved suggestions, not automatic title, price, stock, or ad changes. Low samples or unavailable/stale views suppress conversion advice. Existing Vitest checks cover conservative recommendation behavior; Promptfoo and Trigger.dev are not installed as duplicate evaluation/queue systems.

The shared transport emits OpenTelemetry API request spans, status counts and latency with method/status/priority only—no tokens, URLs, buyer details or provider bodies. Without a separately configured OpenTelemetry SDK/exporter these are no-op; no telemetry leaves the deployment by default.

**Go-live gate:** deploy read-only sync first, validate a representative backfill and financial import, exercise queue restart/replay recovery, then test one human-approved draft and its downloaded files/physical sample. Real Etsy/Printify/AI/storage credentials, OAuth scopes, production auth, taxonomy, budgets and existing approval gates must all be verified before selecting Go live. Both the host `PUBLISH_MODE=live` and the dashboard's explicit confirmation are required. This implementation does not enable live mode merely because local tests pass; public-webhook verification remains a separate prerequisite for webhook reception.

### Supplier sourcing (dry-run)

`drizzle/0016_sourcing.sql` is journaled and applied automatically on database connection. Its `IF NOT EXISTS` statements safely support databases where it was already applied manually. Preset costs remain estimates until fresh qualifying quotes are available.

**Upgrading an already-migrated database:** Drizzle only runs migrations newer than its latest recorded timestamp. If `0018` or later ran before `0016`/`0017` were restored to the journal, those earlier entries are skipped. Apply the existing idempotent SQL explicitly on that database if their tables are missing:

```sh
psql "$DATABASE_URL" -f drizzle/0016_sourcing.sql
psql "$DATABASE_URL" -f drizzle/0017_marketplace_listings.sql
```

When generating future Drizzle migrations, preserve the sourcing tables with idempotent SQL rather than recreating them. `orders.sourcing_recheck` is accessed with explicit SQL so existing order queries still work if that column is unavailable.

Products → **Compare suppliers** shows each enabled product across CH, EU (Germany representative), and US. The existing daily Maintenance cron refreshes quotes from every connected Printify provider and Gelato. Quotes are reused for at most 24 hours. Only explicit in-stock quotes with complete USD base and shipping costs qualify; the cheapest landed CHF cost wins, with production days breaking ties. Unknown stock, cost, or production time displays `—`. No qualifying quote preserves the current choice and records an alert.

`SOURCING_DEFAULT_REGION` defaults to `CH`; the persisted `sourcing.defaultRegion` setting can override it. `SOURCING_SWITCH_THRESHOLD_PCT` defaults to `10`. Listing prices and margins use fresh chosen costs, otherwise preset costs carry a `sourcing_estimate` warning. Products without verified preset or sourced costs are skipped. Default Printify presets retain their existing listing eligibility and demo status; Gelato and non-default presets stay dry-run-only. Sourcing never changes publish mode or bypasses publish gates.

New POD receipts force fresh reads for the actual buyer country, recorded separately in `supplier_quotes.destination_country` so they do not overwrite representative region comparisons. Rechecks use the current SKU and the cheapest previously observed alternative per supplier instead of rediscovering large catalogs during receipt ingestion. Stock failures or cost increases above the threshold record a fallback recommendation in `orders.sourcing_recheck` and an event. This never places or moves a supplier order or changes publish mode. Live receipt profit is not recalculated using a simulated fallback. Printify base cost must come from an actual cost field, never retail price. Gelato catalog pricing alone does not prove stock or region-only shipping; unavailable API facts remain unknown. Optional Printful is not connected.

### Listing validator

`src/lib/listing-validator.ts` checks:

- The title is 140 characters or fewer, with at most 3 all-caps words, allowed characters only, and each of `% : &` used at most once.
- There are **exactly 13** unique tags, each 20 characters or fewer, using only letters, numbers, spaces, `-` and `'`.
- No terms from the trademark blocklist appear.
- The AI disclosure is present, plus the production-partner disclosure for POD.
- The price is at least CHF 0.20.

Invalid listings can't be approved or published. `tests/listing-validator.test.ts` covers the boundaries (140 vs 141 characters, 12, 13 and 14 tags, 20 vs 21-character tags, duplicates, trademarks, missing disclosures).

---

## Environment variables

All configuration comes from environment variables. See [`.env.example`](.env.example) for the full annotated list. Secrets are never stored in the database or shown in the UI.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DASHBOARD_PASSWORD` | prod | Dashboard password |
| `AUTH_SECRET` | prod | Signs session cookies (`openssl rand -base64 32`) |
| `CRON_SECRET` | prod | Protects `/api/cron/*` (Vercel sends it automatically) |
| `DATABASE_URL` | prod | Neon Postgres connection string. Embedded PGlite is used when empty. |
| `APP_URL` | live publish | Public base URL, used for absolute image URLs, `/api/media`, and the Printify callback |
| `DEMO_MODE` | — | `true`/`false` to force. Default: on until Etsy keys exist. |
| `PUBLISH_MODE` | — | Leave `dry-run`. The dashboard Go live control is the switch. Webhooks and image storage do not turn publishing on. |
| `ETSY_API_KEY`, `ETSY_SHARED_SECRET`, `ETSY_SHOP_ID`, `ETSY_REDIRECT_URI` | live Etsy | Etsy Open API v3 app |
| `PRINTIFY_API_TOKEN`, `PRINTIFY_SHOP_ID`, `PRINTIFY_PRESETS_JSON` | live POD | Printify credentials and explicit per-preset blueprint/provider/variant pins |
| `PRINTIFY_PIN_PRESET`, `PRINTIFY_BLUEPRINT_ID`, `PRINTIFY_PRINT_PROVIDER_ID`, `PRINTIFY_VARIANT_IDS` | legacy POD pin | Single pin applies only to `PRINTIFY_PIN_PRESET` (default `posterA3`), never to every product |
| `PRINTIFY_WEBHOOK_SECRET` | production webhooks | HMAC secret you send as `secret` when creating Printify webhooks. Callback: `POST $APP_URL/api/webhooks/printify` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | background push | Web Push keys. `npm run vapid:generate`. Subject is `mailto:you@example.com`. |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `S3_BUCKET` | stored art | S3-compatible upload (Railway, AWS, R2). Optional `S3_PUBLIC_BASE_URL`, `S3_URL_MODE`, `S3_FORCE_PATH_STYLE`. |
| `BLOB_READ_WRITE_TOKEN` | stored art | Vercel Blob, used only when the S3 variables are not all set. |
| `IMAGE_PROVIDER` + `HIGGSFIELD_API_KEY` / `HIGGSFIELD_API_SECRET`, or `OPENAI_API_KEY` (+ optional `OPENAI_BASE_URL`, `OPENAI_IMAGE_MODEL`), or `REPLICATE_API_TOKEN` | real art | Image generation (OpenAI or OpenRouter) |
| `LLM_PROVIDER=openai` + `OPENAI_API_KEY` (+ optional `OPENAI_BASE_URL`, `OPENAI_MODEL`) | real copy | Listing writer (OpenAI or OpenRouter) |

### Printify blanks and supplier previews

Run `npm run printify:catalog -- --preset mug` for **read-only** candidate blueprints, providers, shipping coverage and variant placeholder dimensions. Choose real catalog IDs and configure only the presets you intend to offer, for example:

```json
{"mug":{"blueprintId":123,"printProviderId":45,"variantIds":[678]}}
```

The IDs above are examples, not a recommended blank. Put the selected mapping in `PRINTIFY_PRESETS_JSON`. JSON pins override the legacy pin for the same preset. Missing pins hold the product rather than substitute the poster blank. The health card shows pin status by product name and the last known webhook-registration status, without exposing credentials.

POD approval prepares a Printify **supplier preview without publishing**. Catalog placeholders determine placement; undersized artwork is refused against shared print targets. The queue labels supplier and illustrative views separately and requires at least three supplier mockups before approval, with up to ten gallery images. If Printify is still rendering, retry approval after “Waiting for Printify mockups”. Provider processing/shipping times and the Printify production-partner disclosure are required; missing provider timing is held rather than guessed.

The physical-sample gate remains required for the separate human Publish to Etsy action. Direct physical Etsy draft creation is disabled; Printify remains the physical fulfillment path. Digital descriptions disclose AI assistance, file format, measured pixels and print size. None of these checks enables live mode, publishes a Printify product or activates an Etsy listing.

---

## Deploy to Netlify + Neon with a local Mac worker

Follow [Free hosting with a macOS worker](docs/FREE_HOSTING.md). The proposed shop deployment is Netlify Free for the dashboard, Neon Free for the shared database, Supabase Free for S3-compatible artwork, and an existing Mac for scheduled jobs and Real-ESRGAN. Start from `.env.free.example`, keep the private copy at `.env.box`, and run `npm run free:check` before installing the Mac LaunchAgent.

`AUTOPILOT_EXECUTION=box` changes stage controls and cron calls to durable queue submissions. The response means **queued**, not finished; inspect the saved job/stage outcome. The worker creates scheduled jobs itself and drains the queue. Disable the old external/GitHub/Vercel schedules once this mode is selected so the same stage is not submitted by multiple schedulers. Existing automation schedules, approval and human activation/sample gates remain in force.

`FREE_ONLY_MODE=true` refuses paid inference providers and paid fallback; it cannot verify a provider's actual subscription. Local Ollama uses `LLM_PROVIDER=ollama-local`. Artwork storage in this mode requires a Supabase S3 endpoint and `SUPABASE_STORAGE_PLAN=free`. Keep actual accounts on Free and monitor their shared quotas. Exceeding a hard limit may stop the application. Electricity, marketplace fees and POD production are separate costs.

An existing Railway/Node deployment remains supported with the default inline execution mode while the migration is tested. GitHub's standard public runners can provide free CI, but the existing account billing lock must be resolved separately. Production jobs in the new mode do not depend on GitHub Actions or Netlify scheduled functions.

Vercel Hobby is restricted to personal, non-commercial projects and is not the proposed host for an Etsy business. Production requires a real `DATABASE_URL`; embedded PGlite is a local demo/test database and is rejected in production. Use the migration guide's backup, callback verification and rollback procedure before retiring the previous host.

---

## Getting API credentials

### Etsy Open API v3

1. Open your shop first. Swiss sellers are supported and get payouts in CHF.
2. Go to <https://www.etsy.com/developers/your-apps> → **Create a new app**. Describe it as a personal tool for your own shop, for example "Manage my own shop's listings and orders".
3. Copy the **Keystring** into `ETSY_API_KEY` and the **Shared secret** into `ETSY_SHARED_SECRET`.
4. Register a callback URL such as `https://<your-domain>/api/etsy/oauth/callback` (and `http://localhost:4317/api/etsy/oauth/callback` for local testing), and set `ETSY_REDIRECT_URI` to match it exactly.
5. New apps start with personal access, which is enough for your own shop. Commercial access is only needed for other people's shops.
6. Deploy, then go to **Settings → Connect Etsy shop**. That runs OAuth 2 with PKCE (scopes `listings_r listings_w transactions_r shops_r`) and stores the refreshable token in the `settings` table.
7. Set `ETSY_SHOP_ID`. After connecting, the numeric user id is the prefix of the access token, and `GET /v3/application/users/{user_id}/shops` returns the shop id.
8. Optionally pick seller taxonomy ids (`GET /v3/application/seller-taxonomy/nodes`) for `ETSY_TAXONOMY_ID_DIGITAL` / `_POSTER`.
9. Leave `PUBLISH_MODE=dry-run`. When a dry-run looks right, open **Connections → Go live**, check the box, and type `CONFIRM`. That arms writes. Live digital publishing creates **drafts only**. There is no `ETSY_ACTIVATE` flag. A listing becomes active only when a human has recorded the delivery file (filename, pixel size, bytes, hash), marked that file verified, and clicked **Activate** on that listing. The cron never activates.

### Printify

1. Create a Printify account and connect it to your Etsy shop (Printify → My stores → Add → Etsy).
2. Go to Account → Connections → **Generate API token** with scopes shops, catalog, products, uploads and orders, and set `PRINTIFY_API_TOKEN`.
3. `curl -H "Authorization: Bearer $PRINTIFY_API_TOKEN" https://api.printify.com/v1/shops.json` returns the id of your Etsy-connected shop. Set it as `PRINTIFY_SHOP_ID`.
4. Choose a product template:
   - `GET /v1/catalog/blueprints.json` gives the blueprint (for example a matte poster) → `PRINTIFY_BLUEPRINT_ID`.
   - `GET /v1/catalog/blueprints/{id}/print_providers.json` → `PRINTIFY_PRINT_PROVIDER_ID`.
   - `GET /v1/catalog/blueprints/{id}/print_providers/{pid}/variants.json` → comma-separated `PRINTIFY_VARIANT_IDS`.
5. In Etsy, set Printify as a **production partner** (Shop Manager → Settings → Production partners) with the correct ship-from location.
   The publish run **creates** the Printify product and stops. It does not call Printify `publish.json`. Publishing that product to Etsy is a per-listing button. It stays blocked until you record a physical sample for that blueprint id + print provider id (Products → the listing → Record sample). Live creation does not auto-pick a provider: `PRINTIFY_BLUEPRINT_ID`, `PRINTIFY_PRINT_PROVIDER_ID` and `PRINTIFY_VARIANT_IDS` are required, and they are the only blueprint that live products use. Order a sample of that pair before you record it.
6. Point webhooks at `POST https://<your-domain>/api/webhooks/printify`. Topics: `order:created`, `order:updated`, `order:sent-to-production`, `order:shipment:created`, `order:shipment:delivered`, `product:publish:started`, `product:publish:succeeded`. The daily maintenance cron registers any topic that is not already aimed at that URL, using `PRINTIFY_WEBHOOK_SECRET` as the webhook `secret`. It skips that step in dry-run or demo mode, and when the Printify env vars are missing. Printify signs the raw body as `sha256=<hmac>` in `x-pfy-signature`. The handler stores the event once, strips buyer contact fields, and when the ids match a local row it records the Etsy listing id and Printify order id. It does not call Printify or Etsy, so it is safe while `PUBLISH_MODE=dry-run`. Production rejects unsigned deliveries.

The cron creates the Printify product and sets status `pod_created`. That row is not on Etsy yet, so the orders stage does not poll it and does not alert on it. **Publish to Etsy** is the human step. After Printify accepts that publish, the row becomes `publishing` (dashboard: “Awaiting Etsy id”) until `external.id` exists. The orders stage then polls `GET /v1/shops/{shop_id}/products/{product_id}.json` and writes that id; the webhook still does the same write. A numeric id promotes the row to `published`. Receipts for an Etsy listing id the pipeline does not know yet are stored as unmatched and linked when the id arrives. After 24 hours in `publishing` the orders stage emits `listing.awaiting_etsy_id` once per listing (also a push when failed-job notifications are on). The wait starts at `pod_published_at`.

No new environment variables. The poll and the backfill fetch use `PRINTIFY_API_TOKEN` and `PRINTIFY_SHOP_ID`. `PRINTIFY_WEBHOOK_SECRET` is still only for the webhook.

Backfill (migration `0004` does the same status rewrite on startup):

- legacy `published` POD rows with a null Etsy id become `publishing`
- `pod_created` rows that already have `pod_published_at` and a null Etsy id become `publishing`
- `pod_created` rows that have not been sent to Etsy stay `pod_created`

```bash
npm run backfill:etsy-ids                 # status only, no network
npm run backfill:etsy-ids -- --fetch      # GET each Printify product; does not publish
```

`--fetch` refuses to run unless both Printify variables are set.

### Web Push

The service worker already shows `{ title, body, url }` payloads. To deliver them while the PWA is closed:

1. Run `npm run vapid:generate` and put `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` (`mailto:…`) in the server environment. Do not commit them.
2. Open **Settings** and enable notifications. The browser subscribes and `POST /api/push/subscribe` stores the endpoint. Use **Send test** to confirm.
3. Sales (`order.new`), listings awaiting approval (`approval.pending`), and failed jobs or publishes send a push. If VAPID is missing, Settings says so and in-app toasts still work. Expired subscriptions (HTTP 404/410) are deleted.

### Image storage

OpenAI, Higgsfield, Replicate, and the mock adapter pass generated bytes through object storage before the URL is saved:

- **S3 (preferred on Railway):** set `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3` (or `AWS_ENDPOINT_URL`), `AWS_REGION`, and `S3_BUCKET` (also accepts `AWS_S3_BUCKET_NAME`). With `S3_PUBLIC_BASE_URL`, that public URL is stored. Otherwise the database stores `$APP_URL/api/media/designs/…`, which streams the private object. `S3_URL_MODE=signed` stores a 7-day presigned URL instead.
- **Vercel Blob:** set `BLOB_READ_WRITE_TOKEN` only when S3 is not configured. Blob's public URL is stored.
- With neither, the design stage refuses the image and leaves the keyword unselected so it can be retried after storage is configured. Storage does not change the publish choice. Leave `PUBLISH_MODE=dry-run` and arm writes from Connections.

Neon’s HTTP driver rejects any result larger than 64 MB. Orders joins each receipt to `listings.image_url`, and a digital gallery URL used to embed the full `data:` artwork in `src`, so a few hundred rows exceeded that cap while the page still returned HTTP 200. Orders, analytics, products, queue, and the home review strip now select a compact URL: a normal http(s) or app path is kept, an oversized `/api/preview` drops `src`, and a raw `data:` value becomes a niche preview. The orders and analytics stages also skip the image columns.

Images already saved as `data:` (or as a preview URL that contains one) stay in the table until you rewrite them:

```bash
npm run images:backfill -- --dry-run   # counts rows and bytes, no uploads
npm run images:backfill                # uploads via the existing S3 or Blob env, then updates image_url
```

The script reads `DATABASE_URL` and the storage variables above. It does not add new secrets. Each image is loaded on its own, in chunks, so the backfill itself stays under the 64 MB cap. The same bytes are uploaded once. A gallery that was the same data URL as its delivery file is saved as `/api/preview?…&src=<stored url>` so the preview and the buyer file stay different. `/api/cron/maintenance` rewrites at most 10 of those rows per run when S3 is configured, so the work happens on Railway without copying secrets out. The CLI still processes every row when you already have the environment locally.

### Higgsfield / OpenAI / Replicate / RunPod / Cloudflare

**RunPod print output:** configure worker-comfyui's `BUCKET_ENDPOINT_URL`, `BUCKET_ACCESS_KEY_ID`, and `BUCKET_SECRET_ACCESS_KEY` on the **worker endpoint**, not in source control. Use the worker's S3 upload path for upscaled PNGs: a 4096×6144 poster can exceed the `/run` 10 MB result limit when returned inline as base64. This implementation keeps the 4× print workflow and chooses S3 upload, not a lower-resolution fallback. Ensure app object storage is also configured. The adapter immediately downloads `s3_url` output and re-stores it there; an unavailable download/upload fails instead of keeping an expiring URL. Public HTTPS bucket hosts are permitted; private addresses and redirects are not. Errors include job IDs, output keys and truncated worker errors, with URLs and image data redacted.

**Recover designs:** run `npm run designs:assess -- 68 69 70 71 72` against the intended database to preview fresh vision scores, then add `--apply` to save the results. To reassess already-scored art under the defects/notes logic, use `npm run designs:assess -- --rescore 73 74` (also preview-only unless `--apply` is added). All commands call the configured live vision model and can incur assessment cost. Only live designs in generated/rejected/needs_review states are eligible; existing scores are skipped unless `--rescore` is set. Passing assessments return to `generated` for Listing; actual failures become `rejected`, and unavailable vision becomes `needs_review` with a sanitized error reason. This never creates or approves listings, touches listed/approved/published designs, or publishes. Keep `PUBLISH_MODE=dry-run`.

**Upscale selected designs:** `npm run designs:upscale -- --ids 118,119,120` previews measured output, reruns listing quality checks, and removes unsupported set/bundle/pack claims. Add `--apply` to store files and update eligible draft rows. The command does not call Etsy or activate listings; activated/published listings are never changed.

- **Higgsfield:** create API credentials on your Higgsfield account, then set `IMAGE_PROVIDER=higgsfield`, `HIGGSFIELD_API_KEY` and `HIGGSFIELD_API_SECRET`. The adapter uses submit-then-poll. Its endpoint paths are configurable (`HIGGSFIELD_API_BASE`, `HIGGSFIELD_TEXT2IMAGE_PATH`) because the public API surface changes, so **verify them against your account's API docs**. Free-plan images are watermarked; you need a paid plan for sellable files.
- **OpenAI / OpenRouter:** set `OPENAI_API_KEY`, then `LLM_PROVIDER=openai` for listing copy and/or `IMAGE_PROVIDER=openai` for art. `OPENAI_BASE_URL` defaults to `https://api.openai.com/v1`. Point it at `https://openrouter.ai/api/v1` and use an OpenRouter key to call OpenRouter the same way. Chat model is `OPENAI_MODEL`; image model is `OPENAI_IMAGE_MODEL` (OpenRouter example: `google/gemini-2.5-flash-image`).
- **Replicate:** set `IMAGE_PROVIDER=replicate` and `REPLICATE_API_TOKEN`. The default model is flux-schnell.
- **Cloudflare Workers AI:** set `IMAGE_PROVIDER=cloudflare`, `CLOUDFLARE_ACCOUNT_ID`, and `CLOUDFLARE_API_TOKEN` with Workers AI Run permission. Uses `@cf/black-forest-labs/flux-1-schnell` (4 steps) and the free allocation, subject to Cloudflare quotas/billing. Native-resolution base64 JPEGs are stored through the existing image-storage path. This model does not support requested dimensions/aspect ratios or seeds; poster quality gates remain unchanged. Connections → Test connection makes a real image request.
- **Optional fallback:** set `IMAGE_FALLBACK_PROVIDER` to another real provider (with its credentials configured) to try it once when the primary fails. Unset means no fallback. Failures remain visible in logs/activity even when fallback succeeds, and budget checks reserve the sum of both estimates; successful fallback accounts for the primary estimate as a conservative allowance for failed-but-billable requests. Mock fallback is not allowed. Test connection tests the primary directly. The default provider, publish mode, product prices, and ads are unchanged.
- **RunPod Serverless ComfyUI:** set `IMAGE_PROVIDER=runpod`, `RUNPOD_API_KEY`, `RUNPOD_ENDPOINT_ID`, and `RUNPOD_COMFY_WORKFLOW`. Use ComfyUI's **Export for API** JSON as the workflow. Replace the positive prompt input with `{{PROMPT}}`; optionally add `{{SEED}}`, `{{WIDTH}}`, and `{{HEIGHT}}` to workflow inputs. For print briefs, a standard `SaveImage` node uses `UpscaleModelLoader` and `ImageUpscaleWithModel` with `4x-UltraSharp.pth` (override with `RUNPOD_UPSCALE_MODEL`; install the model on the worker). Digital briefs stay at native size. Other providers and digital artwork keep native size; undersized poster listings stay off the approval queue. Configure `LLM_PROVIDER` with a vision-capable chat model and optionally `VISION_MODEL` to use a separate vision model. Design scores a small preview; unavailable vision holds artwork as `needs_review` rather than listing it. The adapter submits to `/run`, polls `/status/<job id>`, accepts RunPod worker base64 or S3 URL output, and stores generated bytes in configured object storage. Set `RUNPOD_COST_PER_IMAGE_CHF` to your estimated image cost for budget-cap accounting. Keep the API key in deployment secrets, never in source control. Connections → Test connection submits a real generation using the configured workflow and may incur GPU charges.

---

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
