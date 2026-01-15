import Stripe from 'stripe';

/**
 * Test utilities for Stripe operations
 */

// Mock Stripe instance for testing
export function createMockStripe(): Stripe {
  return new Stripe('sk_test_mock_key', {
    apiVersion: '2025-07-30.basil',
  });
}

/**
 * Create a mock webhook event
 */
export function createMockWebhookEvent<T extends Stripe.Event.Data.Object>(
  type: string,
  data: T
): Stripe.Event {
  return {
    id: `evt_test_${Date.now()}`,
    object: 'event',
    api_version: '2025-07-30.basil',
    created: Math.floor(Date.now() / 1000),
    data: {
      object: data as unknown as Stripe.Event.Data.Object,
      previous_attributes: {},
    },
    livemode: false,
    pending_webhooks: 0,
    request: {
      id: `req_test_${Date.now()}`,
      idempotency_key: null,
    },
    type: type as Stripe.Event.Type,
  } as Stripe.Event;
}

/**
 * Create a mock Stripe customer
 */
export function createMockCustomer(
  overrides?: Partial<Stripe.Customer>
): Stripe.Customer {
  return {
    id: `cus_test_${Date.now()}`,
    object: 'customer',
    address: null,
    balance: 0,
    created: Math.floor(Date.now() / 1000),
    currency: 'usd',
    default_source: null,
    delinquent: false,
    description: null,
    discount: null,
    email: 'test@example.com',
    invoice_prefix: null,
    invoice_settings: {
      custom_fields: null,
      default_payment_method: null,
      footer: null,
      rendering_options: null,
    },
    livemode: false,
    metadata: {
      firebase_uid: 'test_user_123',
      user_id: 'test_user_123',
    },
    name: 'Test User',
    next_invoice_sequence: 1,
    phone: null,
    preferred_locales: [],
    shipping: null,
    tax_exempt: 'none',
    test_clock: null,
    ...overrides,
  } as Stripe.Customer;
}

/**
 * Create a mock Stripe subscription
 */
export function createMockSubscription(
  overrides?: Partial<Stripe.Subscription> & { current_period_start?: number; current_period_end?: number }
): Stripe.Subscription {
  const now = Math.floor(Date.now() / 1000);
  const periodEnd = now + 30 * 24 * 60 * 60; // 30 days from now

  return {
    id: `sub_test_${Date.now()}`,
    object: 'subscription',
    application: null,
    application_fee_percent: null,
    automatic_tax: {
      enabled: true,
      liability: null,
    },
    billing_cycle_anchor: now,
    billing_thresholds: null,
    cancel_at: null,
    cancel_at_period_end: false,
    canceled_at: null,
    collection_method: 'charge_automatically',
    created: now,
    currency: 'usd',
    current_period_end: periodEnd,
    current_period_start: now,
    customer: `cus_test_${Date.now()}`,
    days_until_due: null,
    default_payment_method: null,
    default_source: null,
    default_tax_rates: [],
    description: null,
    discount: null,
    ended_at: null,
    items: {
      object: 'list',
      data: [
        {
          id: `si_test_${Date.now()}`,
          object: 'subscription_item',
          billing_thresholds: null,
          created: now,
          metadata: {},
          price: {
            id: 'price_test_starter_monthly',
            object: 'price',
            active: true,
            billing_scheme: 'per_unit',
            created: now,
            currency: 'usd',
            custom_unit_amount: null,
            livemode: false,
            lookup_key: null,
            metadata: {},
            nickname: null,
            product: 'prod_test_starter',
            recurring: {
              aggregate_usage: null,
              interval: 'month',
              interval_count: 1,
              trial_period_days: null,
              usage_type: 'licensed',
            },
            tax_behavior: 'exclusive',
            tiers_mode: null,
            transform_quantity: null,
            type: 'recurring',
            unit_amount: 2900,
            unit_amount_decimal: '2900',
          },
          quantity: 1,
          subscription: `sub_test_${Date.now()}`,
          tax_rates: [],
        },
      ],
      has_more: false,
      url: '',
    },
    latest_invoice: null,
    livemode: false,
    metadata: {
      firebase_uid: 'test_user_123',
    },
    next_pending_invoice_item_invoice: null,
    on_behalf_of: null,
    pause_collection: null,
    payment_settings: {
      payment_method_options: null,
      payment_method_types: null,
      save_default_payment_method: null,
    },
    pending_invoice_item_interval: null,
    pending_setup_intent: null,
    pending_update: null,
    schedule: null,
    start_date: now,
    status: 'active',
    test_clock: null,
    transfer_data: null,
    trial_end: null,
    trial_start: null,
    ...overrides,
  } as Stripe.Subscription;
}

/**
 * Create a mock checkout session
 */
export function createMockCheckoutSession(
  overrides?: Partial<Stripe.Checkout.Session>
): Stripe.Checkout.Session {
  return {
    id: `cs_test_${Date.now()}`,
    object: 'checkout.session',
    after_expiration: null,
    allow_promotion_codes: true,
    amount_subtotal: 2900,
    amount_total: 2900,
    automatic_tax: {
      enabled: true,
      status: 'complete',
    },
    billing_address_collection: 'required',
    cancel_url: 'http://localhost:3000/#pricing?canceled=true',
    client_reference_id: null,
    client_secret: null,
    consent: null,
    consent_collection: null,
    created: Math.floor(Date.now() / 1000),
    currency: 'usd',
    currency_conversion: null,
    custom_fields: [],
    custom_text: {
      shipping_address: null,
      submit: null,
      terms_of_service_acceptance: null,
    },
    customer: `cus_test_${Date.now()}`,
    customer_creation: 'always',
    customer_details: {
      address: null,
      email: 'test@example.com',
      name: 'Test User',
      phone: null,
      tax_exempt: 'none',
      tax_ids: [],
    },
    customer_email: 'test@example.com',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    invoice: null,
    invoice_creation: null,
    livemode: false,
    locale: null,
    metadata: {
      firebase_uid: 'test_user_123',
    },
    mode: 'subscription',
    payment_intent: null,
    payment_link: null,
    payment_method_collection: 'if_required',
    payment_method_options: null,
    payment_method_types: ['card'],
    payment_status: 'paid',
    phone_number_collection: {
      enabled: false,
    },
    recovered_from: null,
    saved_payment_method_options: null,
    setup_intent: null,
    shipping_address_collection: null,
    shipping_cost: null,
    shipping_details: null,
    shipping_options: [],
    status: 'complete',
    submit_type: null,
    subscription: `sub_test_${Date.now()}`,
    success_url: 'http://localhost:3000/home?success=true',
    total_details: {
      amount_discount: 0,
      amount_shipping: 0,
      amount_tax: 0,
    },
    ui_mode: 'hosted',
    url: `https://checkout.stripe.com/c/pay/cs_test_${Date.now()}`,
    ...overrides,
  } as Stripe.Checkout.Session;
}

/**
 * Create a mock invoice
 */
export function createMockInvoice(
  overrides?: Partial<Stripe.Invoice> & { subscription?: string }
): Stripe.Invoice {
  const now = Math.floor(Date.now() / 1000);
  return {
    id: `in_test_${Date.now()}`,
    object: 'invoice',
    account_country: 'US',
    account_name: null,
    account_tax_ids: null,
    amount_due: 2900,
    amount_paid: 2900,
    amount_remaining: 0,
    application: null,
    application_fee_amount: null,
    attempt_count: 1,
    attempted: true,
    auto_advance: true,
    automatic_tax: {
      enabled: true,
      status: 'complete',
    },
    billing_reason: 'subscription_create',
    charge: `ch_test_${Date.now()}`,
    collection_method: 'charge_automatically',
    created: now,
    currency: 'usd',
    custom_fields: null,
    customer: `cus_test_${Date.now()}`,
    customer_address: null,
    customer_email: 'test@example.com',
    customer_name: 'Test User',
    customer_phone: null,
    customer_shipping: null,
    customer_tax_exempt: 'none',
    customer_tax_ids: [],
    default_payment_method: null,
    default_source: null,
    default_tax_rates: [],
    description: null,
    discount: null,
    discounts: [],
    due_date: null,
    effective_at: now,
    ending_balance: 0,
    footer: null,
    from_invoice: null,
    hosted_invoice_url: null,
    invoice_pdf: null,
    last_finalization_error: null,
    latest_revision: null,
    lines: {
      object: 'list',
      data: [],
      has_more: false,
      url: '',
    },
    livemode: false,
    metadata: {},
    next_payment_attempt: null,
    number: null,
    on_behalf_of: null,
    paid: true,
    paid_out_of_band: false,
    payment_intent: `pi_test_${Date.now()}`,
    payment_settings: {
      default_mandate: null,
      payment_method_options: null,
      payment_method_types: null,
    },
    period_end: now + 30 * 24 * 60 * 60,
    period_start: now,
    post_payment_credit_notes_amount: 0,
    pre_payment_credit_notes_amount: 0,
    quote: null,
    receipt_number: null,
    rendering: null,
    rendering_options: null,
    shipping_cost: null,
    shipping_details: null,
    starting_balance: 0,
    statement_descriptor: null,
    status: 'paid',
    status_transitions: {
      finalized_at: now,
      marked_uncollectible_at: null,
      paid_at: now,
      voided_at: null,
    },
    subscription: overrides?.subscription || `sub_test_${Date.now()}`,
    subscription_details: null,
    subtotal: 2900,
    subtotal_excluding_tax: 2900,
    tax: null,
    test_clock: null,
    total: 2900,
    total_breakdown: {
      discounts: [],
      recurring: {
        amount: 2900,
        invoice_items: [],
      },
      tax: [],
    },
    total_discount_amounts: [],
    total_excluding_tax: 2900,
    total_tax_amounts: [],
    transfer_data: null,
    webhooks_delivered_at: now,
    ...overrides,
  } as Stripe.Invoice;
}

/**
 * Get staging price IDs for testing
 */
export function getStagingPriceIds(): Record<string, string> {
  // These should match your staging price IDs
  return {
    starter_monthly: 'price_1ScObhAwwjzkYRxRAqvtCZG7',
    starter_yearly: 'price_1ScObhAwwjzkYRxRlF1P7QzS',
    growth_monthly: 'price_1ScObhAwwjzkYRxR4DT2Lmgk',
    growth_yearly: 'price_1ScObhAwwjzkYRxRFXGJyJK9',
    business_monthly: 'price_1ScObhAwwjzkYRxRdWNZSWNl',
    business_yearly: 'price_1ScObhAwwjzkYRxRbU9rpVXN',
    agency_monthly: 'price_1ScObhAwwjzkYRxRN1CWV6U0',
    agency_yearly: 'price_1ScObhAwwjzkYRxRIIi80iCr',
  };
}

/**
 * Generate a webhook signature for testing
 */
export function generateWebhookSignature(
  payload: string,
  secret: string
): string {
  // In real tests, you'd use Stripe's webhook signature generation
  // For testing, we'll use a simple mock signature
  return `t=${Math.floor(Date.now() / 1000)},v1=mock_signature`;
}

/**
 * Create a Stripe Response wrapper with lastResponse property
 */
export function createStripeResponse<T>(data: T): T & { lastResponse: { headers: Record<string, string>; requestId: string; statusCode: number } } {
  return {
    ...data,
    lastResponse: {
      headers: {},
      requestId: `req_${Date.now()}`,
      statusCode: 200,
    },
  } as T & { lastResponse: { headers: Record<string, string>; requestId: string; statusCode: number } };
}
