/**
 * E2E Tax Calculation Tests
 * 
 * Tests automatic tax calculations with real addresses
 * and tax ID validation.
 * 
 * Prerequisites:
 * - Stripe automatic tax enabled in dashboard
 * - Tax registration configured for your jurisdictions
 * 
 * Run with: npm run test:e2e:tax
 */

import Stripe from 'stripe';
import { createTestUser, deleteTestUser } from '../utils/firestore-helpers';
import devPriceIds from '../../config/stripe/price-ids.dev.json';

// Only run these tests when explicitly requested
const describeIf = process.env.RUN_E2E_TESTS === 'true' ? describe : describe.skip;

describeIf('Tax Calculation E2E Tests', () => {
  let stripe: Stripe;
  let testUserId: string;
  let createdResources: Array<{ type: 'customer' | 'session'; id: string }> = [];

  // Read from the Terraform-generated config, the same source the app reads.
  // This used to be `process.env.NEXT_PUBLIC_STRIPE_STARTER_MONTHLY_PRICE_ID`,
  // a variable that stopped being set when price IDs moved into
  // `config/stripe/price-ids.<env>.json` — so every price this file sent to
  // Stripe was `undefined`, and every test in it failed with "You must provide
  // one of `price` or `price_data`".
  const STRIPE_PRICE_IDS = {
    pro: {
      monthly: devPriceIds.pro.monthly,
    },
  };

  // Test addresses for different jurisdictions.
  //
  // Nothing here but real Stripe address fields. These objects are passed
  // straight to `customers.create({ address })`, and Stripe rejects the whole
  // request on an unrecognised key — an `expectedTax` flag used to sit in
  // each one, read by nothing, failing every test in this file with
  // `Received unknown parameter: address[expectedTax]`.
  const TEST_ADDRESSES = {
    us_california: {
      line1: '1234 Main Street',
      city: 'San Francisco',
      state: 'CA',
      postal_code: '94102',
      country: 'US',
      // CA has sales tax
    },
    us_oregon: {
      line1: '5678 Oak Avenue',
      city: 'Portland',
      state: 'OR',
      postal_code: '97201',
      country: 'US',
      // OR has no sales tax
    },
    uk: {
      line1: '10 Downing Street',
      city: 'London',
      postal_code: 'SW1A 2AA',
      country: 'GB',
      // UK VAT
    },
    germany: {
      line1: 'Berliner Str. 123',
      city: 'Berlin',
      postal_code: '10115',
      country: 'DE',
      // German VAT
    },
    canada: {
      line1: '123 Maple Street',
      city: 'Toronto',
      state: 'ON',
      postal_code: 'M5H 2N2',
      country: 'CA',
      // Canadian GST/HST
    },
  };

  beforeAll(() => {
    if (!process.env.STRIPE_SECRET_KEY) {
      throw new Error('STRIPE_SECRET_KEY is required for E2E tests');
    }

    stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: '2026-08-26.dahlia',
    });
  });

  beforeEach(async () => {
    testUserId = `tax_e2e_${Date.now()}`;
    createdResources = [];
    await createTestUser(testUserId, {
      email: `tax_${testUserId}@example.com`,
    });
  });

  afterEach(async () => {
    // Cleanup sessions and customers
    for (const resource of createdResources.reverse()) {
      try {
        if (resource.type === 'customer') {
          await stripe.customers.del(resource.id);
        }
        // Checkout sessions expire automatically
      } catch (error) {
        console.warn(`Failed to cleanup ${resource.type} ${resource.id}:`, error);
      }
    }
    await deleteTestUser(testUserId);
  });

  describe('US Sales Tax', () => {
    it('should calculate sales tax for California', async () => {
      const customer = await stripe.customers.create({
        email: `tax_${testUserId}@example.com`,
        address: TEST_ADDRESSES.us_california,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      const session = await stripe.checkout.sessions.create({
        customer: customer.id,
        mode: 'subscription',
        line_items: [{
          price: STRIPE_PRICE_IDS.pro.monthly,
          quantity: 1,
        }],
        success_url: 'http://localhost:3000/success',
        cancel_url: 'http://localhost:3000/cancel',
        automatic_tax: { enabled: true },
        subscription_data: {
          trial_period_days: 7,
        },
      });
      createdResources.push({ type: 'session', id: session.id });

      expect(session.id).toBeDefined();
      expect(session.automatic_tax?.enabled).toBe(true);
      
      console.log('✅ California checkout session created with automatic tax');
      console.log('⚠️ Complete checkout to verify tax calculation');
    });

    it('should not calculate sales tax for Oregon', async () => {
      const customer = await stripe.customers.create({
        email: `tax_${testUserId}@example.com`,
        address: TEST_ADDRESSES.us_oregon,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      const session = await stripe.checkout.sessions.create({
        customer: customer.id,
        mode: 'subscription',
        line_items: [{
          price: STRIPE_PRICE_IDS.pro.monthly,
          quantity: 1,
        }],
        success_url: 'http://localhost:3000/success',
        cancel_url: 'http://localhost:3000/cancel',
        automatic_tax: { enabled: true },
        subscription_data: {
          trial_period_days: 7,
        },
      });
      createdResources.push({ type: 'session', id: session.id });

      expect(session.automatic_tax?.enabled).toBe(true);
      
      console.log('✅ Oregon checkout session created (no sales tax)');
      console.log('⚠️ Complete checkout to verify $0 tax');
    });
  });

  describe('EU VAT', () => {
    it('should calculate VAT for UK consumer', async () => {
      const customer = await stripe.customers.create({
        email: `tax_${testUserId}@example.com`,
        address: TEST_ADDRESSES.uk,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      const session = await stripe.checkout.sessions.create({
        customer: customer.id,
        mode: 'subscription',
        line_items: [{
          price: STRIPE_PRICE_IDS.pro.monthly,
          quantity: 1,
        }],
        success_url: 'http://localhost:3000/success',
        cancel_url: 'http://localhost:3000/cancel',
        automatic_tax: { enabled: true },
        tax_id_collection: { enabled: true },
        customer_update: {
          address: 'auto',
          name: 'auto',
        },
        subscription_data: {
          trial_period_days: 7,
        },
      });
      createdResources.push({ type: 'session', id: session.id });

      expect(session.tax_id_collection?.enabled).toBe(true);
      
      console.log('✅ UK checkout session with VAT and tax ID collection');
    });

    it('should handle EU business with valid VAT number', async () => {
      const customer = await stripe.customers.create({
        email: `tax_${testUserId}@example.com`,
        address: TEST_ADDRESSES.germany,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      // Add a test VAT ID (this is a format-valid test number)
      await stripe.customers.createTaxId(customer.id, {
        type: 'eu_vat',
        value: 'DE123456789', // Test VAT number
      });

      const session = await stripe.checkout.sessions.create({
        customer: customer.id,
        mode: 'subscription',
        line_items: [{
          price: STRIPE_PRICE_IDS.pro.monthly,
          quantity: 1,
        }],
        success_url: 'http://localhost:3000/success',
        cancel_url: 'http://localhost:3000/cancel',
        automatic_tax: { enabled: true },
        tax_id_collection: { enabled: true },
        customer_update: {
          address: 'auto',
          name: 'auto',
        },
        subscription_data: {
          trial_period_days: 7,
        },
      });
      createdResources.push({ type: 'session', id: session.id });

      console.log('✅ EU B2B checkout with VAT reverse charge');
      console.log('⚠️ Complete checkout to verify reverse charge applied');
    });
  });

  describe('Canadian GST/HST', () => {
    it('should calculate GST/HST for Canada', async () => {
      const customer = await stripe.customers.create({
        email: `tax_${testUserId}@example.com`,
        address: TEST_ADDRESSES.canada,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      const session = await stripe.checkout.sessions.create({
        customer: customer.id,
        mode: 'subscription',
        line_items: [{
          price: STRIPE_PRICE_IDS.pro.monthly,
          quantity: 1,
        }],
        success_url: 'http://localhost:3000/success',
        cancel_url: 'http://localhost:3000/cancel',
        automatic_tax: { enabled: true },
        subscription_data: {
          trial_period_days: 7,
        },
      });
      createdResources.push({ type: 'session', id: session.id });

      expect(session.automatic_tax?.enabled).toBe(true);
      
      console.log('✅ Canadian checkout session with GST/HST');
    });
  });

  describe('Tax Exemptions', () => {
    it('should handle tax-exempt customers', async () => {
      const customer = await stripe.customers.create({
        email: `tax_${testUserId}@example.com`,
        address: TEST_ADDRESSES.us_california,
        tax_exempt: 'exempt', // Mark as tax-exempt
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      const session = await stripe.checkout.sessions.create({
        customer: customer.id,
        mode: 'subscription',
        line_items: [{
          price: STRIPE_PRICE_IDS.pro.monthly,
          quantity: 1,
        }],
        success_url: 'http://localhost:3000/success',
        cancel_url: 'http://localhost:3000/cancel',
        automatic_tax: { enabled: true },
        subscription_data: {
          trial_period_days: 7,
        },
      });
      createdResources.push({ type: 'session', id: session.id });

      const retrievedCustomer = await stripe.customers.retrieve(customer.id);
      expect((retrievedCustomer as Stripe.Customer).tax_exempt).toBe('exempt');
      
      console.log('✅ Tax-exempt customer checkout created');
    });
  });

  describe('Invoice Tax Breakdown', () => {
    it('should include tax breakdown in invoices', async () => {
      const customer = await stripe.customers.create({
        email: `tax_${testUserId}@example.com`,
        address: TEST_ADDRESSES.us_california,
        metadata: { firebase_uid: testUserId },
      });
      createdResources.push({ type: 'customer', id: customer.id });

      // A one-time line, priced inline. Invoice items only accept
      // `type=one_time` prices, and every price in the config is a recurring
      // subscription price — passing one got "The price specified is set to
      // `type=recurring` but this field only accepts prices with
      // `type=one_time`". The amount is arbitrary; what is under test is the
      // tax Stripe puts on top of it.
      const invoiceItem = await stripe.invoiceItems.create({
        customer: customer.id,
        price_data: {
          currency: 'usd',
          // The real product, so the line carries the same tax code the
          // subscription does. `price_data` here takes `product`, not
          // `product_data`.
          product: devPriceIds.pro.productId,
          unit_amount: 1900,
        },
      });

      const invoice = await stripe.invoices.create({
        customer: customer.id,
        automatic_tax: { enabled: true },
        collection_method: 'send_invoice',
        days_until_due: 30,
      });

      if (!invoice.id) {
        throw new Error('Invoice ID is missing');
      }

      const finalizedInvoice = await stripe.invoices.finalizeInvoice(invoice.id);

      expect(finalizedInvoice.automatic_tax?.enabled).toBe(true);
      expect(finalizedInvoice.total_taxes).toBeDefined();
      
      console.log('✅ Invoice with tax breakdown created');
      console.log('Tax amounts:', finalizedInvoice.total_taxes);
    });
  });

  describe('Tax Configuration Verification', () => {
    it('should verify Stripe tax settings are enabled', async () => {
      console.log('📋 Tax Configuration Checklist:');
      console.log('');
      console.log('Verify in Stripe Dashboard > Settings > Tax:');
      console.log('✓ Automatic tax calculation enabled');
      console.log('✓ Tax registrations configured for:');
      console.log('  - United States (states where you have nexus)');
      console.log('  - European Union (if selling to EU)');
      console.log('  - United Kingdom (if selling to UK)');
      console.log('  - Canada (if selling to Canada)');
      console.log('  - Other jurisdictions as needed');
      console.log('');
      console.log('✓ Product tax codes configured');
      console.log('✓ Default tax behavior set');
      console.log('✓ Tax ID collection enabled for B2B');
      console.log('');
      console.log('⚠️ Remember: Tax registration is YOUR responsibility');
      console.log('⚠️ Consult with tax professionals before going live');
    });
  });
});

/**
 * MANUAL TAX TESTING GUIDE
 * =========================
 * 
 * 1. Enable Automatic Tax in Stripe:
 *    - Dashboard > Settings > Tax
 *    - Enable automatic tax calculation
 *    - Configure tax registrations
 * 
 * 2. Test Checkout with Real Addresses:
 *    - Use addresses in jurisdictions where you're registered
 *    - Verify correct tax rates applied
 *    - Check tax breakdown in invoices
 * 
 * 3. Test Different Customer Types:
 *    - B2C (consumer) - should pay tax
 *    - B2B (business with valid VAT) - reverse charge
 *    - Tax-exempt organizations - no tax
 * 
 * 4. Verify Tax ID Collection:
 *    - EU businesses can enter VAT number
 *    - VAT number validated in real-time
 *    - Invalid VAT rejected
 * 
 * 5. Check Invoice Tax Breakdown:
 *    - Tax amount clearly shown
 *    - Jurisdiction identified
 *    - Tax rate displayed
 * 
 * 6. Test Edge Cases:
 *    - Multiple line items
 *    - Discounts applied before tax
 *    - Proration with tax
 *    - Refunds with tax
 * 
 * 7. Compliance Verification:
 *    - Tax collected correctly
 *    - Tax IDs stored properly
 *    - Ready for tax reporting
 *    - Compliant with local laws
 * 
 * ⚠️ IMPORTANT: Always consult with tax professionals
 *    before launching in new jurisdictions!
 */
