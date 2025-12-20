#!/usr/bin/env node

/**
 * Component Translation Gap Analysis Script
 * 
 * Scans user-facing components to extract translation keys being used,
 * then validates those keys exist in both English and Spanish translation files.
 */

const fs = require('fs');
const path = require('path');

// Paths
const COMPONENTS_DIR = path.join(__dirname, '../src/components');
const APP_DIR = path.join(__dirname, '../src/app');
const EN_FILE = path.join(__dirname, '../src/messages/en.json');
const ES_FILE = path.join(__dirname, '../src/messages/es.json');

/**
 * Recursively get all .tsx and .ts files in a directory
 */
function getAllFiles(dirPath, arrayOfFiles = []) {
  const files = fs.readdirSync(dirPath);

  files.forEach(file => {
    const filePath = path.join(dirPath, file);
    const stat = fs.statSync(filePath);

    if (stat.isDirectory()) {
      // Skip node_modules, .next, and other non-source directories
      if (!file.startsWith('.') && file !== 'node_modules' && file !== '.next') {
        getAllFiles(filePath, arrayOfFiles);
      }
    } else if (file.endsWith('.tsx') || file.endsWith('.ts')) {
      // Skip test files
      if (!file.includes('.test.') && !file.includes('.spec.')) {
        arrayOfFiles.push(filePath);
      }
    }
  });

  return arrayOfFiles;
}

/**
 * Extract translation namespaces from useTranslations calls
 */
function extractUseTranslationsNamespaces(content) {
  const namespaces = new Set();
  
  // Match: useTranslations('namespace') or useTranslations("namespace")
  const useTranslationsRegex = /useTranslations\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  let match;
  
  while ((match = useTranslationsRegex.exec(content)) !== null) {
    namespaces.add(match[1]);
  }
  
  return Array.from(namespaces);
}

/**
 * Extract translation namespaces from createTranslator calls
 */
function extractCreateTranslatorNamespaces(content) {
  const namespaces = new Set();
  
  // Match: createTranslator(messages, 'namespace') or createTranslator(messages, "namespace")
  const createTranslatorRegex = /createTranslator\s*\(\s*[^,]+,\s*['"]([^'"]+)['"]\s*\)/g;
  let match;
  
  while ((match = createTranslatorRegex.exec(content)) !== null) {
    namespaces.add(match[1]);
  }
  
  return Array.from(namespaces);
}

/**
 * Extract translation function variable names and their namespaces
 */
function extractTranslationVariables(content) {
  const variables = new Map();
  
  // Match: const t = useTranslations('namespace')
  // Match: const tNamespace = useTranslations('namespace')
  const constRegex = /const\s+(\w+)\s*=\s*useTranslations\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  let match;
  
  while ((match = constRegex.exec(content)) !== null) {
    variables.set(match[1], match[2]);
  }
  
  // Match: const t = createTranslator(messages, 'namespace')
  const createRegex = /const\s+(\w+)\s*=\s*createTranslator\s*\(\s*[^,]+,\s*['"]([^'"]+)['"]\s*\)/g;
  
  while ((match = createRegex.exec(content)) !== null) {
    variables.set(match[1], match[2]);
  }
  
  return variables;
}

/**
 * Validate if a key looks like a real translation key
 */
function isValidTranslationKey(key) {
  // Filter out empty strings
  if (!key || key.trim().length === 0) {
    return false;
  }
  
  // Filter out single punctuation characters
  if (/^[^\w]$/.test(key)) {
    return false;
  }
  
  // Filter out single letter keys (likely false positives from template literals)
  if (/^[a-zA-Z]$/.test(key)) {
    return false;
  }
  
  // Filter out common HTML/JSX attributes
  if (['div', 'span', 'img', 'a', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(key.toLowerCase())) {
    return false;
  }
  
  // Filter out code paths (containing /, @, etc.)
  if (key.includes('/') || key.startsWith('@') || key.includes('://')) {
    return false;
  }
  
  // Filter out keys that are clearly code fragments
  if (key.includes('firebase/') || key.includes('@/') || key.includes('**')) {
    return false;
  }
  
  // Filter out keys that are just whitespace or special characters
  if (/^[\s\W]+$/.test(key)) {
    return false;
  }
  
  // Must contain at least one letter or number
  if (!/[a-zA-Z0-9]/.test(key)) {
    return false;
  }
  
  return true;
}

/**
 * Extract translation keys used in the file
 */
function extractTranslationKeys(content, translationVars) {
  const keys = new Set();
  
  // Extract keys from t('key') or tNamespace('key') calls
  for (const [varName, namespace] of translationVars.entries()) {
    // Match: varName('key') or varName("key")
    const keyRegex = new RegExp(`${varName}\\s*\\(\\s*['"]([^'"]+)['"]\\s*\\)`, 'g');
    let match;
    
    while ((match = keyRegex.exec(content)) !== null) {
      const key = match[1];
      
      // Validate the key
      if (!isValidTranslationKey(key)) {
        continue;
      }
      
      // Build full path: namespace.key
      const fullPath = namespace ? `${namespace}.${key}` : key;
      keys.add(fullPath);
    }
    
    // Also handle t.raw('key') calls
    const rawKeyRegex = new RegExp(`${varName}\\.raw\\s*\\(\\s*['"]([^'"]+)['"]\\s*\\)`, 'g');
    while ((match = rawKeyRegex.exec(content)) !== null) {
      const key = match[1];
      
      // Validate the key
      if (!isValidTranslationKey(key)) {
        continue;
      }
      
      const fullPath = namespace ? `${namespace}.${key}` : key;
      keys.add(fullPath);
    }
  }
  
  return Array.from(keys);
}

/**
 * Get nested value from object using dot notation path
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
 * Analyze a single file for translation usage
 */
function analyzeFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    
    // Extract namespaces
    const useTranslationsNamespaces = extractUseTranslationsNamespaces(content);
    const createTranslatorNamespaces = extractCreateTranslatorNamespaces(content);
    const allNamespaces = [...new Set([...useTranslationsNamespaces, ...createTranslatorNamespaces])];
    
    // Extract translation variables
    const translationVars = extractTranslationVariables(content);
    
    // Extract actual keys being used
    const keys = extractTranslationKeys(content, translationVars);
    
    return {
      file: filePath,
      namespaces: allNamespaces,
      keys: keys,
      translationVars: Object.fromEntries(translationVars)
    };
  } catch (error) {
    console.error(`Error reading file ${filePath}:`, error.message);
    return null;
  }
}

/**
 * Main function
 */
function main() {
  console.log('🔍 Scanning components for translation usage...\n');
  
  // Get all component files
  const componentFiles = getAllFiles(COMPONENTS_DIR);
  const appFiles = getAllFiles(APP_DIR);
  const allFiles = [...componentFiles, ...appFiles];
  
  console.log(`Found ${allFiles.length} files to analyze\n`);
  
  // Analyze all files
  const results = [];
  for (const file of allFiles) {
    const result = analyzeFile(file);
    if (result && (result.keys.length > 0 || result.namespaces.length > 0)) {
      results.push(result);
    }
  }
  
  console.log(`Analyzed ${results.length} files with translation usage\n`);
  
  // Load translation files
  console.log('📚 Loading translation files...\n');
  
  let enTranslations, esTranslations;
  try {
    const enContent = fs.readFileSync(EN_FILE, 'utf8');
    enTranslations = JSON.parse(enContent);
    console.log(`✅ Loaded English translations`);
  } catch (error) {
    console.error(`❌ Error loading English translations: ${error.message}`);
    process.exit(1);
  }
  
  try {
    const esContent = fs.readFileSync(ES_FILE, 'utf8');
    esTranslations = JSON.parse(esContent);
    console.log(`✅ Loaded Spanish translations\n`);
  } catch (error) {
    console.error(`❌ Error loading Spanish translations: ${error.message}`);
    process.exit(1);
  }
  
  // Collect all unique keys used in components
  const allKeys = new Set();
  const keysByFile = new Map();
  
  for (const result of results) {
    for (const key of result.keys) {
      allKeys.add(key);
      if (!keysByFile.has(key)) {
        keysByFile.set(key, []);
      }
      keysByFile.get(key).push(result.file);
    }
  }
  
  console.log(`Found ${allKeys.size} unique translation keys used in components\n`);
  
  // Validate keys against translation files
  const missingInEn = [];
  const missingInEs = [];
  const validKeys = [];
  
  for (const key of allKeys) {
    const enValue = getNestedValue(enTranslations, key);
    const esValue = getNestedValue(esTranslations, key);
    
    if (enValue === undefined) {
      missingInEn.push({
        key: key,
        files: keysByFile.get(key),
        esValue: esValue
      });
    } else if (esValue === undefined) {
      missingInEs.push({
        key: key,
        files: keysByFile.get(key),
        enValue: enValue
      });
    } else {
      validKeys.push(key);
    }
  }
  
  // Generate report
  console.log('='.repeat(80));
  console.log('📋 COMPONENT TRANSLATION GAP ANALYSIS REPORT');
  console.log('='.repeat(80) + '\n');
  
  console.log(`📊 Summary:`);
  console.log(`   Total keys found in components: ${allKeys.size}`);
  console.log(`   Valid keys (exist in both EN and ES): ${validKeys.length}`);
  console.log(`   Missing in English: ${missingInEn.length}`);
  console.log(`   Missing in Spanish: ${missingInEs.length}`);
  console.log(`   Coverage: ${((validKeys.length / allKeys.size) * 100).toFixed(2)}%\n`);
  
  if (missingInEn.length === 0 && missingInEs.length === 0) {
    console.log('✅ All translation keys used in components are present in both languages!\n');
    
    // Still generate JSON report
    const reportPath = path.join(__dirname, '../component-translation-report.json');
    const report = {
      generatedAt: new Date().toISOString(),
      summary: {
        totalKeysFound: allKeys.size,
        validKeys: validKeys.length,
        missingInEnglish: missingInEn.length,
        missingInSpanish: missingInEs.length,
        coverage: ((validKeys.length / allKeys.size) * 100).toFixed(2) + '%'
      },
      validKeys: validKeys,
      missingInEnglish: missingInEn,
      missingInSpanish: missingInEs
    };
    
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log(`💾 Report saved to: ${reportPath}\n`);
    return;
  }
  
  // Report missing in English
  if (missingInEn.length > 0) {
    console.log(`⚠️  Missing in English (${missingInEn.length} keys):\n`);
    
    // Group by file
    const byFile = new Map();
    for (const item of missingInEn) {
      for (const file of item.files) {
        if (!byFile.has(file)) {
          byFile.set(file, []);
        }
        byFile.get(file).push(item.key);
      }
    }
    
    for (const [file, keys] of byFile.entries()) {
      const relativePath = path.relative(path.join(__dirname, '..'), file);
      console.log(`   📁 ${relativePath}`);
      for (const key of keys) {
        console.log(`      - ${key}`);
      }
      console.log('');
    }
  }
  
  // Report missing in Spanish
  if (missingInEs.length > 0) {
    console.log(`⚠️  Missing in Spanish (${missingInEs.length} keys):\n`);
    
    // Group by namespace
    const byNamespace = new Map();
    for (const item of missingInEs) {
      const namespace = item.key.split('.')[0];
      if (!byNamespace.has(namespace)) {
        byNamespace.set(namespace, []);
      }
      byNamespace.get(namespace).push(item);
    }
    
    // Sort by namespace
    const sortedNamespaces = Array.from(byNamespace.entries()).sort((a, b) => 
      a[0].localeCompare(b[0])
    );
    
    for (const [namespace, items] of sortedNamespaces) {
      console.log(`   📁 ${namespace} (${items.length} missing)`);
      console.log('-'.repeat(80));
      
      for (const item of items) {
        const displayValue = typeof item.enValue === 'string' && item.enValue.length > 100
          ? item.enValue.substring(0, 100) + '...'
          : item.enValue;
        
        console.log(`   Key: ${item.key}`);
        console.log(`   English: ${JSON.stringify(displayValue)}`);
        
        // Show files using this key
        const relativeFiles = item.files.map(f => 
          path.relative(path.join(__dirname, '..'), f)
        );
        console.log(`   Used in: ${relativeFiles.join(', ')}`);
        console.log('');
      }
      console.log('');
    }
  }
  
  // Generate JSON report
  const reportPath = path.join(__dirname, '../component-translation-report.json');
  const report = {
    generatedAt: new Date().toISOString(),
    summary: {
      totalKeysFound: allKeys.size,
      validKeys: validKeys.length,
      missingInEnglish: missingInEn.length,
      missingInSpanish: missingInEs.length,
      coverage: ((validKeys.length / allKeys.size) * 100).toFixed(2) + '%'
    },
    missingInEnglish: missingInEn.map(item => ({
      key: item.key,
      files: item.files.map(f => path.relative(path.join(__dirname, '..'), f)),
      spanishValue: item.esValue
    })),
    missingInSpanish: missingInEs.map(item => ({
      key: item.key,
      files: item.files.map(f => path.relative(path.join(__dirname, '..'), f)),
      englishValue: item.enValue
    }))
  };
  
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`💾 Detailed report saved to: ${reportPath}\n`);
  
  // Exit with error code if there are missing translations
  if (missingInEn.length > 0 || missingInEs.length > 0) {
    console.log(`❌ Found ${missingInEn.length + missingInEs.length} missing translation(s).\n`);
    process.exit(1);
  }
}

// Run the analysis
main();



