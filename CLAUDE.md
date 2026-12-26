@AGENTS.md

# Etsy Autopilot

Mobile-first PWA command center for Kai's Etsy shop "Designed by Kai" (Switzerland, CHF). It sells AI-designed digital downloads and print-on-demand products. A scheduled pipeline runs research → design → listing → **human approval** → publish → orders → analytics. Full docs: @README.md. This file is the short version plus where we left off.

## Stack
- Next.js 16.4 (App Router, Turbopack), React 19.2, TypeScript 5. Read `node_modules/next/dist/docs/` before using Next APIs (see AGENTS.md). Auth gate is `src/proxy.ts` (Next 16 replaces `middleware.ts`).
- Tailwind v4, shadcn/ui (Base UI + Radix), lucide-react, Recharts, sonner.
- Drizzle ORM. Neon Postgres in production, embedded PGlite (`./.data/pglite`) locally. pg-boss for the box job queue.
- Vitest (about 110 test files in `tests/`). Node `>=22.12` (`engines` in package.json).
- Hosting: production runs on Railway with Neon (see `docs/BRAIN_DAILY.md`). The free-hosting path is Netlify dashboard + a Mac worker (`AUTOPILOT_EXECUTION=box`, `FREE_ONLY_MODE=true`), documented in `docs/FREE_HOSTING.md`. `vercel.json` crons remain, but Vercel Hobby is not the shop's host.

## Commands
```bash
npm install && npx next typegen   # typegen creates PageProps/LayoutProps for typecheck
npm run dev            # http://localhost:4317, password "autopilot" when DASHBOARD_PASSWORD is unset
npm test               # vitest run (serial)
npx vitest run tests/fees.test.ts   # one file while iterating
npm run typecheck      # tsc --noEmit
npm run lint           # eslint
npm run build          # production build
npm run db:generate    # new SQL migration after editing src/db/schema.ts
npm run db:seed        # reseed demo rows only (is_demo = true)
npm run etsy:contract:check   # generated Etsy types match data/etsy-openapi.snapshot.json
npm run box:once       # one pass of the Mac worker (needs .env.box)
rm -rf .data           # full local DB reset (stop the dev server first)
```
Before saying a change is done: `npm run typecheck && npm test && npm run lint`. Run `npm run build` for changes to config, routes, or server/client boundaries.

## MacBook Air M4 (16 GB) notes
- Node 22 LTS, arm64 build (`node -p process.arch` must print `arm64`).
- Run one Next process at a time. `next dev` plus `next build` together can use 3 to 4 GB; stop dev before building.
- The box worker (`npm run box:worker`) runs Real-ESRGAN upscaling and can call local Ollama. Do not run it alongside `next build` and a large Ollama model on 16 GB; pick one heavy job at a time.
- PGlite means no Docker or local Postgres for local work. Keep it that way.
- Test the PWA on iPhone 15 Pro Max: Safari → Share → Add to Home Screen. Push needs HTTPS, so use the deployed URL, not localhost.

## Architecture
```
src/
  db/            schema.ts (Drizzle tables), index.ts (Neon or PGlite, auto-migrate, demo seed)
  lib/           fees, listing-validator, disclosures, niches, publish-mode, config, settings,
                 etsy-host-guard (blocks every Etsy host except the official API)
  adapters/      etsy (transport.ts = only door to openapi.etsy.com, OAuth 2 PKCE, dry-run),
                 printify, image, llm
  pipeline/      research, design, listing, publish, orders, analytics, hot-signals/; runner.ts = runStage()
  app/(app)/     Home, Pipeline, Queue, Products, Orders, Analytics, Brain, Status, Settings, Connections, More
  app/api/       pipeline/*, cron/*, box-jobs/*, brain/*, etsy/oauth/*, events, push/*, webhooks/*, media/*
workers/box/     Mac worker (pg-boss queue, upscaling, scheduled stages)
deploy/box/      launchd plist + install/uninstall scripts for the Mac worker
drizzle/         SQL migrations (never edit an applied one; generate a new one)
```
- Each stage is `(ctx) => summary` over adapter interfaces. `runStage()` enforces kill switch, per-stage pause, locks, logging and events.
- Demo mode is on until keys exist; adapters fall back to mock / dry-run.
- Publishing is dry-run unless armed in Connections → Go live (checkbox + typing `CONFIRM`). Live Etsy publishes create **drafts** unless `ETSY_ACTIVATE=true`.

## Etsy API rules (the app was banned once; never again)
- Server code talks to Etsy only through `https://openapi.etsy.com` (via `src/adapters/etsy/transport.ts`) and `https://api.etsy.com/v3/public/oauth/token`. `www.etsy.com/oauth/connect` is opened in the seller's browser, never fetched.
- Never fetch etsy.com pages, search, autocomplete, categories, `/market/` pages or `i.etsystatic.com` images (API Terms §5 item 24). `assertAllowedEtsyFetch()` throws on those; call it before any new raw `fetch`.
- `tests/etsy-host-guard.test.ts` fails if a raw fetch in `adapters/etsy` or `pipeline/hot-signals` skips the guard, or if an etsy.com search/category URL appears in `src`.
- Keyword demand comes from the API or manual eRank / Marketplace Insights seeds, never scraping.
- Do not register a second Etsy app or extra keys to work around the ban (Terms §2).

## Conventions
- Fee math and listing rules are business logic with tests. Change `fees.ts` or `listing-validator.ts` only with their tests.
- Etsy listing rules: title ≤ 140 chars, exactly 13 unique tags ≤ 20 chars, AI + production-partner disclosures required.
- Secrets only in env vars (`.env.local`, `.env.box`, host env UI). Never in the DB, UI, logs, or commits.
- Schema change = edit `src/db/schema.ts` → `npm run db:generate` → commit the new migration.
- Keep `DEFAULT_STAGES` in `src/lib/settings.ts` in sync with the cron schedules.

## Current focus (update every session)
- **Working on:** getting the Etsy API app reinstated. The app "designed-by-kai-shop-autopilot" shows **Banned** in the Etsy developer portal, so OAuth fails with "application not recognized". Likely cause: the research feature fetched etsy.com/search pages around 11 to 15 Oct 2026. The code is not the cause of the OAuth error until the app status changes.
- **Done recently:**
  - 2026-11-28: added `src/lib/etsy-host-guard.ts` and wired it into the Etsy asset download (`client.ts`), the OAuth token call (`oauth.ts`) and the hot-signals fetcher; plus this CLAUDE.md. Main already disabled Etsy HTML scraping in hot-signals; the guard is the chokepoint the appeal promises.
  - 2026-11-20: #110 merged (deps patched, `next` 16.4.6, `onnxruntime-node` optional, `npm audit` 0). #109 merged (saved-Reel ingestion twice daily on Linux, synced to Railway).
- **Next steps:**
  1. Merge and deploy the host-guard PR to production.
  2. Then send the drafted appeal to Etsy developer support (it says the guard is live).
  3. When the app is Active again: check `ETSY_API_KEY` / `ETSY_SHARED_SECRET` in the host env, confirm the callback URL equals `ETSY_REDIRECT_URI`, reconnect in Settings, set `ETSY_SHOP_ID`.
  4. Run a full dry-run publish before arming Go live.
- **Open PRs:** #107 (README + `.gitignore` hygiene), #95 (GPT Image 2.5 + print upscaling).
- **Blockers / open questions:** Etsy's answer to the appeal. Whether `uploads/business-plan_*.md` stays in this public repo (Kai decides; do not move or delete it).
- **Don't touch:**
  - Etsy API keys, shared secret, OAuth tokens in the `settings` table, Printify token, VAPID keys.
  - Production config: Railway/Netlify env vars, cron schedules, Neon `DATABASE_URL`.
  - Live publishing: never set `PUBLISH_MODE=live` or `ETSY_ACTIVATE=true`, never arm Go live, never call live Etsy/Printify write endpoints. Ask Kai first.
  - Applied migrations in `drizzle/`. The Etsy developer portal (no new apps).
