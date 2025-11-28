#!/usr/bin/env node

/**
 * Script to process a data deletion request
 * 
 * Usage:
 *   node scripts/process-deletion-request.js <confirmationCode>
 * 
 * Example:
 *   node scripts/process-deletion-request.js user_abc123_1234567890_xyz
 * 
 * This script calls the admin API endpoint to process a pending deletion request.
 * It will:
 * 1. Delete all social accounts for the user
 * 2. Update deletion request status to 'completed'
 * 3. Send confirmation email to user
 */

const path = require('path');
const fs = require('fs');

// Load environment variables from .env.local or .env
const envLocalPath = path.resolve(__dirname, '..', '.env.local');
const envPath = path.resolve(__dirname, '..', '.env');

if (fs.existsSync(envLocalPath)) {
  require('dotenv').config({ path: envLocalPath });
} else if (fs.existsSync(envPath)) {
  require('dotenv').config({ path: envPath });
}

const confirmationCode = process.argv[2];

if (!confirmationCode) {
  console.error('❌ Error: Confirmation code is required');
  console.log('\nUsage:');
  console.log('  node scripts/process-deletion-request.js <confirmationCode>');
  console.log('\nExample:');
  console.log('  node scripts/process-deletion-request.js user_abc123_1234567890_xyz');
  process.exit(1);
}

const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
const adminToken = process.env.ADMIN_API_TOKEN;
const apiUrl = `${appUrl}/api/admin/data-deletion-request/${confirmationCode}/process`;

console.log(`🔄 Processing deletion request: ${confirmationCode}`);
console.log(`📡 Calling: ${apiUrl}\n`);

if (!adminToken) {
  console.warn('⚠️  Warning: ADMIN_API_TOKEN not set in environment');
  console.warn('   The request may fail if the endpoint requires authentication.\n');
}

const headers = {
  'Content-Type': 'application/json',
};

// Add admin token if available
if (adminToken) {
  headers['x-admin-token'] = adminToken;
}

fetch(apiUrl, {
  method: 'POST',
  headers,
})
  .then(async (response) => {
    const data = await response.json();
    
    if (!response.ok) {
      console.error('❌ Error:', data.error || 'Failed to process deletion request');
      process.exit(1);
    }
    
    console.log('✅ Success!');
    console.log(`   Message: ${data.message}`);
    console.log(`   Deleted Accounts: ${data.deletedAccountsCount}`);
    console.log(`   Platforms: ${data.deletedPlatforms?.join(', ') || 'None'}`);
    console.log(`\n📧 Confirmation email sent to user`);
    console.log(`📊 Status page: ${appUrl}/data-deletion-status?id=${confirmationCode}`);
  })
  .catch((error) => {
    console.error('❌ Error:', error.message);
    process.exit(1);
  });

