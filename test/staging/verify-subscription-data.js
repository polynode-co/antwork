#!/usr/bin/env node

/**
 * Verify Subscription Data Consistency
 * 
 * Compares subscription data between Stripe and Firestore to ensure consistency.
 * Useful for detecting data synchronization issues.
 * 
 * Usage:
 *   NEXT_PUBLIC_ENV=stg node test/staging/verify-subscription-data.js [firebase_uid]
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '..', '..', '.env') });
const Stripe = require('stripe');
const admin = require('firebase-admin');

// Initialize Firebase Admin if not already initialized
if (!admin.apps.length) {
  try {
    admin.initializeApp({
      credential: admin.credential.applicationDefault(),
    });
  } catch (error) {
    console.error('❌ Error initializing Firebase Admin:', error.message);
    process.exit(1);
  }
}

if (!process.env.STRIPE_SECRET_KEY) {
  console.error('❌ STRIPE_SECRET_KEY environment variable is not set');
  process.exit(1);
}

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2025-07-30.basil',
});

const db = admin.firestore();

function formatDate(timestamp) {
  if (!timestamp) return 'N/A';
  if (timestamp.toDate) {
    return timestamp.toDate().toLocaleString();
  }
  if (timestamp instanceof Date) {
    return timestamp.toLocaleString();
  }
  return new Date(timestamp * 1000).toLocaleString();
}

async function verifyUserSubscription(firebaseUid) {
  console.log(`\n🔍 Verifying subscription data for user: ${firebaseUid}\n`);
  console.log('='.repeat(70));

  try {
    // Get user document from Firestore
    const userDoc = await db.collection('users').doc(firebaseUid).get();
    
    if (!userDoc.exists) {
      console.log('❌ User document not found in Firestore');
      return false;
    }

    const firestoreData = userDoc.data();
    console.log('\n📋 Firestore Data:');
    console.log(`   Plan: ${firestoreData.plan || 'N/A'}`);
    console.log(`   Subscription Status: ${firestoreData.subscriptionStatus || 'N/A'}`);
    console.log(`   Stripe Customer ID: ${firestoreData.stripeCustomerId || 'N/A'}`);
    console.log(`   Subscription ID: ${firestoreData.subscriptionId || 'N/A'}`);
    console.log(`   Current Period Start: ${formatDate(firestoreData.currentPeriodStart)}`);
    console.log(`   Current Period End: ${formatDate(firestoreData.currentPeriodEnd)}`);
    console.log(`   Trial End: ${formatDate(firestoreData.trialEnd)}`);
    console.log(`   AI Credits Used: ${firestoreData.aiCreditsUsed || 0}`);

    if (!firestoreData.stripeCustomerId) {
      console.log('\n⚠️  No Stripe customer ID found in Firestore');
      return false;
    }

    // Get customer from Stripe
    const customer = await stripe.customers.retrieve(firestoreData.stripeCustomerId);
    
    if (customer.deleted) {
      console.log('\n❌ Customer was deleted in Stripe');
      return false;
    }

    console.log('\n📋 Stripe Customer Data:');
    console.log(`   Customer ID: ${customer.id}`);
    console.log(`   Email: ${customer.email || 'N/A'}`);
    console.log(`   Metadata:`, customer.metadata);

    // Get subscriptions from Stripe
    const subscriptions = await stripe.subscriptions.list({
      customer: customer.id,
      limit: 10,
    });

    console.log(`\n📋 Stripe Subscriptions (${subscriptions.data.length}):`);

    if (subscriptions.data.length === 0) {
      console.log('   ⚠️  No subscriptions found in Stripe');
      
      if (firestoreData.subscriptionId) {
        console.log(`   ❌ Firestore has subscription ID but Stripe doesn't (orphaned)`);
        return false;
      }
      
      return true;
    }

    let hasActiveSubscription = false;
    let dataConsistent = true;

    subscriptions.data.forEach((subscription, index) => {
      console.log(`\n   Subscription ${index + 1}:`);
      console.log(`     ID: ${subscription.id}`);
      console.log(`     Status: ${subscription.status}`);
      console.log(`     Current Period Start: ${formatDate(subscription.current_period_start)}`);
      console.log(`     Current Period End: ${formatDate(subscription.current_period_end)}`);
      console.log(`     Trial End: ${formatDate(subscription.trial_end)}`);

      // Get price ID
      const priceId = subscription.items?.data?.[0]?.price?.id;
      console.log(`     Price ID: ${priceId || 'N/A'}`);

      if (subscription.status === 'active' || subscription.status === 'trialing') {
        hasActiveSubscription = true;

        // Compare with Firestore data
        if (firestoreData.subscriptionId === subscription.id) {
          console.log(`     ✅ Matches Firestore subscription ID`);

          // Verify status matches
          if (firestoreData.subscriptionStatus !== subscription.status) {
            console.log(`     ❌ Status mismatch: Firestore=${firestoreData.subscriptionStatus}, Stripe=${subscription.status}`);
            dataConsistent = false;
          } else {
            console.log(`     ✅ Status matches: ${subscription.status}`);
          }

          // Verify period dates match (within 1 second tolerance)
          const firestorePeriodStart = firestoreData.currentPeriodStart?.toDate?.() || firestoreData.currentPeriodStart;
          const stripePeriodStart = new Date(subscription.current_period_start * 1000);
          
          if (firestorePeriodStart && Math.abs(firestorePeriodStart.getTime() - stripePeriodStart.getTime()) > 1000) {
            console.log(`     ⚠️  Period start mismatch (may be acceptable)`);
          }
        } else {
          console.log(`     ⚠️  Subscription ID doesn't match Firestore`);
        }
      }
    });

    // Check for orphaned subscriptions
    if (firestoreData.subscriptionId) {
      const foundSubscription = subscriptions.data.find(
        sub => sub.id === firestoreData.subscriptionId
      );
      
      if (!foundSubscription) {
        console.log(`\n❌ Orphaned subscription: Firestore references ${firestoreData.subscriptionId} but it doesn't exist in Stripe`);
        dataConsistent = false;
      }
    }

    // Summary
    console.log('\n' + '='.repeat(70));
    console.log('\n📊 Verification Summary:\n');
    console.log(`   Has Active Subscription: ${hasActiveSubscription ? '✅' : '❌'}`);
    console.log(`   Data Consistency: ${dataConsistent ? '✅' : '❌'}`);
    
    if (!hasActiveSubscription && firestoreData.subscriptionStatus === 'active') {
      console.log(`   ⚠️  Firestore shows active but Stripe doesn't`);
    }

    return dataConsistent && hasActiveSubscription;

  } catch (error) {
    console.error('❌ Error verifying subscription data:', error.message);
    return false;
  }
}

async function verifyAllTestUsers() {
  console.log('🔍 Verifying All Test Users\n');
  console.log('='.repeat(70));

  try {
    // Get all users with Stripe customer IDs
    const usersSnapshot = await db.collection('users')
      .where('stripeCustomerId', '!=', null)
      .limit(50)
      .get();

    console.log(`\nFound ${usersSnapshot.size} users with Stripe customer IDs\n`);

    let consistentCount = 0;
    let inconsistentCount = 0;

    for (const userDoc of usersSnapshot.docs) {
      const firebaseUid = userDoc.id;
      const userData = userDoc.data();
      
      // Skip if not a test user
      if (!userData.email?.includes('test_') && !userData.email?.includes('@test.')) {
        continue;
      }

      const isConsistent = await verifyUserSubscription(firebaseUid);
      
      if (isConsistent) {
        consistentCount++;
      } else {
        inconsistentCount++;
      }
    }

    console.log('\n' + '='.repeat(70));
    console.log('\n📊 Overall Summary:\n');
    console.log(`   Consistent: ${consistentCount}`);
    console.log(`   Inconsistent: ${inconsistentCount}`);
    console.log(`   Total Verified: ${consistentCount + inconsistentCount}\n');

  } catch (error) {
    console.error('❌ Error verifying users:', error.message);
  }
}

// Run if executed directly
if (require.main === module) {
  const firebaseUid = process.argv[2];

  if (firebaseUid) {
    verifyUserSubscription(firebaseUid).then(success => {
      process.exit(success ? 0 : 1);
    });
  } else {
    verifyAllTestUsers().then(() => {
      process.exit(0);
    });
  }
}

module.exports = { verifyUserSubscription, verifyAllTestUsers };
