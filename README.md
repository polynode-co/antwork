# 🚀 Antwork - Social Media Management Platform

**Draft, schedule and publish social content without leaving your AI assistant. Antwork exposes your whole social presence over MCP, so Claude (or any MCP client) can plan a week of posts, attach media and publish — while the web app stays available for calendar, library and analytics work.**

## 🏗 Architecture

![Antwork production architecture](docs/architecture/antwork-architecture.svg)

Two front doors onto one Firestore: browsers reach the Next.js app, AI clients reach
`agent-service` over MCP. Only the Next.js app holds platform tokens and calls the
networks. **The interactive version** — pan, zoom, search, trace a relationship, export —
is `docs/architecture/antwork-architecture.html`; open it from a clone, since GitHub
serves committed HTML as plain text. See [`docs/architecture/`](docs/architecture/) to
regenerate it.

## ✨ Key Features

- **🤖 MCP-Native**: A full MCP server (`agent-service/`) with 44 tools — draft, schedule, publish, analyse — plus embedded MCP-App iframes (post card, calendar, media gallery) that render inside the AI client
- **📅 Visual Calendar**: Schedule posts across all connected accounts from the web dashboard
- **🔗 9 Platforms**: LinkedIn, X, Facebook, Instagram, Threads, TikTok, YouTube, Pinterest
- **🗣 Per-Account Voice**: Voice profiles extracted from each account's own post history, so drafts sound like the account
- **🏢 Workspaces**: Multi-workspace with per-workspace accounts, media library and settings
- **🔐 OAuth Everywhere**: Platform OAuth for publishing, plus an MCP OAuth provider (dynamic client registration + PKCE) for AI clients
- **💳 Subscription Plans**: Stripe-powered billing with free trials
- **📈 Product Analytics**: PostHog for events, session replay and error tracking
- **☁️ Cloud-Native**: Two Cloud Run services on GCP, Terraform IaC

## 🛠 Tech Stack

- **Frontend**: Next.js 15 (App Router), TypeScript, Tailwind CSS, shadcn/ui, next-intl (en/es)
- **Agent service**: Python FastAPI on Cloud Run — hosts the MCP server and the MCP OAuth provider
- **Database**: Firestore with security rules
- **Authentication**: Firebase Authentication (magic links + Google One Tap)
- **Payments**: Stripe (subscriptions, webhooks, customer portal)
- **Social APIs**: LinkedIn, X, Facebook, Instagram, Threads, TikTok, YouTube, Pinterest
- **Observability**: PostHog (analytics, replays, error tracking), Cloud Trace
- **Infrastructure**: Google Cloud Platform (Cloud Run, Cloud Build, Cloud Tasks, Cloud Scheduler)
- **IaC**: Terraform

## 🧭 Repository Layout

| Path | What it is |
|---|---|
| `src/` | Next.js app — UI plus the API routes used by the browser, OAuth callbacks and the agent service |
| `agent-service/` | Python FastAPI service: MCP server (`app/mcp/server.py`), MCP OAuth provider (`app/oauth/`) |
| `agent-service/app/mcp/apps/` | TypeScript MCP-App iframes, built per-app with Vite |
| `terraform/` | `app/` module plus `dev/` and `prd/` environments |
| `test/` | Jest unit + integration; `test/e2e/` hits real APIs and costs money |
| `docs/` | Runbooks and setup guides |

## ⚡️ Quick Start

```bash
# 1. Clone and install
git clone <your-repo-url> antwork
cd antwork
npm install

# 2. Set up environment
cp .env.example .env
# Edit .env with your Firebase, Stripe and social-platform credentials

# 3. Create Stripe products (via Terraform)
cd terraform/dev && terraform apply

# 4. Start development with ngrok (includes Stripe webhook listener)
npm run dev:ngrok
```

**🎉 Open http://localhost:3000**

## 🔑 Social Media Setup

### LinkedIn Integration

1. **Create LinkedIn App**: https://www.linkedin.com/developers/apps
2. **Add Products**:
   - Sign In with LinkedIn using OpenID Connect
   - Share on LinkedIn
   - **Community Management API** (required for company pages)
3. **Add Redirect URI**: `http://localhost:3000/api/socials/linkedin/callback` (and production URLs)
4. **Add to .env**:
   ```env
   LINKEDIN_CLIENT_ID=your_client_id
   LINKEDIN_CLIENT_SECRET=your_client_secret
   ```

**Note**: Company page access requires LinkedIn's Community Management API approval (1-2 days). See `LINKEDIN_SETUP_GUIDE.md` for details.

### Other platforms
X, Facebook, Instagram, Threads, TikTok, YouTube and Pinterest each follow the
same shape: a developer app, a redirect URI of
`/api/socials/<platform>/callback`, and a `<PLATFORM>_CLIENT_ID` /
`<PLATFORM>_CLIENT_SECRET` pair in `.env`. The publish and fetch clients live in
`src/lib/platforms/<platform>/`.

## 📋 Prerequisites

- **Node.js 18+** and npm
- **Firebase Project** with Firestore enabled
- **Stripe Account** (for subscriptions)
- **A developer app for each social platform you want to connect**
- **Stripe CLI** (for local webhook testing)
- **Google Cloud CLI** (for deployment - optional)
- **Terraform** (for infrastructure - optional)

## 🚀 Complete Setup Guide

### Step 1: Clone and Install

```bash
git clone <your-repo-url>
cd antwork
npm install
```

### Step 2: Environment Configuration

1. **Copy the environment template:**
   ```bash
   cp .env.example .env
   ```

2. **Edit `.env` with your configuration:**
   ```env
   # App Configuration
   NEXT_PUBLIC_APP_NAME="Your SaaS Name"
   NEXT_PUBLIC_APP_URL=http://localhost:3000
   
   # Firebase Configuration (get from Firebase Console)
   NEXT_PUBLIC_FIREBASE_API_KEY=your_api_key
   NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
   NEXT_PUBLIC_FIREBASE_PROJECT_ID=your_project_id
   # ... (see .env.example for complete list)
   
   # Stripe Configuration (get from Stripe Dashboard)
   STRIPE_SECRET_KEY=sk_test_your_secret_key
   NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_your_publishable_key
   STRIPE_WEBHOOK_SECRET=whsec_your_webhook_secret
   ```

### Step 3: Firebase Setup

1. **Create a Firebase project:**
   - Go to [Firebase Console](https://console.firebase.google.com/)
   - Click "Create a project"
   - Follow the setup wizard
   - Note your project ID

2. **Enable Authentication:**
   - Go to "Authentication" → "Sign-in method"
   - Enable "Google" provider
   - Enable "Email/Password" (optional)
   - Set your support email

3. **Create Firestore database:**
   - Go to "Firestore Database"
   - Click "Create database"
   - Choose "Start in test mode"
   - Select a location

4. **Get Firebase configuration:**
   - Go to Project Settings → General → Your apps
   - Click "Add app" → Web app
   - Register your app
   - Copy the configuration to your `.env` file

5. **Update security rules:**
   - Go to Firestore Database → Rules
   - Replace with content from `firestore.rules`
   - Click "Publish"

### Step 4: Stripe Setup

1. **Create a Stripe account:**
   - Sign up at [stripe.com](https://stripe.com)
   - Get your API keys from Dashboard → Developers → API keys

2. **Install Stripe CLI:**
   ```bash
   # macOS
   brew install stripe/stripe-cli/stripe
   
   # Or download from https://stripe.com/docs/stripe-cli
   ```

3. **Create products and prices via Terraform:**
   ```bash
   cd terraform/dev
   terraform apply
   ```
   
   This will:
   - Create all 4 pricing tiers (Starter, Growth, Business, Agency)
   - Set up monthly/yearly pricing with 7-day free trials
   - **Automatically generate** `config/stripe/price-ids.dev.json` from Terraform outputs
   - The application automatically uses these IDs at build time
   
   **Note**: The price IDs file is generated automatically by Terraform - no manual script needed!
   **File Location**: `config/stripe/price-ids.{env}.json` - organized by service in a dedicated config directory
   
   **All Stripe resources (products, prices, webhooks, customer portal) are now managed via Terraform.**
   See `docs/STRIPE_TERRAFORM_SETUP.md` for details.

4. **Set up webhooks:**
   
   **For local development (automatic with `npm run dev:ngrok`):**
   - The `dev:ngrok` script automatically starts Stripe CLI listener
   - Webhook secret is extracted and displayed in the console
   - Copy the secret and add to `.env.local`:
     ```bash
     STRIPE_WEBHOOK_SECRET=whsec_...
     ```
   - The secret is also saved to `.stripe-webhook-secret` (gitignored)
   - **Note:** Stripe CLI must be installed and authenticated:
     ```bash
     brew install stripe/stripe-cli/stripe
     stripe login
     ```
   
   **For dev/prod environments (managed via Terraform):**
   ```bash
   # Webhooks are automatically created by Terraform
   # Set APP_URL in your terraform.tfvars:
   # app_url = "https://dev.antwork.io"  # or https://antwork.io for prd
   
   cd terraform/dev  # or stg/prd
   terraform apply
   ```
   
   Terraform will:
   - Create webhook endpoint if it doesn't exist
   - Update webhook endpoint if URL or events changed
   - Print the webhook secret on creation (copy to STRIPE_WEBHOOK_SECRET in your .env)

### Step 5: Verify Setup

```bash
# Run automated tests to verify configuration
npm test
```

This will run all automated tests which verify:
- Environment variables
- Firebase connection
- Stripe API integration
- Required files and configuration

### Step 6: Start Development

**Start development server (local only, no ngrok):**
```bash
npm run dev
```

**Start development with ngrok (recommended for OAuth testing):**
```bash
npm run dev:ngrok
```

This will automatically:
- Start Next.js dev server
- Start ngrok tunnel (for OAuth callbacks)
- Start Stripe CLI webhook listener (for local webhook testing)
- Extract and display webhook secret
- Open browser with ngrok URL

**Setting up Stripe webhook secret:**
- The webhook secret is automatically displayed when `dev:ngrok` starts
- Copy the secret from the console output
- Add it to `.env.local`:
  ```bash
  STRIPE_WEBHOOK_SECRET=whsec_...
  ```
- The secret is also saved to `.stripe-webhook-secret` (gitignored) for reference

**Note:** For production environments (dev/prd), webhooks are managed via Terraform. See `docs/STRIPE_TERRAFORM_SETUP.md` for details.

## 📁 Project Structure

```
antwork/
├── src/
│   ├── app/
│   │   ├── [locale]/(app)/workspace/[workspaceId]/   # Authenticated app
│   │   │   ├── calendar/    compose/    dashboard/
│   │   │   ├── media/       posts/      socials/     support/
│   │   ├── [locale]/(public)/                        # Marketing, blog, legal, tools
│   │   └── api/                                      # Route handlers
│   │       ├── internal/    # Called by agent-service over the shared VPC
│   │       ├── cron/        # Cloud Scheduler targets
│   │       ├── socials/     # Per-platform OAuth connect/callback
│   │       └── stripe/      # Checkout + webhooks
│   ├── components/          # workspace/, posts/, socials/, landing/, ui/, …
│   ├── contexts/  hooks/  services/  types/
│   ├── lib/platforms/       # Per-platform publish + fetch clients (9 platforms)
│   └── messages/{en,es}.json  # next-intl — both locales required
├── agent-service/
│   ├── app/mcp/server.py    # MCP server: every tool the host LLM calls
│   ├── app/mcp/apps/        # MCP-App iframes (Vite, one bundle per app)
│   ├── app/oauth/           # MCP OAuth provider (DCR + PKCE)
│   └── app/firestore/       # Firestore access from the Python side
├── terraform/{app,dev,prd}/
├── test/{unit,integration,e2e}/
└── scripts/                 # Local dev + ops helpers
```

## 🗂️ Data Model

```
User
 └── Workspace (brand / client / project)
      ├── Social Accounts        # one OAuth connection each, 9 platforms
      ├── Media Library
      └── Posts                  # single-account: accountId + platform
           └── optional campaignId   # groups related posts

Voice profile           # per social account, extracted from its own history
```

A post targets **exactly one account**. Cross-account variants are separate
posts sharing a `campaignId` — there is no per-platform text on a single post.

## 🎨 How the pieces fit

### MCP server (`agent-service/app/mcp/server.py`)
The primary interface. Tools cover drafting (`get_post_context` → `create_post`
→ `schedule_post`/`publish_post`), media, analytics and account management.
Several tools attach an MCP-App iframe so the AI client renders a real UI.

### Compose (`src/app/[locale]/(app)/workspace/[workspaceId]/compose/`)
The web editor: one body of text per post, account picker, media carousel,
platform validation and a live preview per platform.

### Publishing
`schedule_post` writes a Cloud Task; the task calls back into
`src/app/api/internal/.../publish-post`, which dispatches to the matching
client in `src/lib/platforms/<platform>/`.

### Voice profiles
`prepare_voice_analysis` returns an account's recent posts; the host LLM
analyses them and `save_voice_analysis` stores the result on the account.
Antwork does not run its own model for this.

## 🚀 Deployment

### Development Environment

```bash
# Start development server
npm run dev

# Build for production
npm run build

# Run tests
npm test
```

### Deployment Workflow

The application uses a three-environment deployment strategy:
- **dev**: Auto-deploys on `dev` branch pushes
- **stg**: Auto-deploys on `main` branch merges  
- **prd**: Manual trigger only (after staging validation)

**📖 For detailed deployment instructions, see [DEPLOYMENT.md](docs/DEPLOYMENT.md)**

This includes:
- Step-by-step production deployment process
- Manual trigger instructions (Cloud Build UI and gcloud CLI)
- Troubleshooting guide
- Rollback procedures

## 📚 Available Scripts

### Development
- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run start` - Start production server
- `npm run lint` - Run linting
- `npm run type-check` - Run TypeScript checks

### Testing
- `npm test` - Run all automated tests (unit, integration, E2E)
- `npm run test:coverage` - Run tests with coverage report
- **Stripe resources are now managed via Terraform** - see `docs/STRIPE_TERRAFORM_SETUP.md`
- **Test documentation** - see `test/README.md` for detailed testing guide

### Deployment
- `make deploy` - Deploy to production
- `make setup-dev-env` - Set up development infrastructure

## 🔄 User Workflows

### Getting Started

1. **Sign Up** → Create account with email or Google
2. **Subscribe** → Choose a plan (free trial available)
3. **Create Team** → Set up your organization
4. **Create Project** → Add a product/brand
5. **Connect Accounts** → Link LinkedIn, X, or YouTube
6. **Select Accounts** → Choose which accounts to post from
7. **Create Campaign** → Organize your content strategy
8. **Schedule Posts** → Create and schedule content

### Connecting LinkedIn

1. Go to **Project Settings** → Social Connections tab
2. Click **Connect** on LinkedIn card
3. Authorize Antwork in LinkedIn OAuth screen
4. **Personal profile** + **Company pages** automatically imported
5. **Select accounts** to post from using checkboxes
6. Create posts → they'll publish to selected accounts

### Managing Subscriptions

- Profile dropdown → **Manage Billing** → Stripe Customer Portal
- Update payment methods, view invoices, change plans, or cancel

## Voice Profile Support by Platform

Voice profiles are generated by analyzing a user's historical posts on each platform using Vertex AI. They capture the user's authentic writing style (tone, vocabulary, emoji usage, content themes, mannerisms) and take precedence over generic brand DNA tone when generating platform-specific content.

| Platform | Voice Profile | Scope Required | Notes |
|---|---|---|---|
| X | Yes | `w_member_social` (available) | Fetches up to 50 tweets via v2 API |
| Instagram | Yes | Instagram Graph API (available) | Supports both basic and business login |
| Facebook | Yes | Page access token (available) | Page posts via Graph API v21.0 |
| Threads | Yes | Threads API (available) | Fetches via Threads Graph API v1.0 |
| YouTube | Yes | `youtube.readonly` (available) | Analyzes video titles + descriptions |
| Pinterest | Yes | Pinterest API v5 (available) | Pin titles + descriptions |
| LinkedIn (org) | Yes | `r_organization_social` (available) | Organization page posts only |
| LinkedIn (personal) | No | `r_member_social` (closed) | LinkedIn closed this scope - not accepting requests |
| TikTok | No | N/A | No post fetcher implemented |

## 🚧 Roadmap

Tracked in GitHub issues rather than here — a README roadmap goes stale the moment
something ships, and this one had shipped features still listed as "in progress".

## 📚 Additional Documentation

- **DEPLOYMENT.md** - Complete deployment workflow and production deployment guide
- **LINKEDIN_SETUP_GUIDE.md** - Detailed LinkedIn OAuth setup with company page access
- **IMPLEMENTATION_SUMMARY.md** - Technical implementation details
- **firestore.rules** - Database security rules
- **terraform/** - Infrastructure as code

## 🔒 Security Notes

**Important for Production:**
- Encrypt OAuth tokens using Google Cloud KMS
- Implement token refresh logic
- Add rate limiting to API endpoints
- Use environment variables for all secrets
- Enable Firestore security rules
- Implement proper error handling and logging

## 🐛 Troubleshooting

### LinkedIn Company Pages Not Appearing
→ See `LINKEDIN_SETUP_GUIDE.md` - You need Community Management API approval

### Stripe Webhooks Not Working
→ Make sure `stripe listen` is running and webhook secret is in `.env`

### Posts Not Showing in Calendar
→ Check Firestore security rules and ensure `scheduledFor` field is a Date object

## 🆘 Support

- Review code comments for implementation details
- Check Firestore console for data structure
- Verify environment variables are set correctly
- Test OAuth flows in incognito/private browsing

---

**🚀 Built with Next.js, Firebase, and Stripe**

Antwork helps you manage social media content across multiple platforms from one unified dashboard.
