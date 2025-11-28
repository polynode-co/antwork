/**
 * Test script for Facebook/Meta Data Deletion Callback
 * 
 * This script generates a valid signed_request that mimics Meta's format
 * for testing the data deletion callback endpoint locally.
 * 
 * Usage:
 *   node test/test-facebook-data-deletion.js
 * 
 * Or with custom values:
 *   USER_ID=123456789 node test/test-facebook-data-deletion.js
 * 
 * Environment variables are automatically loaded from .env.local or .env files
 */

// Load environment variables matching Next.js loading order
// Next.js loads: .env → .env.development/.env.production → .env.local (highest priority)
// We need to load in reverse order so .env.local overrides .env
const fs = require('fs');

// Load files in order (later files override earlier ones with override: true)
const nodeEnv = process.env.NODE_ENV || 'development';

// Load .env first (lowest priority)
if (fs.existsSync('.env')) {
  require('dotenv').config({ path: '.env', override: false });
}

// Load .env.development or .env.production (medium priority)
const envFile = `.env.${nodeEnv}`;
if (fs.existsSync(envFile)) {
  require('dotenv').config({ path: envFile, override: true });
}

// Load .env.local last (highest priority, overrides everything)
if (fs.existsSync('.env.local')) {
  require('dotenv').config({ path: '.env.local', override: true });
}

const crypto = require('crypto');
const https = require('https');
const http = require('http');

// Configuration - reads from .env files or process.env
// IMPORTANT: Match server priority - INSTAGRAM_CLIENT_SECRET takes precedence over FACEBOOK_CLIENT_SECRET
const APP_SECRET = process.env.INSTAGRAM_CLIENT_SECRET || process.env.FACEBOOK_CLIENT_SECRET || process.env.APP_SECRET;
const USER_ID = process.env.USER_ID || '123456789'; // Test user ID (should be platform-specific: Facebook, Instagram, or Threads user ID)
const PLATFORM = process.env.PLATFORM || null; // Optional: 'facebook', 'instagram', or 'threads' for testing specific platform
const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
const ENDPOINT = `${BASE_URL}/api/socials/facebook/data-deletion`;

// Debug: Show which secret is being used and from where
if (APP_SECRET) {
  const secretSource = process.env.INSTAGRAM_CLIENT_SECRET ? 'INSTAGRAM_CLIENT_SECRET' 
    : process.env.FACEBOOK_CLIENT_SECRET ? 'FACEBOOK_CLIENT_SECRET'
    : 'APP_SECRET';
  console.log(`[debug] Using ${secretSource} (length: ${APP_SECRET.length})`);
}

if (!APP_SECRET) {
  console.error('❌ Error: APP_SECRET not found');
  console.error('\nPlease set one of the following in your .env.local or .env file:');
  console.error('  - FACEBOOK_CLIENT_SECRET=your_secret');
  console.error('  - INSTAGRAM_CLIENT_SECRET=your_secret');
  console.error('  - APP_SECRET=your_secret');
  console.error('\nOr set it as an environment variable:');
  console.error('  FACEBOOK_CLIENT_SECRET=your_secret node test/test-facebook-data-deletion.js');
  process.exit(1);
}

/**
 * Encode string to base64url format
 */
function base64UrlEncode(buffer) {
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

/**
 * Create a signed request like Meta does
 * 
 * Format: <base64url_signature>.<base64url_payload>
 * Signature is HMAC-SHA256 of the base64url-encoded payload
 */
function createSignedRequest(userId, appSecret) {
  // Create payload JSON (must match Meta's format exactly)
  const payload = {
    algorithm: 'HMAC-SHA256',
    expires: Math.floor(Date.now() / 1000) + 3600, // 1 hour from now
    issued_at: Math.floor(Date.now() / 1000),
    user_id: userId
  };

  // Step 1: Convert payload to JSON string
  const payloadJson = JSON.stringify(payload);
  
  // Step 2: Encode payload JSON to base64url (this is what gets signed)
  const encodedPayload = base64UrlEncode(Buffer.from(payloadJson, 'utf-8'));

  // Step 3: Create HMAC signature of the encoded payload
  // IMPORTANT: Sign the base64url-encoded payload string, not the JSON
  const signature = crypto
    .createHmac('sha256', appSecret)
    .update(encodedPayload)  // Sign the base64url-encoded payload
    .digest();

  // Step 4: Encode signature to base64url
  const encodedSig = base64UrlEncode(signature);

  // Step 5: Combine: signature.payload
  return `${encodedSig}.${encodedPayload}`;
}

/**
 * Make HTTP request (Node.js compatible)
 */
function makeRequest(url, options) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const isHttps = urlObj.protocol === 'https:';
    const client = isHttps ? https : http;
    
    const req = client.request(urlObj, options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          statusText: res.statusMessage,
          ok: res.statusCode >= 200 && res.statusCode < 300,
          text: () => Promise.resolve(data),
          json: () => Promise.resolve(JSON.parse(data))
        });
      });
    });
    
    req.on('error', reject);
    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

/**
 * Test the data deletion callback
 */
async function testDataDeletionCallback() {
  console.log('🧪 Testing Facebook/Meta Data Deletion Callback\n');
  console.log('Configuration:');
  console.log(`  User ID: ${USER_ID}`);
  if (PLATFORM) {
    console.log(`  Platform: ${PLATFORM} (testing platform-specific deletion)`);
  } else {
    console.log(`  Platform: Auto-detect (will search all Meta platforms)`);
  }
  console.log(`  Endpoint: ${ENDPOINT}`);
  console.log(`  App Secret: ${APP_SECRET.substring(0, 8)}...${APP_SECRET.substring(APP_SECRET.length - 4)}`);
  
  // Warn if testing against non-localhost
  if (!BASE_URL.includes('localhost') && !BASE_URL.includes('127.0.0.1')) {
    console.log(`\n⚠️  WARNING: Testing against ${BASE_URL}`);
    console.log(`   This server may be using a different app secret from GCP Secret Manager.`);
    console.log(`   For local testing, use: NEXT_PUBLIC_APP_URL=http://localhost:3000\n`);
  } else {
    console.log('');
  }
  
  // Note about platform-specific user IDs
  console.log('ℹ️  Note: Meta sends platform-specific user_ids:');
  console.log('   - Instagram removal → Instagram app-scoped user_id');
  console.log('   - Facebook removal → Facebook app-scoped user_id');
  console.log('   - Threads removal → Threads app-scoped user_id');
  console.log('   The callback will only delete the platform matching the user_id.\n');

  // Create signed request
  const signedRequest = createSignedRequest(USER_ID, APP_SECRET);
  console.log('Generated signed_request:');
  console.log(`  ${signedRequest.substring(0, 50)}...\n`);
  
  // Verify signature locally (for debugging)
  const [sigPart, payloadPart] = signedRequest.split('.');
  const testSig = crypto
    .createHmac('sha256', APP_SECRET)
    .update(payloadPart)
    .digest();
  const testEncodedSig = base64UrlEncode(testSig);
  const sigMatches = sigPart === testEncodedSig;
  console.log(`🔍 Local signature verification: ${sigMatches ? '✅ PASS' : '❌ FAIL'}`);
  if (!sigMatches) {
    console.log(`  Expected: ${testEncodedSig.substring(0, 20)}...`);
    console.log(`  Got:      ${sigPart.substring(0, 20)}...`);
  }
  console.log('');

  // Create form data
  const formData = new URLSearchParams();
  formData.append('signed_request', signedRequest);

  try {
    console.log('📤 Sending POST request to callback endpoint...\n');
    
    const response = await makeRequest(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formData.toString(),
    });

    const responseText = await response.text();
    let responseData;
    
    try {
      responseData = JSON.parse(responseText);
    } catch (e) {
      responseData = { raw: responseText };
    }

    console.log(`📥 Response Status: ${response.status} ${response.statusText}\n`);

    if (response.ok) {
      console.log('✅ SUCCESS! Response:');
      console.log(JSON.stringify(responseData, null, 2));
      
      if (responseData.url && responseData.confirmation_code) {
        console.log('\n✅ Valid response format detected!');
        console.log(`\n🔗 Status URL: ${responseData.url}`);
        console.log(`📝 Confirmation Code: ${responseData.confirmation_code}`);
        
        // Test status page
        console.log('\n📋 Testing status page...');
        const statusUrl = responseData.url;
        const statusResponse = await makeRequest(statusUrl, { method: 'GET' });
        
        if (statusResponse.ok) {
          console.log(`✅ Status page accessible: ${statusUrl}`);
        } else {
          console.log(`⚠️  Status page returned: ${statusResponse.status}`);
        }
      } else {
        console.log('\n⚠️  Response missing required fields (url, confirmation_code)');
      }
    } else {
      console.log('❌ ERROR! Response:');
      console.log(JSON.stringify(responseData, null, 2));
      console.log('\nPossible issues:');
      console.log('  - Invalid app secret');
      console.log('  - Endpoint not accessible');
      console.log('  - Server error (check logs)');
    }

  } catch (error) {
    console.error('❌ Request failed:', error.message);
    console.error('\nPossible issues:');
    console.error('  - Server not running (start with: npm run dev)');
    console.error('  - Endpoint URL incorrect');
    console.error('  - Network connectivity issue');
  }
}

// Run the test
testDataDeletionCallback()
  .then(() => {
    console.log('\n✨ Test completed!');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n❌ Test failed:', error);
    process.exit(1);
  });

