# Setup and deployment

Environment variables, deployment and how to get credentials for each service.
Moved here from the README.

**Free hybrid deployment:** run the dashboard on Netlify and the scheduled pipeline on an existing Mac with `AUTOPILOT_EXECUTION=box` and `FREE_ONLY_MODE=true`. See [the complete setup and migration guide](FREE_HOSTING.md). Jobs are persisted before the web request returns; the Mac executes them without an inbound home port. Free-tier quotas and provider subscriptions must be checked separately.

## Environment variables

All configuration comes from environment variables. See [`.env.example`](../.env.example) for the full annotated list. Secrets are never stored in the database or shown in the UI.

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

Follow [Free hosting with a macOS worker](FREE_HOSTING.md). The proposed shop deployment is Netlify Free for the dashboard, Neon Free for the shared database, Supabase Free for S3-compatible artwork, and an existing Mac for scheduled jobs and Real-ESRGAN. Start from `.env.free.example`, keep the private copy at `.env.box`, and run `npm run free:check` before installing the Mac LaunchAgent.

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
