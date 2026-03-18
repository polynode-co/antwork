#!/bin/bash
# Run both Next.js frontend and Python agent service locally.
# Usage: ./dev.sh

set -e

# Load env vars
set -a
source .env
set +a

cleanup() {
  echo "Stopping..."
  kill $FRONTEND_PID $AGENT_PID 2>/dev/null
  wait $FRONTEND_PID $AGENT_PID 2>/dev/null
  exit 0
}
trap cleanup INT TERM

# Agent service (FastAPI on port 8081)
echo "Starting agent service on :8081..."
(
  cd agent-service
  source .venv/bin/activate
  export GOOGLE_GENAI_USE_VERTEXAI=True
  export GOOGLE_CLOUD_PROJECT="${NEXT_PUBLIC_PROJECT_ID:-antwork-app-dev-01}"
  export GOOGLE_CLOUD_LOCATION="${GOOGLE_CLOUD_LOCATION:-global}"
  uvicorn app.main:app --host 0.0.0.0 --port 8081 --reload
) &
AGENT_PID=$!

# Frontend (Next.js on port 3000)
echo "Starting frontend on :3000..."
AGENT_SERVICE_URL=http://localhost:8081 npm run dev &
FRONTEND_PID=$!

echo ""
echo "Frontend:      http://localhost:3000"
echo "Agent service: http://localhost:8081"
echo ""

wait
