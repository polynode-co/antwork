# E2E Tests Quick Start Guide

Get your Stripe E2E tests running in 5 minutes!

## ⚡ Quick Setup

### 1. Get Stripe Test Keys (2 minutes)
```bash
# Go to: https://dashboard.stripe.com/test/apikeys
# Copy your test mode keys (sk_test_... and pk_test_...)
```

### 2. Create .env.test File (1 minute)
```bash
# Copy the example file
cp test/e2e/env.example .env.test

# Edit .env.test and add your test keys:
# STRIPE_SECRET_KEY=sk_test_YOUR_KEY_HERE
# STRIPE_PUBLISHABLE_KEY=pk_test_YOUR_KEY_HERE
# RUN_E2E_TESTS=true
```

### 3. Install Stripe CLI (1 minute)
```bash
# macOS
brew install stripe/stripe-cli/stripe

# Login
stripe login
```

### 4. Run Tests! (1 minute)
```bash
# Test Stripe API directly (no dev server needed)
npm run test:e2e:stripe

# OR: Test full API routes (requires dev server)
# Terminal 1:
npm run dev

# Terminal 2:
npm run test:e2e:api
```

## 🎯 What You'll See

When tests pass, you'll see:
```
✅ Created test customer: cus_...
✅ Created subscription sub_... with trial ending 2026-01-21
✅ Saved subscription to Firestore for user test_user_e2e_1234567890
✅ Upgraded to Growth plan
✅ Cleaned up subscription: sub_...
✅ Cleaned up customer: cus_...

Test Suites: 1 passed, 1 total
Tests:       12 passed, 12 total
```

## 🔧 Troubleshooting

### "STRIPE_SECRET_KEY is required"
Solution: Create `.env.test` file with your test keys

### Tests are skipped
Solution: Set `RUN_E2E_TESTS=true` in `.env.test`

### "Must use Stripe test mode keys"
Solution: Make sure key starts with `sk_test_` (not `sk_live_`)

### Cannot connect to API
Solution: Start dev server with `npm run dev`

## 📊 Test Structure

```
test/e2e/
├── stripe-real-api.test.ts     ← Stripe API tests (run first)
├── api-routes-real.test.ts     ← Your API routes tests
├── README.md                   ← Full documentation
└── QUICKSTART.md              ← This file
```

## 🚀 Next Steps

1. **Run all tests**: `npm run test:e2e`
2. **Test with webhooks**: See [README.md](./README.md#option-3-run-with-webhook-testing)
3. **Add your own tests**: Copy existing tests and modify
4. **CI/CD integration**: Add to your GitHub Actions

## 💡 Pro Tips

```bash
# Run specific test
npm run test:e2e:stripe -- -t "should create subscription with 7-day trial"

# Watch mode for development
npm run test:e2e:watch

# Debug with logs
DEBUG=* npm run test:e2e:stripe

# Check Stripe Dashboard while tests run
open https://dashboard.stripe.com/test/customers
```

## 📚 Learn More

- [Full Documentation](./README.md)
- [Stripe Test Cards](https://stripe.com/docs/testing#cards)
- [Webhook Testing](https://stripe.com/docs/webhooks/test)

---

**Need help?** Check the [README.md](./README.md) or open an issue.
