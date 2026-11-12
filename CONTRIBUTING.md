# Contributing to Antwork

Thanks for helping. Bug fixes, network quirks and docs are the most useful contributions. For a new feature, open an issue first so we can agree on the shape before you build it.

## Pull requests

1. Fork, branch from `dev`, and open the pull request against `dev`.
2. Run the checks from the README (type-check, lint, `npm test`, knip, the two `--check` scripts, and `ruff` plus `pytest` for `agent-service/`).
3. Keep web, MCP and the REST API in step: a change to one updates its row in `src/lib/surfaces/capabilities.ts`.
4. Every public page ships in English and Spanish (`src/messages/en.json`, `src/messages/es.json`).
5. Use conventional commit subjects: `fix(scope): …`, `feat(scope): …`, `chore(scope): …`.

## Sign your commits (DCO)

Antwork uses the [Developer Certificate of Origin](https://developercertificate.org/) instead of a CLA. By signing off a commit you certify that you wrote it, or otherwise have the right to submit it under the project's licence (AGPL-3.0, or MIT for `packages/cli`).

Add the sign-off with `git commit -s`, which appends:

```
Signed-off-by: Your Name <you@example.com>
```

Pull requests with unsigned commits can't be merged.

## Secrets

Never commit keys, tokens or `.env` files. Use test values in tests and fixtures, and never real user data.
