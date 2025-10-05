# 🚀 PostPilot - Social Media Management Platform

**Schedule and publish content to LinkedIn, Twitter, and YouTube from one unified dashboard. Manage multiple accounts, company pages, and personal profiles with ease.**

## ✨ Key Features

- **📅 Visual Calendar**: Schedule posts across all platforms with an intuitive calendar interface
- **🔗 Multiple Accounts**: Connect personal profiles and company pages (LinkedIn, Twitter, YouTube)
- **🏢 Organization Ready**: Team/Project/Campaign hierarchy for structured content management
- **✅ Account Selection**: Choose which accounts to post from per project
- **📊 Post Management**: Create, edit, and schedule posts with platform-specific content
- **🔐 OAuth Integration**: Secure authentication with social media platforms
- **💳 Subscription Plans**: Stripe-powered billing with free trials
- **☁️ Cloud-Native**: Deployed on GCP Cloud Run with Terraform IaC

## 🛠 Tech Stack

- **Frontend**: Next.js 14 (App Router), TypeScript, Tailwind CSS, shadcn/ui
- **Backend**: Next.js API Routes, OAuth integrations
- **Database**: Firestore with security rules
- **Authentication**: Firebase Authentication
- **Payments**: Stripe (subscriptions, webhooks, customer portal)
- **Social APIs**: LinkedIn OAuth 2.0, Twitter API (coming soon), YouTube API (coming soon)
- **Infrastructure**: Google Cloud Platform (Cloud Run, Cloud Build)
- **IaC**: Terraform for infrastructure management

## ⚡️ Quick Start

```bash
# 1. Clone and install
git clone <your-repo-url> postpilot
cd postpilot
npm install

# 2. Set up environment
cp .env.example .env
# Edit .env with your Firebase, Stripe, and LinkedIn credentials

# 3. Create Stripe products
node scripts/setup-stripe-products.js

# 4. Start webhook listener (separate terminal)
stripe listen --forward-to localhost:3000/api/stripe/webhook

# 5. Start development
npm run dev
```

**🎉 Open http://localhost:3000**

## 🔑 Social Media Setup

### LinkedIn Integration

1. **Create LinkedIn App**: https://www.linkedin.com/developers/apps
2. **Add Products**:
   - Sign In with LinkedIn using OpenID Connect
   - Share on LinkedIn
   - **Community Management API** (required for company pages)
3. **Add Redirect URI**: `http://localhost:3000/api/auth/linkedin/callback`
4. **Add to .env**:
   ```env
   LINKEDIN_CLIENT_ID=your_client_id
   LINKEDIN_CLIENT_SECRET=your_client_secret
   ```

**Note**: Company page access requires LinkedIn's Community Management API approval (1-2 days). See `LINKEDIN_SETUP_GUIDE.md` for details.

### Twitter & YouTube (Coming Soon)
OAuth integrations ready, implementation in progress.

## 📋 Prerequisites

- **Node.js 18+** and npm
- **Firebase Project** with Firestore enabled
- **Stripe Account** (for subscriptions)
- **LinkedIn Developer App** (for social media posting)
- **Stripe CLI** (for local webhook testing)
- **Google Cloud CLI** (for deployment - optional)
- **Terraform** (for infrastructure - optional)

## 🚀 Complete Setup Guide

### Step 1: Clone and Install

```bash
git clone <your-repo-url>
cd launchpad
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

3. **Create products and prices:**
   ```bash
   node scripts/setup-stripe-products.js
   ```
   
   This script will:
   - Create Starter and Pro products
   - Set up monthly/yearly pricing
   - Configure 7-day free trials
   - Generate `stripe-price-ids.json`
   - Output price IDs for your code

4. **Configure customer portal:**
   ```bash
   node scripts/configure-customer-portal.js
   ```
   
   This will create a customer portal configuration with your app name.

5. **Set up webhooks:**
   
   **For Local Development:**
   ```bash
   # Start webhook listener
   stripe listen --forward-to localhost:3000/api/stripe/webhook
   
   # Copy the webhook signing secret (starts with whsec_)
   # Add it to your .env file as STRIPE_WEBHOOK_SECRET
   ```
   
   **For Production:**
   - Go to Stripe Dashboard → Developers → Webhooks
   - Add endpoint: `https://yourdomain.com/api/stripe/webhook`
   - Select events:
     - `customer.subscription.created`
     - `customer.subscription.updated`
     - `customer.subscription.deleted`
     - `checkout.session.completed`
     - `invoice.payment_succeeded`
     - `invoice.payment_failed`

### Step 5: Verify Setup

```bash
# Test your configuration
node scripts/verify-setup.js
```

This will check:
- Environment variables
- Firebase connection
- Stripe API connection
- Required files

### Step 6: Start Development

1. **Start webhook listener** (in a separate terminal):
   ```bash
   stripe listen --forward-to localhost:3000/api/stripe/webhook
   ```

2. **Start development server:**
   ```bash
   npm run dev
   ```

3. **Open your browser:**
   ```
   http://localhost:3000
   ```

## 📁 Project Structure

```
postpilot/
├── src/
│   ├── app/                      # Next.js app router pages
│   │   ├── api/                  # API routes
│   │   │   ├── auth/linkedin/    # LinkedIn OAuth flow
│   │   │   └── stripe/           # Stripe webhooks & checkout
│   │   ├── home/                 # Calendar dashboard
│   │   ├── auth/                 # Authentication page
│   │   └── billing/              # Subscription management
│   ├── components/
│   │   ├── auth/                 # Auth context & components
│   │   ├── forms/                # Create/update dialogs
│   │   │   ├── create-forms.tsx  # Team/Project/Campaign forms
│   │   │   └── social-connections-settings.tsx
│   │   ├── navigation/           # Sidebar navigation
│   │   └── ui/                   # shadcn/ui components
│   ├── contexts/                 # React contexts
│   ├── hooks/                    # Custom React hooks
│   ├── services/                 # Business logic
│   │   ├── database-service.ts   # Firestore operations
│   │   └── stripe-service.ts     # Stripe integration
│   └── types/                    # TypeScript types
│       └── database.ts           # Firestore schema types
├── deployment/terraform/         # Infrastructure as code
└── scripts/                      # Setup & utility scripts
```

## 🗂️ Data Hierarchy

```
User
 └── Team (Business/Organization)
      └── Project (Product/Brand)
           └── Campaign (Marketing initiative)
                └── Scheduled Posts

Social Accounts (connected per user)
 ├── Personal Profiles (LinkedIn, Twitter, YouTube)
 └── Company Pages (LinkedIn organizations)

Project Settings
 └── Selected Accounts (which accounts to post from)
```

## 🎨 Key Features Explained

### Calendar View
- **File**: `src/app/home/page.tsx`
- Visual monthly calendar showing all scheduled posts
- Click any day to view post details
- Color-coded posts by time

### Social Connections
- **File**: `src/components/forms/social-connections-settings.tsx`
- Connect multiple accounts per platform
- Select which accounts to use per project
- Support for personal profiles and company pages
- Easy disconnect with confirmation

### Post Scheduling
- **File**: `src/components/forms/create-forms.tsx`
- Schedule posts with date/time picker
- Multi-platform selection
- Hashtag and mention support
- Content preview

### Account Management
- Personal profiles and company pages stored separately
- Each project can select specific accounts
- OAuth tokens securely stored (encrypt in production)
- Automatic organization page sync for LinkedIn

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

### Production Deployment

1. **Set up infrastructure:**
   ```bash
   cd deployment/terraform/dev
   terraform init
   terraform plan
   terraform apply
   ```

2. **Deploy to GCP:**
   ```bash
   # Build and deploy
   npm run build
   # Deploy using your CI/CD pipeline
   ```

## 📚 Available Scripts

### Development
- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run start` - Start production server
- `npm run lint` - Run linting
- `npm run type-check` - Run TypeScript checks

### Setup Scripts
- `node scripts/setup-stripe-products.js` - Create Stripe products and prices
- `node scripts/configure-customer-portal.js` - Configure Stripe customer portal
- `node scripts/verify-setup.js` - Verify environment configuration
- `node scripts/test-stripe.js` - Test Stripe API connection

### Deployment
- `make deploy` - Deploy to production
- `make setup-dev-env` - Set up development infrastructure

## 🔄 User Workflows

### Getting Started

1. **Sign Up** → Create account with email or Google
2. **Subscribe** → Choose a plan (free trial available)
3. **Create Team** → Set up your organization
4. **Create Project** → Add a product/brand
5. **Connect Accounts** → Link LinkedIn, Twitter, or YouTube
6. **Select Accounts** → Choose which accounts to post from
7. **Create Campaign** → Organize your content strategy
8. **Schedule Posts** → Create and schedule content

### Connecting LinkedIn

1. Go to **Project Settings** → Social Connections tab
2. Click **Connect** on LinkedIn card
3. Authorize PostPilot in LinkedIn OAuth screen
4. **Personal profile** + **Company pages** automatically imported
5. **Select accounts** to post from using checkboxes
6. Create posts → they'll publish to selected accounts

### Managing Subscriptions

- Profile dropdown → **Manage Billing** → Stripe Customer Portal
- Update payment methods, view invoices, change plans, or cancel

## 🚧 Roadmap

### ✅ Completed
- LinkedIn OAuth integration
- Multiple account support (personal + company pages)
- Calendar view for scheduled posts
- Team/Project/Campaign hierarchy
- Stripe subscription management
- Account selection per project

### 🔄 In Progress
- Twitter/X OAuth integration
- YouTube OAuth integration
- Actual post publishing (currently scheduling only)
- Cloud Tasks for scheduled execution

### 📋 Planned
- Post analytics and insights
- Content templates
- Bulk scheduling
- AI-powered content suggestions
- Media library for images/videos
- Team collaboration features
- Post approval workflows

## 📚 Additional Documentation

- **LINKEDIN_SETUP_GUIDE.md** - Detailed LinkedIn OAuth setup with company page access
- **IMPLEMENTATION_SUMMARY.md** - Technical implementation details
- **firestore.rules** - Database security rules
- **deployment/terraform/** - Infrastructure as code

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

PostPilot helps you manage social media content across multiple platforms from one unified dashboard.