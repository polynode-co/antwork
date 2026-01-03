const fs = require('fs');
const path = require('path');

function findEmptyDirs(dir, emptyDirs = []) {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    
    // First, recursively check subdirectories
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const fullPath = path.join(dir, entry.name);
        findEmptyDirs(fullPath, emptyDirs);
      }
    }
    
    // Then check if this directory is empty (after subdirectories may have been removed)
    const currentEntries = fs.readdirSync(dir);
    if (currentEntries.length === 0) {
      emptyDirs.push(dir);
    }
  } catch (error) {
    // Skip directories we can't read
    if (error.code !== 'ENOENT') {
      console.error(`Error reading ${dir}: ${error.message}`);
    }
  }
  
  return emptyDirs;
}

const rootDir = process.cwd();
const emptyDirs = findEmptyDirs(rootDir);

// Remove duplicates and sort
const uniqueEmptyDirs = [...new Set(emptyDirs)].sort();

if (uniqueEmptyDirs.length === 0) {
  console.log('No empty directories found.');
  process.exit(0);
}

console.log('Found empty directories:');
uniqueEmptyDirs.forEach(dir => {
  console.log(`  ${dir}`);
});

// Remove them
console.log('\nRemoving empty directories...');
uniqueEmptyDirs.forEach(dir => {
  try {
    fs.rmdirSync(dir);
    console.log(`  Removed: ${dir}`);
  } catch (error) {
    console.error(`  Error removing ${dir}: ${error.message}`);
  }
});

console.log('\nDone!');

