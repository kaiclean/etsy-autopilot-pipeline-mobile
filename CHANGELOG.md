# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-06

First versioned snapshot of work done between 2026-09-26 and 2026-12-06. Not yet tagged.

### Added

- Six-stage pipeline (research → design → listing → human approval → publish → orders → analytics) with a kill switch, per-stage pause, AI spend caps and dry-run publishing by default.
- Mobile-first installable PWA dashboard (Next.js 16, Tailwind v4, shadcn/ui) with Server-Sent Events and polling fallback.
- Demo mode: embedded PGlite database, seeded demo rows flagged `is_demo`, mock image/text providers and dry-run Etsy/Printify adapters. No API keys needed.
- Etsy Open API v3 adapter (OAuth 2 PKCE, drafts, images, files, receipts, listing counters) generated from a pinned, reviewed OpenAPI snapshot with a contract check in CI.
- Printify, Gelato (dry-run) and regional supplier sourcing; Swiss-seller fee engine and product price ladder.
- Image providers: OpenAI, Higgsfield, Replicate, Cloudflare Workers AI, RunPod ComfyUI; print-size-aware upscaling via a local Real-ESRGAN worker.
- Design quality gate, listing validator (title/tag limits, trademark blocklist, AI and production-partner disclosures) and delivery-file checks before activation.
- Free hybrid hosting: Netlify dashboard plus a Mac/Linux "box" worker that runs persisted jobs.
- OmniGram Brain pages (`/brain`) with twice-daily saved-Reel analysis stored in the `brain_vault_notes` table.
- GitHub Actions: application checks, Etsy contract compatibility, autopilot cron schedule.

### Security

- Removed private business data (`uploads/business-plan_*.md`, `data/omnibrain/**`) from the tree and git-ignored both paths. The files remain in git history.
- Added `SECURITY.md`, Dependabot, CodeQL, a gitleaks secret scan in CI and a pre-commit config.

### Changed

- CI now also runs `npm run build`.
- Brain tests use a synthetic vault in `tests/fixtures/brain-vault`; `scripts/brain/sync-vault.sh` no longer commits or pushes.
- Added an MIT `LICENSE`, `CONTRIBUTING.md`, issue and pull request templates, and `.editorconfig`.

[Unreleased]: https://github.com/kaiclean/etsy-autopilot-pipeline-mobile/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/kaiclean/etsy-autopilot-pipeline-mobile/commits/main
