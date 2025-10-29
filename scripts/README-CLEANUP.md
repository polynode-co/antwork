# Firestore Cleanup Utility

## Overview

The `cleanup-firestore-dev.js` script completely wipes the Firestore database in the **dev environment only**.

## Safety Features

- ✅ **Hardcoded to dev project**: Only works with `antwork-app-dev-01`
- ✅ **Double confirmation**: Requires two confirmations before deleting
- ✅ **Database state preview**: Shows what will be deleted before proceeding
- ✅ **Detailed logging**: Shows progress for each collection
- ✅ **Batch deletion**: Efficiently deletes large collections

## Prerequisites

1. **Install Google Cloud SDK (gcloud)**
   
   ```bash
   brew install google-cloud-sdk
   ```
   
   Or follow instructions at: https://cloud.google.com/sdk/docs/install

2. **Authenticate with your Google account**
   
   ```bash
   gcloud auth application-default login --project=antwork-app-dev-01
   ```
   
   This will:
   - Open your browser to sign in with your Google account
   - Store credentials locally for the dev project
   - Allow the script to access Firestore using your user credentials

3. **Install dependencies**
   
   The script uses `firebase-admin` which should already be installed:
   ```bash
   npm install
   ```

## Usage

### Option 1: Run with Node

```bash
node scripts/cleanup-firestore-dev.js
```

### Option 2: Make executable and run

```bash
chmod +x scripts/cleanup-firestore-dev.js
./scripts/cleanup-firestore-dev.js
```

## What It Does

The script will:

1. **Connect** to the dev Firestore database
2. **Verify** it's connected to the correct project
3. **Display** current database state (collections and document counts)
4. **Ask for confirmation** (twice) before proceeding
5. **Delete** all documents in the following collections (in order):
   - posts
   - social_accounts
   - campaigns
   - brand_profiles
   - workspace_invitations
   - feature_requests
   - bug_reports
   - support_requests
   - workspaces
   - users
6. **Display** final database state to confirm cleanup

## Example Output

```
🔥 Firestore Cleanup Utility - DEV ONLY

Project ID: antwork-app-dev-01
Database ID: (default)

🔐 Using Application Default Credentials (gcloud user credentials)

✅ Connected to Firestore successfully

💡 Authenticated as: yourusername

📊 Current Database State:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  users                          : 5 documents
  workspaces                     : 3 documents
  campaigns                      : 2 documents
  posts                          : 12 documents
  social_accounts                : 4 documents
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  Total documents: 26

⚠️  WARNING: This will DELETE ALL DATA from the dev database!
This action CANNOT be undone.

Are you sure you want to continue? (yes/no): yes

🚨 FINAL CONFIRMATION: Type "yes" to DELETE ALL DATA: yes

🗑️  Starting cleanup...

  Deleting posts... ✅ (12 documents deleted)
  Deleting social_accounts... ✅ (4 documents deleted)
  Deleting campaigns... ✅ (2 documents deleted)
  Deleting workspaces... ✅ (3 documents deleted)
  Deleting users... ✅ (5 documents deleted)

✅ Cleanup completed!

📊 Current Database State:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  Total documents: 0

Done.
```

## Important Notes

⚠️ **This script ONLY works with the dev database**
- The project ID is hardcoded to `antwork-app-dev-01`
- Any attempt to use it with production will fail

⚠️ **This action is IRREVERSIBLE**
- All data will be permanently deleted
- Make sure you have backups if needed

⚠️ **Use cases**
- Cleaning up after development/testing
- Resetting the database to start fresh
- Removing test data before QA testing

## Troubleshooting

### Error: "Could not load the default credentials" or "ADC not found"

**Solution**: You need to authenticate with gcloud first:
```bash
gcloud auth application-default login --project=antwork-app-dev-01
```

### Error: "gcloud: command not found"

**Solution**: Install Google Cloud SDK:
```bash
brew install google-cloud-sdk
```

Or follow: https://cloud.google.com/sdk/docs/install

### Error: "Connected to wrong project"

**Solution**: Make sure you specified the correct project when authenticating:
```bash
gcloud config set project antwork-app-dev-01
gcloud auth application-default login --project=antwork-app-dev-01
```

### Error: "Missing or insufficient permissions"

**Solution**: Your Google account needs appropriate permissions on the dev project:
- **Cloud Datastore User** (to read/write Firestore)
- **Owner** or **Editor** role

Contact your GCP project admin to grant these permissions.

### Script hangs during deletion

**Solution**: The script processes large collections in batches. For very large databases, this may take several minutes. Be patient and let it complete.

## Adding More Collections

To clean up additional collections, add them to the `COLLECTIONS` array in the script:

```javascript
const COLLECTIONS = [
  'posts',
  'social_accounts',
  'campaigns',
  // Add new collections here
  'your_new_collection',
  'workspaces',
  'users',
];
```

**Note**: Collections are deleted in the order they appear in the array. Place dependent collections before their parent collections.

## Security

- ✅ The script is designed to ONLY work with the dev environment (`antwork-app-dev-01`)
- ❌ Never use this in production
- 🔐 Uses your personal Google account credentials (via gcloud)
- 🛡️ No service account keys needed - more secure!
- ⚠️ Requires double confirmation before deleting data

