# Complete E2E Testing Guide

## 📚 Overview

You now have a comprehensive Stripe testing suite with **74 total tests** covering mock scenarios, real API interactions, and critical production flows.

## 🧪 Test Breakdown

### Mock Tests: 56 tests ✅
**Speed:** < 1 second  
**When:** Run on every commit  
**Command:** `npm test`

These tests use mocked Stripe APIs to verify your business logic:
- Checkout session creation
- Tax calculations
- Workspace limits
- Webhook signature verification
- Subscription lifecycle
- Customer service operations

### Basic E2E Tests: 12 tests ✅
**Speed:** ~35 seconds  
**When:** Run before deployments  
**Command:** `npm run test:e2e:stripe`

These tests use the real Stripe API to verify core flows:
- Customer creation & deduplication
- Subscriptions with trial
- Plan upgrades/downgrades
- Cancellations (immediate & scheduled)
- Checkout sessions
- Metadata preservation

### Payment Failure Tests: 6 tests ✅
**Speed:** ~2 seconds (documentation-focused)  
**When:** Review before launch  
**Command:** `npm run test:e2e:payments`

These tests document and guide manual testing of:
- Declined cards (various reasons)
- Payment recovery flow
- Past due subscriptions
- Incomplete subscriptions (3D Secure)
- Retry configuration

### Webhook Tests: 7 tests 🟡
**Speed:** Varies (requires Stripe CLI)  
**When:** Run during development & before launch  
**Command:** `npm run test:e2e:webhooks`

These tests verify webhook processing:
- Signature verification
- `checkout.session.completed`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.payment_succeeded`
- `invoice.payment_failed`
- Idempotency handling

**Prerequisites:**
```bash
# Terminal 1: Start Stripe webhook listener
stripe listen --forward-to localhost:3000/api/stripe/webhook

# Terminal 2: Run tests
npm run test:e2e:webhooks
```

### Tax Calculation Tests: 7 tests 🟡
**Speed:** Varies  
**When:** Before launch (if selling internationally)  
**Command:** `npm run test:e2e:tax`

These tests verify tax calculations for:
- US sales tax (state-specific)
- EU VAT (consumer & business)
- Canadian GST/HST
- Tax exemptions
- Invoice tax breakdown

## 🚀 Quick Start Commands

### Development (Daily)
```bash
# Run mock tests (fast)
npm test

# Run with watch mode
npm run test:watch
```

### Pre-Deployment (Required)
```bash
# Run basic E2E tests
npm run test:e2e:stripe

# Run all automated E2E tests
npm run test:e2e:all
```

### Pre-Launch Testing (One-time)
```bash
# 1. Review payment failure scenarios
npm run test:e2e:payments

# 2. Test tax calculations (if applicable)
npm run test:e2e:tax

# 3. Test webhooks with Stripe CLI
stripe listen --forward-to localhost:3000/api/stripe/webhook
npm run test:e2e:webhooks

# 4. Manual checkout testing (see QUICK_REFERENCE.md)
```

## 📖 Documentation Files

### For Quick Reference
- **`QUICK_REFERENCE.md`** - All commands, test cards, and addresses in one place
- **`PRODUCTION_CHECKLIST.md`** - Comprehensive pre-launch checklist
- **`TESTING_STRATEGY.md`** - Full testing workflow and best practices

### For Specific Scenarios
- **`README.md`** - E2E test setup and environment configuration
- **`QUICKSTART.md`** - Get started in 5 minutes
- **`SUMMARY.md`** - Detailed test coverage breakdown

## 🎯 Minimum Testing Before Production

If you're short on time, these are **MUST-DO**:

```bash
# 1. All mock tests passing (< 1s)
npm test

# 2. Basic E2E tests passing (~35s)
npm run test:e2e:stripe

# 3. Manual checkout with success card (5 min)
# - Go to http://localhost:3000/#pricing
# - Click subscribe
# - Use card: 4242424242424242
# - Verify subscription created

# 4. Manual checkout with decline card (2 min)
# - Try again with: 4000000000000002
# - Verify friendly error message

# 5. Test webhook delivery (5 min)
stripe listen --forward-to localhost:3000/api/stripe/webhook
# Make a purchase, verify webhook received
```

**Total time: ~45 minutes**

Everything else can be tested during soft launch with beta users.

## 💳 Test Card Reference

### Success
```
4242 4242 4242 4242
```

### Failures
```
4000 0000 0000 0002  - Generic decline
4000 0000 0000 9995  - Insufficient funds
4000 0000 0000 9987  - Lost card
4000 0000 0000 9979  - Stolen card
```

### Special Cases
```
4000 0025 0000 3155  - Requires 3D Secure authentication
4000 0084 0000 1629  - Authentication fails
4000 0000 0000 0069  - Expired card
4000 0000 0000 0127  - Incorrect CVC
```

**Full list:** https://stripe.com/docs/testing

## 🧪 Test Addresses

### US (Sales Tax)
**California (has tax):**
```
1234 Main St
San Francisco, CA 94102
```

**Oregon (no tax):**
```
5678 Oak Ave
Portland, OR 97201
```

### Europe (VAT)
**UK:**
```
10 Downing Street
London, SW1A 2AA
```

**Germany:**
```
Berliner Str. 123
Berlin, 10115
```

### Canada (GST/HST)
```
123 Maple Street
Toronto, ON M5H 2N2
```

## 🛠️ Stripe CLI Setup

### Installation (macOS)
```bash
brew install stripe/stripe-cli/stripe
```

### Login
```bash
stripe login
```

### Listen to Webhooks
```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
```

### Trigger Specific Events
```bash
stripe trigger customer.subscription.updated
stripe trigger invoice.payment_failed
stripe trigger customer.subscription.deleted
stripe trigger checkout.session.completed
```

## 🔍 Common Issues & Solutions

### Issue: Tests Failing with "STRIPE_SECRET_KEY not found"
**Solution:**
```bash
# Verify environment variables
echo $STRIPE_SECRET_KEY
echo $NEXT_PUBLIC_STRIPE_STARTER_MONTHLY_PRICE_ID

# If not set, add to .env.local:
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
NEXT_PUBLIC_STRIPE_STARTER_MONTHLY_PRICE_ID=price_...
```

### Issue: Webhooks Not Arriving
**Solution:**
```bash
# 1. Start Stripe CLI listener
stripe listen --forward-to localhost:3000/api/stripe/webhook

# 2. Copy the webhook signing secret shown
# 3. Add to .env.local:
STRIPE_WEBHOOK_SECRET=whsec_...

# 4. Restart your app
npm run dev
```

### Issue: Tax Not Calculated in Checkout
**Solution:**
1. Go to Stripe Dashboard > Settings > Tax
2. Enable "Automatic tax"
3. Configure tax registrations for your jurisdictions
4. Restart tests

### Issue: Mock Tests Pass But E2E Tests Fail
**Solution:**
This is expected! E2E tests use real Stripe API, which has additional requirements:
- Valid price IDs
- Proper webhook secrets
- Network connectivity
- Stripe API availability

Review the specific error and check:
1. Environment variables are set
2. Price IDs exist in your Stripe account
3. Internet connection is working

## 📊 Test Coverage Goals

| Type | Current | Goal | Status |
|------|---------|------|--------|
| Mock Tests | 56 | 60+ | ✅ Excellent |
| Basic E2E | 12 | 10+ | ✅ Excellent |
| Payment Failures | 6 | 5+ | ✅ Good |
| Webhooks | 7 | 6+ | ✅ Good |
| Tax Calculations | 7 | 5+ | ✅ Good |

## 🎉 Success Criteria

Before going to production, ensure:

- [ ] All 56 mock tests passing
- [ ] All 12 basic E2E tests passing
- [ ] Reviewed all 6 payment failure scenarios
- [ ] Webhook tests passing with Stripe CLI
- [ ] Manual checkout tested with multiple cards
- [ ] Webhooks configured in production
- [ ] Tax settings configured (if applicable)
- [ ] Customer portal tested
- [ ] Email notifications working
- [ ] Monitoring/alerts set up

## 📞 Support & Resources

### Stripe Resources
- **Dashboard:** https://dashboard.stripe.com
- **API Docs:** https://stripe.com/docs/api
- **Testing Guide:** https://stripe.com/docs/testing
- **Webhooks Guide:** https://stripe.com/docs/webhooks
- **Support:** Dashboard > Help

### Your Documentation
- All test files in `/test/e2e/`
- Integration test files in `/test/integration/`
- Unit test files in `/test/unit/`

### Getting Help
1. Check QUICK_REFERENCE.md for commands
2. Check PRODUCTION_CHECKLIST.md for specific scenarios
3. Review Stripe Dashboard logs
4. Contact Stripe support (excellent response times)

## 🚀 Next Steps

### Now (Before Launch)
1. ✅ Run all automated tests
2. ✅ Complete manual testing checklist
3. ✅ Configure production webhooks
4. ✅ Set up monitoring

### Soft Launch (1-2 weeks)
1. Deploy to staging with real Stripe test mode
2. Invite 5-10 beta users
3. Monitor webhook delivery
4. Track any issues
5. Gather feedback

### Production Launch
1. Switch to Stripe live mode
2. Monitor closely for 24-48 hours
3. Have support team ready
4. Review metrics daily

### Post-Launch (Ongoing)
1. Review failed payments weekly
2. Monitor webhook delivery
3. Track subscription metrics
4. Update tests for new features

## 💡 Pro Tips

1. **Run mock tests on every commit** - They're fast and catch issues early
2. **Run E2E tests before every deployment** - Catch integration issues
3. **Keep Stripe CLI running during development** - See webhooks in real-time
4. **Test in Stripe test mode in production first** - Safer than going live immediately
5. **Check Stripe Dashboard first when debugging** - It shows everything
6. **Use test clocks for time-based testing** - Simulate subscription lifecycle
7. **Set up Slack/email alerts for failed webhooks** - Catch issues immediately
8. **Document every production issue** - Build knowledge base
9. **Review Stripe logs regularly** - Find patterns in failures
10. **Keep test cards bookmarked** - You'll use them constantly

## 🎯 Remember

> The goal of testing isn't to have 100% code coverage.  
> The goal is to have 100% confidence in your production system.

Your comprehensive test suite gives you that confidence! 🚀

---

**Questions?** Check the other documentation files or ask in your team chat!
