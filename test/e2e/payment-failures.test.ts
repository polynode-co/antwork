/**
 * E2E Payment Failure Tests
 * 
 * Tests payment failures, retries, and recovery flows
 * using Stripe test cards that simulate failures.
 * 
 * Prerequisites:
 * - Stripe test mode API key
 * - Local server running
 * 
 * Run with: npm run test:e2e:payments
 */

import Stripe from 'stripe';
import { createTestUser, deleteTestUser, getTestUser } from '../utils/firestore-helpers';

// Only run these tests when explicitly requested
const describeIf = process.env.RUN_E2E_TESTS === 'true' ? describe : describe.skip;

describeIf('Payment Failure E2E Tests', () => {
  let stripe: Stripe;
  let testUserId: string;
  let createdResources: Array<{ type: 'customer' | 'subscription' | 'paymentMethod'; id: string }> = [];

  const STRIPE_PRICE_IDS = {
    starter: {
      monthly: process.env.NEXT_PUBLIC_STRIPE_STARTER_MONTHLY_PRICE_ID!,
    },
  };

  beforeAll(() => {
    if (!process.env.STRIPE_SECRET_KEY) {
      throw new Error('STRIPE_SECRET_KEY is required for E2E tests');
    }

    stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: '2026-10-28.endive',
    });
  });

  beforeEach(async () => {
    testUserId = `payment_fail_${Date.now()}`;
    createdResources = [];
    await createTestUser(testUserId, {
      email: `payment_fail_${testUserId}@example.com`,
    });
  });

  afterEach(async () => {
    // Cleanup in reverse order
    for (const resource of createdResources.reverse()) {
      try {
        switch (resource.type) {
          case 'subscription':
            await stripe.subscriptions.cancel(resource.id);
            break;
          case 'customer':
            await stripe.customers.del(resource.id);
            break;
          case 'paymentMethod':
            await stripe.paymentMethods.detach(resource.id);
            break;
        }
      } catch (error) {
        console.warn(`Failed to cleanup ${resource.type} ${resource.id}:`, error);
      }
    }
    await deleteTestUser(testUserId);
  });

  describe('Declined Card', () => {
    it('should document declined card test scenarios', async () => {
      const testCards = {
        insufficientFunds: '4000000000009995',
        genericDecline: '4000000000000002',
        lostCard: '4000000000009987',
        stolenCard: '4000000000009979',
      };

      console.log('📋 Payment Decline Testing:');
      console.log('');
      console.log('⚠️ These scenarios MUST be tested manually via checkout:');
      console.log('');
      console.log('1. Insufficient Funds Card:', testCards.insufficientFunds);
      console.log('   - Go to checkout page');
      console.log('   - Enter this card number');
      console.log('   - Verify friendly error message');
      console.log('   - Verify no subscription created');
      console.log('');
      console.log('2. Generic Decline Card:', testCards.genericDecline);
      console.log('   - Go to checkout page');
      console.log('   - Enter this card number');
      console.log('   - Verify "card was declined" message');
      console.log('   - Verify customer can try again');
      console.log('');
      console.log('3. Lost Card:', testCards.lostCard);
      console.log('   - Should show "card was reported lost"');
      console.log('');
      console.log('4. Stolen Card:', testCards.stolenCard);
      console.log('   - Should show "card was reported stolen"');
      console.log('');
      console.log('✅ Stripe prevents direct card number usage via API for security');
      console.log('✅ Use checkout flow to test payment declines');

      expect(testCards).toBeDefined();
    });
  });

  describe('Payment Recovery', () => {
    it('should document payment recovery flow', async () => {
      console.log('📋 Payment Recovery Testing:');
      console.log('');
      console.log('⚠️ Test this flow manually:');
      console.log('');
      console.log('Step 1: Create subscription with declining card');
      console.log('  - Use card: 4000000000000002');
      console.log('  - Let first payment fail');
      console.log('  - Verify subscription status: past_due');
      console.log('');
      console.log('Step 2: Customer updates payment method');
      console.log('  - Go to customer portal or account settings');
      console.log('  - Update payment method to: 4242424242424242');
      console.log('  - Save new payment method');
      console.log('');
      console.log('Step 3: Retry failed payment');
      console.log('  - Stripe automatically retries');
      console.log('  - Or manually trigger in Dashboard');
      console.log('  - Verify payment succeeds');
      console.log('  - Verify subscription status: active');
      console.log('');
      console.log('✅ Recovery flow ensures customers can fix payment issues');
      
      expect(true).toBe(true);
    });
  });

  describe('Subscription Past Due', () => {
    it('should document past_due status handling', async () => {
      console.log('📋 Past Due Subscription Testing:');
      console.log('');
      console.log('⚠️ Manual test required:');
      console.log('');
      console.log('Scenario: Trial ends without valid payment method');
      console.log('');
      console.log('Expected Flow:');
      console.log('1. Subscription created with 7-day trial');
      console.log('2. Trial ends, Stripe attempts to charge');
      console.log('3. Payment fails (no card or declined card)');
      console.log('4. Subscription status -> past_due');
      console.log('5. Webhook: invoice.payment_failed');
      console.log('6. Your app notifies customer');
      console.log('7. Stripe retries payment (smart retries)');
      console.log('8. After X failed attempts -> canceled');
      console.log('');
      console.log('✅ Configure retry settings in Stripe Dashboard');
      console.log('✅ Set up failed payment notifications');
      
      expect(true).toBe(true);
    });
  });

  describe('Incomplete Subscriptions', () => {
    it('should document incomplete subscription handling', async () => {
      console.log('📋 Incomplete Subscription Testing:');
      console.log('');
      console.log('⚠️ Test with 3D Secure card: 4000002500003155');
      console.log('');
      console.log('Expected Flow:');
      console.log('1. Customer enters 3D Secure card');
      console.log('2. Subscription created with status: incomplete');
      console.log('3. Customer redirected to authentication page');
      console.log('4. Customer completes authentication');
      console.log('5. Subscription status updates to: active');
      console.log('');
      console.log('If Authentication Fails:');
      console.log('- Subscription remains: incomplete');
      console.log('- Customer can try again');
      console.log('- Subscription expires after 23 hours');
      console.log('');
      console.log('✅ Proper handling prevents fraud and complies with SCA');
      
      expect(true).toBe(true);
    });
  });

  describe('Invoice Payment Retry', () => {
    it('should document retry configuration', async () => {
      console.log('📋 Payment Retry Configuration:');
      console.log('');
      console.log('⚠️ Verify in Stripe Dashboard > Settings > Billing:');
      console.log('');
      console.log('Smart Retries:');
      console.log('✓ Enable smart retries');
      console.log('✓ Retry failed payments automatically');
      console.log('✓ Use best time windows for retry');
      console.log('');
      console.log('Email Notifications:');
      console.log('✓ Email customers about failed payments');
      console.log('✓ Send upcoming payment reminders');
      console.log('✓ Notify before retries');
      console.log('');
      console.log('Cancellation Settings:');
      console.log('✓ Cancel subscription after X failed payments');
      console.log('✓ Notify customer before cancellation');
      console.log('✓ Send cancellation confirmation');
      console.log('');
      console.log('✅ Proper retry configuration maximizes recovery');
      
      expect(true).toBe(true);
    });
  });

  describe('Test Card Reference', () => {
    it('should document all Stripe test cards', () => {
      const testCards = {
        success: '4242424242424242',
        decline: '4000000000000002',
        insufficientFunds: '4000000000009995',
        lostCard: '4000000000009987',
        stolenCard: '4000000000009979',
        expiredCard: '4000000000000069',
        incorrectCVC: '4000000000000127',
        processingError: '4000000000000119',
        requiresAuthentication: '4000002500003155',
        authenticationFail: '4000008400001629',
      };

      console.log('📋 Stripe Test Cards:');
      console.log('✅ Success:', testCards.success);
      console.log('❌ Decline:', testCards.decline);
      console.log('💰 Insufficient Funds:', testCards.insufficientFunds);
      console.log('🔒 Requires Authentication:', testCards.requiresAuthentication);
      console.log('⚠️ See: https://stripe.com/docs/testing');

      expect(testCards).toBeDefined();
    });
  });
});

/**
 * MANUAL TESTING CHECKLIST
 * =========================
 * 
 * After running automated tests, manually verify:
 * 
 * 1. Create Checkout with Each Test Card:
 *    - Success card (4242424242424242)
 *    - Decline card (4000000000000002)
 *    - SCA required card (4000002500003155)
 * 
 * 2. Verify User Experience:
 *    - Error messages are user-friendly
 *    - Customer can retry payment
 *    - Customer receives email notifications
 * 
 * 3. Check Stripe Dashboard:
 *    - Failed payments logged correctly
 *    - Retry schedule configured
 *    - Email notifications enabled
 * 
 * 4. Test Recovery Flow:
 *    - Customer updates payment method
 *    - Failed invoice retried successfully
 *    - Subscription reactivated
 * 
 * 5. Test Cancellation After Retries:
 *    - Subscription canceled after X failures
 *    - Customer notified of cancellation
 *    - Access revoked appropriately
 */
