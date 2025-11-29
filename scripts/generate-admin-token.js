#!/usr/bin/env node

/**
 * Generate a secure random admin token
 * 
 * Usage:
 *   node scripts/generate-admin-token.js
 * 
 * Outputs a secure random token suitable for ADMIN_API_TOKEN
 */

const crypto = require('crypto');

// Generate a secure random token (32 bytes = 64 hex characters)
const token = crypto.randomBytes(32).toString('hex');

console.log('🔐 Generated Admin API Token:\n');
console.log(token);
console.log('\n📋 Add this to your .env.local file:');
console.log(`ADMIN_API_TOKEN=${token}`);
console.log('\n⚠️  Keep this token secure and never commit it to version control!');


