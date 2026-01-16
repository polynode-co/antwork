#!/usr/bin/env node

/**
 * Cleanup Duplicate Subscriptions Script
 * 
 * This script finds and cancels duplicate active subscriptions in Stripe.
 * It keeps the most recent subscription for each customer and cancels all others.
 * 
 * Usage:
 *   node scripts/cleanup-duplicate-subscriptions.js [--dry-run] [--email=EMAIL]
 * 
 * Options:
 *   --dry-run    Show what would be canceled without actually canceling
 *   --email      Only process subscriptions for this specific email address
 */

// Try loading from multiple env files
require('dotenv').config({ path: '.env.local' });
require('dotenv').config({ path: '.env' });

const Stripe = require('stripe');

if (!process.env.STRIPE_SECRET_KEY) {
  console.error('❌ STRIPE_SECRET_KEY not found in environment');
  console.error('   Please ensure STRIPE_SECRET_KEY is set in .env or .env.local');
  console.error('   Current working directory:', process.cwd());
  process.exit(1);
}

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2025-07-30.basil',
});

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');
const emailFilter = args.find(arg => arg.startsWith('--email='))?.split('=')[1];

async function findDuplicateSubscriptions() {
  console.log('🔍 Searching for customers with multiple active subscriptions...\n');
  
  const customersWithDuplicates = new Map();
  let hasMore = true;
  let startingAfter = undefined;
  let totalCustomers = 0;
  
  while (hasMore) {
    const customers = await stripe.customers.list({
      limit: 100,
      starting_after: startingAfter,
      ...(emailFilter && { email: emailFilter })
    });
    
    totalCustomers += customers.data.length;
    
    for (const customer of customers.data) {
      // Get all active or trialing subscriptions for this customer
      const subscriptions = await stripe.subscriptions.list({
        customer: customer.id,
        status: 'active',
        limit: 100,
      });
      
      const trialingSubscriptions = await stripe.subscriptions.list({
        customer: customer.id,
        status: 'trialing',
        limit: 100,
      });
      
      const allActiveSubscriptions = [
        ...subscriptions.data,
        ...trialingSubscriptions.data
      ];
      
      if (allActiveSubscriptions.length > 1) {
        customersWithDuplicates.set(customer.id, {
          customer,
          subscriptions: allActiveSubscriptions
        });
      }
    }
    
    hasMore = customers.has_more;
    if (hasMore && customers.data.length > 0) {
      startingAfter = customers.data[customers.data.length - 1].id;
    }
    
    // Show progress
    process.stdout.write(`\rProcessed ${totalCustomers} customers...`);
  }
  
  console.log('\n');
  return customersWithDuplicates;
}

function formatDate(timestamp) {
  return new Date(timestamp * 1000).toISOString().split('T')[0];
}

function getPlanFromPriceId(priceId) {
  // You can expand this based on your price IDs
  const priceMappings = {
    // Add your price IDs here
  };
  
  return priceMappings[priceId] || priceId;
}

async function cleanupDuplicates(customersWithDuplicates) {
  const report = {
    totalCustomers: customersWithDuplicates.size,
    totalSubscriptionsCanceled: 0,
    totalSubscriptionsKept: 0,
    details: []
  };
  
  console.log(`Found ${customersWithDuplicates.size} customers with multiple active subscriptions\n`);
  console.log('='.repeat(80));
  
  for (const [customerId, data] of customersWithDuplicates) {
    const { customer, subscriptions } = data;
    
    console.log(`\n👤 Customer: ${customer.email || 'No email'} (${customerId})`);
    console.log(`   Found ${subscriptions.length} active subscriptions:`);
    
    // Sort subscriptions by creation date (newest first)
    const sortedSubscriptions = subscriptions.sort((a, b) => b.created - a.created);
    
    // Keep the newest subscription
    const subscriptionToKeep = sortedSubscriptions[0];
    const subscriptionsToCancel = sortedSubscriptions.slice(1);
    
    console.log(`\n   ✅ KEEPING (most recent):`);
    console.log(`      - ID: ${subscriptionToKeep.id}`);
    console.log(`      - Plan: ${getPlanFromPriceId(subscriptionToKeep.items.data[0]?.price?.id)}`);
    console.log(`      - Status: ${subscriptionToKeep.status}`);
    console.log(`      - Created: ${formatDate(subscriptionToKeep.created)}`);
    console.log(`      - Amount: ${subscriptionToKeep.items.data[0]?.price?.unit_amount / 100} ${subscriptionToKeep.items.data[0]?.price?.currency?.toUpperCase()}`);
    
    console.log(`\n   🗑️  CANCELING (${subscriptionsToCancel.length} older):`);
    
    const customerReport = {
      email: customer.email,
      customerId: customerId,
      kept: {
        id: subscriptionToKeep.id,
        plan: getPlanFromPriceId(subscriptionToKeep.items.data[0]?.price?.id),
        status: subscriptionToKeep.status,
        created: formatDate(subscriptionToKeep.created)
      },
      canceled: []
    };
    
    for (const subscription of subscriptionsToCancel) {
      console.log(`      - ID: ${subscription.id}`);
      console.log(`        Plan: ${getPlanFromPriceId(subscription.items.data[0]?.price?.id)}`);
      console.log(`        Status: ${subscription.status}`);
      console.log(`        Created: ${formatDate(subscription.created)}`);
      console.log(`        Amount: ${subscription.items.data[0]?.price?.unit_amount / 100} ${subscription.items.data[0]?.price?.currency?.toUpperCase()}`);
      
      if (!isDryRun) {
        try {
          await stripe.subscriptions.cancel(subscription.id);
          console.log(`        ✅ Canceled successfully`);
          report.totalSubscriptionsCanceled++;
          
          customerReport.canceled.push({
            id: subscription.id,
            plan: getPlanFromPriceId(subscription.items.data[0]?.price?.id),
            status: subscription.status,
            created: formatDate(subscription.created)
          });
        } catch (error) {
          console.log(`        ❌ Error: ${error.message}`);
        }
      } else {
        console.log(`        [DRY RUN - would cancel]`);
        report.totalSubscriptionsCanceled++;
        
        customerReport.canceled.push({
          id: subscription.id,
          plan: getPlanFromPriceId(subscription.items.data[0]?.price?.id),
          status: subscription.status,
          created: formatDate(subscription.created)
        });
      }
    }
    
    report.totalSubscriptionsKept++;
    report.details.push(customerReport);
    console.log('');
  }
  
  return report;
}

async function main() {
  console.log('\n🔧 Duplicate Subscription Cleanup Tool\n');
  
  if (isDryRun) {
    console.log('⚠️  DRY RUN MODE - No subscriptions will be canceled\n');
  } else {
    console.log('⚠️  LIVE MODE - Subscriptions WILL be canceled\n');
  }
  
  if (emailFilter) {
    console.log(`📧 Filtering by email: ${emailFilter}\n`);
  }
  
  const customersWithDuplicates = await findDuplicateSubscriptions();
  
  if (customersWithDuplicates.size === 0) {
    console.log('✅ No duplicate subscriptions found!');
    return;
  }
  
  const report = await cleanupDuplicates(customersWithDuplicates);
  
  console.log('\n' + '='.repeat(80));
  console.log('\n📊 SUMMARY');
  console.log('='.repeat(80));
  console.log(`Customers with duplicates: ${report.totalCustomers}`);
  console.log(`Subscriptions kept: ${report.totalSubscriptionsKept}`);
  console.log(`Subscriptions canceled: ${report.totalSubscriptionsCanceled}`);
  
  if (isDryRun) {
    console.log('\n⚠️  This was a DRY RUN. Run without --dry-run to actually cancel subscriptions.');
  } else {
    console.log('\n✅ Cleanup complete!');
  }
  
  // Save detailed report to file
  const fs = require('fs');
  const reportPath = `./duplicate-subscriptions-report-${Date.now()}.json`;
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`\n📄 Detailed report saved to: ${reportPath}`);
}

main()
  .then(() => process.exit(0))
  .catch(error => {
    console.error('\n❌ Error:', error);
    process.exit(1);
  });
