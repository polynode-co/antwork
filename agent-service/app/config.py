import os


GOOGLE_CLOUD_PROJECT = os.environ.get(
    "GOOGLE_CLOUD_PROJECT",
    os.environ.get("NEXT_PUBLIC_PROJECT_ID", "antwork-app-dev-01"),
)
GOOGLE_CLOUD_LOCATION = os.environ.get("GOOGLE_CLOUD_LOCATION", "global")
FIREBASE_STORAGE_BUCKET = os.environ.get("FIREBASE_STORAGE_BUCKET", "")
TEXT_MODEL = os.environ.get("TEXT_MODEL", "gemini-3-flash-preview")
NEXTJS_INTERNAL_URL = os.environ.get("NEXTJS_INTERNAL_URL", "")
NEXTJS_PUBLIC_URL = os.environ.get("NEXTJS_PUBLIC_URL", "https://antwork.io")

# Shared secret used to mint short-lived HMAC tokens that authenticate MCP-
# initiated social-account connect flows. Must be identical to the value
# Next.js sees as MCP_CONNECT_SECRET. Empty disables the MCP connect path.
MCP_CONNECT_SECRET = os.environ.get("MCP_CONNECT_SECRET", "")
