# End-to-End (E2E) Tests with Real Stripe API

This directory contains E2E tests that make actual calls to Stripe's test environment.

## 📋 Prerequisites

### 1. Stripe Test Account
- Sign up at [stripe.com/test](https://stripe.com/test)
- Get your **test mode** API keys (they start with `sk_test_`)

### 2. Environment Variables
Create a `.env.test` file in the project root:

```bash
# Stripe Test Mode Keys
STRIPE_SECRET_KEY=sk_test_YOUR_TEST_KEY_HERE
STRIPE_PUBLISHABLE_KEY=pk_test_YOUR_TEST_KEY_HERE

# Enable E2E tests
RUN_E2E_TESTS=true

# Firebase (use your dev project)
FIREBASE_PROJECT_ID=your-dev-project
GOOGLE_APPLICATION_CREDENTIALS=path/to/service-account-dev.json

# Optional: API base URL (defaults to localhost:3000)
API_BASE_URL=http://localhost:3000
```

### 3. Install Stripe CLI
```bash
# macOS
brew install stripe/stripe-cli/stripe

# Other OS: https://stripe.com/docs/stripe-cli
```

### 4. Login to Stripe CLI
```bash
stripe login
```

## 🧪 Running E2E Tests

### Option 1: Run Stripe API Tests Only
These tests don't require your dev server to be running:

```bash
RUN_E2E_TESTS=true npm test -- test/e2e/stripe-real-api.test.ts
```

### Option 2: Run API Route Tests (Full Stack)
These require your dev server to be running:

**Terminal 1 - Start Dev Server:**
```bash
npm run dev
```

**Terminal 2 - Run Tests:**
```bash
RUN_E2E_TESTS=true npm test -- test/e2e/api-routes-real.test.ts
```

### Option 3: Run with Webhook Testing
For complete integration testing including webhooks:

**Terminal 1 - Start Dev Server:**
```bash
npm run dev
```

**Terminal 2 - Forward Webhooks:**
```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
```

**Terminal 3 - Run Tests:**
```bash
RUN_E2E_TESTS=true npm test -- test/e2e/
```

## 📊 What Gets Tested

### stripe-real-api.test.ts
Tests direct Stripe API operations:
- ✅ Customer creation with metadata
- ✅ Customer search and deduplication
- ✅ Subscription creation with trial
- ✅ Subscription without trial (returning customer)
- ✅ Plan upgrades with proration
- ✅ Plan downgrades
- ✅ Immediate cancellation
- ✅ Scheduled cancellation at period end
- ✅ Checkout session creation
- ✅ Metadata preservation

### api-routes-real.test.ts
Tests your API endpoints with real Stripe:
- ✅ `/api/stripe/create-checkout-session` endpoint
- ✅ Duplicate subscription blocking
- ✅ Plan upgrade flow
- ✅ Customer reuse logic
- ✅ Error handling
- ✅ Webhook integration (requires Stripe CLI)

## 🧹 Cleanup

Tests automatically clean up:
- ✅ Stripe customers (deleted after each test)
- ✅ Stripe subscriptions (canceled after each test)
- ✅ Firestore test users (deleted after each test)

## 🔍 Debugging

### View Test Customers in Stripe
1. Go to [dashboard.stripe.com/test/customers](https://dashboard.stripe.com/test/customers)
2. Look for emails like `test_user_e2e_1234567890@example.com`

### View Test Subscriptions
1. Go to [dashboard.stripe.com/test/subscriptions](https://dashboard.stripe.com/test/subscriptions)
2. Filter by metadata: `firebase_uid`

### View Webhook Events
1. Go to [dashboard.stripe.com/test/webhooks](https://dashboard.stripe.com/test/webhooks)
2. Check recent events
3. Or use Stripe CLI: `stripe events list --limit 10`

### Enable Debug Logging
```bash
DEBUG=stripe:* RUN_E2E_TESTS=true npm test -- test/e2e/
```

## 🎯 Testing Strategy

```
Production Tests (Manual)
├── Staging Environment
│   └── Real Stripe Test Mode
│
└── CI/CD Pipeline
    ├── Unit Tests (Fast, Isolated)
    ├── Integration Tests (Mocked Stripe)
    └── E2E Tests (Real Stripe API) ← You are here
```

## ⚡ Quick Commands

```bash
# Run all E2E tests (requires dev server)
npm run test:e2e

# Run Stripe API tests only (no dev server needed)
npm run test:e2e:stripe

# Run with coverage
npm run test:e2e:coverage

# Debug failing test
node --inspect-brk node_modules/.bin/jest test/e2e/stripe-real-api.test.ts
```

## 🚨 Common Issues

### "STRIPE_SECRET_KEY is required"
- Make sure `.env.test` exists and has `STRIPE_SECRET_KEY=sk_test_...`
- Check that the key starts with `sk_test_` (not `sk_live_`)

### "Cannot connect to localhost:3000"
- Make sure dev server is running: `npm run dev`
- Check API_BASE_URL in `.env.test`

### "Webhook signature verification failed"
- Make sure Stripe CLI is forwarding webhooks
- Check webhook secret matches: `STRIPE_WEBHOOK_SECRET`

### Tests timeout
- Increase Jest timeout: `jest.setTimeout(30000)`
- Check network connection
- Verify Stripe API status: [status.stripe.com](https://status.stripe.com)

### Cleanup failures
- Manually delete test customers in Stripe Dashboard
- Run: `stripe customers list --limit 100 | grep test_user_e2e`

## 📚 Resources

- [Stripe Test Cards](https://stripe.com/docs/testing#cards)
- [Stripe CLI Docs](https://stripe.com/docs/stripe-cli)
- [Webhook Testing](https://stripe.com/docs/webhooks/test)
- [Test Mode](https://stripe.com/docs/test-mode)

## 🔐 Security Notes

- ⚠️ **Never** commit `.env.test` with real keys
- ⚠️ Always use `sk_test_` keys (never `sk_live_`)
- ⚠️ Test data is isolated from production
- ✅ Cleanup runs automatically after each test
