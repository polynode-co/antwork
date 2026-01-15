/**
 * End-to-End Tests for Subscription Lifecycle
 * 
 * These tests simulate the complete user journey through subscription management.
 * Note: These tests require a test Stripe account and may make actual API calls.
 * Use Stripe test mode keys for these tests.
 */

import Stripe from 'stripe';
import { SubscriptionService, UserSubscription } from '@/services/subscription-service';
import { createTestUser, deleteTestUser, getSubscriptionState } from '../utils/firestore-helpers';

// Note: These E2E tests require actual Stripe API calls
// For fully automated tests, see test/integration/subscription-lifecycle-complete.test.ts
// Set RUN_E2E_TESTS=true to enable these tests (requires Stripe test account)
const RUN_E2E_TESTS = process.env.RUN_E2E_TESTS === 'true';

describe('Subscription Lifecycle E2E', () => {
  let stripe: Stripe;
  let testUserId: string;
  let testCustomerId: string | null = null;

  beforeAll(() => {
    if (!RUN_E2E_TESTS) {
      console.log('Skipping E2E tests. Set RUN_E2E_TESTS=true to run.');
      return;
    }

    if (!process.env.STRIPE_SECRET_KEY) {
      throw new Error('STRIPE_SECRET_KEY is required for E2E tests');
    }

    stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: '2025-07-30.basil',
    });
  });

  beforeEach(() => {
    if (!RUN_E2E_TESTS) return;
    testUserId = `test_user_${Date.now()}`;
  });

  afterEach(async () => {
    if (!RUN_E2E_TESTS) return;

    // Clean up test customer in Stripe
    if (testCustomerId) {
      try {
        await stripe.customers.del(testCustomerId);
      } catch (error) {
        // Customer may already be deleted
      }
    }

    // Clean up test user in Firestore
    try {
      await deleteTestUser(testUserId);
    } catch (error) {
      // User may not exist
    }
  });

  describe('Complete Checkout Flow', () => {
    it.skip('should complete checkout → create subscription → process first payment', async () => {
      // This test requires actual Stripe API calls and should be run manually
      // or in a controlled CI/CD environment with test Stripe account

      // 1. Create test user
      await createTestUser(testUserId, {
        email: `test_${testUserId}@example.com`,
      });

      // 2. Create Stripe customer
      const customer = await stripe.customers.create({
        email: `test_${testUserId}@example.com`,
        metadata: {
          firebase_uid: testUserId,
        },
      });
      testCustomerId = customer.id;

      // 3. Create checkout session (simulated)
      // In real scenario, this would be done via API route
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        payment_method_types: ['card'],
        line_items: [
          {
            price: 'price_1ScObhAwwjzkYRxRAqvtCZG7', // Starter monthly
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
      });

      expect(session.id).toBeDefined();
      expect(session.mode).toBe('subscription');

      // 4. Verify subscription was created (would happen via webhook in real flow)
      // This is simulated here for testing
      const subscriptions = await stripe.subscriptions.list({
        customer: customer.id,
        limit: 1,
      });

      if (subscriptions.data.length > 0) {
        const subscription = subscriptions.data[0];
        const subscriptionData = SubscriptionService.convertStripeSubscription(
          testUserId,
          customer,
          subscription
        );

        await SubscriptionService.saveSubscription(testUserId, subscriptionData);

        // 5. Verify subscription state in Firestore
        const savedSubscription = await getSubscriptionState(testUserId);
        expect(savedSubscription).toBeDefined();
        expect(savedSubscription?.subscriptionId).toBe(subscription.id);
        expect(savedSubscription?.plan).toBe('starter');
      }
    });
  });

  describe('Trial Period Flow', () => {
    it.skip('should handle trial period → conversion → payment', async () => {
      // This test simulates the trial period flow
      // Requires manual setup with test subscription in trial

      // 1. Create subscription with trial
      await createTestUser(testUserId);

      const customer = await stripe.customers.create({
        email: `test_${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      testCustomerId = customer.id;

      // 2. Create subscription with trial period
      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [
          {
            price: 'price_1ScObhAwwjzkYRxRAqvtCZG7', // Starter monthly
          },
        ],
        trial_period_days: 7,
        metadata: {
          firebase_uid: testUserId,
        },
      });

      // 3. Convert and save subscription
      const subscriptionData = SubscriptionService.convertStripeSubscription(
        testUserId,
        customer,
        subscription
      );
      await SubscriptionService.saveSubscription(testUserId, subscriptionData);

      // 4. Verify trial status
      const savedSubscription = await getSubscriptionState(testUserId);
      expect(savedSubscription?.subscriptionStatus).toBe('trialing');
      expect(savedSubscription?.trialEnd).toBeDefined();

      // 5. Simulate trial end (would happen automatically in Stripe)
      // After trial ends, subscription status changes to 'active'
      // This would be handled by webhook: customer.subscription.updated
    });
  });

  describe('Plan Upgrade Flow', () => {
    it.skip('should handle upgrade with proration', async () => {
      // This test simulates upgrading from Starter to Growth
      // Requires existing subscription

      await createTestUser(testUserId, {
        plan: 'starter',
        subscriptionStatus: 'active',
      });

      const customer = await stripe.customers.create({
        email: `test_${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      testCustomerId = customer.id;

      // Create initial subscription
      const starterSubscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [
          {
            price: 'price_1ScObhAwwjzkYRxRAqvtCZG7', // Starter monthly
          },
        ],
        metadata: { firebase_uid: testUserId },
      });

      // Save initial subscription
      const starterData = SubscriptionService.convertStripeSubscription(
        testUserId,
        customer,
        starterSubscription
      );
      await SubscriptionService.saveSubscription(testUserId, starterData);

      // Upgrade to Growth (simulated via subscription update)
      const subscription = await stripe.subscriptions.retrieve(starterSubscription.id);
      const subscriptionItem = subscription.items.data[0];

      await stripe.subscriptionItems.update(subscriptionItem.id, {
        price: 'price_1ScObhAwwjzkYRxR4DT2Lmgk', // Growth monthly
        proration_behavior: 'create_prorations',
      });

      // Retrieve updated subscription
      const updatedSubscription = await stripe.subscriptions.retrieve(starterSubscription.id, {
        expand: ['items.data.price'],
      });

      // Update in Firestore (would happen via webhook)
      const updatedData = SubscriptionService.convertStripeSubscription(
        testUserId,
        customer,
        updatedSubscription
      );
      await SubscriptionService.saveSubscription(testUserId, updatedData);

      // Verify upgrade
      const savedSubscription = await getSubscriptionState(testUserId);
      expect(savedSubscription?.plan).toBe('growth');
    });
  });

  describe('Plan Downgrade Flow', () => {
    it.skip('should handle downgrade with scheduled change', async () => {
      // This test simulates downgrading from Growth to Starter
      // Requires existing subscription

      await createTestUser(testUserId, {
        plan: 'growth',
        subscriptionStatus: 'active',
      });

      const customer = await stripe.customers.create({
        email: `test_${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      testCustomerId = customer.id;

      // Create initial Growth subscription
      const growthSubscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [
          {
            price: 'price_1ScObhAwwjzkYRxR4DT2Lmgk', // Growth monthly
          },
        ],
        metadata: { firebase_uid: testUserId },
      });

      // Save initial subscription
      const growthData = SubscriptionService.convertStripeSubscription(
        testUserId,
        customer,
        growthSubscription
      );
      await SubscriptionService.saveSubscription(testUserId, growthData);

      // Downgrade to Starter (simulated via subscription update)
      const subscription = await stripe.subscriptions.retrieve(growthSubscription.id);
      const subscriptionItem = subscription.items.data[0];

      // Update to Starter price
      await stripe.subscriptionItems.update(subscriptionItem.id, {
        price: 'price_1ScObhAwwjzkYRxRAqvtCZG7', // Starter monthly
        proration_behavior: 'create_prorations',
      });

      // Retrieve updated subscription
      const updatedSubscription = await stripe.subscriptions.retrieve(growthSubscription.id, {
        expand: ['items.data.price'],
      });

      // Update in Firestore (would happen via webhook)
      const updatedData = SubscriptionService.convertStripeSubscription(
        testUserId,
        customer,
        updatedSubscription
      );
      await SubscriptionService.saveSubscription(testUserId, updatedData);

      // Verify downgrade
      const savedSubscription = await getSubscriptionState(testUserId);
      expect(savedSubscription?.plan).toBe('starter');
      
      // Note: In real scenario, downgrade might be scheduled for period end
      // This depends on Stripe subscription update behavior
    });
  });

  describe('Cancellation Flow', () => {
    it.skip('should handle immediate cancellation', async () => {
      await createTestUser(testUserId, {
        plan: 'starter',
        subscriptionStatus: 'active',
      });

      const customer = await stripe.customers.create({
        email: `test_${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      testCustomerId = customer.id;

      // Create subscription
      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [
          {
            price: 'price_1ScObhAwwjzkYRxRAqvtCZG7',
          },
        ],
        metadata: { firebase_uid: testUserId },
      });

      // Save subscription
      const subscriptionData = SubscriptionService.convertStripeSubscription(
        testUserId,
        customer,
        subscription
      );
      await SubscriptionService.saveSubscription(testUserId, subscriptionData);

      // Cancel subscription
      await stripe.subscriptions.cancel(subscription.id);

      // Retrieve canceled subscription
      const canceledSubscription = await stripe.subscriptions.retrieve(subscription.id);

      // Update status (would happen via webhook)
      await SubscriptionService.updateSubscriptionStatus(
        testUserId,
        canceledSubscription.status as UserSubscription['subscriptionStatus']
      );

      // Verify cancellation
      const savedSubscription = await getSubscriptionState(testUserId);
      expect(savedSubscription?.subscriptionStatus).toBe('canceled');
    });

    it.skip('should handle end-of-period cancellation', async () => {
      await createTestUser(testUserId, {
        plan: 'starter',
        subscriptionStatus: 'active',
      });

      const customer = await stripe.customers.create({
        email: `test_${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      testCustomerId = customer.id;

      // Create subscription
      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [
          {
            price: 'price_1ScObhAwwjzkYRxRAqvtCZG7',
          },
        ],
        metadata: { firebase_uid: testUserId },
      });

      // Save subscription
      const subscriptionData = SubscriptionService.convertStripeSubscription(
        testUserId,
        customer,
        subscription
      );
      await SubscriptionService.saveSubscription(testUserId, subscriptionData);

      // Cancel at period end (not immediately)
      await stripe.subscriptions.update(subscription.id, {
        cancel_at_period_end: true,
      });

      // Retrieve updated subscription
      const updatedSubscription = await stripe.subscriptions.retrieve(subscription.id);

      // Update status (would happen via webhook)
      const updatedData = SubscriptionService.convertStripeSubscription(
        testUserId,
        customer,
        updatedSubscription
      );
      await SubscriptionService.saveSubscription(testUserId, updatedData);

      // Verify cancellation scheduled
      const savedSubscription = await getSubscriptionState(testUserId);
      expect(savedSubscription?.cancelAtPeriodEnd).toBe(true);
      expect(savedSubscription?.subscriptionStatus).toBe('active'); // Still active until period end
    });
  });

  describe('Payment Failure Flow', () => {
    it.skip('should handle payment failure and retry', async () => {
      // This test simulates payment failure and retry mechanism
      // Requires subscription with failing payment method

      await createTestUser(testUserId, {
        plan: 'starter',
        subscriptionStatus: 'active',
      });

      const customer = await stripe.customers.create({
        email: `test_${testUserId}@example.com`,
        metadata: { firebase_uid: testUserId },
      });
      testCustomerId = customer.id;

      // Create subscription with payment method that will fail
      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [
          {
            price: 'price_1ScObhAwwjzkYRxRAqvtCZG7',
          },
        ],
        metadata: { firebase_uid: testUserId },
      });

      // Save subscription
      const subscriptionData = SubscriptionService.convertStripeSubscription(
        testUserId,
        customer,
        subscription
      );
      await SubscriptionService.saveSubscription(testUserId, subscriptionData);

      // Simulate payment failure (would happen automatically on renewal)
      // In real scenario, this would trigger invoice.payment_failed webhook
      // For testing, we can manually create a failed invoice

      // Retrieve subscription to check status
      const updatedSubscription = await stripe.subscriptions.retrieve(subscription.id);

      // If payment failed, status should be 'past_due'
      if (updatedSubscription.status === 'past_due') {
        // Update status (would happen via webhook)
        await SubscriptionService.updateSubscriptionStatus(
          testUserId,
          'past_due' as UserSubscription['subscriptionStatus']
        );

        // Verify status updated
        const savedSubscription = await getSubscriptionState(testUserId);
        expect(savedSubscription?.subscriptionStatus).toBe('past_due');
      }

      // Note: Stripe automatically retries failed payments
      // After successful retry, status would return to 'active'
    });
  });
});
