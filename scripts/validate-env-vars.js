#!/usr/bin/env node

/**
 * Validates that all required NEXT_PUBLIC_* environment variables are set
 * This script should be run before building to catch missing variables early
 */

// Most values are now hardcoded in src/lib/config.ts
// Only these are still needed as build-time environment variables
const requiredVars = [
  'NEXT_PUBLIC_ENV',        // Required to determine which environment config to use
  'NEXT_PUBLIC_PROJECT_ID', // Used in some API routes (can be refactored to use getConfig() later)
  'NEXT_PUBLIC_LOCATION',   // Used in some API routes (can be refactored to use getConfig() later)
  'NEXT_PUBLIC_APP_NAME',   // Used in UI components
];

const optionalVars = [];

function validateEnvVars() {
  const missing = [];
  const empty = [];
  const present = [];

  // Check required variables
  for (const varName of requiredVars) {
    const value = process.env[varName];
    if (!value) {
      missing.push(varName);
    } else if (value.trim() === '') {
      empty.push(varName);
    } else {
      present.push(varName);
    }
  }

  // Check optional variables (warn if missing but don't fail)
  const missingOptional = [];
  for (const varName of optionalVars) {
    const value = process.env[varName];
    if (!value || value.trim() === '') {
      missingOptional.push(varName);
    }
  }

  // Print results
  console.log('\n🔍 Environment Variable Validation\n');
  console.log(`✅ Present: ${present.length}/${requiredVars.length} required variables`);
  
  if (present.length > 0) {
    console.log('   Variables:', present.join(', '));
  }

  if (missing.length > 0) {
    console.log(`\n❌ Missing: ${missing.length} required variable(s)`);
    console.log('   Variables:', missing.join(', '));
  }

  if (empty.length > 0) {
    console.log(`\n⚠️  Empty: ${empty.length} variable(s) set but empty`);
    console.log('   Variables:', empty.join(', '));
  }

  if (missingOptional.length > 0) {
    const env = process.env.NEXT_PUBLIC_ENV;
    if (env === 'prd') {
      console.log(`\n⚠️  Optional (may be required in production): ${missingOptional.length} variable(s)`);
      console.log('   Variables:', missingOptional.join(', '));
    }
  }

  // Fail if required variables are missing or empty
  if (missing.length > 0 || empty.length > 0) {
    console.log('\n❌ Validation failed!');
    console.log('\nThese variables must be set at build time:');
    console.log('  - As --build-arg in Cloud Build (deploy-app.yaml)');
    console.log('  - As ARG and ENV in Dockerfile');
    console.log('  - As substitutions in Terraform build trigger');
    console.log('\nMissing or empty variables will cause the application to fail with a white screen.');
    process.exit(1);
  }

  console.log('\n✅ All required environment variables are present!\n');
  return true;
}

// Run validation
validateEnvVars();

