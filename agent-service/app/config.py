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
# (`terraform/app/agent_service.tf`, `value = var.project_id`); locally it comes
# from `agent-service/.env`, which `scripts/start-agent.js` merges into the
# child environment.
GOOGLE_CLOUD_PROJECT = os.environ.get(
    "GOOGLE_CLOUD_PROJECT",
    os.environ.get("NEXT_PUBLIC_PROJECT_ID", ""),
)
FIREBASE_STORAGE_BUCKET = os.environ.get("FIREBASE_STORAGE_BUCKET", "")
NEXTJS_INTERNAL_URL = os.environ.get("NEXTJS_INTERNAL_URL", "")
NEXTJS_PUBLIC_URL = os.environ.get("NEXTJS_PUBLIC_URL", "https://antwork.io")

# Shared secret used to mint short-lived HMAC tokens that authenticate MCP-
# initiated social-account connect flows. Must be identical to the value
# Next.js sees as MCP_CONNECT_SECRET. Empty disables the MCP connect path.
MCP_CONNECT_SECRET = os.environ.get("MCP_CONNECT_SECRET", "")
