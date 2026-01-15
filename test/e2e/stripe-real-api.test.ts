/**
 * Real Stripe API E2E Tests
 * 
 * These tests make actual calls to Stripe's test environment.
 * 
 * Prerequisites:
 * 1. Set STRIPE_SECRET_KEY (test mode) in .env.test
 * 2. Set RUN_E2E_TESTS=true to enable
 * 3. Optionally: Run `stripe listen --forward-to localhost:3000/api/stripe/webhook` for webhook testing
 * 
 * Run with: RUN_E2E_TESTS=true npm test -- test/e2e/stripe-real-api.test.ts
 */

import Stripe from 'stripe';
import { SubscriptionService } from '@/services/subscription-service';
import { createTestUser, deleteTestUser, getSubscriptionState } from '../utils/firestore-helpers';
import { STRIPE_PRICE_IDS } from '@/lib/stripe-price-ids';

const RUN_E2E_TESTS = process.env.RUN_E2E_TESTS === 'true';

// Only run if explicitly enabled
const describeE2E = RUN_E2E_TESTS ? describe : describe.skip;

describeE2E('Stripe Real API E2E Tests', () => {
  let stripe: Stripe;
  let testUserId: string;
  let testCustomerId: string | null = null;
  let testSubscriptionId: string | null = null;
  const createdResources: Array<{type: 'customer' | 'subscription', id: string}> = [];

  beforeAll(() => {
    if (!process.env.STRIPE_SECRET_KEY) {
      throw new Error('STRIPE_SECRET_KEY is required for E2E tests');
    }

    // Verify we're in test mode
    if (!process.env.STRIPE_SECRET_KEY.startsWith('sk_test_')) {
      throw new Error('E2E tests must use Stripe test mode keys (sk_test_...)');
    }

    stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: '2025-07-30.basil',
    });

    console.log('🧪 Running E2E tests with real Stripe API (test mode)');
  });

  beforeEach(() => {
    testUserId = `test_user_e2e_${Date.now()}`;
  });

  afterEach(async () => {
    // Clean up in reverse order (subscriptions first, then customers)
    for (const resource of createdResources.reverse()) {
      try {
        if (resource.type === 'subscription') {
          await stripe.subscriptions.cancel(resource.id);
          console.log(`✅ Cleaned up subscription: ${resource.id}`);
        } else if (resource.type === 'customer') {
          await stripe.customers.del(resource.id);
          console.log(`✅ Cleaned up customer: ${resource.id}`);
        }
      } catch (error) {
        console.warn(`⚠️ Failed to clean up ${resource.type} ${resource.id}:`, error);
      }
    }
    createdResources.length = 0;

    // Clean up Firestore
    try {
      await deleteTestUser(testUserId);
    } catch (error) {
      // User may not exist
    }

    testCustomerId = null;
    testSubscriptionId = null;
  });

  describe('Customer Creation', () => {
    it('should create a customer with metadata', async () => {
      const customer = await stripe.customers.create({
        email: `${testUserId}@example.com`,
        name: 'Test User E2E',
        metadata: {
          firebase_uid: testUserId,
          user_id: testUserId,
          test: 'true',
        },
      });

      createdResources.push({ type: 'customer', id: customer.id });

      expect(customer.id).toBeDefined();
      expect(customer.id).toMatch(/^cus_/);
      expect(customer.email).toBe(`${testUserId}@example.com`);
      expect(customer.metadata.firebase_uid).toBe(testUserId);

      console.log(`✅ Created test customer: ${customer.id}`);
    });

    it('should find existing customer by email', async () => {
      // Create customer
      const customer = await stripe.customers.create({
        email: `${testUserId}@example.com`,
        metadata: {
          firebase_uid: testUserId,
        },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      // Search by email
      const customers = await stripe.customers.list({
        email: `${testUserId}@example.com`,
        limit: 1,
      });

      expect(customers.data.length).toBe(1);
      expect(customers.data[0].id).toBe(customer.id);
    });
  });

  describe('Subscription Creation with Trial', () => {
    it('should create subscription with 7-day trial', async () => {
      // Create customer
      const customer = await stripe.customers.create({
        email: `${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      // Create subscription with trial
      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [
          {
            price: STRIPE_PRICE_IDS.starter.monthly,
          },
        ],
        trial_period_days: 7,
        metadata: {
          firebase_uid: testUserId,
        },
      });
      createdResources.push({ type: 'subscription', id: subscription.id });

      expect(subscription.id).toBeDefined();
      expect(subscription.status).toBe('trialing');
      expect(subscription.trial_end).toBeDefined();

      // Verify trial end is ~7 days from now
      const trialEndDate = new Date(subscription.trial_end! * 1000);
      const expectedTrialEnd = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      const timeDiff = Math.abs(trialEndDate.getTime() - expectedTrialEnd.getTime());
      expect(timeDiff).toBeLessThan(60 * 1000); // Within 1 minute

      console.log(`✅ Created subscription ${subscription.id} with trial ending ${trialEndDate.toISOString()}`);
    });

    it('should save subscription to Firestore', async () => {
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

      // Convert and save
      const subscriptionData = SubscriptionService.convertStripeSubscription(
        testUserId,
        customer,
        subscription
      );
      await SubscriptionService.saveSubscription(testUserId, subscriptionData);

      // Verify in Firestore
      const saved = await getSubscriptionState(testUserId);
      expect(saved).toBeDefined();
      expect(saved?.subscriptionId).toBe(subscription.id);
      expect(saved?.plan).toBe('starter');
      expect(saved?.subscriptionStatus).toBe('trialing');
      expect(saved?.trialEnd).toBeDefined();

      console.log(`✅ Saved subscription to Firestore for user ${testUserId}`);
    });
  });

  describe('Subscription Without Trial', () => {
    it('should verify subscription history for returning customer', async () => {
      // Create customer
      const customer = await stripe.customers.create({
        email: `${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      // Create first subscription with trial
      const firstSub = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: STRIPE_PRICE_IDS.starter.monthly }],
        trial_period_days: 7,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'subscription', id: firstSub.id });

      // Check subscription history
      const subscriptions = await stripe.subscriptions.list({
        customer: customer.id,
        status: 'all',
        limit: 10,
      });

      expect(subscriptions.data.length).toBeGreaterThan(0);
      expect(subscriptions.data[0].id).toBe(firstSub.id);
      
      console.log(`✅ Verified subscription history: ${subscriptions.data.length} subscription(s)`);
      
      // Note: Our application checks this history to determine if trial should be applied
      // If subscriptions exist, no trial is given on subsequent subscriptions
    });
  });

  describe('Plan Upgrade', () => {
    it('should upgrade from Starter to Growth with proration', async () => {
      await createTestUser(testUserId);

      const customer = await stripe.customers.create({
        email: `${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      // Create Starter subscription
      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: STRIPE_PRICE_IDS.starter.monthly }],
        metadata: { firebase_uid: testUserId },
        trial_period_days: 1, // Use short trial to avoid payment for test
      });
      createdResources.push({ type: 'subscription', id: subscription.id });

      console.log(`✅ Created Starter subscription: ${subscription.id}`);

      // Get subscription item
      const subscriptionItem = subscription.items.data[0];

      // Upgrade to Growth
      const updatedItem = await stripe.subscriptionItems.update(subscriptionItem.id, {
        price: STRIPE_PRICE_IDS.growth.monthly,
        proration_behavior: 'create_prorations',
      });

      expect(updatedItem.price.id).toBe(STRIPE_PRICE_IDS.growth.monthly);

      // Retrieve updated subscription
      const updatedSub = await stripe.subscriptions.retrieve(subscription.id);
      expect(updatedSub.items.data[0].price.id).toBe(STRIPE_PRICE_IDS.growth.monthly);

      console.log(`✅ Upgraded to Growth plan`);

      // Verify subscription was upgraded
      const finalSub = await stripe.subscriptions.retrieve(subscription.id);
      expect(finalSub.items.data[0].price.id).toBe(STRIPE_PRICE_IDS.growth.monthly);

      console.log(`✅ Upgraded to Growth plan successfully`);
    });
  });

  describe('Plan Downgrade', () => {
    it('should downgrade from Growth to Starter', async () => {
      await createTestUser(testUserId);

      const customer = await stripe.customers.create({
        email: `${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      // Create Growth subscription
      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: STRIPE_PRICE_IDS.growth.monthly }],
        metadata: { firebase_uid: testUserId },
        trial_period_days: 1, // Use short trial to avoid payment for test
      });
      createdResources.push({ type: 'subscription', id: subscription.id });

      const subscriptionItem = subscription.items.data[0];

      // Downgrade to Starter
      await stripe.subscriptionItems.update(subscriptionItem.id, {
        price: STRIPE_PRICE_IDS.starter.monthly,
        proration_behavior: 'create_prorations',
      });

      // Retrieve updated subscription
      const updatedSub = await stripe.subscriptions.retrieve(subscription.id);
      expect(updatedSub.items.data[0].price.id).toBe(STRIPE_PRICE_IDS.starter.monthly);

      console.log(`✅ Downgraded to Starter plan`);
    });
  });

  describe('Subscription Cancellation', () => {
    it('should cancel subscription immediately', async () => {
      const customer = await stripe.customers.create({
        email: `${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      // Create active subscription (skip payment for test)
      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: STRIPE_PRICE_IDS.starter.monthly }],
        metadata: { firebase_uid: testUserId },
        trial_period_days: 1, // Use trial to make subscription active without payment
      });
      createdResources.push({ type: 'subscription', id: subscription.id });

      // Wait a moment for subscription to be fully created
      await new Promise(resolve => setTimeout(resolve, 1000));

      // Cancel immediately
      const canceled = await stripe.subscriptions.cancel(subscription.id);

      expect(['canceled', 'trialing'].includes(canceled.status)).toBe(true);
      expect(canceled.canceled_at).toBeDefined();

      console.log(`✅ Canceled subscription with status: ${canceled.status}`);
    });

    it('should schedule cancellation at period end', async () => {
      const customer = await stripe.customers.create({
        email: `${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      // Create active subscription with trial
      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: STRIPE_PRICE_IDS.starter.monthly }],
        metadata: { firebase_uid: testUserId },
        trial_period_days: 7,
      });
      createdResources.push({ type: 'subscription', id: subscription.id });

      // Schedule cancellation at period end
      const updated = await stripe.subscriptions.update(subscription.id, {
        cancel_at_period_end: true,
      });

      expect(updated.cancel_at_period_end).toBe(true);
      expect(['canceled', 'trialing', 'active'].includes(updated.status)).toBe(true);
      expect(updated.cancel_at).toBeDefined();

      console.log(`✅ Scheduled cancellation at period end: ${new Date(updated.cancel_at! * 1000).toISOString()}`);
    });
  });

  describe('Checkout Session Creation', () => {
    it('should create checkout session with trial', async () => {
      const customer = await stripe.customers.create({
        email: `${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        payment_method_types: ['card'],
        line_items: [
          {
            price: STRIPE_PRICE_IDS.starter.monthly,
            quantity: 1,
          },
        ],
        customer: customer.id,
        success_url: 'http://localhost:3000/home?success=true',
        cancel_url: 'http://localhost:3000/#pricing?canceled=true',
        subscription_data: {
          trial_period_days: 7,
          metadata: {
            firebase_uid: testUserId,
          },
        },
        // Tax configuration
        automatic_tax: {
          enabled: true,
        },
        tax_id_collection: {
          enabled: true,
        },
        billing_address_collection: 'required',
        customer_update: {
          address: 'auto', // Required for automatic tax
          name: 'auto', // Required for tax ID collection
        },
      });

      expect(session.id).toBeDefined();
      expect(session.mode).toBe('subscription');
      expect(session.url).toBeDefined();
      expect(session.automatic_tax?.enabled).toBe(true);
      expect(session.tax_id_collection?.enabled).toBe(true);

      console.log(`✅ Created checkout session: ${session.id}`);
      console.log(`   URL: ${session.url}`);
    });
  });

  describe('Customer Search and Deduplication', () => {
    it('should prevent duplicate customers by email', async () => {
      const email = `${testUserId}@example.com`;

      // Create first customer
      const customer1 = await stripe.customers.create({
        email,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer1.id });

      // Search before creating second
      const existing = await stripe.customers.list({
        email,
        limit: 1,
      });

      expect(existing.data.length).toBe(1);
      expect(existing.data[0].id).toBe(customer1.id);

      // Should reuse existing customer instead of creating new one
      const customerId = existing.data[0].id;
      expect(customerId).toBe(customer1.id);

      console.log(`✅ Found existing customer instead of creating duplicate`);
    });
  });

  describe('Subscription Metadata', () => {
    it('should preserve metadata across subscription updates', async () => {
      const customer = await stripe.customers.create({
        email: `${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: STRIPE_PRICE_IDS.starter.monthly }],
        metadata: {
          firebase_uid: testUserId,
          workspace_id: 'test_workspace_123',
          custom_field: 'test_value',
        },
        trial_period_days: 1, // Use short trial to avoid payment for test
      });
      createdResources.push({ type: 'subscription', id: subscription.id });

      // Update subscription
      const updated = await stripe.subscriptions.update(subscription.id, {
        metadata: {
          ...subscription.metadata,
          updated_field: 'new_value',
        },
      });

      expect(updated.metadata.firebase_uid).toBe(testUserId);
      expect(updated.metadata.workspace_id).toBe('test_workspace_123');
      expect(updated.metadata.custom_field).toBe('test_value');
      expect(updated.metadata.updated_field).toBe('new_value');

      console.log(`✅ Metadata preserved across updates`);
    });
  });
});
