# Testing Quick Reference

## 🚀 Test Commands

### Mock Tests (Fast - Run Daily)
```bash
# Run all mock tests
npm test

# Run with watch mode (auto-rerun on changes)
npm run test:watch

# Run with coverage report
npm run test:coverage
```

### E2E Tests (Real Stripe API - Run Pre-Deploy)

#### Basic E2E Tests
```bash
# All basic E2E tests (~35s)
npm run test:e2e:stripe

# API route tests
npm run test:e2e:api

# All E2E tests
npm run test:e2e

# Watch mode
npm run test:e2e:watch
```

#### Advanced E2E Tests

**Payment Failures:**
```bash
npm run test:e2e:payments
```

**Tax Calculations:**
```bash
npm run test:e2e:tax
```

**Webhooks (requires Stripe CLI):**
```bash
# Terminal 1: Start Stripe listener
stripe listen --forward-to localhost:3000/api/stripe/webhook

# Terminal 2: Run webhook tests
npm run test:e2e:webhooks
```

**Run All E2E Tests:**
```bash
npm run test:e2e:all
```

## 🧪 Stripe CLI Commands

### Setup
```bash
# Install (macOS)
brew install stripe/stripe-cli/stripe

# Login
stripe login
```

### Webhook Testing
```bash
# Listen to webhooks
stripe listen --forward-to localhost:3000/api/stripe/webhook

# Trigger specific events
stripe trigger customer.subscription.updated
stripe trigger invoice.payment_failed
stripe trigger customer.subscription.deleted
stripe trigger checkout.session.completed
```

### Test Data
```bash
# List customers
stripe customers list

# Get customer details
stripe customers retrieve cus_xxx

# List subscriptions
stripe subscriptions list --customer cus_xxx

# Cancel subscription
stripe subscriptions cancel sub_xxx
```

## 💳 Test Cards

### Success
```
4242424242424242
Any future exp date, any CVC
```

### Declines
```
4000000000000002  - Generic decline
4000000000009995  - Insufficient funds
4000000000009987  - Lost card
4000000000009979  - Stolen card
```

### Special Cases
```
4000002500003155  - Requires 3D Secure authentication
4000008400001629  - 3D Secure authentication fails
4000000000000069  - Expired card
4000000000000127  - Incorrect CVC
```

## 🧪 Test Addresses

### US (Sales Tax)
```
California (HAS tax):
1234 Main St
San Francisco, CA 94102

Oregon (NO tax):
5678 Oak Ave
Portland, OR 97201
```

### Europe (VAT)
```
UK:
10 Downing Street
London, SW1A 2AA

Germany:
Berliner Str. 123
Berlin, 10115
```

### Canada (GST/HST)
```
123 Maple Street
Toronto, ON M5H 2N2
```

## 📋 Pre-Deploy Checklist

### Quick Check (5 minutes)
```bash
# Run mock tests
npm test

# Run basic E2E
npm run test:e2e:stripe
```

### Thorough Check (30 minutes)
```bash
# All automated tests
npm test
npm run test:e2e:all

# Manual checkout test
# 1. Start app: npm run dev
# 2. Go to pricing page
# 3. Test checkout with 4242424242424242
# 4. Verify subscription created
```

### Full Pre-Production (2-3 hours)
```bash
# All tests
npm test
npm run test:e2e:all
npm run test:e2e:payments
npm run test:e2e:tax

# Webhook testing with Stripe CLI
stripe listen --forward-to localhost:3000/api/stripe/webhook
npm run test:e2e:webhooks

# Manual testing
# - Test all pricing plans
# - Test payment failures
# - Test plan changes
# - Test cancellations
# - Test customer portal
```

## 🐛 Quick Debug Commands

### Check Webhook Delivery
```bash
# In Stripe Dashboard
Developers > Webhooks > [Your endpoint] > View logs
```

### Check Environment Variables
```bash
# Verify Stripe keys are set
echo $STRIPE_SECRET_KEY
echo $STRIPE_WEBHOOK_SECRET
echo $NEXT_PUBLIC_STRIPE_STARTER_MONTHLY_PRICE_ID
```

### Check Firestore Data
```bash
# Use Firebase console or:
node scripts/check-user-subscription.js [userId]
```

### Tail Logs (Cloud Run)
```bash
gcloud logging tail --project=your-project
```

## 📊 Test Coverage Status

```
✅ Mock Tests: 56 tests
✅ Basic E2E: 12 tests
🟡 Payment Failures: 8 tests (manual verification needed)
🟡 Tax Calculations: 7 tests (manual verification needed)
🟡 Webhooks: 7 tests (requires Stripe CLI)
```

## 🎯 MVP Testing (30 min)

**Minimum tests before deploying:**

```bash
# 1. Mock tests (< 1s)
npm test

# 2. Basic E2E (35s)
npm run test:e2e:stripe

# 3. Manual checkout (5 min)
# - Start app
# - Complete checkout with 4242424242424242
# - Verify subscription created

# 4. Manual cancellation (2 min)
# - Cancel subscription
# - Verify access revoked

# 5. Test webhook delivery (5 min)
stripe listen --forward-to localhost:3000/api/stripe/webhook
# Trigger a subscription update in Stripe Dashboard
# Verify webhook received and processed
```

## 🆘 Emergency Commands

### Stop All Subscriptions
```bash
# Get all active subscriptions
stripe subscriptions list --status=active --limit=100

# Cancel specific subscription
stripe subscriptions cancel sub_xxx
```

### Refund Payment
```bash
# List charges for customer
stripe charges list --customer=cus_xxx

# Refund charge
stripe refunds create --charge=ch_xxx
```

### Check Webhook Health
```bash
# List recent webhooks
stripe events list --type=customer.subscription.updated --limit=10

# Retry failed webhook
stripe events resend evt_xxx
```

## 📞 Support Contacts

- **Stripe Support:** Dashboard > Help
- **Emergency:** Stripe Dashboard (live chat for urgent production issues)
- **Docs:** https://stripe.com/docs
- **Status:** https://status.stripe.com

---

## 💡 Pro Tips

1. **Run mock tests on every commit** - they're fast!
2. **Run E2E tests before every deployment** - catch issues early
3. **Keep Stripe CLI running during development** - see webhooks live
4. **Use test clocks** - simulate subscription lifecycle without waiting
5. **Check webhook logs first** - most issues are webhook-related
6. **Test with test mode in production** - safer than breaking live payments
7. **Monitor first 24 hours after launch** - catch issues quickly

---

**Remember:** When in doubt, check the Stripe Dashboard. It shows everything: payments, subscriptions, webhooks, errors, and more! 🎯
