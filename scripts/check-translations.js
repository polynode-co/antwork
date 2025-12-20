#!/usr/bin/env node

/**
 * Translation Gap Analysis Script
 * 
 * Compares English and Spanish translation files to identify missing translations.
 * Recursively checks all nested keys in en.json against es.json.
 */

const fs = require('fs');
const path = require('path');

// Paths to translation files
const EN_FILE = path.join(__dirname, '../src/messages/en.json');
const ES_FILE = path.join(__dirname, '../src/messages/es.json');

/**
 * Recursively collect all translation keys from an object
 * @param {object} obj - The translation object
 * @param {string} prefix - Current key prefix (for nested keys)
 * @returns {Array<{path: string, value: any}>} Array of key paths and values
 */
function collectKeys(obj, prefix = '') {
  const keys = [];
  
  for (const [key, value] of Object.entries(obj)) {
    const fullPath = prefix ? `${prefix}.${key}` : key;
    
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      // Recursively process nested objects
      keys.push(...collectKeys(value, fullPath));
    } else {
      // Leaf node - this is a translation value
      keys.push({
        path: fullPath,
        value: value
      });
    }
  }
  
  return keys;
}

/**
 * Get nested value from object using dot notation path
 * @param {object} obj - The object to search
 * @param {string} path - Dot notation path (e.g., "errors.boundary.configurationError")
 * @returns {any} The value at the path, or undefined if not found
 */
function getNestedValue(obj, path) {
  const keys = path.split('.');
  let current = obj;
  
  for (const key of keys) {
    if (current === undefined || current === null || typeof current !== 'object') {
      return undefined;
    }
    current = current[key];
  }
  
  return current;
}

/**
 * Get top-level namespace from a key path
 * @param {string} keyPath - Full key path (e.g., "errors.boundary.configurationError")
 * @returns {string} Top-level namespace (e.g., "errors")
 */
function getNamespace(keyPath) {
  return keyPath.split('.')[0];
}

/**
 * Main function to compare translation files
 */
function compareTranslations() {
  console.log('🔍 Loading translation files...\n');
  
  // Load English translations
  let enTranslations;
  try {
    const enContent = fs.readFileSync(EN_FILE, 'utf8');
    enTranslations = JSON.parse(enContent);
    console.log(`✅ Loaded English translations from ${EN_FILE}`);
  } catch (error) {
    console.error(`❌ Error loading English translations: ${error.message}`);
    process.exit(1);
  }
  
  // Load Spanish translations
  let esTranslations;
  try {
    const esContent = fs.readFileSync(ES_FILE, 'utf8');
    esTranslations = JSON.parse(esContent);
    console.log(`✅ Loaded Spanish translations from ${ES_FILE}\n`);
  } catch (error) {
    console.error(`❌ Error loading Spanish translations: ${error.message}`);
    process.exit(1);
  }
  
  // Collect all English keys
  console.log('📊 Analyzing translation keys...\n');
  const enKeys = collectKeys(enTranslations);
  console.log(`Total English translation keys: ${enKeys.length}`);
  
  // Find missing keys in Spanish
  const missingKeys = [];
  const namespaceGroups = {};
  
  for (const { path: keyPath, value: enValue } of enKeys) {
    const esValue = getNestedValue(esTranslations, keyPath);
    
    if (esValue === undefined) {
      missingKeys.push({
        path: keyPath,
        value: enValue
      });
      
      const namespace = getNamespace(keyPath);
      if (!namespaceGroups[namespace]) {
        namespaceGroups[namespace] = [];
      }
      namespaceGroups[namespace].push({
        path: keyPath,
        value: enValue
      });
    }
  }
  
  // Generate report
  console.log('\n' + '='.repeat(80));
  console.log('📋 TRANSLATION GAP ANALYSIS REPORT');
  console.log('='.repeat(80) + '\n');
  
  console.log(`📊 Summary:`);
  console.log(`   Total English keys: ${enKeys.length}`);
  console.log(`   Missing Spanish translations: ${missingKeys.length}`);
  console.log(`   Coverage: ${((enKeys.length - missingKeys.length) / enKeys.length * 100).toFixed(2)}%\n`);
  
  if (missingKeys.length === 0) {
    console.log('✅ All translations are present! No missing translations found.\n');
    return;
  }
  
  console.log('⚠️  Missing Translations by Namespace:\n');
  
  // Sort namespaces by number of missing keys (descending)
  const sortedNamespaces = Object.entries(namespaceGroups)
    .sort((a, b) => b[1].length - a[1].length);
  
  for (const [namespace, keys] of sortedNamespaces) {
    console.log(`📁 ${namespace} (${keys.length} missing)`);
    console.log('-'.repeat(80));
    
    // Sort keys by path for easier reading
    const sortedKeys = keys.sort((a, b) => a.path.localeCompare(b.path));
    
    for (const { path: keyPath, value: enValue } of sortedKeys) {
      // Truncate long values for display
      const displayValue = typeof enValue === 'string' && enValue.length > 100
        ? enValue.substring(0, 100) + '...'
        : enValue;
      
      console.log(`   Key: ${keyPath}`);
      console.log(`   English: ${JSON.stringify(displayValue)}`);
      console.log('');
    }
    console.log('');
  }
  
  // Generate JSON output file
  const reportPath = path.join(__dirname, '../translation-gap-report.json');
  const report = {
    generatedAt: new Date().toISOString(),
    summary: {
      totalEnglishKeys: enKeys.length,
      missingTranslations: missingKeys.length,
      coverage: ((enKeys.length - missingKeys.length) / enKeys.length * 100).toFixed(2) + '%'
    },
    missingByNamespace: namespaceGroups,
    allMissing: missingKeys.map(k => ({
      path: k.path,
      englishValue: k.value
    }))
  };
  
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`💾 Detailed report saved to: ${reportPath}\n`);
  
  // Exit with error code if there are missing translations
  if (missingKeys.length > 0) {
    console.log(`❌ Found ${missingKeys.length} missing translation(s). Please add them to es.json\n`);
    process.exit(1);
  }
}

// Run the comparison
compareTranslations();



