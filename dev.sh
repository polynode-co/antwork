#!/bin/bash
# Run both Next.js frontend and Python agent service locally.
# Usage: ./dev.sh [--ngrok]

set -e

USE_NGROK=false
for arg in "$@"; do
  case $arg in
    --ngrok) USE_NGROK=true ;;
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
  exit 0
}
trap cleanup INT TERM

# Agent service (FastAPI on port 8081)
echo "Starting agent service on :8081..."
(
  cd agent-service
  source .venv/bin/activate
  # Load agent-service .env (FIREBASE_STORAGE_BUCKET, LOG_LEVEL, etc.)
  set -a; source .env 2>/dev/null; set +a
  export GOOGLE_GENAI_USE_VERTEXAI=True
  export GOOGLE_CLOUD_PROJECT="${NEXT_PUBLIC_PROJECT_ID:-antwork-app-dev-01}"
  export GOOGLE_CLOUD_LOCATION="${GOOGLE_CLOUD_LOCATION:-global}"
  uvicorn app.main:app --host 0.0.0.0 --port 8081 --reload
) &
PIDS+=($!)

# Frontend (Next.js on port 3000)
echo "Starting frontend on :3000..."
if [ "$USE_NGROK" = true ]; then
  # When using ngrok, run Next.js without the auto-open script (we'll open the ngrok URL instead)
  AGENT_SERVICE_URL=http://localhost:8081 npx next dev --turbo &
else
  AGENT_SERVICE_URL=http://localhost:8081 npm run dev &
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
echo "Frontend:      http://localhost:3000"
echo "Agent service: http://localhost:8081"

# Ngrok tunnel (optional)
if [ "$USE_NGROK" = true ]; then
  if ! command -v ngrok &>/dev/null; then
    echo "Error: ngrok is not installed. Install it from https://ngrok.com/download"
    exit 1
  fi
  echo ""
  echo "Starting ngrok tunnel on :3000..."
  ngrok http 3000 --log=stdout > /tmp/ngrok.log 2>&1 &
  PIDS+=($!)

  # Wait for ngrok to start and extract the public URL
  for i in {1..10}; do
    sleep 1
    NGROK_URL=$(curl -s http://localhost:4040/api/tunnels 2>/dev/null | grep -o '"public_url":"https://[^"]*"' | head -1 | cut -d'"' -f4)
    if [ -n "$NGROK_URL" ]; then
      echo ""
      echo "Ngrok URL:     $NGROK_URL"
      echo ""
      # Open ngrok URL in browser once Next.js is ready
      (
        for j in {1..30}; do
          if curl -s -o /dev/null http://localhost:3000 2>/dev/null; then
            open "$NGROK_URL"
            break
          fi
          sleep 1
        done
      ) &
      break
    fi
  done

  if [ -z "$NGROK_URL" ]; then
    echo "Warning: Could not retrieve ngrok URL. Check http://localhost:4040"
  fi
fi

echo ""
wait
