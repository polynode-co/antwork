# 🚀 PostPilot - AI Social Media Platform

**A production-ready SaaS template built with Next.js, Firebase, and Stripe integration. Perfect for entrepreneurs and developers looking to launch their SaaS quickly.**

## ✨ What's Included

- **🔐 Authentication**: Firebase Auth with user profiles and account management
- **💳 Subscription Management**: Full Stripe integration with customer portal
- **📊 User Dashboard**: Clean, modern interface for managing subscriptions
- **🎨 Modern UI**: Built with shadcn/ui components and Tailwind CSS
- **☁️ Cloud-Ready**: Terraform infrastructure for GCP deployment
- **🔄 CI/CD**: Automated deployment with Cloud Build
- **📱 Responsive**: Mobile-first design with sidebar navigation

## 🛠 Tech Stack

- **Frontend**: Next.js 14 (App Router), TypeScript, Tailwind CSS
- **Backend**: Next.js API Routes
- **Database**: Firestore with security rules
- **Authentication**: Firebase Authentication
- **Payments**: Stripe (subscriptions, webhooks, customer portal)
- **Infrastructure**: Google Cloud Platform, Terraform
- **Deployment**: Cloud Run, Cloud Build

## ⚡️ Quick Start (TL;DR)

```bash
# 1. Clone and install
git clone <your-repo-url> && cd launchpad && npm install

# 2. Set up environment
cp .env.example .env
# Edit .env with your API keys

# 3. Create Stripe products
node scripts/setup-stripe-products.js

# 4. Start webhook listener (separate terminal)
stripe listen --forward-to localhost:3000/api/stripe/webhook

# 5. Start development
npm run dev
```

**🎉 Open http://localhost:3000 and start building!**

## 📋 Prerequisites

Before you begin, make sure you have:

- **Node.js 18+** and npm
- **Firebase CLI** (`npm install -g firebase-tools`)
- **Stripe CLI** - [Installation Guide](https://stripe.com/docs/stripe-cli)
- **Google Cloud CLI** (for deployment)
- **Terraform** (for infrastructure)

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

## 🎨 Customization Guide

### 1. Branding & Content

#### Update App Information
- **Environment Variable**: Set `NEXT_PUBLIC_APP_NAME` in your `.env` file
- **Direct Code Changes**: Update hardcoded values in components as needed
- **Logo**: Replace `/logo.png` with your logo file

#### Landing Page Content
- **File**: `src/app/page.tsx`
- Customize hero section, features, and call-to-action
- Update the process steps to match your SaaS workflow

#### Pricing Page
- **File**: `src/app/pricing/page.tsx`
- Modify pricing tiers, features, and FAQ content
- Update Stripe price IDs in `src/services/stripe-service.ts`

### 2. Navigation & UI

#### Header Component
- **File**: `src/components/layout/header.tsx`
- Uses `NEXT_PUBLIC_APP_NAME` environment variable for dynamic branding
- Update logo path and styling as needed

#### Sidebar Navigation
- **File**: `src/components/navigation/app-sidebar.tsx`
- Customize navigation items and project creation flow

#### Dashboard
- **File**: `src/app/home/page.tsx`
- Modify dashboard layout and data structure
- Update mock data to match your application needs

### 3. Data Models & Types

#### Project Types
- **File**: `src/types/project.ts`
- Define your core data models and interfaces

#### User Types
- **File**: `src/types/user.ts`
- Customize user profile structure

### 4. Services & API

#### Stripe Service
- **File**: `src/services/stripe-service.ts`
- Configure Stripe products, prices, and webhook handling

#### Subscription Service
- **File**: `src/services/subscription-service.ts`
- Implement subscription management logic

### 5. Styling & Theme

#### Color Palette
- **File**: `tailwind.config.js`
- Update the color palette to match your brand
- Modify CSS custom properties in `src/styles/globals.css`

#### Component Styling
- All components follow the white background + gray border design system
- Customize individual components as needed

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

## 🔄 User Flows

### Authentication & Subscription Flow

This template implements a **sign-in first, then subscribe** approach:

```
┌─────────────────────────────────────────────────────────────┐
│                    NEW USER FLOW                             │
├─────────────────────────────────────────────────────────────┤
│  1. Browse Pricing → Click "Start Free Trial"               │
│  2. Redirect to /auth (sign-in/sign-up)                     │
│  3. Create account or sign in                                │
│  4. Redirect back to /pricing (with tier selected)          │
│  5. Click subscription → Stripe Checkout                     │
│  6. Complete payment                                         │
│  7. Redirect to /home (dashboard with active subscription)  │
└─────────────────────────────────────────────────────────────┘
```

### Billing Management

- **Profile Dropdown** → "Manage Billing" → Opens Stripe Customer Portal
- Customer Portal allows:
  - Update payment methods
  - View billing history and invoices
  - Change subscription plans
  - Cancel subscription
  - Update billing information

## 🎯 Next Steps After Setup

1. **Set Your App Name**: Update `NEXT_PUBLIC_APP_NAME` in your `.env` file
2. **Customize Content**: Update all text, images, and branding in the source code
3. **Define Data Models**: Create your core business entities
4. **Implement Features**: Add your specific SaaS functionality
5. **Customize Payments**: Adjust Stripe configuration
6. **Test Thoroughly**: Verify all functionality
7. **Deploy**: Set up production infrastructure

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## 📄 License

This template is provided as-is for building SaaS applications. Customize and use according to your needs.

## 🆘 Support

For questions and support:
- Check the documentation
- Review the code comments
- Open an issue for bugs or feature requests

---

**Happy Building! 🚀**

This template provides a solid foundation for your SaaS application. Customize it to match your specific needs and start building your next successful SaaS product.