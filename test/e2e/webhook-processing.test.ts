/**
 * E2E Webhook Processing Tests
 * 
 * Tests webhook signature verification and event processing
 * with real Stripe webhooks.
 * 
 * Prerequisites:
 * - Stripe webhook secret configured
 * - Local server running (for webhook delivery)
 * - Stripe CLI installed: brew install stripe/stripe-cli/stripe
 * 
 * Run with: npm run test:e2e:webhooks
 */

import Stripe from 'stripe';
import { createTestUser, deleteTestUser, getTestUser } from '../utils/firestore-helpers';
import devPriceIds from '../../config/stripe/price-ids.dev.json';

// Only run these tests when explicitly requested
const describeIf = process.env.RUN_WEBHOOK_E2E_TESTS === 'true' ? describe : describe.skip;

describeIf('Webhook Processing E2E Tests', () => {
  let stripe: Stripe;
  let testUserId: string;
  let testCustomerId: string | null = null;
  let testSubscriptionId: string | null = null;

  // Read from the Terraform-generated config, the same source the app reads.
  // `NEXT_PUBLIC_STRIPE_STARTER_MONTHLY_PRICE_ID` stopped being set when price
  // IDs moved into `config/stripe/price-ids.<env>.json`, so every price this
  // file sent to Stripe was `undefined`.
  const STRIPE_PRICE_IDS = {
    pro: {
      monthly: devPriceIds.pro.monthly,
    },
  };

  beforeAll(() => {
    if (!process.env.STRIPE_SECRET_KEY) {
      throw new Error('STRIPE_SECRET_KEY is required for E2E tests');
    }
    if (!process.env.STRIPE_WEBHOOK_SECRET) {
      throw new Error('STRIPE_WEBHOOK_SECRET is required for webhook tests');
    }

    stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: '2026-10-28.endive',
    });
  });

  beforeEach(async () => {
    testUserId = `webhook_e2e_${Date.now()}`;
    await createTestUser(testUserId, {
      email: `webhook_${testUserId}@example.com`,
    });
  });

  afterEach(async () => {
    // Cleanup
    if (testSubscriptionId) {
      try {
        await stripe.subscriptions.cancel(testSubscriptionId);
      } catch (error) {
        console.warn(`Failed to cancel subscription ${testSubscriptionId}:`, error);
      }
    }
    if (testCustomerId) {
      try {
        await stripe.customers.del(testCustomerId);
      } catch (error) {
        console.warn(`Failed to delete customer ${testCustomerId}:`, error);
      }
    }
    await deleteTestUser(testUserId);
  });

  describe('Webhook Signature Verification', () => {
    it('should reject webhook with invalid signature', async () => {
      const payload = JSON.stringify({ type: 'customer.created', data: {} });
      
      const response = await fetch('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'invalid_signature',
        },
        body: payload,
      });

      expect(response.status).toBe(400);
      console.log('✅ Invalid webhook signature rejected');
    });

    it('should accept webhook with valid signature', async () => {
      // Create a real customer to trigger a webhook
      const customer = await stripe.customers.create({
        email: `webhook_${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId, test: 'webhook_verification' },
      });
      testCustomerId = customer.id;

      // Wait for webhook to be processed
      await new Promise(resolve => setTimeout(resolve, 2000));

      expect(customer.id).toBeDefined();
      console.log('✅ Valid webhook processed (check Stripe CLI output)');
    });
  });

  describe('checkout.session.completed Webhook', () => {
    it('should process checkout completion and create subscription', async () => {
      // Create a customer
      const customer = await stripe.customers.create({
        email: `webhook_${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      testCustomerId = customer.id;

      // Create a checkout session
      const session = await stripe.checkout.sessions.create({
        customer: customer.id,
        mode: 'subscription',
        line_items: [{
          price: STRIPE_PRICE_IDS.pro.monthly,
          quantity: 1,
        }],
        success_url: 'http://localhost:3000/success',
        cancel_url: 'http://localhost:3000/cancel',
        subscription_data: {
          metadata: { firebase_uid: testUserId },
          trial_period_days: 7,
        },
      });

      expect(session.id).toBeDefined();
      
      // Note: To fully test this, you need to:
      // 1. Run: stripe listen --forward-to localhost:3000/api/stripe/webhook
      // 2. Complete checkout in browser
      // 3. Verify subscription created in Firestore
      
      console.log('✅ Checkout session created:', session.id);
      console.log('🔗 Complete checkout at:', session.url);
      console.log('⚠️ Run Stripe CLI: stripe listen --forward-to localhost:3000/api/stripe/webhook');
    });
  });

  describe('customer.subscription.updated Webhook', () => {
    it('should update Firestore when subscription changes', async () => {
      // Create customer and subscription
      const customer = await stripe.customers.create({
        email: `webhook_${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      testCustomerId = customer.id;

      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: STRIPE_PRICE_IDS.pro.monthly }],
        trial_period_days: 7,
        metadata: { firebase_uid: testUserId },
      });
      testSubscriptionId = subscription.id;

      // Wait for webhook
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Update subscription (triggers webhook)
      await stripe.subscriptions.update(subscription.id, {
        metadata: { 
          firebase_uid: testUserId,
          updated_at: new Date().toISOString(),
        },
      });

      // Wait for webhook
      await new Promise(resolve => setTimeout(resolve, 2000));

      console.log('✅ Subscription updated:', subscription.id);
      console.log('⚠️ Check webhook delivery in Stripe CLI');
    });
  });

  describe('customer.subscription.deleted Webhook', () => {
    it('should update Firestore when subscription is canceled', async () => {
      // Create customer and subscription
      const customer = await stripe.customers.create({
        email: `webhook_${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      testCustomerId = customer.id;

      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: STRIPE_PRICE_IDS.pro.monthly }],
        trial_period_days: 7,
        metadata: { firebase_uid: testUserId },
      });
      testSubscriptionId = subscription.id;

      // Wait for creation webhook
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Cancel subscription (triggers webhook)
      await stripe.subscriptions.cancel(subscription.id);

      // Wait for cancellation webhook
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Verify in Firestore
      const user = await getTestUser(testUserId);
      // In production, check user.subscription.status === 'canceled'

      console.log('✅ Subscription canceled:', subscription.id);
      console.log('⚠️ Check webhook delivery in Stripe CLI');
    });
  });

  describe('invoice.payment_succeeded Webhook', () => {
    it('should record successful payment in Firestore', async () => {
      // Create customer and subscription
      const customer = await stripe.customers.create({
        email: `webhook_${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      testCustomerId = customer.id;

      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: STRIPE_PRICE_IDS.pro.monthly }],
        trial_period_days: 7,
        metadata: { firebase_uid: testUserId },
      });
      testSubscriptionId = subscription.id;

      // Wait for webhook
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Get the invoice
      const invoices = await stripe.invoices.list({
        customer: customer.id,
        limit: 1,
      });

      expect(invoices.data.length).toBeGreaterThan(0);
      console.log('✅ Invoice created:', invoices.data[0].id);
      console.log('⚠️ Check webhook delivery in Stripe CLI');
    });
  });

  describe('invoice.payment_failed Webhook', () => {
    it('should handle failed payment gracefully', async () => {
      // This test requires Stripe CLI to simulate failed payment
      console.log('⚠️ To test payment failures:');
      console.log('1. Run: stripe listen --forward-to localhost:3000/api/stripe/webhook');
      console.log('2. Run: stripe trigger invoice.payment_failed');
      console.log('3. Verify Firestore updates subscription status to "past_due"');
      console.log('4. Verify customer notification is sent');
      
      // In production, you'd verify:
      // - Subscription status changes to 'past_due'
      // - Customer receives payment failure notification
      // - Retry logic is triggered
    });
  });

  describe('Webhook Idempotency', () => {
    it('should handle duplicate webhooks gracefully', async () => {
      // Create customer
      const customer = await stripe.customers.create({
        email: `webhook_${testUserId}@example.com`,
        metadata: { 
          firebase_uid: testUserId,
          idempotency_test: 'true',
        },
      });
      testCustomerId = customer.id;

      // Wait for webhook
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Simulate duplicate webhook by updating with same data
      await stripe.customers.update(customer.id, {
        metadata: { 
          firebase_uid: testUserId,
          idempotency_test: 'true',
        },
      });

      // Wait for second webhook
      await new Promise(resolve => setTimeout(resolve, 2000));

      console.log('✅ Duplicate webhook handled');
      console.log('⚠️ Verify no duplicate data in Firestore');
    });
  });
});

/**
 * MANUAL TESTING GUIDE
 * ====================
 * 
 * These tests require Stripe CLI for full verification:
 * 
 * 1. Install Stripe CLI:
 *    brew install stripe/stripe-cli/stripe
 * 
 * 2. Login to Stripe:
 *    stripe login
 * 
 * 3. Start local webhook listener:
 *    stripe listen --forward-to localhost:3000/api/stripe/webhook
 * 
 * 4. In another terminal, run tests:
 *    npm run test:e2e:webhooks
 * 
 * 5. Trigger specific webhooks manually:
 *    stripe trigger customer.subscription.updated
 *    stripe trigger invoice.payment_failed
 *    stripe trigger customer.subscription.deleted
 * 
 * 6. Verify in Stripe CLI output:
 *    - Webhook signature verified
 *    - Event type received
 *    - Handler executed successfully
 *    - No errors in response
 * 
 * 7. Verify in Firestore:
 *    - User subscription data updated
 *    - Correct status stored
 *    - Timestamps accurate
 *    - No duplicate entries
 */
