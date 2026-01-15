#!/usr/bin/env node

/**
 * Prepare Test Data for Staging Stripe Testing
 * 
 * Creates test users in Firebase Auth and generates test Stripe customers
 * for manual testing scenarios.
 * 
 * Usage:
 *   NEXT_PUBLIC_ENV=stg node test/staging/prepare-test-data.js
 * 
 * Prerequisites:
 *   - Firebase Admin SDK credentials configured
 *   - STRIPE_SECRET_KEY set in environment (staging/test mode)
 *   - Firebase project initialized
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
    console.log('💡 Make sure Firebase Admin credentials are configured');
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

async function createTestUser(email, password = 'example-password') {
  try {
    const userRecord = await admin.auth().createUser({
      email,
      emailVerified: true,
      password,
      displayName: `Test User ${Date.now()}`,
    });

    console.log(`✅ Created Firebase user: ${userRecord.uid}`);
    console.log(`   Email: ${email}`);
    console.log(`   Password: ${password}`);

    return userRecord;
  } catch (error) {
    if (error.code === 'auth/email-already-exists') {
      console.log(`⚠️  User already exists: ${email}`);
      const userRecord = await admin.auth().getUserByEmail(email);
      return userRecord;
    }
    throw error;
  }
}

async function createStripeCustomer(firebaseUid, email, name) {
  try {
    const customer = await stripe.customers.create({
      email,
      name,
      metadata: {
        firebase_uid: firebaseUid,
        user_id: firebaseUid,
        test_user: 'true',
      },
    });

    console.log(`✅ Created Stripe customer: ${customer.id}`);
    
    // Save customer ID to Firestore
    await db.collection('users').doc(firebaseUid).set({
      uid: firebaseUid,
      email,
      stripeCustomerId: customer.id,
      updatedAt: admin.firestore.Timestamp.now(),
    }, { merge: true });

    return customer;
  } catch (error) {
    if (error.code === 'resource_already_exists') {
      console.log(`⚠️  Stripe customer already exists for: ${email}`);
      // Try to find existing customer
      const customers = await stripe.customers.list({ email, limit: 1 });
      if (customers.data.length > 0) {
        return customers.data[0];
      }
    }
    throw error;
  }
}

async function cleanupPreviousTestData() {
  console.log('🧹 Cleaning up previous test data...\n');

  try {
    // List all test users in Firebase Auth
    const listUsersResult = await admin.auth().listUsers(1000);
    const testUsers = listUsersResult.users.filter(user => 
      user.email?.includes('test_') || user.email?.includes('@test.')
    );

    console.log(`Found ${testUsers.length} test users to clean up`);

    for (const user of testUsers) {
      try {
        // Delete from Firebase Auth
        await admin.auth().deleteUser(user.uid);
        console.log(`   Deleted Firebase user: ${user.email}`);

        // Delete from Firestore
        await db.collection('users').doc(user.uid).delete();
        console.log(`   Deleted Firestore document: ${user.uid}`);

        // Delete Stripe customer if exists
        const userDoc = await db.collection('users').doc(user.uid).get();
        if (userDoc.exists) {
          const data = userDoc.data();
          if (data.stripeCustomerId) {
            try {
              await stripe.customers.del(data.stripeCustomerId);
              console.log(`   Deleted Stripe customer: ${data.stripeCustomerId}`);
            } catch (stripeError) {
              // Customer may already be deleted
            }
          }
        }
      } catch (error) {
        console.error(`   ⚠️  Error cleaning up user ${user.email}:`, error.message);
      }
    }

    console.log('✅ Cleanup complete\n');
  } catch (error) {
    console.error('❌ Error during cleanup:', error.message);
  }
}

async function prepareTestData() {
  console.log('🧪 Preparing Test Data for Stripe Testing\n');
  console.log('=' .repeat(70));

  const timestamp = Date.now();
  const testUsers = [];

  // Ask user if they want to clean up first
  const readline = require('readline');
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question('Do you want to clean up previous test data first? (y/n): ', async (answer) => {
      if (answer.toLowerCase() === 'y') {
        await cleanupPreviousTestData();
      }

      try {
        // Create test users
        console.log('\n📝 Creating test users...\n');

        const testScenarios = [
          {
            email: `test_new_customer_${timestamp}@test.example.com`,
            name: 'New Customer Test',
            description: 'For testing new customer checkout with trial',
          },
          {
            email: `test_existing_customer_${timestamp}@test.example.com`,
            name: 'Existing Customer Test',
            description: 'For testing upgrades without trial',
          },
          {
            email: `test_tax_customer_${timestamp}@test.example.com`,
            name: 'Tax Test Customer',
            description: 'For testing tax calculation',
          },
        ];

        for (const scenario of testScenarios) {
          console.log(`\n📋 ${scenario.description}`);
          console.log(`   Email: ${scenario.email}`);

          const firebaseUser = await createTestUser(scenario.email);
          const stripeCustomer = await createStripeCustomer(
            firebaseUser.uid,
            scenario.email,
            scenario.name
          );

          testUsers.push({
            firebaseUid: firebaseUser.uid,
            email: scenario.email,
            password: 'example-password',
            stripeCustomerId: stripeCustomer.id,
            description: scenario.description,
          });
        }

        console.log('\n' + '='.repeat(70));
        console.log('✅ Test Data Preparation Complete\n');
        console.log('📋 Test User Credentials:\n');

        testUsers.forEach((user, index) => {
          console.log(`${index + 1}. ${user.description}`);
          console.log(`   Email: ${user.email}`);
          console.log(`   Password: ${user.password}`);
          console.log(`   Firebase UID: ${user.firebaseUid}`);
          console.log(`   Stripe Customer ID: ${user.stripeCustomerId}`);
          console.log('');
        });

        console.log('💡 Save these credentials for manual testing');
        console.log('🧹 Clean up after testing: node test/staging/cleanup-test-data.js\n');

        rl.close();
        resolve();
      } catch (error) {
        console.error('❌ Error preparing test data:', error);
        rl.close();
        process.exit(1);
      }
    });
  });
}

// Run if executed directly
if (require.main === module) {
  prepareTestData().catch((error) => {
    console.error('❌ Fatal error:', error);
    process.exit(1);
  });
}

module.exports = { prepareTestData, createTestUser, createStripeCustomer };
