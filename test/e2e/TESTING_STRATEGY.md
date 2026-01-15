# Complete Stripe Testing Strategy

This document outlines the comprehensive testing approach for your Stripe integration before going to production.

## 📊 Test Coverage Overview

### Current Status

```
✅ Mock Tests (56 tests) - Fast, run on every commit
✅ Basic E2E Tests (12 tests) - Real Stripe API, basic flows
🟡 Advanced E2E Tests (3 suites) - Critical production scenarios
🔴 Manual Tests - Required before launch
```

## 🧪 Test Types

### 1. Mock Tests (Already Passing ✅)

**What:** Unit and integration tests with mocked Stripe API  
**When:** Run automatically on every commit  
**Speed:** < 1 second  
**Command:** `npm test`

**Coverage:**
- Checkout session creation
- Tax calculations
- Workspace limits
- Webhook handling
- Subscription lifecycle
- Customer service operations

### 2. Basic E2E Tests (Already Passing ✅)

**What:** Real Stripe API calls testing core flows  
**When:** Run before deployments  
**Speed:** ~35 seconds  
**Command:** `npm run test:e2e:stripe`

**Coverage:**
- Customer creation and deduplication
- Subscriptions with trial
- Plan upgrades/downgrades
- Cancellations (immediate & scheduled)
- Checkout sessions
- Metadata preservation

### 3. Advanced E2E Tests (New - To Be Run 🟡)

#### A. Webhook Processing Tests

**Command:** `npm run test:e2e:webhooks`

**What to Test:**
- Webhook signature verification
- `checkout.session.completed` event
- `customer.subscription.updated` event
- `customer.subscription.deleted` event
- `invoice.payment_succeeded` event
- `invoice.payment_failed` event
- Duplicate webhook handling (idempotency)

**Prerequisites:**
```bash
# Terminal 1: Start your app
npm run dev

# Terminal 2: Start Stripe webhook listener
stripe listen --forward-to localhost:3000/api/stripe/webhook

# Terminal 3: Run tests
npm run test:e2e:webhooks
```

#### B. Payment Failure Tests

**Command:** `npm run test:e2e:payments`

**What to Test:**
- Declined cards (insufficient funds, generic decline)
- Payment method updates after failure
- Subscription moving to `past_due` status
- Incomplete subscriptions (requires authentication)
- Payment retry configuration

**Test Cards:**
- Success: `4242424242424242`
- Decline: `4000000000000002`
- Insufficient Funds: `4000000000009995`
- Requires Authentication: `4000002500003155`

#### C. Tax Calculation Tests

**Command:** `npm run test:e2e:tax`

**What to Test:**
- US sales tax (CA has tax, OR doesn't)
- EU VAT for consumers
- EU VAT reverse charge (B2B)
- Canadian GST/HST
- Tax exemptions
- Invoice tax breakdown

**Prerequisites:**
- Automatic tax enabled in Stripe Dashboard
- Tax registrations configured for your jurisdictions

### 4. Manual Testing (Critical Before Launch 🔴)

#### A. Real Card Testing

Test actual checkout flow with test cards:

1. **Success Flow:**
   - Card: `4242424242424242`
   - Complete full checkout
   - Verify subscription created
   - Check email received
   - Verify Firestore updated

2. **Decline Flow:**
   - Card: `4000000000000002`
   - Verify friendly error message
   - Check retry option available
   - Verify no subscription created

3. **3D Secure Flow:**
   - Card: `4000002500003155`
   - Complete authentication challenge
   - Verify subscription created after auth

#### B. Email Deliverability

- [ ] Subscription confirmation email arrives
- [ ] Invoice emails arrive
- [ ] Payment failure emails arrive
- [ ] Cancellation confirmation arrives
- [ ] Emails have correct branding
- [ ] Links in emails work

#### C. Customer Portal

- [ ] Customer can view subscription
- [ ] Customer can update payment method
- [ ] Customer can upgrade plan
- [ ] Customer can downgrade plan
- [ ] Customer can cancel subscription
- [ ] Customer can view invoices
- [ ] Customer can download receipts

#### D. Browser Compatibility

Test on:
- [ ] Chrome (desktop & mobile)
- [ ] Safari (desktop & mobile)
- [ ] Firefox
- [ ] Edge
- [ ] iOS Safari
- [ ] Android Chrome

#### E. Network Conditions

Test with:
- [ ] Fast connection (normal case)
- [ ] Slow connection (3G simulation)
- [ ] Intermittent connection (offline handling)

## 🚀 Pre-Launch Testing Workflow

### Phase 1: Automated Tests (1 day)

```bash
# Step 1: Verify all mock tests pass
npm test

# Step 2: Run basic E2E tests
npm run test:e2e:stripe

# Step 3: Run payment failure tests
npm run test:e2e:payments

# Step 4: Run tax calculation tests (if applicable)
npm run test:e2e:tax

# Step 5: Run webhook tests (requires Stripe CLI)
stripe listen --forward-to localhost:3000/api/stripe/webhook
npm run test:e2e:webhooks
```

### Phase 2: Manual Testing (2-3 days)

**Day 1: Basic Flows**
- [ ] Complete checkout with success card
- [ ] Test all pricing plans
- [ ] Test monthly and annual billing
- [ ] Verify email delivery
- [ ] Check Firestore data accuracy

**Day 2: Edge Cases**
- [ ] Test payment failures
- [ ] Test plan upgrades/downgrades
- [ ] Test cancellation flows
- [ ] Test customer portal
- [ ] Test on multiple browsers

**Day 3: Production Prep**
- [ ] Configure production webhook endpoint
- [ ] Set up webhook monitoring
- [ ] Configure Stripe Dashboard settings
- [ ] Set up alerts for failed payments
- [ ] Document support procedures

### Phase 3: Soft Launch (1-2 weeks)

- [ ] Deploy to staging with real Stripe test mode
- [ ] Invite 5-10 beta users
- [ ] Monitor webhook delivery
- [ ] Track any issues
- [ ] Verify tax calculations with real addresses
- [ ] Test with real payment methods

### Phase 4: Production Launch

- [ ] Switch to Stripe live mode
- [ ] Monitor webhook endpoint
- [ ] Watch for failed payments
- [ ] Have support team ready
- [ ] Monitor error tracking
- [ ] Review first 24 hours of data

## 📋 Launch Day Checklist

### Stripe Configuration

- [ ] Live API keys configured
- [ ] Webhook endpoint configured in Stripe Dashboard
- [ ] Webhook secret updated in environment
- [ ] Automatic tax enabled (if applicable)
- [ ] Tax registrations configured
- [ ] Email settings configured
- [ ] Customer portal enabled
- [ ] Payment retry settings configured
- [ ] Dispute notification emails enabled

### Monitoring

- [ ] Error tracking configured (Sentry, etc.)
- [ ] Webhook monitoring enabled
- [ ] Failed payment alerts set up
- [ ] Stripe Dashboard notifications enabled
- [ ] Support email monitored
- [ ] Analytics tracking configured

### Documentation

- [ ] Support team trained on common issues
- [ ] Refund process documented
- [ ] Cancellation process documented
- [ ] Plan change process documented
- [ ] Failed payment recovery process documented

### Rollback Plan

- [ ] Can revert to previous version
- [ ] Can disable new subscriptions
- [ ] Can manually process payments
- [ ] Have Stripe support contact ready

## 🎯 Minimum Viable Testing (MVP)

**If time is limited, these are MUST-DO before launch:**

1. ✅ All mock tests passing (`npm test`)
2. ✅ Basic E2E tests passing (`npm run test:e2e:stripe`)
3. ✅ Webhook signature verification tested
4. ✅ Manual checkout with success card
5. ✅ Manual checkout with decline card
6. ✅ Plan upgrade tested manually
7. ✅ Cancellation tested manually
8. ✅ Emails are being sent
9. ✅ Tax calculated correctly (if applicable)
10. ✅ Production webhook endpoint configured

**Everything else can be tested during soft launch with real users.**

## 🆘 Common Issues & Solutions

### Issue: Webhooks Not Arriving

**Symptoms:** Subscriptions created but Firestore not updated

**Debug Steps:**
1. Check webhook endpoint is accessible: `curl https://yourdomain.com/api/stripe/webhook`
2. Verify webhook secret is correct
3. Check Stripe Dashboard > Developers > Webhooks for delivery attempts
4. Look for errors in webhook logs
5. Verify webhook events are enabled

**Solution:**
```bash
# Test locally with Stripe CLI
stripe listen --forward-to localhost:3000/api/stripe/webhook
stripe trigger customer.subscription.updated
```

### Issue: Payment Failures Not Handled

**Symptoms:** Customers with failed payments still have access

**Debug Steps:**
1. Check `invoice.payment_failed` webhook is enabled
2. Verify webhook handler updates subscription status
3. Check Firestore for subscription status
4. Verify access control checks subscription status

**Solution:** Review webhook handler and subscription status checking logic

### Issue: Tax Not Calculated

**Symptoms:** Checkout doesn't show tax

**Debug Steps:**
1. Verify automatic tax enabled in Stripe Dashboard
2. Check tax registrations configured
3. Verify `automatic_tax: { enabled: true }` in checkout session
4. Test with address in registered jurisdiction

**Solution:** Configure tax registrations in Stripe Dashboard

### Issue: Duplicate Subscriptions

**Symptoms:** Customer has multiple subscriptions

**Debug Steps:**
1. Check customer deduplication logic
2. Verify subscription history checking
3. Review checkout session creation

**Solution:** Implement subscription existence check before creating new subscription

## 📞 Getting Help

### Stripe Support
- Dashboard > Help
- https://support.stripe.com
- Emergency hotline for production issues

### Documentation
- Stripe API Docs: https://stripe.com/docs/api
- Testing Guide: https://stripe.com/docs/testing
- Webhooks Guide: https://stripe.com/docs/webhooks

### Internal Resources
- `/test/e2e/PRODUCTION_CHECKLIST.md` - Detailed testing checklist
- `/test/e2e/README.md` - E2E test setup guide
- `/test/e2e/QUICKSTART.md` - Quick start guide

## 🎉 Success Metrics

After launch, track these metrics:

- ✅ Successful subscription creation rate > 95%
- ✅ Webhook delivery success rate > 99%
- ✅ Payment success rate > 90%
- ✅ Failed payment recovery rate > 20%
- ✅ Checkout abandonment rate < 30%
- ✅ Customer support tickets < 5% of subscriptions

## 🔄 Continuous Testing

**Weekly:**
- Run full E2E test suite
- Review failed payment reports
- Check webhook delivery logs

**Monthly:**
- Test new Stripe features
- Review tax calculation accuracy
- Audit subscription data

**Quarterly:**
- Full manual testing of all flows
- Review and update tests
- Stripe API version upgrade testing

---

**Remember:** Testing is an investment in peace of mind. Better to catch issues in testing than in production! 🚀
