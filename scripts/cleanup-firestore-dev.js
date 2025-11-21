#!/usr/bin/env node

/**
 * Firestore Database Cleanup Utility - DEV ONLY
 * 
 * This script completely wipes the Firestore database for the dev environment.
 * 
 * SAFETY FEATURES:
 * - Hardcoded to only work with dev project (antwork-app-dev-01)
 * - Requires explicit confirmation
 * - Shows collection counts before deletion
 * - Provides detailed logging
 * 
 * AUTHENTICATION:
 * Uses Application Default Credentials (user credentials via gcloud)
 * Run: gcloud auth application-default login --project=antwork-app-dev-01
 * 
 * Usage:
 *   npm run cleanup:dev
 * 
 * Or:
 *   node scripts/cleanup-firestore-dev.js
 * 
 * Or make executable and run:
 *   chmod +x scripts/cleanup-firestore-dev.js
 *   ./scripts/cleanup-firestore-dev.js
 */

const admin = require('firebase-admin');
const readline = require('readline');

// HARDCODED DEV PROJECT ID FOR SAFETY
const DEV_PROJECT_ID = 'antwork-app-dev-01';
const DEV_DATABASE_ID = '(default)';

// Collections to clean up (in order of dependencies)
const COLLECTIONS = [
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
 * Display current database state
 */
async function displayDatabaseState(db) {
  console.log('\n📊 Current Database State:');
  console.log('━'.repeat(50));
  
  let totalDocs = 0;
  
  for (const collection of COLLECTIONS) {
    const count = await getCollectionCount(db, collection);
    totalDocs += count;
    
    if (count > 0) {
      console.log(`  ${collection.padEnd(30)} : ${count} documents`);
    }
  }
  
  console.log('━'.repeat(50));
  console.log(`  Total documents: ${totalDocs}`);
  console.log('');
  
  return totalDocs;
}

/**
 * Main cleanup function
 */
async function cleanupFirestore() {
  console.log('\n🔥 Firestore Cleanup Utility - DEV ONLY\n');
  
  // Safety check: Verify we're using the dev project
  console.log(`Project ID: ${DEV_PROJECT_ID}`);
  console.log(`Database ID: ${DEV_DATABASE_ID}`);
  console.log('');
  
  // Initialize Firebase Admin
  try {
    // Initialize with Application Default Credentials (user credentials via gcloud)
    console.log('🔐 Using Application Default Credentials (gcloud user credentials)\n');
    
    admin.initializeApp({
      projectId: DEV_PROJECT_ID,
    });
    
    // Verify we're connected to the correct project
    const db = admin.firestore();
    const projectId = await admin.app().options.projectId;
    
    if (projectId !== DEV_PROJECT_ID) {
      console.error(`❌ ERROR: Connected to wrong project: ${projectId}`);
      console.error(`Expected: ${DEV_PROJECT_ID}\n`);
      process.exit(1);
    }
    
    console.log('✅ Connected to Firestore successfully\n');
    console.log('💡 Authenticated as:', process.env.USER || process.env.USERNAME || 'current user');
    console.log('');
    
    // Display current database state
    const totalDocs = await displayDatabaseState(db);
    
    if (totalDocs === 0) {
      console.log('✨ Database is already empty. Nothing to clean up.\n');
      rl.close();
      return;
    }
    
    // Ask for confirmation
    console.log('⚠️  WARNING: This will DELETE ALL DATA from the dev database!');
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
    
    // Delete collections in order
    for (const collection of COLLECTIONS) {
      const count = await getCollectionCount(db, collection);
      
      if (count > 0) {
        process.stdout.write(`  Deleting ${collection}... `);
        
        try {
          await deleteCollection(db, collection);
          console.log(`✅ (${count} documents deleted)`);
        } catch (error) {
          console.log(`❌ Failed: ${error.message}`);
        }
      }
    }
    
    console.log('\n✅ Cleanup completed!\n');
    
    // Display final state
    await displayDatabaseState(db);
    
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
      console.error('   - Cloud Datastore User role');
      console.error('   - Owner or Editor role on the project\n');
    }
    
    console.error('\nFull error:', error);
    process.exit(1);
  } finally {
    rl.close();
  }
}

// Run the cleanup
cleanupFirestore()
  .then(() => {
    console.log('Done.');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Fatal error:', error);
    process.exit(1);
  });

