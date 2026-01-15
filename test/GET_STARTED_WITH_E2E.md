# 🚀 Get Started with E2E Tests

Your Stripe E2E tests are ready to use! Here's how to get started:

## ✅ What's Ready

- ✅ **56 Mock Tests** - Fast, reliable, run on every commit
- ✅ **12 E2E Tests** - Test real Stripe API in test mode
- ✅ **Comprehensive Coverage** - Subscriptions, trials, upgrades, cancellations
- ✅ **Auto Cleanup** - Test resources cleaned up automatically
- ✅ **Documentation** - Complete guides in `test/e2e/`

## 🎯 Quick Start (5 minutes)

### Step 1: Get Your Stripe Test Keys
```bash
# 1. Go to: https://dashboard.stripe.com/test/apikeys
# 2. Copy "Secret key" (starts with sk_test_)
# 3. Copy "Publishable key" (starts with pk_test_)
```

### Step 2: Create .env.test File
```bash
# Copy the template
cp test/e2e/env.example .env.test

# Edit and add your keys:
nano .env.test

# Required values:
# STRIPE_SECRET_KEY=sk_test_YOUR_KEY_HERE
# RUN_E2E_TESTS=true
```

### Step 3: Run E2E Tests!
```bash
# Test Stripe API directly (no dev server needed)
npm run test:e2e:stripe

# You'll see:
# ✅ Created test customer: cus_...
# ✅ Created subscription with trial
# ✅ Upgraded to Growth plan
# ✅ Cleaned up resources
#
# Tests: 12 passed, 12 total
```

## 📊 Understanding Your Tests

### Mock Tests (Already Passing)
```bash
npm test
```
- **56 tests** verify business logic
- Run in **< 1 second**
- No external dependencies
- Perfect for development

### E2E Tests (New!)
```bash
npm run test:e2e:stripe
```
- **12 tests** use real Stripe API
- Run in **~30-40 seconds**
- Verify actual Stripe behavior
- Perfect for pre-deployment

## 🎓 What Gets Tested

Your E2E tests verify:

1. **✅ Customer Management**
   - Creating customers with Firebase UID metadata
   - Finding existing customers to prevent duplicates
   - Email-based customer lookup

2. **✅ Subscription Lifecycle**
   - Trial periods (7 days for new customers)
   - Active subscriptions (no trial for returning customers)
   - Saving to Firestore correctly

3. **✅ Plan Changes**
   - Upgrades (Starter → Growth) with proration
   - Downgrades (Growth → Starter)
   - Proration invoice generation

4. **✅ Cancellations**
   - Immediate cancellation
   - Scheduled cancellation at period end

5. **✅ Checkout Sessions**
   - Session creation with all required settings
   - Automatic tax enabled
   - Tax ID collection enabled
   - Billing address collection

## 🔍 View Your Tests in Action

### In Stripe Dashboard
```bash
# Start tests
npm run test:e2e:stripe

# While running, open:
# https://dashboard.stripe.com/test/customers
# You'll see test customers being created and deleted!
```

### Watch Mode for Development
```bash
# Run tests automatically on file changes
npm run test:e2e:watch
```

## 🎯 Next Steps

### 1. Verify Everything Works
```bash
npm run test:e2e:stripe
# All 12 tests should pass ✅
```

### 2. Test Your API Routes
```bash
# Terminal 1: Start server
npm run dev

# Terminal 2: Run API tests
npm run test:e2e:api
```

### 3. Test Webhooks (Advanced)
```bash
# Terminal 1: Dev server
npm run dev

# Terminal 2: Stripe webhook forwarding
stripe listen --forward-to localhost:3000/api/stripe/webhook

# Terminal 3: Run tests
npm run test:e2e
```

## 📚 Documentation

All documentation is in `test/e2e/`:

- **QUICKSTART.md** - 5-minute setup guide
- **README.md** - Complete reference
- **SUMMARY.md** - What we built
- **env.example** - Environment variables

## 💡 Pro Tips

```bash
# Run a specific test
npm run test:e2e:stripe -- -t "should create subscription with 7-day trial"

# Run with debug output
DEBUG=* npm run test:e2e:stripe

# Check test coverage
npm run test:e2e:coverage

# Run all tests (mock + E2E)
npm test && npm run test:e2e
```

## 🚨 Troubleshooting

### "STRIPE_SECRET_KEY is required"
→ Create `.env.test` with your test keys

### Tests are skipped
→ Set `RUN_E2E_TESTS=true` in `.env.test`

### "Must use Stripe test mode keys"
→ Key must start with `sk_test_` (not `sk_live_`)

### See Full Guide
→ Check `test/e2e/README.md` for complete troubleshooting

## 🎉 You're Ready!

Your Stripe integration is now tested with:
- ✅ 56 mock tests (business logic)
- ✅ 12 E2E tests (real Stripe API)
- ✅ Automatic cleanup
- ✅ Comprehensive documentation

**Run your first E2E test now:**
```bash
npm run test:e2e:stripe
```

---

Questions? Check `test/e2e/README.md` or `test/e2e/QUICKSTART.md`
