#!/usr/bin/env node

/**
 * Cleanup Test Data
 * 
 * Removes all test data created during Stripe testing:
 * - Cancels test subscriptions in Stripe
 * - Deletes test customers from Stripe
 * - Removes test users from Firebase Auth
 * - Deletes test documents from Firestore
 * 
 * Usage:
 *   NEXT_PUBLIC_ENV=stg node test/staging/cleanup-test-data.js
 * 
 * WARNING: This will delete all test data. Use with caution!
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

async function cleanupTestData() {
  console.log('🧹 Cleaning Up Test Data\n');
  console.log('⚠️  WARNING: This will delete all test data!\n');
  console.log('='.repeat(70));

  const readline = require('readline');
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question('Are you sure you want to delete all test data? (yes/no): ', async (answer) => {
      if (answer.toLowerCase() !== 'yes') {
        console.log('\n❌ Cleanup cancelled');
        rl.close();
        resolve();
        return;
      }

      try {
        // Step 1: Cancel and delete subscriptions
        console.log('\n📋 Step 1: Canceling test subscriptions...\n');
        
        const subscriptions = await stripe.subscriptions.list({ limit: 100 });
        const testSubscriptions = subscriptions.data.filter(sub => 
          sub.metadata?.test_user === 'true' || 
          sub.metadata?.firebase_uid?.includes('test_')
        );

        console.log(`Found ${testSubscriptions.length} test subscriptions`);

        for (const subscription of testSubscriptions) {
          try {
            if (subscription.status !== 'canceled') {
              await stripe.subscriptions.cancel(subscription.id);
              console.log(`   ✅ Canceled subscription: ${subscription.id}`);
            } else {
              console.log(`   ⚠️  Subscription already canceled: ${subscription.id}`);
            }
          } catch (error) {
            console.log(`   ⚠️  Error canceling ${subscription.id}: ${error.message}`);
          }
        }

        // Step 2: Delete test customers
        console.log('\n📋 Step 2: Deleting test customers...\n');
        
        const customers = await stripe.customers.list({ limit: 100 });
        const testCustomers = customers.data.filter(customer => 
          customer.metadata?.test_user === 'true' ||
          customer.email?.includes('test_') ||
          customer.email?.includes('@test.')
        );

        console.log(`Found ${testCustomers.length} test customers`);

        for (const customer of testCustomers) {
          try {
            await stripe.customers.del(customer.id);
            console.log(`   ✅ Deleted customer: ${customer.id} (${customer.email})`);
          } catch (error) {
            console.log(`   ⚠️  Error deleting ${customer.id}: ${error.message}`);
          }
        }

        // Step 3: Delete test users from Firebase Auth
        console.log('\n📋 Step 3: Deleting test users from Firebase Auth...\n');
        
        const listUsersResult = await admin.auth().listUsers(1000);
        const testUsers = listUsersResult.users.filter(user => 
          user.email?.includes('test_') || user.email?.includes('@test.')
        );

        console.log(`Found ${testUsers.length} test users`);

        for (const user of testUsers) {
          try {
            await admin.auth().deleteUser(user.uid);
            console.log(`   ✅ Deleted Firebase user: ${user.email}`);
          } catch (error) {
            console.log(`   ⚠️  Error deleting ${user.email}: ${error.message}`);
          }
        }

        // Step 4: Delete test documents from Firestore
        console.log('\n📋 Step 4: Deleting test documents from Firestore...\n');
        
        const usersSnapshot = await db.collection('users')
          .where('email', '>=', 'test_')
          .where('email', '<=', 'test_\uf8ff')
          .limit(100)
          .get();

        console.log(`Found ${usersSnapshot.size} test user documents`);

        const batch = db.batch();
        let batchCount = 0;

        for (const userDoc of usersSnapshot.docs) {
          batch.delete(userDoc.ref);
          batchCount++;

          if (batchCount >= 500) {
            await batch.commit();
            console.log(`   ✅ Deleted batch of ${batchCount} documents`);
            batchCount = 0;
          }
        }

        if (batchCount > 0) {
          await batch.commit();
          console.log(`   ✅ Deleted final batch of ${batchCount} documents`);
        }

        console.log('\n' + '='.repeat(70));
        console.log('\n✅ Cleanup Complete!\n');
        console.log(`   Canceled subscriptions: ${testSubscriptions.length}`);
        console.log(`   Deleted customers: ${testCustomers.length}`);
        console.log(`   Deleted Firebase users: ${testUsers.length}`);
        console.log(`   Deleted Firestore documents: ${usersSnapshot.size}\n`);

        rl.close();
        resolve();
      } catch (error) {
        console.error('❌ Error during cleanup:', error);
        rl.close();
        process.exit(1);
      }
    });
  });
}

// Run if executed directly
if (require.main === module) {
  cleanupTestData().catch((error) => {
    console.error('❌ Fatal error:', error);
    process.exit(1);
  });
}

module.exports = { cleanupTestData };
