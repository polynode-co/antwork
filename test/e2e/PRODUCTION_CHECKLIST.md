# Pre-Production E2E Test Checklist

Critical Stripe integration scenarios to test before going live.

## ✅ Currently Tested (12 tests)

- [x] Customer creation with metadata
- [x] Customer search and deduplication
- [x] Subscription with 7-day trial
- [x] Subscription history verification
- [x] Plan upgrades with proration
- [x] Plan downgrades
- [x] Immediate cancellation
- [x] Scheduled cancellation at period end
- [x] Checkout session creation
- [x] Tax configuration (automatic_tax, tax_id_collection)
- [x] Metadata preservation
- [x] Firestore integration

## 🔴 Critical - Must Test Before Production

### 1. Webhook Processing ⚠️ HIGH PRIORITY
**Why:** If webhooks fail, subscriptions won't update, payments won't be tracked
- [ ] Webhook signature verification
- [ ] `checkout.session.completed` processing
- [ ] `customer.subscription.updated` processing
- [ ] `customer.subscription.deleted` processing
- [ ] `invoice.payment_succeeded` processing
- [ ] `invoice.payment_failed` processing
- [ ] Webhook retry logic
- [ ] Duplicate webhook handling (idempotency)

### 2. Payment Failures ⚠️ HIGH PRIORITY
**Why:** Real customers will have failed payments
- [ ] Failed payment handling (card declined)
- [ ] Subscription status changes to `past_due`
- [ ] Automatic retry logic
- [ ] Customer notification triggers
- [ ] Subscription cancellation after retries exhausted
- [ ] Failed payment recovery flow

### 3. Invoice Generation ⚠️ MEDIUM PRIORITY
**Why:** Customers need accurate invoices
- [ ] Invoice creation on subscription start
- [ ] Invoice generation for renewals
- [ ] Proration invoice on plan change
- [ ] Tax calculations on invoices
- [ ] Invoice PDF generation
- [ ] Invoice email delivery

### 4. Tax Calculations ⚠️ HIGH PRIORITY (if selling in EU/US)
**Why:** Incorrect tax = legal issues
- [ ] Automatic tax with US address
- [ ] Automatic tax with EU address
- [ ] VAT number validation (EU businesses)
- [ ] Tax exemption handling
- [ ] Tax reverse charge (B2B EU)
- [ ] Sales tax in multiple US states

### 5. Coupon/Promotion Codes ⚠️ MEDIUM PRIORITY
**Why:** Marketing campaigns depend on this
- [ ] Apply promotion code at checkout
- [ ] Percentage discount codes
- [ ] Fixed amount discount codes
- [ ] Free trial codes
- [ ] One-time vs recurring discounts
- [ ] Expired/invalid code handling

## 🟡 Important - Test Before Heavy Usage

### 6. Customer Portal
- [ ] Customer can view subscription details
- [ ] Customer can update payment method
- [ ] Customer can upgrade/downgrade plan
- [ ] Customer can cancel subscription
- [ ] Customer can view invoices
- [ ] Customer can update billing information

### 7. Multiple Payment Methods
- [ ] Add second payment method
- [ ] Set default payment method
- [ ] Remove payment method
- [ ] Retry failed payment with different card
- [ ] Payment method update via customer portal

### 8. Setup Intents (Future payments)
- [ ] Setup intent for trial subscriptions
- [ ] Save payment method without charging
- [ ] Setup intent completion webhook
- [ ] Failed setup intent handling

### 9. 3D Secure Authentication
- [ ] SCA required for EU cards
- [ ] Authentication flow completion
- [ ] Failed authentication handling
- [ ] Off-session payment authentication

### 10. Incomplete Payments
- [ ] Subscription with `incomplete` status
- [ ] Payment confirmation flow
- [ ] Incomplete payment timeout
- [ ] Incomplete payment recovery

## 🟢 Nice to Have - Test When Time Allows

### 11. Refunds
- [ ] Full refund processing
- [ ] Partial refund processing
- [ ] Refund webhook handling
- [ ] Subscription status after refund

### 12. Customer Data Management
- [ ] Customer data export
- [ ] Customer deletion (GDPR)
- [ ] Subscription data cleanup
- [ ] Anonymization of deleted customers

### 13. Edge Cases
- [ ] Same customer, multiple subscriptions (if allowed)
- [ ] Rapid plan changes
- [ ] Cancellation during trial
- [ ] Reactivation of canceled subscription
- [ ] Subscription pausing
- [ ] Backdated subscription changes

### 14. Billing Cycles
- [ ] Monthly billing cycle accuracy
- [ ] Annual billing cycle accuracy
- [ ] Proration on mid-cycle changes
- [ ] Billing cycle alignment

### 15. Metered Billing (if applicable)
- [ ] Usage reporting
- [ ] Metered invoice generation
- [ ] Usage aggregation
- [ ] Threshold notifications

## 🔧 Manual Testing Required

### Can't Be Fully Automated
- [ ] **Real card testing** - Use Stripe test cards to verify flow
- [ ] **Email deliverability** - Check invoice/receipt emails arrive
- [ ] **Customer portal UX** - Manually test portal flows
- [ ] **Mobile checkout** - Test on actual mobile devices
- [ ] **Browser compatibility** - Test on Safari, Chrome, Firefox, Edge
- [ ] **Slow connections** - Test with throttled network
- [ ] **Webhook delivery monitoring** - Set up Stripe webhook monitoring
- [ ] **Production dashboard setup** - Verify Stripe dashboard configured

## 📊 Testing Strategy

### Phase 1: Before Launch (Critical - 1 week)
1. ✅ All webhook processing tests
2. ✅ Payment failure scenarios
3. ✅ Tax calculation with real addresses
4. ✅ Invoice generation
5. ✅ Manual test with real Stripe test cards

### Phase 2: Soft Launch (Important - 2 weeks)
1. Customer portal functionality
2. Promotion codes
3. Multiple payment methods
4. 3D Secure flows
5. Monitor real webhooks in staging

### Phase 3: Full Production (Nice to Have - ongoing)
1. Edge cases
2. Refunds
3. Data management
4. Performance testing

## 🎯 Minimum Viable Testing (MVP)

**To go live safely, you MUST test:**
1. ✅ Webhook signature verification
2. ✅ Payment failure handling
3. ✅ Tax calculation (if applicable)
4. ✅ Manual checkout with test card
5. ✅ Subscription cancellation
6. ✅ Plan changes

**Everything else can be tested in staging with real users.**

## 📝 Testing Tools Needed

### Stripe CLI
```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
stripe trigger customer.subscription.updated
stripe trigger invoice.payment_failed
```

### Stripe Test Cards
- Success: `4242 4242 4242 4242`
- Decline: `4000 0000 0000 0002`
- SCA Required: `4000 0025 0000 3155`
- Insufficient funds: `4000 0000 0000 9995`

### Test Tax Addresses
- US (CA sales tax): `1234 Main St, San Francisco, CA 94102`
- EU (VAT): `Rue de la Loi 200, Brussels, 1000, Belgium`
- UK (VAT): `10 Downing Street, London, SW1A 2AA`

## 🚀 Ready to Launch Checklist

- [ ] All Phase 1 tests passing
- [ ] Webhooks tested with Stripe CLI
- [ ] Manual checkout tested with multiple test cards
- [ ] Tax calculations verified
- [ ] Payment failures handled gracefully
- [ ] Customer can successfully subscribe
- [ ] Customer can successfully cancel
- [ ] Invoices generated correctly
- [ ] Emails are being sent
- [ ] Monitoring/alerts set up
- [ ] Staging environment tested with real usage
- [ ] Rollback plan documented

## 📞 Support Readiness

Before launch, ensure you can handle:
- [ ] Failed payment support requests
- [ ] Subscription cancellation requests
- [ ] Refund requests
- [ ] Tax/invoice questions
- [ ] Payment method issues

---

**Next Step:** Run `npm run test:e2e:webhooks` (we'll create this)
