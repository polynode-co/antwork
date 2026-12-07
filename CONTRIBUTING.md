# Contributing to Antwork

Thanks for helping. Bug fixes, network quirks and docs are the most useful contributions. For a new feature, open an issue first so we can agree on the shape before you build it.

Everyone taking part in this project, in issues, pull requests and discussions, follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Pull requests

1. Fork, branch from `dev`, and open the pull request against `dev`.
2. Run the checks from the README (type-check, lint, `npm test`, knip, the two `--check` scripts, and `ruff` plus `pytest` for `agent-service/`).
3. Keep web, MCP and the REST API in step: a change to one updates its row in `src/lib/surfaces/capabilities.ts`.
4. Every public page ships in English and Spanish (`src/messages/en.json`, `src/messages/es.json`).
5. Use conventional commit subjects: `fix(scope): …`, `feat(scope): …`, `chore(scope): …`.

## Sign your commits (DCO)

Antwork uses the [Developer Certificate of Origin](https://developercertificate.org/) instead of a CLA. By signing off a commit you certify that you wrote it, or otherwise have the right to submit it under the project's licence (AGPL-3.0, or MIT for `packages/cli` and `integrations/`).

Add the sign-off with `git commit -s`, which appends:

```
Signed-off-by: Your Name <you@example.com>
```

Pull requests with unsigned commits can't be merged; the `DCO` check on the pull request names any commit without a sign-off. To fix one, `git commit --amend -s` (or `git rebase --signoff dev` for several) and force-push your branch.

## Checks on your pull request

Every pull request runs the type-check, lint, knip, the two `--check` generators, the jest suite, `ruff` and `pytest` on GitHub Actions. They run with a read-only token and no secrets, and the tests call no real network APIs. A first-time contributor's run starts once a maintainer approves it.

## Working with an AI coding agent

[AGENTS.md](AGENTS.md) is the guide for agents working in this repository: where things live, the gate, and the rules a change has to keep.

## Secrets

Never commit keys, tokens or `.env` files. Use test values in tests and fixtures, and never real user data.
