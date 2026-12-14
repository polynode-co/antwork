# Contributing to Antwork

Thanks for helping. For a new feature, open an issue first so we can agree on the shape before you build it.

Everyone taking part in this project, in issues, pull requests and discussions, follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Where help is most useful

- **`integrations/`**: the Zapier, Make, Power Platform and Raycast connectors over the REST API.
- **`packages/cli`**: the `antwork` command-line client.
- **Docs**: the pages under `src/app/[locale]/(public)/docs/` and the READMEs.
- **Translations**: `src/messages/es.json` against `src/messages/en.json`.
- **Per-network bug fixes**: a quirk of one network's API, in `src/lib/platforms/<network>/`.

Issues labelled [`good first issue`](https://github.com/polynode-co/antwork/labels/good%20first%20issue) are small and say what to change, where, and how to test it. Sign-in, billing, invoicing, the publishing pipeline and the workflows are owned by the maintainer (see `.github/CODEOWNERS`): a change there is welcome, but open an issue first.

## Pull requests

1. Fork, branch from `dev`, and open the pull request against `dev`.
2. Run the checks from the README (type-check, lint, `npm test`, knip, the two `--check` scripts, and `ruff` plus `pytest` for `agent-service/`).
3. Keep web, MCP and the REST API in step: a change to one updates its row in `src/lib/surfaces/capabilities.ts`.
4. Every public page ships in English and Spanish (`src/messages/en.json`, `src/messages/es.json`).
5. Use conventional commit subjects: `fix(scope): …`, `feat(scope): …`, `chore(scope): …`.

A contribution carries two things: the sign-off on each commit (who wrote it) and the contributor licence agreement (the rights to it). Both are checked on the pull request.

## Contributor licence agreement

Before your first pull request is merged, you sign Antwork's contributor licence agreement once. It is the [Fiduciary License Agreement](https://fsfe.org/activities/fla/) of the Free Software Foundation Europe: you give Polynode an exclusive licence to your contribution and get a licence back, so you can still use your own code however you like. In return Polynode promises in the agreement to license your contribution only under licences that are both Free Software and Open Source, and that if it ever offers Antwork under another licence, a free and open version stays available too. It keeps the rights to Antwork in one place, so the project can be relicensed or dual-licensed later, but not closed.

- **For yourself:** read [ICLA.md](ICLA.md), then post this comment on your pull request: `I have read the Antwork CLA and I hereby sign it`. The `CLA` check turns green; comment `recheck` if it does not.
- **For your employer:** if you contribute as part of your job, your employer signs [CCLA.md](CCLA.md) and lists your GitHub account; see the instructions at the top of that file.

One signature covers every future pull request from the same GitHub account. Signatures are kept outside this repository, so it holds no personal data.

## Sign your commits (DCO)

Antwork also uses the [Developer Certificate of Origin](https://developercertificate.org/). By signing off a commit you certify that you wrote it, or otherwise have the right to submit it under the project's licence (AGPL-3.0, or MIT for `packages/cli` and `integrations/`).

Add the sign-off with `git commit -s`, which appends:

```
Signed-off-by: Your Name <you@example.com>
```

Pull requests with unsigned commits can't be merged; the `DCO` check on the pull request names any commit without a sign-off. To fix one, `git commit --amend -s` (or `git rebase --signoff dev` for several) and force-push your branch.

## Checks on your pull request

Every pull request runs the type-check, lint, knip, the two `--check` generators, the jest suite, `ruff` and `pytest` on GitHub Actions. They run with a read-only token and no secrets, and the tests call no real network APIs. A first-time contributor's run starts once a maintainer approves it. Two more checks look at the pull request without running its code: `DCO` (every commit signed off) and `CLA` (every author has signed the agreement).

## Working with an AI coding agent

[AGENTS.md](AGENTS.md) is the guide for agents working in this repository: where things live, the gate, and the rules a change has to keep.

## Secrets

Never commit keys, tokens or `.env` files. Use test values in tests and fixtures, and never real user data.
