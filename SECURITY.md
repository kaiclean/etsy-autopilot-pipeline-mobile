# Security policy

## Supported versions

Only the latest commit on `main` is supported. There are no maintained release branches.

## Reporting a vulnerability

Please do **not** open a public issue for security problems.

Report privately through GitHub: **Security → Report a vulnerability** on this repository (private vulnerability reporting). Include:

- what is affected (route, file, workflow) and the impact,
- steps to reproduce or a proof of concept,
- any logs with secrets, tokens and personal data removed.

This is a single-maintainer project. Expect an acknowledgement within 7 days. Fixes are made on a branch and merged through a pull request; the advisory is published once a fix is on `main`.

## Scope

In scope: the Next.js app in `src/`, the workers in `workers/`, the scripts in `scripts/` and `deploy/`, and the GitHub Actions workflows.

Out of scope: third-party services (Etsy, Printify, Neon, Railway, Netlify, image and LLM providers) and findings that need a stolen dashboard password or `CRON_SECRET`.

## Handling secrets

- Never commit `.env*` files. Only the `*.example` files are tracked, and they contain placeholders.
- Production refuses to start a session without `DASHBOARD_PASSWORD` and `AUTH_SECRET`; cron routes require `CRON_SECRET`.
- CI scans every push and pull request with [gitleaks](https://github.com/gitleaks/gitleaks). Run the same check before committing with `pre-commit install` (see `.pre-commit-config.yaml`).
- If a secret is ever committed, rotate it first, then remove it from history. Deleting the file in a new commit is not enough.

See also the "Security notes" section of the [README](README.md#security-notes).
