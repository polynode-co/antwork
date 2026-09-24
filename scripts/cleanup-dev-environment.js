#!/usr/bin/env node

/**
 * Dev Environment Cleanup Utility - DEV ONLY
 *
 * This script completely wipes the dev environment including:
 * - Firestore database (all collections)
 * - Stripe test mode customers and subscriptions
 * 
 * SAFETY FEATURES:
 * - Hardcoded to only work with dev project (antwork-app-dev-01)
 * - Only works with Stripe test keys (sk_test_...)
 * - Requires explicit confirmation
 * - Shows data counts before deletion
 * - Provides detailed logging
 * 
 * AUTHENTICATION:
 * Uses Application Default Credentials (user credentials via gcloud)
 * Run: gcloud auth application-default login --project=antwork-app-dev-01
 * 
 * STRIPE:
 * Requires STRIPE_SECRET_KEY in .env.local or .env (must be a test key)
 * 
 * Usage:
 *   npm run cleanup:dev
 * 
 * Or:
 *   node scripts/cleanup-dev-environment.js
 * 
 * Or make executable and run:
 *   chmod +x scripts/cleanup-dev-environment.js
 *   ./scripts/cleanup-dev-environment.js
 */

const { initializeApp, getApp } = require('firebase-admin/app');

const { getFirestore } = require('firebase-admin/firestore');
const readline = require('readline');
const Stripe = require('stripe');
const fs = require('fs');

// Load environment variables from .env.local first, then fallback to .env
if (fs.existsSync('.env.local')) {
  require('dotenv').config({ path: '.env.local' });
} else if (fs.existsSync('.env')) {
  require('dotenv').config({ path: '.env' });
} else {
  require('dotenv').config(); // Try default .env
}

// HARDCODED DEV PROJECT ID FOR SAFETY
const DEV_PROJECT_ID = 'antwork-app-dev-01';
const DEV_DATABASE_ID = '(default)';

// Known collections to clean up (in order of dependencies)
// Note: The script will also discover and clean up any other collections
const KNOWN_COLLECTIONS = [
  'posts',
  'media',
  'social_accounts',
  'campaigns',
  'brand_dna',
  'workspace_invitations',
  'feature_requests',
  'bug_reports',
  'campaign_plans',
  'support_requests',
  'workspaces',
  'users',
  'oauth_sessions',

  'brand_extractions',
  'notifications',
  'url_maps',
];

// Create readline interface for user input
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

/**
 * Ask user for confirmation
 */
function askConfirmation(question) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      resolve(answer.toLowerCase() === 'yes' || answer.toLowerCase() === 'y');
    });
  });
}

/**
 * Delete all documents in a collection
 */
async function deleteCollection(db, collectionPath, batchSize = 500) {
  const collectionRef = db.collection(collectionPath);
  const query = collectionRef.limit(batchSize);

  return new Promise((resolve, reject) => {
    deleteQueryBatch(db, query, resolve, reject);
  });
}

async function deleteQueryBatch(db, query, resolve, reject) {
  try {
    const snapshot = await query.get();

    if (snapshot.size === 0) {
      resolve();
      return;
    }

    const batch = db.batch();
    snapshot.docs.forEach((doc) => {
      batch.delete(doc.ref);
    });

    await batch.commit();
    
    // Continue deleting in batches
    process.nextTick(() => {
      deleteQueryBatch(db, query, resolve, reject);
    });
  } catch (error) {
    reject(error);
  }
}

/**
 * Get collection document count
 */
async function getCollectionCount(db, collectionPath) {
  try {
    const snapshot = await db.collection(collectionPath).count().get();
    return snapshot.data().count;
  } catch (error) {
    console.error(`Error counting ${collectionPath}:`, error.message);
    return 0;
  }
}

/**
 * Get all collections in the database
 */
async function getAllCollections(db) {
  try {
    const collections = await db.listCollections();
    return collections.map(col => col.id);
  } catch (error) {
    console.error('Error listing collections:', error.message);
    // Fallback to known collections if listing fails
    return KNOWN_COLLECTIONS;
  }
}

/**
 * Get Stripe test data counts
 */
async function getStripeDataCounts(stripe) {
  try {
    // Get customers count
    const customers = await stripe.customers.list({ limit: 100 });
    
    // Get active subscriptions count
    const subscriptions = await stripe.subscriptions.list({ 
      limit: 100,
      status: 'all'
    });
    
    // Count subscriptions with test clocks
    const testClockSubscriptions = subscriptions.data.filter(sub => sub.test_clock).length;
    
    // Get test clocks count
    let testClocksCount = 0;
    try {
      const testClocks = await stripe.testHelpers.testClocks.list({ limit: 100 });
      testClocksCount = testClocks.data.length;
    } catch (error) {
      // Test clocks might not be available
      testClocksCount = 0;
    }
    
    return {
      customers: customers.data.length,
      subscriptions: subscriptions.data.length,
      testClockSubscriptions,
      testClocks: testClocksCount,
      hasMore: customers.has_more || subscriptions.has_more,
    };
  } catch (error) {
    console.error('Error getting Stripe data:', error.message);
    return { customers: 0, subscriptions: 0, testClockSubscriptions: 0, testClocks: 0, hasMore: false };
  }
}

/**
 * Delete all Stripe test customers (cascades to subscriptions)
 */
async function cleanupStripeData(stripe) {
  try {
    // Step 1: Cancel all subscriptions with test clocks
    console.log('  🕐 Checking for subscriptions with test clocks...\n');
    
    let allSubscriptions = [];
    let hasMoreSubs = true;
    let startingAfterSub = undefined;
    
    while (hasMoreSubs) {
      const subscriptions = await stripe.subscriptions.list({ 
        limit: 100,
        status: 'all',
        starting_after: startingAfterSub,
      });
      
      allSubscriptions = allSubscriptions.concat(subscriptions.data);
      hasMoreSubs = subscriptions.has_more;
      
      if (hasMoreSubs && subscriptions.data.length > 0) {
        startingAfterSub = subscriptions.data[subscriptions.data.length - 1].id;
      }
    }
    
    // Find subscriptions with test clocks
    const testClockSubscriptions = allSubscriptions.filter(sub => sub.test_clock);
    
    if (testClockSubscriptions.length > 0) {
      console.log(`  Found ${testClockSubscriptions.length} subscriptions with test clocks\n`);
      
      let canceledSubs = 0;
      for (const sub of testClockSubscriptions) {
        try {
          // Cancel the subscription if it's not already canceled
          if (sub.status !== 'canceled') {
            await stripe.subscriptions.cancel(sub.id);
            canceledSubs++;
            
            if (canceledSubs % 5 === 0) {
              process.stdout.write(`  Canceled ${canceledSubs}/${testClockSubscriptions.length} test clock subscriptions...\r`);
            }
          }
        } catch (error) {
          console.log(`\n  ❌ Failed to cancel subscription ${sub.id}: ${error.message}`);
        }
      }
      
      if (canceledSubs > 0) {
        console.log(`  ✅ Canceled ${canceledSubs} subscriptions with test clocks          `);
      }
    } else {
      console.log('  No subscriptions with test clocks found');
    }
    
    // Step 2: Delete all test clocks
    console.log('\n  🕐 Checking for test clocks...\n');
    
    let allTestClocks = [];
    let hasMoreClocks = true;
    let startingAfterClock = undefined;
    
    try {
      while (hasMoreClocks) {
        const testClocks = await stripe.testHelpers.testClocks.list({ 
          limit: 100,
          starting_after: startingAfterClock,
        });
        
        allTestClocks = allTestClocks.concat(testClocks.data);
        hasMoreClocks = testClocks.has_more;
        
        if (hasMoreClocks && testClocks.data.length > 0) {
          startingAfterClock = testClocks.data[testClocks.data.length - 1].id;
        }
      }
      
      if (allTestClocks.length > 0) {
        console.log(`  Found ${allTestClocks.length} test clocks to delete\n`);
        
        let deletedClocks = 0;
        for (const clock of allTestClocks) {
          try {
            await stripe.testHelpers.testClocks.del(clock.id);
            deletedClocks++;
            
            if (deletedClocks % 5 === 0) {
              process.stdout.write(`  Deleted ${deletedClocks}/${allTestClocks.length} test clocks...\r`);
            }
          } catch (error) {
            console.log(`\n  ❌ Failed to delete test clock ${clock.id}: ${error.message}`);
          }
        }
        
        if (deletedClocks > 0) {
          console.log(`  ✅ Deleted ${deletedClocks} test clocks                    `);
        }
      } else {
        console.log('  No test clocks found');
      }
    } catch (error) {
      // Test clocks might not be available in all Stripe accounts
      console.log('  ℹ️  Test clocks not available or already cleaned up');
    }
    
    // Step 3: Get all customers and delete them
    console.log('\n  👥 Deleting Stripe customers...\n');
    
    let allCustomers = [];
    let hasMore = true;
    let startingAfter = undefined;
    
    while (hasMore) {
      const customers = await stripe.customers.list({ 
        limit: 100,
        starting_after: startingAfter,
      });
      
      allCustomers = allCustomers.concat(customers.data);
      hasMore = customers.has_more;
      
      if (hasMore && customers.data.length > 0) {
        startingAfter = customers.data[customers.data.length - 1].id;
      }
    }
    
    console.log(`  Found ${allCustomers.length} Stripe customers to delete\n`);
    
    // Delete each customer (this also deletes their subscriptions)
    let deleted = 0;
    for (const customer of allCustomers) {
      try {
        await stripe.customers.del(customer.id);
        deleted++;
        
        if (deleted % 10 === 0) {
          process.stdout.write(`  Deleted ${deleted}/${allCustomers.length} customers...\r`);
        }
      } catch (error) {
        console.log(`\n  ❌ Failed to delete customer ${customer.id}: ${error.message}`);
      }
    }
    
    if (deleted > 0) {
      console.log(`  ✅ Deleted ${deleted} Stripe customers (and their subscriptions)     `);
    }
    
    return deleted;
  } catch (error) {
    console.error('Error cleaning up Stripe data:', error.message);
    return 0;
  }
}

/**
 * Display current database state
 */
async function displayDatabaseState(db, stripe = null) {
  console.log('\n📊 Current Database State:');
  console.log('━'.repeat(50));
  
  // Get all collections dynamically
  const allCollections = await getAllCollections(db);
  const knownSet = new Set(KNOWN_COLLECTIONS);
  const unknownCollections = allCollections.filter(col => !knownSet.has(col));
  
  let totalDocs = 0;
  
  // Display known collections first
  for (const collection of KNOWN_COLLECTIONS) {
    if (allCollections.includes(collection)) {
      const count = await getCollectionCount(db, collection);
      totalDocs += count;
      
      if (count > 0) {
        console.log(`  ${collection.padEnd(30)} : ${count} documents`);
      }
    }
  }
  
  // Display unknown collections if any
  if (unknownCollections.length > 0) {
    console.log('\n  📦 Additional collections found:');
    for (const collection of unknownCollections) {
      const count = await getCollectionCount(db, collection);
      totalDocs += count;
      
      if (count > 0) {
        console.log(`  ${collection.padEnd(30)} : ${count} documents`);
      }
    }
  }
  
  // Display Stripe test data if available
  let stripeData = { customers: 0, subscriptions: 0, testClockSubscriptions: 0, testClocks: 0 };
  if (stripe) {
    stripeData = await getStripeDataCounts(stripe);
    if (stripeData.customers > 0 || stripeData.subscriptions > 0 || stripeData.testClocks > 0) {
      console.log('\n  💳 Stripe Test Data:');
      console.log(`  ${'Customers'.padEnd(30)} : ${stripeData.customers}${stripeData.hasMore ? '+' : ''}`);
      console.log(`  ${'Subscriptions'.padEnd(30)} : ${stripeData.subscriptions}${stripeData.hasMore ? '+' : ''}`);
      if (stripeData.testClockSubscriptions > 0) {
        console.log(`  ${'  └─ With test clocks'.padEnd(30)} : ${stripeData.testClockSubscriptions}`);
      }
      if (stripeData.testClocks > 0) {
        console.log(`  ${'Test clocks'.padEnd(30)} : ${stripeData.testClocks}`);
      }
    }
  }
  
  console.log('━'.repeat(50));
  console.log(`  Total Firestore documents: ${totalDocs}`);
  if (stripe) {
    console.log(`  Total Stripe Customers: ${stripeData.customers}${stripeData.hasMore ? '+' : ''}`);
    console.log(`  Total Stripe Subscriptions: ${stripeData.subscriptions}${stripeData.hasMore ? '+' : ''}`);
    if (stripeData.testClocks > 0) {
      console.log(`  Total Stripe Test Clocks: ${stripeData.testClocks}`);
    }
  }
  console.log('');
  
  return { totalDocs, allCollections, stripeData };
}

/**
 * Main cleanup function
 */
async function cleanupDevEnvironment() {
  console.log('\n🔥 Dev Environment Cleanup Utility - DEV ONLY\n');
  
  // Safety check: Verify we're using the dev project
  console.log(`Project ID: ${DEV_PROJECT_ID}`);
  console.log(`Database ID: ${DEV_DATABASE_ID}`);
  console.log('');
  
  // Initialize Firebase Admin
  try {
    // Initialize with Application Default Credentials (user credentials via gcloud)
    console.log('🔐 Using Application Default Credentials (gcloud user credentials)\n');
    
    initializeApp({
      projectId: DEV_PROJECT_ID,
    });
    
    // Verify we're connected to the correct project
    const db = getFirestore();
    const projectId = await getApp().options.projectId;
    
    if (projectId !== DEV_PROJECT_ID) {
      console.error(`❌ ERROR: Connected to wrong project: ${projectId}`);
      console.error(`Expected: ${DEV_PROJECT_ID}\n`);
      process.exit(1);
    }
    
    console.log('✅ Connected to Firestore successfully\n');
    console.log('💡 Authenticated as:', process.env.USER || process.env.USERNAME || 'current user');
    console.log('');

    // Initialize Stripe (only if API key is available)
    let stripe = null;
    let stripeEnabled = false;
    
    if (process.env.STRIPE_SECRET_KEY) {
      // Verify this is a test key
      if (!process.env.STRIPE_SECRET_KEY.startsWith('sk_test_')) {
        console.error('❌ ERROR: STRIPE_SECRET_KEY must be a test key (sk_test_...)');
        console.error('This script only works with Stripe test mode data.\n');
        process.exit(1);
      }
      
      stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
        apiVersion: '2025-07-30.basil',
      });
      stripeEnabled = true;
      console.log('✅ Connected to Stripe (TEST MODE)\n');
    } else {
      console.log('⚠️  Stripe API key not found in .env.local or .env');
      console.log('   Stripe data cleanup will be skipped.');
      console.log('   To enable Stripe cleanup, add STRIPE_SECRET_KEY=sk_test_... to .env.local or .env\n');
    }
    
    // Display current database state
    const { totalDocs, allCollections, stripeData } = await displayDatabaseState(db, stripe);

    const hasStripeData = stripeEnabled && (stripeData.customers > 0 || stripeData.subscriptions > 0 || stripeData.testClocks > 0);

    if (totalDocs === 0 && !hasStripeData) {
      console.log('✨ Database and Stripe are already empty. Nothing to clean up.\n');
      rl.close();
      return;
    }
    
    // Show which collections will be deleted
    const knownSet = new Set(KNOWN_COLLECTIONS);
    const unknownCollections = allCollections.filter(col => !knownSet.has(col));
    
    if (unknownCollections.length > 0) {
      console.log('📦 Additional collections found that will also be cleaned:');
      unknownCollections.forEach(col => console.log(`   - ${col}`));
      console.log('');
    }
    
    if (hasStripeData) {
      console.log('💳 Stripe test data that will be deleted:');
      console.log(`   - ${stripeData.customers}${stripeData.hasMore ? '+' : ''} customers (and their subscriptions)`);
      if (stripeData.testClockSubscriptions > 0) {
        console.log(`   - ${stripeData.testClockSubscriptions} subscriptions with test clocks (will be canceled first)`);
      }
      if (stripeData.testClocks > 0) {
        console.log(`   - ${stripeData.testClocks} test clocks`);
      }
      console.log('');
    }
    
    // Ask for confirmation
    let warningMessage = '⚠️  WARNING: This will DELETE ALL DATA from:\n';
    warningMessage += '   - Dev Firestore database\n';
    if (hasStripeData) {
      warningMessage += '   - All Stripe TEST MODE customers, subscriptions, and test clocks\n';
    }
    console.log(warningMessage);
    console.log('This action CANNOT be undone.\n');
    
    const confirmed = await askConfirmation('Are you sure you want to continue? (yes/no): ');
    
    if (!confirmed) {
      console.log('\n❌ Cleanup cancelled.\n');
      rl.close();
      return;
    }
    
    // Double confirmation
    const doubleConfirm = await askConfirmation('\n🚨 FINAL CONFIRMATION: Type "yes" to DELETE ALL DATA: ');
    
    if (!doubleConfirm) {
      console.log('\n❌ Cleanup cancelled.\n');
      rl.close();
      return;
    }
    
    console.log('\n🗑️  Starting cleanup...\n');
    
    // Delete all collections found in the database
    // Sort to delete known collections first (in dependency order), then unknown ones
    const collectionsToDelete = [
      ...KNOWN_COLLECTIONS.filter(col => allCollections.includes(col)),
      ...unknownCollections.sort()
    ];
    
    for (const collection of collectionsToDelete) {
      const count = await getCollectionCount(db, collection);
      
      if (count > 0) {
        process.stdout.write(`  Deleting Firestore collection ${collection}... `);
        
        try {
          await deleteCollection(db, collection);
          console.log(`✅ (${count} documents deleted)`);
        } catch (error) {
          console.log(`❌ Failed: ${error.message}`);
        }
      }
    }
    
    // Delete all Stripe test data
    if (hasStripeData && stripe) {
      console.log('\n  Deleting Stripe test data...\n');
      await cleanupStripeData(stripe);
    }
    
    console.log('\n✅ Cleanup completed!\n');
    
    // Display final state
    await displayDatabaseState(db, stripe);
    
  } catch (error) {
    console.error('\n❌ Error during cleanup:', error.message);
    
    // Provide helpful error messages based on common issues
    if (error.message.includes('ADC') || error.message.includes('credentials') || error.message.includes('authentication')) {
      console.error('\n💡 Authentication issue detected. Please run:');
      console.error('   gcloud auth application-default login --project=antwork-app-dev-01');
      console.error('\n   Or if gcloud is not installed:');
      console.error('   brew install google-cloud-sdk');
      console.error('   gcloud init\n');
    } else if (error.message.includes('permission')) {
      console.error('\n💡 Permission issue detected. Make sure your user has:');
      console.error('   - Cloud Datastore User role (for Firestore)');
      console.error('   - Owner or Editor role on the project\n');
    }
    
    console.error('\nFull error:', error);
    process.exit(1);
  } finally {
    rl.close();
  }
}

// Run the cleanup
cleanupDevEnvironment()
  .then(() => {
    console.log('Done.');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Fatal error:', error);
    process.exit(1);
  });

