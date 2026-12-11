import os

# The GCP project this process talks to. Empty means "we were not told", and
# every caller must then fall back to Application Default Credentials rather
# than guess — see `firestore/client.py:_ensure_app`.
#
# This deliberately has NO hardcoded default. It used to fall back to
# `antwork-app-dev-01`, which was harmless only because nothing read the value:
# Firestore took its project from ADC instead. The moment the value is actually
# used, a hardcoded default becomes the worst possible failure — a prd container
# that somehow lost this env var would silently read and write the DEV database,
# with no error and no signal. Falling through to ADC cannot do that, because on
# Cloud Run ADC *is* the project the service runs in.
#
# Both Cloud Run services get it explicitly from terraform
# (the infrastructure repo, `value = var.project_id`); locally it comes
# from `agent-service/.env`, which `scripts/start-agent.js` merges into the
# child environment.
GOOGLE_CLOUD_PROJECT = os.environ.get(
    "GOOGLE_CLOUD_PROJECT",
    os.environ.get("NEXT_PUBLIC_PROJECT_ID", ""),
)
FIREBASE_STORAGE_BUCKET = os.environ.get("FIREBASE_STORAGE_BUCKET", "")
NEXTJS_INTERNAL_URL = os.environ.get("NEXTJS_INTERNAL_URL", "")
# Audience for the OIDC token sent to Next.js. Empty means the URL above; set
# where IAP fronts the app and wants a different one (see nextjs_client.py).
M2M_TOKEN_AUDIENCE = os.environ.get("M2M_TOKEN_AUDIENCE", "")
NEXTJS_PUBLIC_URL = os.environ.get("NEXTJS_PUBLIC_URL", "https://antwork.io")

# This service's own public origin, exactly as a client reaches it.
#
# `serverInfo.icons` must sit on this authority: MCP clients drop an icon whose
# host differs from the server's URL (VS Code logs "untrusted authority" and
# falls back to its generic MCP glyph), so pointing them at antwork.io would
# render nothing. `OAUTH_ISSUER` is the same origin under its older name — the
# OAuth metadata issuer has to be this exact value — with `AGENT_SERVICE_URL`
# as the fallback terraform always sets.
AGENT_PUBLIC_URL = os.environ.get(
    "OAUTH_ISSUER", os.environ.get("AGENT_SERVICE_URL", "https://api.antwork.io")
).rstrip("/")

# Shared secret used to mint short-lived HMAC tokens that authenticate MCP-
# initiated social-account connect flows. Must be identical to the value
# Next.js sees as MCP_CONNECT_SECRET. Empty disables the MCP connect path.
MCP_CONNECT_SECRET = os.environ.get("MCP_CONNECT_SECRET", "")

# The Media page's "Google Drive" button (Google Picker, `drive.file`) is live:
# set with NEXT_PUBLIC_GOOGLE_PICKER_API_KEY on the app. Until then a private
# Drive link is answered with the sharing setting only, never `driveUrl`.
DRIVE_PICKER_ENABLED = os.environ.get("DRIVE_PICKER_ENABLED", "").lower() in ("1", "true", "yes")

# The self-hosted relay (`app/relay/`): a connection of this server's connector
# that forwards to someone's own instance. Off unless set, so this host only
# ever answers with its own tools; `app/relay/switch.py` says what off means.
SELF_HOSTED_RELAY_ENABLED = os.environ.get("SELF_HOSTED_RELAY_ENABLED", "").lower() in ("1", "true", "yes")
