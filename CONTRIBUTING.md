# Contributing

This is a single-maintainer project that runs a real shop, so changes are reviewed carefully. Issues and pull requests are welcome.

## Before you start

- For anything larger than a small fix, open an issue first so the approach can be agreed.
- Never commit secrets, `.env` files, customer or order data, or private notes. See [SECURITY.md](SECURITY.md).
- Report vulnerabilities privately, not in issues.

## Local setup

Requires Node.js 22.12 or newer. Demo mode needs no API keys or database.

```bash
npm ci
npx next typegen        # generates route types used by `npm run typecheck`
npm run dev             # http://localhost:4317, password "autopilot"
```

Reset local data with `rm -rf .data` while the server is stopped.

## Checks

Run the same checks as CI before opening a pull request:

```bash
npm run lint
npm run typecheck
npm test
python3 -m unittest discover -s scripts/brain -p 'test_*.py'
npm run etsy:contract:check
npm run build
```

Optional: `pip install pre-commit && pre-commit install` runs gitleaks and a large-file check on every commit.

## Pull requests

- Branch from `main`; never push to `main` directly.
- Keep each pull request to one logical change and add or update tests in `tests/`.
- New SQL goes through `npm run db:generate`; migrations must be additive.
- Live Etsy/Printify behaviour must stay behind `PUBLISH_MODE` and the approval queue.
- Fill in the pull request template, including how you tested.
- Add a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md) for user-visible changes.

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
