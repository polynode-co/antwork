# Setting Up User Authentication for Cleanup Script

## Overview

The cleanup script uses **Application Default Credentials (ADC)** which means it authenticates using **your personal Google account** rather than a service account. This is simpler and more secure for development.

## Prerequisites

- You need access to the `antwork-app-dev-01` GCP project
- Your Google account must have appropriate permissions (Owner or Editor role)

## Setup Steps

### Step 1: Install Google Cloud SDK (gcloud)

#### macOS (via Homebrew)
```bash
brew install google-cloud-sdk
```

#### macOS (via installer)
Download from: https://cloud.google.com/sdk/docs/install

#### Linux
```bash
curl https://sdk.cloud.google.com | bash
exec -l $SHELL
```

#### Windows
Download installer from: https://cloud.google.com/sdk/docs/install

### Step 2: Initialize gcloud (first time only)

```bash
gcloud init
```

This will:
1. Ask you to log in with your Google account
2. List your GCP projects
3. Set a default project

### Step 3: Set the dev project

```bash
gcloud config set project antwork-app-dev-01
```

### Step 4: Authenticate for Application Default Credentials

```bash
gcloud auth application-default login --project=antwork-app-dev-01
```

This will:
1. Open your browser to sign in
2. Store credentials locally for use by the Firebase Admin SDK
3. Set the credentials specifically for the dev project

Your credentials will be stored at:
- **macOS/Linux**: `~/.config/gcloud/application_default_credentials.json`
- **Windows**: `%APPDATA%\gcloud\application_default_credentials.json`

### Step 5: Verify Setup

Check your current authentication:

```bash
gcloud auth application-default print-access-token
```

If this prints a token, you're authenticated!

Check your current project:

```bash
gcloud config get-value project
```

Should show: `antwork-app-dev-01`

## Running the Cleanup Script

Now you can run the cleanup script:

```bash
npm run cleanup:dev
```

Or:

```bash
node scripts/cleanup-firestore-dev.js
```

## Multiple Google Accounts

If you have multiple Google accounts:

### Switch accounts
```bash
gcloud config configurations create dev-work
gcloud config configurations activate dev-work
gcloud config set account your-work-email@company.com
gcloud auth application-default login
```

### List configurations
```bash
gcloud config configurations list
```

### Switch between configurations
```bash
gcloud config configurations activate default
gcloud config configurations activate dev-work
```

## Troubleshooting

### "You do not have permission to access project [antwork-app-dev-01]"

**Solution**: Contact your GCP project admin to grant you access. You need:
- Project Viewer (at minimum)
- Cloud Datastore User (to access Firestore)
- Or Owner/Editor role

### Credentials expired

**Solution**: Re-authenticate:
```bash
gcloud auth application-default login --project=antwork-app-dev-01
```

### Wrong project

**Solution**: Make sure you're using the dev project:
```bash
gcloud config set project antwork-app-dev-01
gcloud auth application-default login --project=antwork-app-dev-01
```

### Clear existing credentials

If you need to start fresh:
```bash
gcloud auth application-default revoke
gcloud auth application-default login --project=antwork-app-dev-01
```

## Security Best Practices

✅ **DO**:
- Use your personal Google account for development
- Keep gcloud updated: `gcloud components update`
- Use separate configurations for different projects
- Revoke credentials when done: `gcloud auth application-default revoke`

❌ **DON'T**:
- Share your credentials
- Use production credentials for development
- Commit credential files to git
- Leave old/unused credentials on shared machines

## Uninstalling

If you need to completely remove gcloud:

```bash
# macOS (Homebrew)
brew uninstall google-cloud-sdk

# Manual installation
rm -rf ~/google-cloud-sdk
rm -rf ~/.config/gcloud

# Remove from PATH (edit ~/.zshrc or ~/.bashrc)
# Remove lines added by gcloud installation
```

## Additional Resources

- [gcloud CLI Overview](https://cloud.google.com/sdk/gcloud)
- [Application Default Credentials](https://cloud.google.com/docs/authentication/application-default-credentials)
- [Managing gcloud Configurations](https://cloud.google.com/sdk/docs/configurations)

