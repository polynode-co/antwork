#!/usr/bin/env node

/**
 * Firestore Database Cleanup Utility - DEV ONLY
 * 
 * This script completely wipes the Firestore database and Vertex AI Search datastores
 * for the dev environment.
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
const { v1 } = require('@google-cloud/discoveryengine');
const readline = require('readline');

// HARDCODED DEV PROJECT ID FOR SAFETY
const DEV_PROJECT_ID = 'antwork-app-dev-01';
const DEV_DATABASE_ID = '(default)';
const VERTEX_AI_SEARCH_LOCATION = process.env.VERTEX_AI_SEARCH_LOCATION || 'global';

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
  'ai_chat_history',
  'ai_credit_usage',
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
 * Get all Vertex AI Search datastores
 */
async function getAllDatastores(dataStoreClient) {
  try {
    const parent = `projects/${DEV_PROJECT_ID}/locations/${VERTEX_AI_SEARCH_LOCATION}/collections/default_collection`;
    const [datastores] = await dataStoreClient.listDataStores({
      parent,
    });
    
    return datastores.map(ds => {
      // Extract datastore ID from the full name path
      const nameParts = ds.name.split('/');
      const dataStoreId = nameParts[nameParts.length - 1];
      return {
        id: dataStoreId,
        name: ds.name,
        displayName: ds.displayName || dataStoreId,
      };
    });
  } catch (error) {
    console.error('Error listing datastores:', error.message);
    return [];
  }
}

/**
 * Delete a Vertex AI Search datastore
 */
async function deleteDatastore(dataStoreClient, dataStoreId) {
  const name = `projects/${DEV_PROJECT_ID}/locations/${VERTEX_AI_SEARCH_LOCATION}/collections/default_collection/dataStores/${dataStoreId}`;
  
  try {
    const [operation] = await dataStoreClient.deleteDataStore({ name });
    await operation.promise();
    return true;
  } catch (error) {
    if (error.code === 5) { // NOT_FOUND
      return true; // Already deleted, consider it success
    }
    throw error;
  }
}

/**
 * Display current database state
 */
async function displayDatabaseState(db, dataStoreClient) {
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
  
  // Display Vertex AI Search datastores
  const datastores = await getAllDatastores(dataStoreClient);
  if (datastores.length > 0) {
    console.log('\n  🔍 Vertex AI Search Datastores:');
    for (const ds of datastores) {
      console.log(`  ${ds.id.padEnd(30)} : ${ds.displayName}`);
    }
  }
  
  console.log('━'.repeat(50));
  console.log(`  Total Firestore documents: ${totalDocs}`);
  console.log(`  Total Datastores: ${datastores.length}`);
  console.log('');
  
  return { totalDocs, allCollections, datastores };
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
    
    // Initialize Discovery Engine client for Vertex AI Search datastores
    const dataStoreClient = new v1.DataStoreServiceClient({
      // Use Application Default Credentials (same as Firebase Admin)
    });
    
    // Display current database state
    const { totalDocs, allCollections, datastores } = await displayDatabaseState(db, dataStoreClient);
    
    if (totalDocs === 0 && datastores.length === 0) {
      console.log('✨ Database and datastores are already empty. Nothing to clean up.\n');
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
    
    if (datastores.length > 0) {
      console.log('🔍 Vertex AI Search datastores that will be deleted:');
      datastores.forEach(ds => console.log(`   - ${ds.id} (${ds.displayName})`));
      console.log('');
    }
    
    // Ask for confirmation
    console.log('⚠️  WARNING: This will DELETE ALL DATA from the dev database AND all Vertex AI Search datastores!');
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
    
    // Delete all Vertex AI Search datastores
    if (datastores.length > 0) {
      console.log('\n  Deleting Vertex AI Search datastores...\n');
      
      for (const ds of datastores) {
        process.stdout.write(`  Deleting datastore ${ds.id}... `);
        
        try {
          await deleteDatastore(dataStoreClient, ds.id);
          console.log(`✅ Deleted`);
        } catch (error) {
          console.log(`❌ Failed: ${error.message}`);
        }
      }
    }
    
    console.log('\n✅ Cleanup completed!\n');
    
    // Display final state
    await displayDatabaseState(db, dataStoreClient);
    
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
      console.error('   - Discovery Engine Admin role (for Vertex AI Search datastores)');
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

