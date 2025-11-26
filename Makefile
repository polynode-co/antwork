# --- Deployment Configuration ---
# Customize these variables for your project
PROJECT_ID=your-project-id
REGION=europe-west1
SERVICE_NAME=your-service-name
REPO_NAME=your-docker-repo
IMAGE_NAME=your-image-name
IMAGE_TAG=latest
# --- End Deployment Configuration ---

# --- Help ---
help:
	@echo "Available commands:"
	@echo "  install       - Install all dependencies (backend + frontend)"
	@echo "  dev-frontend  - Start frontend development server"
	@echo "  dev-backend   - Start backend development server (customize for your framework)"
	@echo "  local         - Start both frontend and backend for local development"
	@echo "  build         - Build frontend for production"
	@echo "  test          - Run all tests (backend + frontend)"
	@echo "  lint          - Run linting checks (backend + frontend)"
	@echo "  format        - Auto-format all code (backend + frontend)"
	@echo "  type-check    - Run type checking (backend + frontend)"
	@echo "  playground    - Start development playground (customize for your needs)"
	@echo "  stop          - Stop local backend server"
	@echo ""
	@echo "Customization needed:"
	@echo "  - Update deployment configuration variables at the top"
	@echo "  - Customize dev-backend, playground, and stop commands for your framework"
	@echo "  - Update test commands if using different testing frameworks"

install:
	@echo "Installing dependencies..."
	@echo "Backend: Installing Python dependencies..."
	@command -v uv >/dev/null 2>&1 || { echo "uv is not installed. Installing uv..."; curl -LsSf https://astral.sh/uv/0.6.12/install.sh | sh; source $HOME/.local/bin/env; }
	cd backend && uv sync --dev --extra jupyter --extra lint --frozen
	@echo "Frontend: Installing Node.js dependencies..."
	cd frontend && npm install
	@echo "✅ Installation complete!"

# Development commands
# Customize these commands for your specific project structure
dev-frontend:
	cd frontend && npm run dev

# Optional: Run standalone Python backend (if needed for testing)
# Customize this command for your specific backend framework
dev-backend:
	@echo "Backend development server not configured."
	@echo "Please customize this target for your specific backend framework."
	@echo "Example: cd backend && python -m uvicorn main:app --reload --port 8080"

# Run both frontend and standalone backend for local development
local:
	@echo "🚀 Starting local development environment..."
	@echo "  - Backend will run on http://localhost:8080"
	@echo "  - Frontend will run on http://localhost:3000"
	@echo "--------------------------------------------------"
	@echo "💡 When you stop this process (Ctrl+C), the backend will continue running."
	@echo "   To stop the backend, run 'make stop' in another terminal."
	make dev-backend & make dev-frontend

playground:
	@echo "==============================================================================="
	@echo "| 🚀 Starting your development playground...                                  |"
	@echo "|                                                                             |"
	@echo "| 💡 Customize this command for your specific needs                          |"
	@echo "|                                                                             |"
	@echo "| 🔍 IMPORTANT: This is a placeholder - customize for your project           |"
	@echo "==============================================================================="
	@echo "Playground command not configured. Please customize this target for your project."

setup-dev-env:
	PROJECT_ID=$$(gcloud config get-value project) && \
	(cd deployment/terraform/dev && terraform init && terraform apply --var-file vars/env.tfvars --var dev_project_id=$$PROJECT_ID --auto-approve)

# Configure CORS for Firebase Storage buckets
configure-storage-cors:
	@echo "Configuring CORS for Firebase Storage..."
	@node scripts/configure-storage-cors.js dev

configure-storage-cors-prd:
	@echo "Configuring CORS for Firebase Storage (production)..."
	@node scripts/configure-storage-cors.js prd

test:
	@echo "Running tests..."
	@echo "Frontend: Running tests..."		
	cd frontend && npm test
	@echo "✅ All tests completed!"

# Stop the local backend server
# Customize this command for your specific backend process
stop:
	@echo "Stopping local backend server..."
	@echo "Please customize this target to match your backend process name."
	@echo "Example: pkill -f 'uvicorn main:app'"

# Frontend specific commands
build:
	cd frontend && npm run build

start:
	cd frontend && npm run start

frontend-lint:
	cd frontend && npm run lint

frontend-type-check:
	cd frontend && npm run type-check

# Auto-format all code
format:
	@echo "Formatting code..."
	@echo "Backend: Formatting Python code..."
	cd backend && uv run ruff format . && uv run ruff check . --fix
	@echo "Frontend: Formatting code..."
	cd frontend && npm run format
	@echo "✅ Code formatting complete!"

# Combined lint for both Python and frontend
lint:
	@echo "Running linting checks..."
	@echo "Backend: Running Python linting..."
	cd backend && uv run codespell
	cd backend && uv run ruff check . --diff
	cd backend && uv run ruff format . --check --diff
	cd backend && uv run mypy .
	@echo "Frontend: Running linting..."
	cd frontend && npm run lint
	@echo "✅ Linting complete!"

# Combined type checking
type-check:
	@echo "Running type checks..."
	@echo "Backend: Running Python type checking..."
	cd backend && uv run mypy .
	@echo "Frontend: Running TypeScript type checking..."
	cd frontend && npm run type-check
	@echo "✅ Type checking complete!"
