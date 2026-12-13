# Physical product scanner

## Railway release and Mac pairing

The owner subsequently requested a Railway rollout. The earlier verification record below describes the feature branch before release. The dashboard uses the HTTPS Mac queue on Railway by default when SCANNER_EXECUTION is unset and SCANNER_ALLOW_CLOUD isn't true. Set SCANNER_EXECUTION=mac to choose it explicitly. This takes precedence over any existing artwork provider. The direct database box remains an optional alternative. Existing automation settings, supplier credentials and publishing schedules are independent.

1. On your Mac, open Ollama. Install a compact local vision model if needed. For example, if available for your Ollama release, use `ollama pull gemma3:4b` then `ollama show gemma3:4b` and confirm vision support. Use Node.js 22 or newer.
2. Sign into the deployed dashboard on your Mac. Select your shop. Open Scan Product → Connect your Mac → Download Mac worker. The downloaded file is a private credential for seven days. Do not sync, share or commit it. Replace the old copy when renewing.
3. With the file in Downloads, run the commands below. Stop with Ctrl+C. Use one process only. For occasional use, append `--once` to process at most one pending scan and exit. Continuous polling every 30 seconds may keep Neon awake and use hosting credits. There is no paid inference fallback.

```sh
chmod 600 ~/Downloads/autopilot-mac.mjs
node ~/Downloads/autopilot-mac.mjs
```

The worker selects the smallest installed local vision model up to 6 GiB, or you can set OLLAMA_LOCAL_VISION_MODEL to an exact installed tag. The local model needs Ollama structured output and vision support. The worker connects only to the dashboard over HTTPS and to Ollama on 127.0.0.1. No Git checkout, public Ollama port, Etsy secrets or database URL required. The dashboard holds private photos and notes in Neon. The shop-scoped token grants access to queued analysis photos, notes and job completion only. Changing AUTH_SECRET invalidates all worker downloads and existing login sessions. A leaked download should be treated as a credential incident.

4. On iPhone, open the same shop and upload a photo. History keeps queued photos while the Mac is offline. A claimed scan stores the actual model digest. Completed duplicates require a seller choice. A stalled claim can be retried after four minutes. An older response cannot replace a newer revision. Review the description, material and price before saving. No physical listing submission is available.

Railway runs normal Neon migrations and verifies all six new tables at server startup before traffic switches. Check the deploy log for `Scanner schema ready (6 tables)`. The previous production logs already flagged missing ledger entries 0016 and 0017. Investigate those independently against a database backup before any historical ledger repair. The scanner migration is additive and idempotent. To roll back, stop the Mac worker, restore the previous dashboard deployment (6b712fd) and leave the data in place.

Release checks passed for type generation, typecheck, lint, build, contract and 48 focused tests. An isolated Chromium run verified mobile widths 375, 390, 430 and desktop 1280, a private upload, worker download endpoint, claim, timeout display and cleanup. An isolated Node harness verified local model selection, two images and a repair with mocked HTTP. Real iPhone and Mac hardware remain unverified. The Railway changes also touch .gitignore, next.config.ts, src/db/index.ts, src/instrumentation.ts, src/proxy.ts, src/lib/scanner/mac.ts, src/components/scanner/mac-setup.tsx, workers/box/mac.mjs and tests/scanner-mac.test.ts.

## Audit and plan

Base main 6b712fd, branch feature/ai-product-scanner. The untouched baseline runs in a separate checkout with the Vitest memory database. Read AGENTS, README and installed Next 16 route handler, client component, dynamic params and proxy body limit guides. The first npm ci lost optional onnxruntime-node at postinstall (two TS2307s in upscale.ts). CI's ONNXRUNTIME_NODE_INSTALL=skip npm ci, next typegen and typecheck passed. Baseline lint passed. Full baseline suite passed 1,080 tests in 109 files (356.19 s).

1. Build a separate scan aggregate, private images, pricing and confirmed seller facts.
2. Extend the LLM interface, validate output, gate inference and support the outbound Mac topology.
3. Add authenticated routes, mobile capture, history and editable inventory.
4. Exercise failure cases, inventory, pricing and existing pipelines in isolation. Record screenshots, results and operator guidance.

## Decisions

* The dashboard has one account managing registered shops. Use its signed session and active shop, never a shop supplied in JSON. Check every image inside the handler because the proxy skips image extensions. The PWA excludes API responses.
* The ProductType search covers adapters, seed, upscaling, order sync, quality checks, fees, delivery, listing, publishing, queue and product UI. Several digital/else branches assume POD. Leave the union and its consumers closed. New physical records have no automation listing, design, delivery or order identifiers. Never call the art generator, sender, Printify or Etsy. Physical drafts require manual review and remain private even after review.
* Public designs media and blob storage are unsuitable. Use private binary rows with transactional deletion and the same authenticated Postgres access pattern as the box. The existing box queue dispatches automation stages, so keep scanner work separate. Neon HTTP uses the existing transaction helper for interactive work. Local PGlite runs the same journal.
* Keep assessImage for artwork. Use explicit model checks and shop/global kill switches. No paid fallback. Use the existing reservation ledger. Swiss calculateFees is useful, but the niche ladder, POD delivery promises and artwork approval rules are inappropriate for personal inventory.
* Reviewed [Creativity Standards](https://www.etsy.com/legal/creativity/), [Seller Policy](https://www.etsy.com/legal/sellers/), [API Terms](https://www.etsy.com/legal/api/) and [listing tutorial](https://developers.etsy.com/documentation/tutorials/listings/) on 2026-12-13. Vintage requires 20+ years. Verify who made it, when, origin, IP, taxonomy, shipping and images separately. The local API snapshot includes active listings, which do not establish completed sales. Existing keyword signals and mock research cannot value a piece. Accept authorized manual asking prices only. No scraping, Etsy permissions or live calls.

Baseline Etsy contract generation passed. Brain Python suite passed 20/21. The unrelated systemd-analyze verify step cannot create /run/systemd as the Cloud user. No changes to systemd or worker configuration.

## Operational constraints

No paid API, shop credentials, listing, order or production changes during verification. Keep a database backup before staging. Roll back the app to the previous revision and stop the optional scanner worker. Leave additive tables in place to preserve private drafts. Do not reset the database. No new variables needed for demo. Hardware iPhone and actual model checks are pending separately from browser tests.

## Implementation log

Added the physical price service, manual market adapter, strict Zod contracts, Sharp normalization and model probes. Migration 0036 adds product_scans, product_scan_images, private_scan_bytes, physical_inventory, physical_pricing and scanner_requests. Seller confirmation lives in inventory JSON, references live in pricing inputs. Binary chunks keep private images out of public object storage. Added a runtime and compile-time guard on the publishing fallback.

The authenticated scanner API, Mac pull worker, dashboard action, mobile More entry, Products action, capture, history and editor are wired. The first scanner suite passed 40/40 against in-memory PGlite and mock providers including malformed data, request concurrency, foreign shop access, deletion and pricing. The first harness run collided on two timing fields and the harness now separates browser from server timings.

## Verification follow-up

The first full application run after implementation passed 1,119 and failed one migration-warning test. It removed the two newest journal rows but expected fixed migration names. The assertion now checks the actual two missing tags. Initial lint detected a try/catch around JSX and a cleanup warning. Both were corrected. The initial build flagged the missing optional cached flag in the browser response type. After the fix the production build passed and included all three scanner routes and the API. No deployment was made.

An exact duplicate now opens a choice between the existing scan and a new physical item. The local model digest is pinned for the worker. Appending photos clears eligibility review and invalidates the old quote. Seller copy survives. The dedicated scanner worker avoids dashboard initialization and has no live publishing stage. The expanded scanner suite passed 43/43.

## Final check results

Node 24.22.3 and Next 16.4.6 on 2026-12-13. Lockfile install with the repository CI flag, route type generation, typecheck, ESLint, production build and Etsy contract reproduction all passed. The complete Vitest rerun passed **1,123/1,123 in 110 files** in 355.10 s. The final focused rerun passed 45/45 scanner and migration tests. The four browser flows passed and the separate simulated camera test passed. The independent baseline Brain suite systemd limitation remains as described above. No live deployment, credentials, paid inference, real orders or shop changes.

## User guide

### Demo, local development and migration

Use Node 22.12+ in a clean checkout. Do not copy live credentials. With no DATABASE_URL, the first development request applies the ordered Drizzle migrations to local PGlite. To keep demo data separate, use a fresh directory.

```sh
git clone --branch feature/ai-product-scanner --single-branch https://github.com/kaiclean/etsy-autopilot-pipeline-mobile.git etsy-scanner
cd etsy-scanner
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npx next typegen
PGLITE_DIR="$PWD/.data/scanner-demo" DEMO_MODE=true LLM_PROVIDER=mock FREE_ONLY_MODE=true PUBLISH_MODE=dry-run npm run dev
```

Open http://localhost:4317/scanner and sign in using the development password `autopilot`. The dashboard, Products, More and desktop navigation all link to Scan Product. The demo always shows an example ring. It does not identify the uploaded item. Do not use that example as factual copy.

For a phone, use a trusted HTTPS origin with an actual dashboard password, a random AUTH_SECRET and APP_URL set to that exact origin. A phone's localhost is the phone. Do not expose the development server with its default password. Use Take Photo to start the rear preview and press it again to capture. Gallery works separately. Use the arrows and Set primary to order views before analysis. Choose one to six views of a single item. Add the back, side, hallmark, details and size reference if useful. The first view is primary. Camera controls depend on the browser. When HEIC decoding fails, export JPEG or set the iPhone camera format to Most Compatible.

Review the copy, fill in verified facts and select either purchase OR material cost. Explicit zero means free acquisition. Blank means unknown. The calculator is per unit. Quantity is stock count. Include shipping received separately from actual shipping paid. Save Draft writes private inventory, even while eligibility is unresolved. Review origin, production evidence, material accuracy, IP, condition, stock and shipping before considering any marketplace. Review never authorizes publishing. History opens saved items and retryable scans. Deletion removes the scan, dependent inventory, pricing, requests and private image chunks. Database backups may retain copies until their retention period ends.

### Apple Silicon M4 with 16 GB

Install Ollama on the Mac and start the local service. Pick a locally installed compact quantized vision model with an image-capable projector, ideally a 3–4B Q4 model supported by the installed Ollama version. Do not select a cloud tag. The following asks for the exact installed name, including its tag. If the list is empty, install a suitable model with ollama pull first. Run in the repository after stopping the demo server.

```sh
ollama list
printf 'Installed vision model and tag? '
read -r MODEL
ollama show "$MODEL"
export OLLAMA_LOCAL_MODEL="$MODEL" OLLAMA_LOCAL_VISION_MODEL="$MODEL"
export OLLAMA_LOCAL_BASE_URL=http://127.0.0.1:11434/v1
export LLM_PROVIDER=ollama-local FREE_ONLY_MODE=true SCANNER_LOCAL_ONLY=true
export DEMO_MODE=true PUBLISH_MODE=dry-run
PGLITE_DIR="$PWD/.data/scanner-local" npm run dev
```

Check that ollama show lists vision. The application checks /api/tags and /api/show, installed digest, local status and vision capability before inference. The first call loads the model. Start with a single photo and inspect memory pressure and ollama ps before adding views. Set OLLAMA_NUM_PARALLEL=1 and OLLAMA_MAX_LOADED_MODELS=1 on the Ollama service itself and restart it. Keep Ollama bound to loopback. Do not run another vision or upscaling job concurrently. Scanner concurrency is one local inference per Node process. Use one worker per Mac. If a model fails to load, verify RAM and model support, reduce photo count, warm the model locally, then retry. No paid fallback. No physical Mac was available for benchmarking.

### Provider and hosting options

| Mode | Required settings and behavior |
| --- | --- |
| Demo | No credentials. LLM_PROVIDER=mock, DEMO_MODE=true, FREE_ONLY_MODE=true. |
| Local | The exports above. The Next server and Ollama run on the same trusted computer. SCANNER_JPEG_QUALITY accepts 70–98, default 90. |
| Hosted app with local inference | Set SCANNER_EXECUTION=box, OLLAMA_LOCAL_VISION_MODEL, SCANNER_MODEL_DIGEST and FREE_ONLY_MODE=true on the web host. Use the same private Neon database from the Mac. This sends photos to the authenticated dashboard and its database. Inference stays on the Mac. |
| Cloud only | Explicitly choose LLM_PROVIDER=openai, omniroute or ollama with existing matching credentials, HTTPS base and VISION_MODEL. Set SCANNER_ALLOW_CLOUD=true, FREE_ONLY_MODE=false, SCANNER_LOCAL_ONLY=false and SCANNER_REQUEST_CHF to a conservative per-request maximum based on current provider pricing for six images and up to 2,400 output tokens. No fallback to other providers. Cloud mode is incompatible with a free-only box dashboard. The seller must also consent in the UI. |

Cloud discovery requires the model in GET /models and image input modalities. For an ID-only provider, independently verify its published vision capability before setting SCANNER_VERIFIED_MODEL to the exact model ID. An explicit text-only modality cannot be overridden. Providers must accept OpenAI-compatible multimodal chat and JSON mode. This path was tested with mocks only. The charge recorded is an operator estimate, not a provider invoice. Configure a provider-side hard cap as well. The app reserves the configured amount before each paid call, including one possible validation repair, using both existing daily and monthly budgets. Uncertain calls stay reserved. Check the provider ledger before reconciling them. Kill switches prevent new inference. No request makes a marketplace write.

### Outbound worker

A hosted server cannot reach the Mac through localhost. Use a separate ignored .env.box with DATABASE_URL for the same migrated Neon instance, BOX_SHOP_ID from the shops table, LLM_PROVIDER=ollama-local, FREE_ONLY_MODE=true, OLLAMA_LOCAL_MODEL and OLLAMA_LOCAL_VISION_MODEL on the Mac. Use a restricted database role with SELECT on shops, settings, product_scans, product_scan_images and private_scan_bytes plus UPDATE on product_scans. No Etsy or supplier secrets are needed. Keep the database credential private. Check the digest before configuring it on both Mac and web.

```sh
chmod 600 .env.box
npx tsx --env-file=.env.box workers/box/scanner.ts --check
# Set SCANNER_MODEL_DIGEST to the printed digest in .env.box and on the dashboard.
npx tsx --env-file=.env.box workers/box/scanner.ts --once
# Continuous polling, only when the database plan permits it
npx tsx --env-file=.env.box workers/box/scanner.ts
```

The dedicated process uses authenticated outbound DB access and a conditional row claim. It does not run the artwork box queue. An idle continuous worker polls every 15 seconds and may prevent database sleep. Prefer --once on demand for a free plan. The worker exits on a kill switch or incompatible model. Restart after resolving it. The dashboard polls pending scans every five seconds. Explicit retry can reclaim stalled analysis after four minutes. Direct and cloud providers support field regeneration. In box mode use manual edits or add a photo and review the new analysis. Standalone remote regeneration jobs are not implemented.

## How it works

* POST /api/scanner/analyze accepts multipart photo fields plus JSON info containing language, notes and cloud consent. The client can supply a unique separate UUID to override a duplicate, or append with the current revision. GET /api/scanner lists history. GET, PATCH and DELETE /api/scanner/{id} handle details, changes and cleanup. POST subpaths draft, pricing, comparables, retry and regenerate handle individual actions. Private GET image/{original|analysis|thumbnail}/{position} uses zero-based positions. API writes require session, same origin, correct content type and content length for bodies. Correlation IDs are in X-Request-ID. Status logs exclude product text, image data and provider errors.
* Sharp verifies signatures, checks the decoded format, rejects animation and strips metadata including GPS. It rotates, normalizes color and stores a clean original-size JPEG of the uploaded pixels, a 1600 px analysis view and a 360 px thumbnail. No defect editing. Large device files may be downscaled to 2800 px before upload. No byte-for-byte original retained. Device input up to 20 MB, server up to 8 MiB per file, 50 MP and 9 MiB total. Hosting limits may be smaller. Add views in smaller batches if necessary. The first input is primary. No temporary disk files. Session-protected binary storage in 1 MiB chunks uses database capacity, including on free plans. No public originals or artwork proxy. All variants use no-store.
* Rows are scoped by the active registered shop within the single operator account. This is not a multi-tenant authorization scheme. Cache keys cover normalized image hashes in order, provider, model version, prompt version, seller notes, language and compression. An exact match or common fingerprint flags a duplicate. Similar photos from different angles are not guaranteed to match. Shop row locking serializes creation. Revision checks fence edits. A per-shop limit of 12 vision requests, 60 writes and 360 reads per minute is process-local. Use a shared limiter before horizontal scaling. Data is held in memory during upload. Before public exposure enforce a body-size limit at the edge.
* One multimodal request covers both identification and listing. No simulated percentages. Analysis and listing share one timing window. Validation rejects common precious material, authenticity and age claims in generated copy, with bounded repair. A model can still be wrong or follow hostile image text. Review all output including observed markings, questions and proposed prices. Never treat confidence as proof. Manual entries are seller assertions. No stage can approve or submit a physical scan to Etsy. Cancellation aborts the browser request. In-flight remote execution may finish and incur a reservation. Check history before retrying. Offline recovery keeps current photos and edits in the open tab only. Save before navigating.
* Pricing uses integer CHF cents with calculateFees at its existing rounding boundary. The solver starts just below the continuous solution allowing half a cent of fee rounding, then checks basis points on each candidate. The item price ceiling is CHF 1,000,000. Use the fees.ts listing conversion, 6.5% transaction, 4% + CHF 0.50 processing, 8.1% VAT on listing, transaction and processing, optional 15% ads on gross. This is a scenario, not a tax calculation. Verify applicable rates before sale. Net margin uses item plus buyer shipping as revenue. No POD clamp. Break-even is not an Etsy listing minimum.
* Seller-authorized references use CHF or the existing FEES.usdToChf assumption (0.8278, static, not a live FX rate). No outbound URL fetch. Normalize URL keys, category and material, discard old observations beyond 180 days, common bulk/digital terms and landed prices outside one-third to three times the central price. Review relevance manually. Fewer than three matches falls back to costs. Quality describes sample count, not trustworthiness. Supported tiers use landed asking-price quartiles less buyer shipping. Cost-only tiers use the margin floor, +10% and +30% as explicit heuristics. Combined pricing uses market tiers with a cost floor. Market mode also respects the floor when costs are known. Missing costs leave profit unknown.

## Screens and measurements

Local headless Chromium on Linux, Next dev server, isolated PGlite, demo mode, [900 × 600 test photo from Unsplash](https://images.unsplash.com/photo-1605100804763-247f67b3557e?w=900&q=85). Each width completed dashboard → upload → analyze → confirm material → edit → decline a regenerated description → calculate CHF → select 64.95 → save → history → reload → verify persisted fields → delete → GET 404. No horizontal overflow detected. One observation per layout. No inference charges. Results include development compilation and concurrent testing. They do not measure actual local or cloud model quality or latency. The 5–10 second cloud target remains unverified.

| Viewport | Browser prep | Upload | Server prep | Mock vision + listing | Price on save | Analyze to review |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [375 × 812](screenshots/scanner/capture-375.png) | 6 ms | 105 ms | 82.42 ms | 22 ms | 5.82 ms | 2,451 ms |
| [390 × 844](screenshots/scanner/price-390.png) | 5 ms | 103 ms | 218.28 ms | 21 ms | 0.22 ms | 1,413 ms |
| [430 × 932 light](screenshots/scanner/review-430.png) | 28 ms | 159 ms | 303.87 ms | 8 ms | 0.10 ms | 1,791 ms |
| [1366 × 850](screenshots/scanner/capture-1366.png) | 13 ms | 111 ms | 122.96 ms | 21 ms | 0.08 ms | 970 ms |

[Raw browser measurements](screenshots/scanner/metrics.json). Zero of four final demo flows failed. For ongoing measurements, group scanner logs by correlation ID and count failed analysis events with a code, including HTTP 200 persisted failures. Exclude duplicate responses and inspect failed worker statuses separately. Client timings are exposed via the Performance API locally. Logs do not contain images. The database holds server metrics. Charge estimates include retries. Mock and local inference have CHF 0 provider charges, excluding hardware, storage and electricity.

Browser automation also covered offline recovery and simulated permission denial. A separate Chromium fake camera run verified switch, capture, retake and stream shutdown after navigation. No real iPhone camera, Safari, PWA installation, hardware flash, hardware HEIC decoder, Neon, hosted worker process or live provider was tested. Use these checks on a disposable demo with Python Playwright and Chromium installed. Set CHROMIUM_PATH if needed.

```sh
python3 scripts/scanner-smoke.py /path/to/test-ring.jpg
python3 scripts/scanner-camera-smoke.py
```

## Staging, rollback and remaining work

1. Create a separate password-protected HTTPS staging instance and fresh Neon test database with backups. Set APP_URL, AUTH_SECRET and DASHBOARD_PASSWORD in the host secret store. Leave marketplace keys and cron secrets unset. Force dry-run, mock inference and free-only mode. Do not point staging at a live shop.
2. Run the build, start a single replica, let getDb migrate, verify 0036 and all six tables. Test authorized and anonymous image reads, duplicate taps, revision conflicts, deletion and pre-existing digital/POD fixtures. Check storage growth and host upload/time limits. Never reset the database on migration failure. Correct the cause, inspect the migration journal and retry the idempotent additive DDL.
3. In a second pass use a restricted local worker with a non-sensitive fixture. Confirm HTTPS, rear camera orientation, denied access, switch, torch when available, native picker, HEIC, six-photo memory, home-screen PWA, interrupted upload and logout on actual iPhone hardware. Verify language, unsupported claims and low confidence with a seller-labeled test collection. No live physical publishing.
4. Roll back by stopping the scanner worker and restoring the previous app build. Remove scanner-specific environment values. Retain tables, migration ledger and backups. Delete test items via the authenticated UI before rollback if desired. Do not run down migrations against valuable inventory.

Highest-impact follow-ups are a labeled M4/iPhone accuracy and performance benchmark, remote field regeneration with worker health and failure telemetry, and private object storage with explicit retention and shared rate limiting for larger inventories.

## File inventory

- `docs/AI_PRODUCT_SCANNER_PROGRESS.md`
- `docs/screenshots/scanner/capture-1366.png`
- `docs/screenshots/scanner/capture-375.png`
- `docs/screenshots/scanner/metrics.json`
- `docs/screenshots/scanner/price-390.png`
- `docs/screenshots/scanner/review-430.png`
- `drizzle/0036_product_scanner.sql`
- `drizzle/meta/_journal.json`
- `scripts/scanner-camera-smoke.py`
- `scripts/scanner-smoke.py`
- `src/adapters/llm/mock.ts`
- `src/adapters/llm/openai.ts`
- `src/adapters/llm/product.ts`
- `src/adapters/llm/types.ts`
- `src/app/(app)/more/page.tsx`
- `src/app/(app)/page.tsx`
- `src/app/(app)/products/page.tsx`
- `src/app/(app)/scanner/[id]/page.tsx`
- `src/app/(app)/scanner/history/page.tsx`
- `src/app/(app)/scanner/page.tsx`
- `src/app/api/scanner/[[...path]]/route.ts`
- `src/components/app-shell.tsx`
- `src/components/scanner/capture.tsx`
- `src/components/scanner/editor.tsx`
- `src/components/scanner/prices.tsx`
- `src/components/scanner/shared.tsx`
- `src/db/schema.ts`
- `src/lib/product-pricing.ts`
- `src/lib/scanner/api.ts`
- `src/lib/scanner/contracts.ts`
- `src/lib/scanner/inference.ts`
- `src/lib/scanner/market.ts`
- `src/lib/scanner/photos.ts`
- `src/lib/scanner/store.ts`
- `src/pipeline/publish.ts`
- `tests/migration-check.test.ts`
- `tests/scanner.test.ts`
- `workers/box/scanner.ts`
