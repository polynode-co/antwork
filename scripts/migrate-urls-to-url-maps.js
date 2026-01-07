/**
 * Migration Script: Move URL data from brand_dna to url_maps collection
 * 
 * This script migrates:
 * - brandIdentity.discoverablePages → url_maps.discoverablePages
 * - brandIdentity.selectedPages → url_maps.selectedPages
 * - brandIdentity.lastMappedAt → url_maps.lastMappedAt
 * - brandIdentity.website → url_maps.website
 * 
 * Run with: node scripts/migrate-urls-to-url-maps.js
 */

const admin = require('firebase-admin');
const path = require('path');

// Initialize Firebase Admin
const serviceAccountPath = process.env.GOOGLE_APPLICATION_CREDENTIALS || 
  path.join(__dirname, '../service-account-key.json');

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccountPath)
  });
}

const db = admin.firestore();

async function migrateUrlsToUrlMaps() {
  console.log('🚀 Starting URL migration from brand_dna to url_maps...\n');

  let migratedCount = 0;
  let skippedCount = 0;
  let errorCount = 0;

  try {
    // Get all brand_dna documents
    const brandDnaSnapshot = await db.collection('brand_dna').get();
    console.log(`Found ${brandDnaSnapshot.size} brand_dna documents\n`);

    for (const doc of brandDnaSnapshot.docs) {
      const workspaceId = doc.id;
      const brandDna = doc.data();

      // Check if there's URL data to migrate
      const brandIdentity = brandDna.brandIdentity || {};
      const hasUrlData = 
        brandIdentity.discoverablePages?.length > 0 ||
        brandIdentity.selectedPages?.length > 0 ||
        brandIdentity.lastMappedAt ||
        brandIdentity.website;

      if (!hasUrlData) {
        console.log(`⏭️  Skipping ${workspaceId} - no URL data to migrate`);
        skippedCount++;
        continue;
      }

      console.log(`📦 Migrating workspace: ${workspaceId}`);
      console.log(`   - Website: ${brandIdentity.website || 'N/A'}`);
      console.log(`   - Discoverable pages: ${brandIdentity.discoverablePages?.length || 0}`);
      console.log(`   - Selected pages: ${brandIdentity.selectedPages?.length || 0}`);
      console.log(`   - Page statuses: ${Object.keys(brandIdentity.pageStatuses || {}).length}`);
      console.log(`   - Last mapped: ${brandIdentity.lastMappedAt || 'N/A'}`);

      try {
        const urlMapsRef = db.collection('url_maps').doc(workspaceId);

        // Create url_maps document
        const urlMapsData = {
          workspaceId,
          website: brandIdentity.website || '',
          discoverablePages: brandIdentity.discoverablePages || [],
          selectedPages: brandIdentity.selectedPages || [],
          pageStatuses: brandIdentity.pageStatuses || {},
          lastMappedAt: brandIdentity.lastMappedAt || null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        await urlMapsRef.set(urlMapsData);

        // Remove URL fields from brand_dna (clean up old data)
        const updatedBrandIdentity = { ...brandIdentity };
        delete updatedBrandIdentity.discoverablePages;
        delete updatedBrandIdentity.selectedPages;
        delete updatedBrandIdentity.lastMappedAt;
        delete updatedBrandIdentity.pageLimit;
        delete updatedBrandIdentity.pageStatuses;

        await db.collection('brand_dna').doc(workspaceId).update({
          brandIdentity: updatedBrandIdentity,
          updatedAt: new Date().toISOString(),
        });

        console.log(`   ✅ Successfully migrated ${workspaceId}\n`);
        migratedCount++;
      } catch (error) {
        console.error(`   ❌ Error migrating ${workspaceId}:`, error.message, '\n');
        errorCount++;
      }
    }

    console.log('\n📊 Migration Summary:');
    console.log(`   ✅ Migrated: ${migratedCount}`);
    console.log(`   ⏭️  Skipped: ${skippedCount}`);
    console.log(`   ❌ Errors: ${errorCount}`);
    console.log('\n✨ Migration complete!');

  } catch (error) {
    console.error('❌ Fatal error during migration:', error);
    process.exit(1);
  }

  process.exit(0);
}

// Run migration
migrateUrlsToUrlMaps();

