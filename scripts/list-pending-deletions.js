#!/usr/bin/env node

/**
 * List pending data deletion requests
 * 
 * Usage:
 *   node scripts/list-pending-deletions.js
 * 
 * Shows all pending deletion requests with their confirmation codes
 */

const admin = require('firebase-admin');

// Initialize Firebase Admin if not already initialized
// Uses Application Default Credentials (gcloud auth application-default login)
if (!admin.apps.length) {
  try {
    admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'antwork-app-dev-01',
    });
  } catch (error) {
    console.error('❌ Error initializing Firebase Admin:', error.message);
    console.log('\nMake sure you have authenticated with:');
    console.log('  gcloud auth application-default login');
    process.exit(1);
  }
}

const db = admin.firestore();

async function listPendingDeletions() {
  try {
    console.log('🔍 Searching for pending deletion requests...\n');

    const pendingRequests = await db.collection('dataDeletionRequests')
      .where('status', '==', 'pending')
      .orderBy('requestedAt', 'desc')
      .get();

    if (pendingRequests.empty) {
      console.log('✅ No pending deletion requests found.');
      return;
    }

    console.log(`📋 Found ${pendingRequests.size} pending deletion request(s):\n`);

    pendingRequests.docs.forEach((doc, index) => {
      const data = doc.data();
      const requestedAt = data.requestedAt?.toDate?.() || data.requestedAt || 'Unknown';
      
      console.log(`${index + 1}. Confirmation Code: ${data.confirmationCode}`);
      console.log(`   Email: ${data.email || 'N/A'}`);
      console.log(`   User ID: ${data.userId || 'N/A'}`);
      console.log(`   Requested: ${requestedAt}`);
      console.log(`   Source: ${data.source || 'N/A'}`);
      
      if (data.connectedAccounts && data.connectedAccounts.length > 0) {
        console.log(`   Connected Accounts: ${data.connectedAccounts.length}`);
        data.connectedAccounts.forEach((account, idx) => {
          console.log(`      - ${account.platform}: ${account.name || account.handle || account.id}`);
        });
      }
      
      console.log(`\n   To process this request, run:`);
      console.log(`   node scripts/process-deletion-request.js ${data.confirmationCode}\n`);
      console.log('─'.repeat(60) + '\n');
    });

  } catch (error) {
    console.error('❌ Error listing pending deletions:', error.message);
    process.exit(1);
  }
}

listPendingDeletions()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error('❌ Unexpected error:', error);
    process.exit(1);
  });

