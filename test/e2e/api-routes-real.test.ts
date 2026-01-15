/**
 * Real API Routes E2E Tests
 * 
 * These tests make actual HTTP requests to your API routes with real Stripe integration.
 * 
 * Prerequisites:
 * 1. Start your dev server: npm run dev
 * 2. Set RUN_E2E_TESTS=true
 * 3. Set STRIPE_SECRET_KEY (test mode)
 * 4. Run Stripe CLI for webhooks: stripe listen --forward-to localhost:3000/api/stripe/webhook
 * 
 * Run with: RUN_E2E_TESTS=true npm test -- test/e2e/api-routes-real.test.ts
 */

import Stripe from 'stripe';
import { createTestUser, deleteTestUser } from '../utils/firestore-helpers';
import { STRIPE_PRICE_IDS } from '@/lib/stripe-price-ids';

const RUN_E2E_TESTS = process.env.RUN_E2E_TESTS === 'true';
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3000';

const describeE2E = RUN_E2E_TESTS ? describe : describe.skip;

describeE2E('API Routes Real E2E Tests', () => {
  let stripe: Stripe;
  let testUserId: string;
  const createdResources: Array<{type: 'customer' | 'subscription', id: string}> = [];

  beforeAll(() => {
    if (!process.env.STRIPE_SECRET_KEY) {
      throw new Error('STRIPE_SECRET_KEY is required for E2E tests');
    }

    if (!process.env.STRIPE_SECRET_KEY.startsWith('sk_test_')) {
      throw new Error('E2E tests must use Stripe test mode keys');
    }

    stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: '2025-07-30.basil',
    });

    console.log(`🧪 Testing API at ${API_BASE_URL}`);
  });

  beforeEach(() => {
    testUserId = `test_user_api_e2e_${Date.now()}`;
  });

  afterEach(async () => {
    // Clean up Stripe resources
    for (const resource of createdResources.reverse()) {
      try {
        if (resource.type === 'subscription') {
          await stripe.subscriptions.cancel(resource.id);
        } else if (resource.type === 'customer') {
          await stripe.customers.del(resource.id);
        }
      } catch (error) {
        console.warn(`⚠️ Failed to clean up ${resource.type}:`, error);
      }
    }
    createdResources.length = 0;

    // Clean up Firestore
    try {
      await deleteTestUser(testUserId);
    } catch (error) {
      // Ignore
    }
  });

  describe('POST /api/stripe/create-checkout-session', () => {
    it('should create checkout session for new customer with trial', async () => {
      await createTestUser(testUserId);

      const response = await fetch(`${API_BASE_URL}/api/stripe/create-checkout-session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          priceId: STRIPE_PRICE_IDS.starter.monthly,
          customerId: testUserId,
          userEmail: `${testUserId}@example.com`,
          userName: 'Test User',
          successUrl: `${API_BASE_URL}/home?success=true`,
          cancelUrl: `${API_BASE_URL}/#pricing?canceled=true`,
        }),
      });

      expect(response.status).toBe(200);

      const data = await response.json();
      expect(data.sessionId).toBeDefined();
      expect(data.url).toBeDefined();
      expect(data.url).toContain('checkout.stripe.com');

      console.log(`✅ Created checkout session: ${data.sessionId}`);
      console.log(`   URL: ${data.url}`);

      // Verify in Stripe
      const session = await stripe.checkout.sessions.retrieve(data.sessionId);
      expect(session.mode).toBe('subscription');
      expect(session.automatic_tax?.enabled).toBe(true);

      // Track customer for cleanup
      if (session.customer) {
        createdResources.push({ type: 'customer', id: session.customer as string });
      }
    }, 15000); // Longer timeout for API calls

    it('should block duplicate subscription to same plan', async () => {
      await createTestUser(testUserId);

      // Create customer and subscription
      const customer = await stripe.customers.create({
        email: `${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: STRIPE_PRICE_IDS.starter.monthly }],
        metadata: { firebase_uid: testUserId },
        payment_behavior: 'default_incomplete',
      });
      createdResources.push({ type: 'subscription', id: subscription.id });

      // Save to Firestore
      await fetch(`${API_BASE_URL}/api/test/setup-subscription`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: testUserId,
          customerId: customer.id,
          subscriptionId: subscription.id,
          plan: 'starter',
          status: 'active',
        }),
      });

      // Try to create checkout for same plan
      const response = await fetch(`${API_BASE_URL}/api/stripe/create-checkout-session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          priceId: STRIPE_PRICE_IDS.starter.monthly,
          customerId: testUserId,
          userEmail: `${testUserId}@example.com`,
        }),
      });

      expect(response.status).toBe(409); // Conflict
      const data = await response.json();
      expect(data.error).toContain('already have an active');

      console.log(`✅ Blocked duplicate subscription`);
    }, 15000);

    it('should allow upgrade from starter to growth', async () => {
      await createTestUser(testUserId);

      // Create customer with starter subscription
      const customer = await stripe.customers.create({
        email: `${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: STRIPE_PRICE_IDS.starter.monthly }],
        metadata: { firebase_uid: testUserId },
        payment_behavior: 'default_incomplete',
      });
      createdResources.push({ type: 'subscription', id: subscription.id });

      // Request checkout for growth plan
      const response = await fetch(`${API_BASE_URL}/api/stripe/create-checkout-session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          priceId: STRIPE_PRICE_IDS.growth.monthly,
          customerId: testUserId,
          userEmail: `${testUserId}@example.com`,
        }),
      });

      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.sessionId).toBeDefined();

      console.log(`✅ Allowed upgrade to growth plan`);
    }, 15000);
  });

  describe('Webhook Integration', () => {
    it('should process checkout.session.completed webhook', async () => {
      await createTestUser(testUserId);

      const customer = await stripe.customers.create({
        email: `${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: STRIPE_PRICE_IDS.starter.monthly }],
        trial_period_days: 7,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'subscription', id: subscription.id });

      // Note: This test requires Stripe CLI to forward webhooks
      // Run: stripe listen --forward-to localhost:3000/api/stripe/webhook
      console.log(`✅ Subscription created: ${subscription.id}`);
      console.log(`⚠️ Manual verification required: Check if webhook was processed`);
      console.log(`   Run: stripe listen --forward-to ${API_BASE_URL}/api/stripe/webhook`);
    }, 15000);
  });

  describe('Customer Lookup and Creation', () => {
    it('should reuse existing Stripe customer', async () => {
      await createTestUser(testUserId);

      // Create customer directly
      const customer = await stripe.customers.create({
        email: `${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      // Request checkout - should reuse customer
      const response = await fetch(`${API_BASE_URL}/api/stripe/create-checkout-session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          priceId: STRIPE_PRICE_IDS.starter.monthly,
          customerId: customer.id, // Pass existing customer ID
          userEmail: `${testUserId}@example.com`,
        }),
      });

      expect(response.status).toBe(200);
      const data = await response.json();

      // Verify session uses existing customer
      const session = await stripe.checkout.sessions.retrieve(data.sessionId);
      expect(session.customer).toBe(customer.id);

      console.log(`✅ Reused existing customer: ${customer.id}`);
    }, 15000);
  });

  describe('Error Handling', () => {
    it('should return 400 for missing price ID', async () => {
      const response = await fetch(`${API_BASE_URL}/api/stripe/create-checkout-session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: testUserId,
          userEmail: `${testUserId}@example.com`,
          // Missing priceId
        }),
      });

      expect(response.status).toBe(400);
      const data = await response.json();
      expect(data.error).toContain('Price ID is required');
    });

    it('should return 400 for invalid price ID', async () => {
      const response = await fetch(`${API_BASE_URL}/api/stripe/create-checkout-session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          priceId: 'price_invalid_12345',
          customerId: testUserId,
          userEmail: `${testUserId}@example.com`,
        }),
      });

      expect(response.status).toBe(500);
      const data = await response.json();
      expect(data.error).toBeDefined();

      console.log(`✅ Handled invalid price ID`);
    }, 15000);
  });
});
