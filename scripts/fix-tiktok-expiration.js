/**
 * Fix TikTok Token Expiration Dates
 * 
 * Problem: Existing TikTok accounts have expiresAt set to access token expiration (24 hours)
 * Solution: Update expiresAt to 1 year from connectedAt (refresh token lifetime)
 * 
 * This script updates all active TikTok accounts to have the correct expiration date
 * based on when they were originally connected, not when the access token was last refreshed.
 * 
 * Usage: node scripts/fix-tiktok-expiration.js
 */

require('dotenv').config();
const { getApps, initializeApp, cert } = require('firebase-admin/app');
const { Timestamp, FieldValue, getFirestore } = require('firebase-admin/firestore');

// Initialize Firebase Admin
if (!getApps().length) {
  // Check if running in GCP (will use default credentials)
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.GCLOUD_PROJECT) {
    initializeApp();
  } else {
    // Local development - use service account
    const serviceAccount = require('../service-account-key.json');
    initializeApp({
      credential: cert(serviceAccount)
    });
  }
}

const db = getFirestore();

async function fixTikTokExpiration() {
  console.log('🔍 Finding active TikTok accounts...\n');

  const accountsSnapshot = await db.collection('social_accounts')
    .where('platform', '==', 'tiktok')
    .where('isActive', '==', true)
    .get();

  console.log(`Found ${accountsSnapshot.size} active TikTok accounts\n`);

  if (accountsSnapshot.empty) {
    console.log('✅ No TikTok accounts to update');
    return;
  }

  let updated = 0;
  let skipped = 0;
  let errors = 0;

  for (const doc of accountsSnapshot.docs) {
    const data = doc.data();
    const accountName = data.accountName || data.accountHandle || doc.id;
    
    try {
      // Get connectedAt timestamp
      const connectedAt = data.connectedAt?.toDate();
      
      if (!connectedAt) {
        console.log(`⚠️  ${accountName}: No connectedAt timestamp, using current date`);
        const oneYearFromNow = new Date();
        oneYearFromNow.setFullYear(oneYearFromNow.getFullYear() + 1);
        
        await doc.ref.update({
          expiresAt: Timestamp.fromDate(oneYearFromNow),
          connectedAt: FieldValue.serverTimestamp(),
        });
        
        updated++;
        console.log(`✓ ${accountName}: Updated expiresAt to 1 year from now\n`);
        continue;
      }

      // Calculate 1 year from connection date
      const oneYearFromConnection = new Date(connectedAt);
      oneYearFromConnection.setFullYear(oneYearFromConnection.getFullYear() + 1);
      
      // Get current expiresAt for comparison
      const currentExpiresAt = data.expiresAt?.toDate();
      
      // Check if update is needed (if expiresAt is significantly different from 1 year)
      // Allow 7 days tolerance in case someone connected recently
      const daysDifference = Math.abs(
        (oneYearFromConnection.getTime() - (currentExpiresAt?.getTime() || 0)) / (1000 * 60 * 60 * 24)
      );
      
      if (daysDifference < 7) {
        skipped++;
        console.log(`⏭️  ${accountName}: Already correct (connected ${connectedAt.toISOString()}, expires ${currentExpiresAt?.toISOString()})\n`);
        continue;
      }
      
      // Update expiresAt to 1 year from connection
      await doc.ref.update({
        expiresAt: Timestamp.fromDate(oneYearFromConnection),
        tokenHealthStatus: 'healthy', // Reset health status
      });
      
      updated++;
      console.log(`✓ ${accountName}:`);
      console.log(`  Connected: ${connectedAt.toISOString()}`);
      console.log(`  Old expiration: ${currentExpiresAt?.toISOString() || 'Not set'}`);
      console.log(`  New expiration: ${oneYearFromConnection.toISOString()}`);
      console.log(`  Days until expiration: ${Math.ceil((oneYearFromConnection.getTime() - Date.now()) / (1000 * 60 * 60 * 24))}\n`);
      
    } catch (error) {
      errors++;
      console.error(`❌ ${accountName}: Error updating - ${error.message}\n`);
    }
  }

  console.log('\n' + '='.repeat(60));
  console.log('Summary:');
  console.log('='.repeat(60));
  console.log(`✅ Updated: ${updated}`);
  console.log(`⏭️  Skipped (already correct): ${skipped}`);
  console.log(`❌ Errors: ${errors}`);
  console.log(`📊 Total processed: ${accountsSnapshot.size}`);
  console.log('='.repeat(60) + '\n');
}

// Run the migration
fixTikTokExpiration()
  .then(() => {
    console.log('✨ Migration completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    console.error('💥 Migration failed:', error);
    process.exit(1);
  });
