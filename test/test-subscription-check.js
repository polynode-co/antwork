#!/usr/bin/env node

/**
 * Test script to verify subscription checking logic
 * Run with: node scripts/test-subscription-check.js
 */

// Load environment variables from .env file
require('dotenv').config({ path: './.env' });

const { SubscriptionService } = require('../src/services/subscriptionService');

async function testSubscriptionCheck() {
  console.log('🧪 Testing Subscription Check Logic...\n');

  try {
    // Test 1: Check subscription for a test user
    console.log('1. Testing subscription retrieval...');
    const testUserId = 'test_user_subscription_check';
    
    const subscription = await SubscriptionService.getUserSubscription(testUserId);
    console.log('✅ Subscription result:', subscription);
    
    if (subscription) {
      console.log('   Tier:', subscription.tier);
      console.log('   Status:', subscription.status);
      console.log('   Customer ID:', subscription.stripeCustomerId);
      console.log('   Subscription ID:', subscription.stripeSubscriptionId);
    } else {
      console.log('   No subscription found');
    }

    // Test 2: Check current tier
    console.log('\n2. Testing current tier...');
    const currentTier = await SubscriptionService.getCurrentTier(testUserId);
    console.log('✅ Current tier:', currentTier);

    // Test 3: Test subscription limits
    console.log('\n3. Testing subscription limits...');
    const limits = SubscriptionService.getSubscriptionLimits(currentTier);
    console.log('✅ Limits for tier:', currentTier);
    console.log('   Max workspaces:', limits.maxWorkspaces);
    console.log('   Has advanced analytics:', limits.hasAdvancedAnalytics);

    // Test 4: Test access control
    console.log('\n4. Testing access control...');
    const hasAccess = await SubscriptionService.hasAccess(testUserId, 'hasAdvancedAnalytics');
    console.log('✅ Has advanced analytics access:', hasAccess);

    const canCreateWorkspace = await SubscriptionService.canCreateWorkspace(testUserId, 0);
    console.log('✅ Can create workspace:', canCreateWorkspace);

    console.log('\n🎉 All subscription check tests completed!');

  } catch (error) {
    console.error('❌ Test failed:', error);
    process.exit(1);
  }
}

// Run the test
testSubscriptionCheck(); 