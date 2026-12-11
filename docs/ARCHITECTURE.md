# Architecture details

Fee maths, Etsy integration rollout, supplier sourcing and the listing validator.
Moved here from the README. The pipeline overview stays in the README.

## Fee math

`src/lib/fees.ts` uses USD 0.20 listing fee (at 0.8278 CHF/USD), 6.5% transaction, 4% + CHF 0.50 processing, 8.1% VAT on those fees, and an optional 15% Offsite Ads fee. POD base and shipping cost are subtracted too. Rounding happens only at the output. Worked examples (computed by `tests/fees.test.ts`, not sales data):

- A digital download at CHF 8.00 nets **CHF 6.37** (79.7%), or **CHF 5.17** if the sale is attributed to Offsite Ads.
- A POD A3 poster at CHF 29.00 (Printful USD 10.90 + 4.99) nets **CHF 11.84** (40.8%), or **CHF 7.49** with Offsite Ads.

`suggestPrice()` prices in CHF (`.90` retail rounding). Margins are per product type, set in Settings:

- **Print-on-demand** targets **30%** net (clamped to 25–35%). A competitor anchor in CHF (mug 19.90, A3 poster 24.90) wins when it is lower than the margin price and still clears print cost, so listings are not pinned to the niche ceiling.
- **Digital downloads** target **75%** or more. Niche floors still apply. Offsite Ads makes 75% unreachable (fees approach ~26%), so those prices stay on the floor instead of the cap.

Before this change a global 55% target, with Offsite Ads on, solved near CHF 54 (mug) and CHF 74 (poster) and then clamped to the band max: mugs CHF 49.90 and gothic posters CHF 44.90. At the 30% default, the same products land in the competitive bands (mug about CHF 15–25, poster about CHF 18–33). Covered in `tests/fees.test.ts`.

Digital publish defaults to **one verified artwork file**. Optional export packs must be explicitly generated and verified before approval; they never promise unproduced sizes, new aspect ratios, editable templates, or invented print resolution. POD queue images use a template mockup at `/api/mockup/{preset}`; the print file stays the design artwork.

## Etsy integration reliability and rollout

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

## Supplier sourcing (dry-run)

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

## Listing validator

`src/lib/listing-validator.ts` checks:

- The title is 140 characters or fewer, with at most 3 all-caps words, allowed characters only, and each of `% : &` used at most once.
- There are **exactly 13** unique tags, each 20 characters or fewer, using only letters, numbers, spaces, `-` and `'`.
- No terms from the trademark blocklist appear.
- The AI disclosure is present, plus the production-partner disclosure for POD.
- The price is at least CHF 0.20.

Invalid listings can't be approved or published. `tests/listing-validator.test.ts` covers the boundaries (140 vs 141 characters, 12, 13 and 14 tags, 20 vs 21-character tags, duplicates, trademarks, missing disclosures).

---
