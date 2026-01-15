# Stripe Integration Testing Guide - Staging Environment

This guide provides step-by-step instructions for manually testing the Stripe integration in the staging environment.

## Prerequisites

- Access to staging environment
- Stripe staging/test account credentials
- Test credit card numbers (see below)
- Access to Stripe Dashboard for staging account
- Access to Firebase Console for staging project
- Access to Firestore database for staging

## Environment Setup

### 1. Verify Environment Variables

Ensure the following environment variables are set in staging:

```bash
STRIPE_SECRET_KEY=sk_test_...  # Stripe test mode secret key
STRIPE_WEBHOOK_SECRET=whsec_...  # Webhook signing secret
NEXT_PUBLIC_ENV=stg
NEXT_PUBLIC_APP_URL=https://your-staging-url.com
```

### 2. Verify Stripe Dashboard Configuration

1. Log into Stripe Dashboard (test mode)
2. Navigate to **Developers > Webhooks**
3. Verify webhook endpoint is configured: `https://your-staging-url.com/api/stripe/webhook`
4. Verify these events are enabled:
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_succeeded`
   - `invoice.payment_failed`
   - `invoice.created`
   - `invoice.upcoming`

### 3. Test Card Numbers

Use these test card numbers in Stripe test mode:

| Card Number | Description |
|-------------|-------------|
| `4242 4242 4242 4242` | Success - Visa |
| `4000 0027 6000 3184` | Requires 3D Secure authentication |
| `4000 0000 0000 0341` | Declines after attaching |
| `4000 0000 0000 9995` | Declines with insufficient funds |
| `4000 0000 0000 3220` | Requires authentication |

**Expiry Date:** Any future date (e.g., 12/34)  
**CVC:** Any 3 digits (e.g., 123)  
**ZIP:** Any 5 digits (e.g., 12345)

## Test Scenarios

### Scenario 1: New Customer - Starter Plan (with Trial)

**Objective:** Verify that new customers receive a 7-day trial period.

**Steps:**

1. **Sign Up & Login**
   - Navigate to staging URL
   - Create a new account with email: `test_new_customer_${timestamp}@example.com`
   - Complete email verification
   - Log in to the application

2. **Navigate to Pricing**
   - Click on "Pricing" in navigation
   - Verify pricing tiers are displayed correctly

3. **Select Starter Plan**
   - Click "Get Started" on Starter Monthly plan
   - Verify redirect to Stripe Checkout

4. **Complete Checkout**
   - Use test card: `4242 4242 4242 4242`
   - Enter any future expiry date (e.g., 12/34)
   - Enter any CVC (e.g., 123)
   - Enter billing address (use Spanish address for tax testing):
     - Address: Calle Mayor 1
     - City: Madrid
     - Postal Code: 28013
     - Country: Spain
   - Complete checkout

5. **Verify in Stripe Dashboard**
   - Navigate to Stripe Dashboard > Customers
   - Find the customer by email
   - Verify subscription status is `trialing`
   - Verify trial end date is 7 days from now
   - Verify subscription plan is Starter Monthly

6. **Verify in Firestore**
   - Open Firebase Console > Firestore
   - Navigate to `users` collection
   - Find document with user's Firebase UID
   - Verify fields:
     - `subscriptionStatus`: `trialing`
     - `plan`: `starter`
     - `trialEnd`: Timestamp 7 days in future
     - `stripeCustomerId`: Customer ID from Stripe
     - `subscriptionId`: Subscription ID from Stripe

7. **Verify Webhook Events**
   - Navigate to Stripe Dashboard > Developers > Events
   - Verify these events were received:
     - `checkout.session.completed`
     - `customer.subscription.created`
   - Verify all events have status `succeeded`

8. **Verify Workspace Limits**
   - In the application, verify user can create workspaces
   - Verify workspace limits match Starter plan limits

**Expected Results:**
- ✅ Checkout completes successfully
- ✅ 7-day trial period applied
- ✅ Subscription status is `trialing`
- ✅ Data saved correctly in Firestore
- ✅ Webhook events processed successfully
- ✅ Workspace limits applied correctly

---

### Scenario 2: Tax Calculation (EU Customer)

**Objective:** Verify automatic tax calculation works for EU customers and VAT exemption.

**Steps:**

1. **Start Checkout**
   - Log in as existing user or create new account
   - Navigate to pricing and select any plan
   - Click "Get Started"

2. **Enter EU Address (Spain)**
   - In checkout form, enter:
     - Address: Calle Mayor 1
     - City: Madrid
     - Postal Code: 28013
     - Country: Spain
   - Verify tax is calculated (should show 21% VAT)
   - Verify amount breakdown shows:
     - Subtotal: €X.XX
     - Tax (VAT): €X.XX (21%)
     - Total: €X.XX

3. **Test VAT Exemption (Business)**
   - Enter a valid Spanish VAT number: `ESB12345678`
   - Verify tax amount becomes €0.00
   - Verify total equals subtotal

4. **Complete Checkout**
   - Use test card: `4242 4242 4242 4242`
   - Complete payment

5. **Verify Invoice**
   - Navigate to Stripe Dashboard > Customers > [Customer] > Invoices
   - Open the most recent invoice
   - Verify tax breakdown:
     - If VAT number provided: Tax should be €0.00
     - If no VAT number: Tax should be 21% of subtotal
   - Verify invoice PDF shows correct tax information

**Expected Results:**
- ✅ Tax calculated automatically (21% VAT for Spain)
- ✅ VAT exemption works with valid VAT number
- ✅ Invoice shows correct tax breakdown
- ✅ Tax ID collection enabled in checkout

---

### Scenario 3: Duplicate Prevention

**Objective:** Verify that users cannot create duplicate subscriptions to the same plan.

**Steps:**

1. **Create Active Subscription**
   - Log in as user with active Starter subscription
   - Verify subscription is active in user profile

2. **Attempt Duplicate Subscription**
   - Navigate to pricing page
   - Click "Get Started" on Starter Monthly plan (same plan)
   - Verify error message appears:
     - Status code: 409 Conflict
     - Message: "You already have an active starter subscription..."
   - Verify error includes link to customer portal

3. **Verify No New Subscription Created**
   - Check Stripe Dashboard > Customers > [Customer] > Subscriptions
   - Verify only one active subscription exists
   - Verify subscription ID matches original

**Expected Results:**
- ✅ API returns 409 Conflict error
- ✅ Error message is user-friendly
- ✅ No duplicate subscription created
- ✅ Existing subscription remains unchanged

---

### Scenario 4: Plan Upgrade (Starter → Growth)

**Objective:** Verify plan upgrades work correctly with proration.

**Steps:**

1. **Setup: User with Starter Subscription**
   - Ensure user has active Starter subscription
   - Note current billing period end date

2. **Initiate Upgrade**
   - Navigate to pricing page
   - Click "Get Started" on Growth Monthly plan
   - Verify checkout shows proration information
   - Complete checkout with test card

3. **Verify in Stripe Dashboard**
   - Navigate to Stripe Dashboard > Customers > [Customer] > Subscriptions
   - Verify subscription plan changed to Growth
   - Verify proration invoice was created
   - Verify proration amount is correct (credit for unused Starter + charge for Growth)

4. **Verify NO Trial Applied**
   - Verify subscription does NOT have trial period
   - Verify billing cycle continues from original period

5. **Verify in Firestore**
   - Check user document in Firestore
   - Verify `plan` field updated to `growth`
   - Verify `subscriptionStatus` remains `active`
   - Verify `currentPeriodStart` and `currentPeriodEnd` unchanged

6. **Verify Workspace Limits Updated**
   - In application, verify workspace limits increased
   - Verify user can access Growth plan features
   - Verify datastore page limits increased

**Expected Results:**
- ✅ Upgrade completes successfully
- ✅ NO trial period applied (user has previous subscription)
- ✅ Proration calculated correctly
- ✅ Plan updated in Firestore
- ✅ Workspace limits updated immediately
- ✅ Webhook events processed correctly

---

### Scenario 5: Plan Downgrade (Growth → Starter)

**Objective:** Verify plan downgrades are scheduled correctly.

**Steps:**

1. **Setup: User with Growth Subscription**
   - Ensure user has active Growth subscription
   - Note current billing period end date

2. **Initiate Downgrade**
   - Navigate to pricing page
   - Click "Get Started" on Starter Monthly plan
   - Complete checkout

3. **Verify Immediate Effect vs End-of-Period**
   - Check Stripe Dashboard > Subscriptions
   - Verify if downgrade is immediate or scheduled
   - If scheduled: Verify `cancel_at_period_end` is set correctly

4. **Verify Access During Transition**
   - User should retain Growth features until period end
   - Verify workspace limits remain at Growth level
   - Verify user can still access Growth features

5. **After Period End (Manual Test)**
   - Wait for billing period to end OR manually advance in Stripe test mode
   - Verify subscription plan changed to Starter
   - Verify workspace limits reduced to Starter level
   - Verify user can no longer access Growth-only features

**Expected Results:**
- ✅ Downgrade processed correctly
- ✅ User retains access until period end (if scheduled)
- ✅ Plan changes at period end
- ✅ Limits updated appropriately
- ✅ No data loss during transition

---

### Scenario 6: Payment Failure

**Objective:** Verify handling of failed payment attempts.

**Steps:**

1. **Setup: Active Subscription**
   - Create subscription with test card that will fail
   - Or use existing subscription and update payment method

2. **Trigger Payment Failure**
   - Use test card: `4000 0000 0000 0341` (declines after attaching)
   - Or wait for renewal attempt with failing card
   - Or manually trigger invoice payment in Stripe Dashboard

3. **Verify Webhook Processing**
   - Navigate to Stripe Dashboard > Developers > Events
   - Find `invoice.payment_failed` event
   - Verify event was sent to webhook endpoint
   - Verify webhook processed successfully (check logs)

4. **Verify Subscription Status**
   - Check Stripe Dashboard > Subscriptions
   - Verify subscription status is `past_due`
   - Verify retry schedule is set

5. **Verify in Firestore**
   - Check user document in Firestore
   - Verify `subscriptionStatus` updated to `past_due`

6. **Verify User Notification**
   - Check application UI for payment failure notification
   - Verify user is prompted to update payment method
   - Verify customer portal link is provided

7. **Test Payment Retry**
   - Update payment method with valid card
   - Verify Stripe retries payment
   - Verify subscription status returns to `active` after successful payment

**Expected Results:**
- ✅ Payment failure detected correctly
- ✅ Subscription status updated to `past_due`
- ✅ Webhook event processed successfully
- ✅ User notified of payment failure
- ✅ Retry mechanism works correctly
- ✅ Subscription reactivates after successful payment

---

### Scenario 7: Cancellation Flow

**Objective:** Verify subscription cancellation works correctly.

**Steps:**

1. **Setup: Active Subscription**
   - Ensure user has active subscription
   - Note current billing period end date

2. **Access Customer Portal**
   - Navigate to customer portal (via API or UI link)
   - Or use Stripe Dashboard to cancel subscription

3. **Cancel Subscription**
   - Click "Cancel Subscription"
   - Choose cancellation option:
     - Cancel immediately
     - Cancel at period end
   - Confirm cancellation

4. **Verify Immediate Cancellation**
   - If canceled immediately:
     - Verify subscription status is `canceled`
     - Verify `customer.subscription.deleted` webhook fired
     - Verify user loses access immediately
     - Verify workspace limits revert to free tier

5. **Verify End-of-Period Cancellation**
   - If canceled at period end:
     - Verify subscription status remains `active`
     - Verify `cancel_at_period_end` is `true`
     - Verify user retains access until period end
     - Verify `customer.subscription.deleted` webhook fires at period end

6. **Verify in Firestore**
   - Check user document
   - Verify `subscriptionStatus` updated appropriately
   - Verify `cancelAtPeriodEnd` flag set correctly (if applicable)

7. **Verify Data Retention**
   - Verify user's posts are preserved
   - Verify workspace data is retained
   - Verify user can resubscribe later

**Expected Results:**
- ✅ Cancellation processed correctly
- ✅ Webhook events fired appropriately
- ✅ Subscription status updated correctly
- ✅ Access revoked at correct time
- ✅ Data retained for potential resubscription
- ✅ User can resubscribe later

---

### Scenario 8: AI Credits Management

**Objective:** Verify AI credits reset at billing period renewal.

**Steps:**

1. **Setup: Active Subscription**
   - Ensure user has active subscription with AI credits
   - Note current billing period start date

2. **Use Some Credits**
   - Generate content using AI features
   - Verify credits are deducted
   - Check credit balance in user profile
   - Verify `aiCreditsUsed` field in Firestore increases

3. **Trigger Billing Period Rollover**
   - Wait for billing period to end OR
   - Manually advance subscription in Stripe test mode OR
   - Create new invoice for next period

4. **Verify Invoice Created Event**
   - Navigate to Stripe Dashboard > Developers > Events
   - Find `invoice.created` event for new billing period
   - Verify event was sent to webhook
   - Verify webhook processed successfully

5. **Verify Credits Reset**
   - Check Firestore user document
   - Verify `aiCreditsUsed` field reset to `0`
   - Check application UI
   - Verify credit balance restored to plan limit

6. **Verify New Billing Period**
   - Verify `currentPeriodStart` updated in Firestore
   - Verify `currentPeriodEnd` updated correctly
   - Verify subscription remains `active`

**Expected Results:**
- ✅ Credits reset at billing period start
- ✅ `invoice.created` webhook processed correctly
- ✅ `aiCreditsUsed` reset to 0 in Firestore
- ✅ Credit balance restored in UI
- ✅ Billing period dates updated correctly

---

## Verification Checklist

After completing all scenarios, verify:

- [ ] All webhook events processed successfully
- [ ] No failed webhook deliveries in Stripe Dashboard
- [ ] All subscription data consistent between Stripe and Firestore
- [ ] No duplicate subscriptions created
- [ ] Tax calculation works for multiple countries
- [ ] Trial periods applied correctly for new customers only
- [ ] Upgrades/downgrades work correctly
- [ ] Payment failures handled gracefully
- [ ] Cancellations processed correctly
- [ ] AI credits reset at billing period renewal
- [ ] Workspace limits updated correctly for all plan changes

## Troubleshooting

### Webhook Events Not Received

1. Check webhook endpoint URL in Stripe Dashboard
2. Verify webhook secret matches environment variable
3. Check application logs for webhook processing errors
4. Verify webhook endpoint is publicly accessible
5. Check Stripe Dashboard > Developers > Events for delivery status

### Subscription Not Created in Firestore

1. Check webhook logs for errors
2. Verify `firebase_uid` metadata is set in Stripe customer
3. Check Firestore security rules allow writes
4. Verify Firebase Admin SDK credentials are valid
5. Check application logs for specific errors

### Tax Calculation Not Working

1. Verify Stripe Tax is enabled in Stripe Dashboard
2. Check `automatic_tax.enabled` is `true` in checkout session
3. Verify customer address is collected (`billing_address_collection: 'required'`)
4. Check Stripe Dashboard > Tax settings

### Duplicate Subscription Created

1. Check if duplicate prevention logic is working
2. Verify `getUserSubscription` is called before checkout creation
3. Check for race conditions in concurrent requests
4. Verify webhook handles duplicate subscription events

## Test Data Cleanup

After testing, clean up test data:

1. Cancel all test subscriptions in Stripe Dashboard
2. Delete test customers from Stripe
3. Remove test users from Firebase Auth
4. Delete test documents from Firestore

Use the cleanup script: `node test/staging/cleanup-test-data.js`

## Next Steps

- Review test results and document any issues
- Fix any bugs found during testing
- Re-run failed scenarios after fixes
- Update this guide with any new findings
- Share results with team
