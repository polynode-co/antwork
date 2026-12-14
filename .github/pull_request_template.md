## What and why

<!-- What does this change, and what problem does it solve? Link the issue: "Closes #123". -->

## How it was checked

- [ ] `npm run type-check`, `npm run lint`, `npm test`
- [ ] `npx knip --include files,dependencies,unlisted,unresolved`
- [ ] `node scripts/generate-platform-rules.mjs --check` and `node scripts/generate-openapi.mjs --check`
- [ ] `cd agent-service && ruff check . && pytest`, if `agent-service/` changed

## Checklist

- [ ] Every commit is signed off (`git commit -s`, see CONTRIBUTING.md)
- [ ] I have signed the contributor licence agreement, or will when the `CLA` check asks (once per account, see CONTRIBUTING.md)
- [ ] A change to web, MCP or the REST API updates its row in `src/lib/surfaces/capabilities.ts`
- [ ] A public page ships in English and Spanish
- [ ] No keys, tokens, real user data or private numbers in the code, tests, commits or this description
