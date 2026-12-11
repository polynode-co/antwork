"""The self-hosted relay: an MCP connection that forwards to someone's own Antwork.

A person who runs Antwork themselves adds the listed Antwork connector in their
AI app, and on the consent page chooses "Use my self-hosted Antwork" instead of
signing in to a cloud account. They give their instance's MCP server URL and an
API key minted on that instance. This service checks the instance, seals the
key, and finishes OAuth with a grant whose subject is the connection
(`selfhosted:<id>`), not a Firebase user. From then on every `/mcp` request on
that grant is forwarded to the instance's own `/mcp` with the stored key, and
the instance's answer goes back unchanged.

The relay is off unless `SELF_HOSTED_RELAY_ENABLED` is set (`switch.py`): the
connector on this host then reaches this server only, and a self-hosted
instance is added to an AI app by its own URL.

- `switch.py`: whether the relay runs, and what happens to connections when it does not.
- `sealed.py`: the key's encryption at rest (the twin of `src/lib/crypto/sealed.ts`).
- `instance.py`: the URL rules, the SSRF guard and the HTTP calls to an instance.
- `connections.py`: the Firestore records of connections.
- `router.py`: the consent page's connect and disconnect endpoints.
- `proxy.py`: the `/mcp` relay itself.
"""
