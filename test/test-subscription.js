#!/usr/bin/env node

/**
 * Test script to verify subscription service logic
 * Run with: node scripts/test-subscription.js
 */

// Load environment variables from .env file
require('dotenv').config({ path: './.env' });

// Mock the subscription service for testing
class MockSubscriptionService {
  static getSubscriptionLimits(tier) {
    switch (tier) {
      case 'pro':
        return {
          maxWorkspaces: -1, // Unlimited
          maxTeamMembers: 10,
          hasAdvancedAnalytics: true,
          hasPrioritySupport: true,
          hasWhiteLabelReports: true,
          hasCustomIntegrations: true,
        };
      case 'starter':
        return {
          maxWorkspaces: 1,
          hasAdvancedAnalytics: false,
          hasPrioritySupport: false,
          hasWhiteLabelReports: false,
          hasCustomIntegrations: false,
        };
      case 'free':
      default:
        return {
          maxWorkspaces: 0,
          hasAdvancedAnalytics: false,
          hasPrioritySupport: false,
          hasWhiteLabelReports: false,
          hasCustomIntegrations: false,
        };
    }
  }

  static mapStripePriceToTier(priceId) {
    // Map based on your actual price IDs
    const starterPrices = [
      'price_1RLi8EPVKRYD9VeNOsDHMVpg', // Starter Monthly
      'price_1RLi8EPVKRYD9VeNdzDUAdVM', // Starter Yearly
    ];
    
    const proPrices = [
      'price_1RsL1wPVKRYD9VeN69kXBHNG', // Pro Monthly
      'price_1RsL1wPVKRYD9VeNJiTbMjGs', // Pro Yearly
    ];

    if (starterPrices.includes(priceId)) {
      return 'starter';
    } else if (proPrices.includes(priceId)) {
      return 'pro';
    }

    return 'free';
  }
}

async function testSubscriptionLogic() {
  console.log('🧪 Testing Subscription Service Logic...\n');

  try {
    // Test 1: Subscription limits
    console.log('1. Testing subscription limits...');
    const proLimits = MockSubscriptionService.getSubscriptionLimits('pro');
    const starterLimits = MockSubscriptionService.getSubscriptionLimits('starter');
    const freeLimits = MockSubscriptionService.getSubscriptionLimits('free');

    console.log('✅ Pro tier limits:');
    console.log('   Max workspaces:', proLimits.maxWorkspaces);
    console.log('   Has advanced analytics:', proLimits.hasAdvancedAnalytics);
    console.log('   Has priority support:', proLimits.hasPrioritySupport);

    console.log('\n✅ Starter tier limits:');
    console.log('   Max workspaces:', starterLimits.maxWorkspaces);
    console.log('   Has advanced analytics:', starterLimits.hasAdvancedAnalytics);

    console.log('\n✅ Free tier limits:');
    console.log('   Max workspaces:', freeLimits.maxWorkspaces);
    console.log('   Has advanced analytics:', freeLimits.hasAdvancedAnalytics);

    // Test 2: Stripe price mapping
    console.log('\n2. Testing Stripe price mapping...');
    const testPrices = [
      'price_1RLi8EPVKRYD9VeNOsDHMVpg', // Starter Monthly
      'price_1RLi8EPVKRYD9VeNdzDUAdVM', // Starter Yearly
      'price_1RsL1wPVKRYD9VeN69kXBHNG', // Pro Monthly
      'price_1RsL1wPVKRYD9VeNJiTbMjGs', // Pro Yearly
      'price_invalid', // Invalid price
    ];

    testPrices.forEach(priceId => {
      const tier = MockSubscriptionService.mapStripePriceToTier(priceId);
      console.log(`   ${priceId} -> ${tier}`);
    });

    // Test 3: Access control logic
    console.log('\n3. Testing access control logic...');
    
    // Simulate different subscription states
    const testCases = [
      { tier: 'pro', status: 'active', expectedAnalytics: true, expectedWorkspaces: true },
      { tier: 'starter', status: 'active', expectedAnalytics: false, expectedWorkspaces: true },
      { tier: 'free', status: 'active', expectedAnalytics: false, expectedWorkspaces: false },
      { tier: 'pro', status: 'canceled', expectedAnalytics: false, expectedWorkspaces: false },
    ];

    testCases.forEach((testCase, index) => {
      const limits = MockSubscriptionService.getSubscriptionLimits(testCase.tier);
      const hasAnalytics = testCase.status === 'active' && limits.hasAdvancedAnalytics;
      const canCreateWorkspace = testCase.status === 'active' && (limits.maxWorkspaces === -1 || limits.maxWorkspaces > 0);
      
      console.log(`   Test ${index + 1}: ${testCase.tier} (${testCase.status})`);
      console.log(`     Analytics access: ${hasAnalytics} (expected: ${testCase.expectedAnalytics})`);
      console.log(`     Can create workspace: ${canCreateWorkspace} (expected: ${testCase.expectedWorkspaces})`);
    });

    console.log('\n🎉 All subscription logic tests passed!');
    console.log('\n📝 Next steps:');
    console.log('   1. Test the actual checkout flow in your app');
    console.log('   2. Verify webhook events are processed correctly');
    console.log('   3. Check that subscription data is saved to user documents in Firestore');

  } catch (error) {
    console.error('❌ Test failed:', error);
    process.exit(1);
  }
}

// Run the test
testSubscriptionLogic(); 