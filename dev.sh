#!/bin/bash
# Run both Next.js frontend and Python agent service locally.
# Usage: ./dev.sh [--local]
#
# By default BOTH the frontend (:3000) and the agent service (:8081) are
# exposed through ngrok, and the browser opens the public frontend URL rather
# than localhost. Tunnelling is the default because the things most worth
# testing locally do not work without a URL reachable from outside this
# machine: MCP OAuth discovery, the Claude connector handshake, and the eight
# social OAuth callbacks.
#
# --local (alias --no-ngrok) skips the tunnels and serves plain localhost.
# --ngrok is still accepted so existing muscle memory keeps working; it is the
# default now, so passing it does nothing.
#
# Needs the ngrok agent (>= v3) with an authtoken configured
# (`ngrok config add-authtoken <token>`). If either is missing this falls back
# to localhost with a warning instead of refusing to start.

set -e

USE_NGROK=true
for arg in "$@"; do
  case $arg in
    --ngrok) USE_NGROK=true ;;
    --local|--no-ngrok) USE_NGROK=false ;;
  esac
done

# Load env vars
set -a
source .env
set +a

PIDS=()

cleanup() {
  echo "Stopping..."
  kill "${PIDS[@]}" 2>/dev/null
  wait "${PIDS[@]}" 2>/dev/null
  rm -f /tmp/antwork-ngrok.yml
  exit 0
}
trap cleanup INT TERM

# ---------------------------------------------------------------------------
# Preflight cleanup
# ---------------------------------------------------------------------------
# Ctrl+Z (TSTP) suspends ./dev.sh without firing the cleanup trap, so its
# children keep holding ports 3000 (next-server) and 8081 (uvicorn). The next
# `./dev.sh` then dies with EADDRINUSE that looks like a fresh bug. Clean up
# leftovers from prior runs, narrowed to processes we can confidently identify
# as ours so we never touch unrelated `next dev` / `uvicorn` instances in
# other repos on the same machine.
# Absolute working directory of a PID (empty if it can't be read). Used to tell
# our own stale dev processes apart from another repo's identically-named ones.
proc_cwd() {
  lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1
}

preflight_cleanup() {
  local repo_root
  repo_root="$(cd "$(dirname "$0")" && pwd)"
  local self_pid="$$"
  local killed=0

  # Pattern-kill our own dev tooling. These patterns are repo-anchored (next,
  # stripe-listener) or tool-specific (our ngrok config path), so they can't
  # take down another project on the same host.
  local patterns=(
    "ngrok start --all --config /tmp/antwork-ngrok.yml"
    "${repo_root}/node_modules/.bin/next"
    "${repo_root}/scripts/stripe-listener.js"
  )
  local p
  for p in "${patterns[@]}"; do
    if pgrep -f "$p" >/dev/null 2>&1; then
      pkill -9 -f "$p" 2>/dev/null || true
      killed=1
    fi
  done

  # uvicorn's command line (`uvicorn app.main:app ...`) carries no repo path, so
  # filter by working directory — only kill the uvicorn whose cwd is this repo's
  # agent-service, never another project's identically-invoked uvicorn.
  local up
  for up in $(pgrep -f "uvicorn app.main:app" 2>/dev/null || true); do
    if [[ "$(proc_cwd "$up")" == "$repo_root"* ]]; then
      kill -9 "$up" 2>/dev/null || true
      killed=1
    fi
  done

  # Suspended dev.sh shells from previous runs (excluding the one we're in).
  # Filter by working directory so we only kill OUR dev.sh — another repo's
  # script may also be named dev.sh (e.g. another local app running alongside us).
  local stale sp
  stale=$(pgrep -f "dev.sh" 2>/dev/null | grep -v "^${self_pid}$" || true)
  for sp in $stale; do
    if [[ "$(proc_cwd "$sp")" == "$repo_root"* ]]; then
      kill -9 "$sp" 2>/dev/null || true
      killed=1
    fi
  done

  # next-server processes spawned by `next dev` strip the binary path from
  # their command line (they appear as `next-server (vX.Y.Z)`), so we can't
  # tell ours from another repo's by command line alone. If port 3000 is held
  # by a next-server, kill it ONLY when its working directory is this repo —
  # a foreign next-server (another local app on :3000) is left running and we just step
  # to the next free port instead.
  local pid_3000
  pid_3000=$(lsof -nP -iTCP:3000 -sTCP:LISTEN -t 2>/dev/null | head -1)
  if [ -n "$pid_3000" ]; then
    local cmd_3000
    cmd_3000=$(ps -p "$pid_3000" -o command= 2>/dev/null)
    if [[ "$cmd_3000" == next-server* ]] && [[ "$(proc_cwd "$pid_3000")" == "$repo_root"* ]]; then
      kill -9 "$pid_3000" 2>/dev/null || true
      killed=1
    fi
  fi

  if [ "$killed" = "1" ]; then
    echo "Preflight: cleaned up stale dev processes from a previous run."
    # Sockets in TIME_WAIT take a beat to free; wait so the new uvicorn /
    # next dev don't race the kernel's port-release.
    sleep 1
  fi

  # Final guard for the agent port only: if a non-dev.sh process still holds
  # 8081, bail loud with the offending PID + command — better than letting
  # uvicorn crash with cryptic EADDRINUSE buried in its startup logs. The
  # frontend port (3000) is NOT guarded here: if it's held by an unrelated app
  # (e.g. another app running its own Next.js on :3000), we just pick the next
  # free port below instead of bailing.
  if lsof -nP -iTCP:8081 -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Error: agent port 8081 still in use after preflight cleanup."
    lsof -nP -iTCP:8081 -sTCP:LISTEN 2>/dev/null \
      | awk 'NR>1 {print "  port 8081: PID=" $2 " cmd=" $1}'
    echo "Kill manually, then re-run ./dev.sh."
    exit 1
  fi
}

# First TCP port free for listening, starting at $1 and counting up.
find_free_port() {
  local port=$1
  while lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; do
    port=$((port + 1))
  done
  echo "$port"
}

preflight_cleanup

# Pick the frontend port: 3000 if free, otherwise the next available one. Lets
# antwork.io run alongside another local app already on :3000.
FRONTEND_PORT=$(find_free_port 3000)
if [ "$FRONTEND_PORT" != "3000" ]; then
  echo "Port 3000 is busy; using :$FRONTEND_PORT for the frontend instead."
fi

# ---------------------------------------------------------------------------
# ngrok availability
# ---------------------------------------------------------------------------
# Resolved here rather than inside the tunnel block further down, because the
# agent service starts before that block and needs OAUTH_ISSUER /
# NEXTJS_PUBLIC_URL to already reflect whether we are tunnelling.
#
# A missing agent or authtoken downgrades to localhost instead of exiting.
# Now that tunnelling is the default, "ngrok isn't set up" is a reason to serve
# locally, not a reason to refuse to start the dev environment.
NGROK_USER_CONFIG=""
NGROK_TOKEN=""

resolve_ngrok_token() {
  if ! command -v ngrok &>/dev/null; then
    echo "Warning: ngrok is not installed; serving on localhost instead."
    echo "         Install from https://ngrok.com/download, or pass --local to silence this."
    return 1
  fi

  local candidate
  for candidate in \
    "$HOME/Library/Application Support/ngrok/ngrok.yml" \
    "$HOME/.config/ngrok/ngrok.yml" \
    "$HOME/.ngrok2/ngrok.yml"; do
    if [ -f "$candidate" ]; then
      NGROK_USER_CONFIG="$candidate"
      break
    fi
  done
  if [ -z "$NGROK_USER_CONFIG" ]; then
    echo "Warning: no ngrok authtoken found; serving on localhost instead."
    echo "         Run: ngrok config add-authtoken <token>"
    return 1
  fi

  # Pull ONLY the authtoken out of the user's config. We never hand that config
  # to `ngrok start` — merging configs makes tunnel definitions collide and
  # only one tunnel ends up running.
  NGROK_TOKEN=$(python3 -c "
import re, sys
with open('$NGROK_USER_CONFIG') as f:
    for line in f:
        m = re.match(r'^\s*authtoken\s*:\s*(.+?)\s*\$', line)
        if m:
            print(m.group(1).strip().strip('\"').strip(\"'\"))
            break
")
  if [ -z "$NGROK_TOKEN" ]; then
    echo "Warning: could not read an authtoken from $NGROK_USER_CONFIG; serving on localhost instead."
    return 1
  fi

  return 0
}

if [ "$USE_NGROK" = true ]; then
  resolve_ngrok_token || USE_NGROK=false
fi

# Resolve public URLs up front so the agent service inherits them via env vars.
# The agent service uses OAUTH_ISSUER and NEXTJS_PUBLIC_URL to advertise correct
# OAuth discovery metadata to MCP clients. If these point at production while
# the service is reached via ngrok, the OAuth handshake breaks.
if [ "$USE_NGROK" = true ]; then
  NGROK_FRONTEND_DOMAIN="${NGROK_FRONTEND_DOMAIN:-antwork-app.ngrok.dev}"
  NGROK_AGENT_DOMAIN="${NGROK_AGENT_DOMAIN:-antwork-agent.ngrok.dev}"
  export OAUTH_ISSUER="https://${NGROK_AGENT_DOMAIN}"
  export AGENT_SERVICE_URL="https://${NGROK_AGENT_DOMAIN}"
  export NEXTJS_PUBLIC_URL="https://${NGROK_FRONTEND_DOMAIN}"
  FRONTEND_AGENT_URL="https://${NGROK_AGENT_DOMAIN}"
  PUBLIC_AGENT_URL="https://${NGROK_AGENT_DOMAIN}"
else
  FRONTEND_AGENT_URL="http://localhost:8081"
  PUBLIC_AGENT_URL="http://localhost:8081"
fi

# Agent service (FastAPI on port 8081)
echo "Starting agent service on :8081..."
(
  cd agent-service
  source .venv/bin/activate
  # Load agent-service .env (FIREBASE_STORAGE_BUCKET, LOG_LEVEL, etc.)
  set -a; source .env 2>/dev/null; set +a
  # When running behind ngrok, override .env's localhost OAuth URLs with the
  # public domains so /.well-known/oauth-* metadata advertises reachable URLs.
  if [ "$USE_NGROK" = true ]; then
    export OAUTH_ISSUER="https://${NGROK_AGENT_DOMAIN}"
    export AGENT_SERVICE_URL="https://${NGROK_AGENT_DOMAIN}"
    export NEXTJS_PUBLIC_URL="https://${NGROK_FRONTEND_DOMAIN}"
  fi
  export GOOGLE_CLOUD_PROJECT="${NEXT_PUBLIC_PROJECT_ID:-${GOOGLE_CLOUD_PROJECT:-}}"
  uvicorn app.main:app --host 0.0.0.0 --port 8081 --reload
) &
PIDS+=($!)

# Ngrok tunnel (both frontend and agent service)
if [ "$USE_NGROK" = true ]; then
  # `resolve_ngrok_token` already ran, before the agent service started, so the
  # agent has the right OAUTH_ISSUER. NGROK_TOKEN is populated by now — if it
  # could not be, USE_NGROK was flipped to false and we are not in this branch.

  # Reserved ngrok domains.
  # Override in .env if you want different domains.
  NGROK_FRONTEND_DOMAIN="${NGROK_FRONTEND_DOMAIN:-antwork-app.ngrok.dev}"
  NGROK_AGENT_DOMAIN="${NGROK_AGENT_DOMAIN:-antwork-agent.ngrok.dev}"
  FRONTEND_DOMAIN_LINE="    domain: $NGROK_FRONTEND_DOMAIN"
  AGENT_DOMAIN_LINE="    domain: $NGROK_AGENT_DOMAIN"

  # ngrok's web/API interface defaults to :4040. If another ngrok agent is
  # already running (e.g. another app's ngrok), 4040 is taken and querying it
  # would read THAT agent's tunnels. Pin our agent to its own free web port and
  # query that one.
  NGROK_WEB_PORT=$(find_free_port 4040)

  # Self-contained v2 config: works on any ngrok 3.x agent and avoids any
  # conflict with the user's existing tunnel definitions.
  cat > /tmp/antwork-ngrok.yml <<EOF
version: "2"
authtoken: $NGROK_TOKEN
web_addr: localhost:$NGROK_WEB_PORT
tunnels:
  frontend:
    proto: http
    addr: $FRONTEND_PORT
$FRONTEND_DOMAIN_LINE
  agent:
    proto: http
    addr: 8081
$AGENT_DOMAIN_LINE
EOF

  echo ""
  echo "Starting ngrok tunnels (frontend :$FRONTEND_PORT, agent :8081)..."
  ngrok start --all \
    --config /tmp/antwork-ngrok.yml \
    --log=stdout > /tmp/ngrok.log 2>&1 &
  PIDS+=($!)

  # Wait for both tunnels to come up.
  # Match by tunnel name PREFIX so both `frontend` and `frontend (https)` work
  # across ngrok agent versions. Always prefer the https public_url. Each
  # named tunnel must point to the configured local addr (3000 vs 8081) — that
  # check catches the case where ngrok aliases two tunnels to one URL.
  NGROK_FRONTEND_URL=""
  NGROK_AGENT_URL=""
  for i in {1..20}; do
    sleep 1
    TUNNELS_JSON=$(curl -s http://localhost:$NGROK_WEB_PORT/api/tunnels 2>/dev/null || echo "")
    if [ -n "$TUNNELS_JSON" ]; then
      PARSED=$(echo "$TUNNELS_JSON" | python3 -c "
import json, sys
data = json.load(sys.stdin)
def pick(prefix, addr_suffix):
    best = None
    for t in data.get('tunnels', []):
        name = t.get('name', '')
        url = t.get('public_url', '')
        cfg = (t.get('config') or {}).get('addr', '')
        if not name.startswith(prefix):
            continue
        if addr_suffix and not cfg.endswith(addr_suffix):
            continue
        if url.startswith('https://'):
            return url
        if url and best is None:
            best = url
    return best or ''
print(pick('frontend', ':$FRONTEND_PORT'))
print(pick('agent', ':8081'))
" 2>/dev/null)
      NGROK_FRONTEND_URL=$(echo "$PARSED" | sed -n 1p)
      NGROK_AGENT_URL=$(echo "$PARSED" | sed -n 2p)
    fi
    if [ -n "$NGROK_FRONTEND_URL" ] && [ -n "$NGROK_AGENT_URL" ] \
       && [ "$NGROK_FRONTEND_URL" != "$NGROK_AGENT_URL" ]; then
      break
    fi
  done

  if [ -z "$NGROK_FRONTEND_URL" ] || [ -z "$NGROK_AGENT_URL" ] \
     || [ "$NGROK_FRONTEND_URL" = "$NGROK_AGENT_URL" ]; then
    echo "Error: ngrok did not return two distinct tunnel URLs."
    echo "  frontend: $NGROK_FRONTEND_URL"
    echo "  agent:    $NGROK_AGENT_URL"
    echo "Raw tunnels response:"
    curl -s http://localhost:$NGROK_WEB_PORT/api/tunnels | python3 -m json.tool 2>/dev/null || echo "(could not fetch)"
    echo ""
    echo "If the URLs are identical, your ngrok plan is binding both tunnels to the same"
    echo "static domain. Set NGROK_FRONTEND_DOMAIN or NGROK_AGENT_DOMAIN in .env to pin"
    echo "your reserved domain to one service; the other will get a random subdomain."
    echo "Also see /tmp/ngrok.log for the agent log."
    cleanup
  fi

  FRONTEND_AGENT_URL="$NGROK_AGENT_URL"
  PUBLIC_AGENT_URL="$NGROK_AGENT_URL"

  echo ""
  echo "Frontend (ngrok): $NGROK_FRONTEND_URL"
  echo "Agent    (ngrok): $NGROK_AGENT_URL"
fi

# Frontend (Next.js). PORT is honored by `next dev` and by open-localhost.js.
echo ""
echo "Starting frontend on :$FRONTEND_PORT..."
if [ "$USE_NGROK" = true ]; then
  PORT="$FRONTEND_PORT" \
  AGENT_SERVICE_URL="$FRONTEND_AGENT_URL" \
  NEXT_PUBLIC_AGENT_SERVICE_URL="$PUBLIC_AGENT_URL" \
    npx next dev --turbo --port "$FRONTEND_PORT" &
else
  PORT="$FRONTEND_PORT" AGENT_SERVICE_URL="$FRONTEND_AGENT_URL" npm run dev &
fi
PIDS+=($!)

# Stripe webhook listener (always run to forward webhooks locally)
if command -v stripe &>/dev/null; then
  echo "Starting Stripe webhook listener..."
  node scripts/stripe-listener.js &
  PIDS+=($!)
else
  echo "Warning: Stripe CLI not installed, skipping local webhook forwarding"
fi

echo ""
if [ "$USE_NGROK" = true ]; then
  # Public URLs lead: they are what the browser opens and what OAuth callbacks
  # and MCP clients have to be pointed at. Localhost is still printed because
  # it is what you attach a debugger or curl to.
  echo "Frontend:      $NGROK_FRONTEND_URL  (local: http://localhost:$FRONTEND_PORT)"
  echo "Agent service: $NGROK_AGENT_URL  (local: http://localhost:8081)"
else
  echo "Frontend:      http://localhost:$FRONTEND_PORT"
  echo "Agent service: http://localhost:8081"
fi

# Open ngrok frontend URL in browser once Next.js is ready
if [ "$USE_NGROK" = true ] && [ -n "$NGROK_FRONTEND_URL" ]; then
  (
    for j in {1..30}; do
      if curl -s -o /dev/null http://localhost:$FRONTEND_PORT 2>/dev/null; then
        open "$NGROK_FRONTEND_URL"
        break
      fi
      sleep 1
    done
  ) &
fi

echo ""
wait
