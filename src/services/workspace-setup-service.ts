/**
 * Centralized Workspace Setup Service (Client-side)
 *
 * Handles the complete workspace creation and setup flow:
 * 1. Creates workspace
 * 2. Saves website to brand_dna (if provided)
 * 3. Triggers setup tasks via unified endpoint (brand extraction + datastore creation)
 * 4. Determines redirect URL
 *
 * Used by workspace creation dialog.
 * Onboarding uses the same setup logic but triggered via Stripe webhook.
 */

import { DatabaseService } from './database-service';
import { doc, setDoc, Timestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { toast } from 'sonner';

export interface WorkspaceSetupOptions {
  userId: string;
  workspaceName: string;
  website?: string;
  userToken: string;
  locale?: string;
}

export interface WorkspaceSetupResult {
  workspaceId: string;
  shouldShowBrandModal: boolean;
  redirectUrl: string;
}

/**
 * Normalize website URL for storage (remove https:// prefix)
 */
function normalizeWebsiteUrl(url: string): string {
  if (!url || url.trim() === '') {
    return '';
  }
  const trimmed = url.trim();
  // Remove https:// or http:// prefix if user entered it
  return trimmed.replace(/^https?:\/\//, '');
}

/**
 * Save website to brand_dna
 */
async function saveWebsiteToBrandDna(workspaceId: string, website: string): Promise<void> {
  try {
    const normalizedWebsite = normalizeWebsiteUrl(website);
    const brandDnaRef = doc(db, 'brand_dna', workspaceId);
    await setDoc(
      brandDnaRef,
      {
        workspaceId,
        brandIdentity: {
          website: normalizedWebsite,
        },
        updatedAt: Timestamp.now(),
      },
      { merge: true }
    );
    console.log('[Workspace Setup] ✅ Website saved to Brand DNA');
  } catch (error) {
    console.error('[Workspace Setup] Error saving website to Brand DNA:', error);
    throw error;
  }
}

/**
 * Trigger workspace setup tasks via unified endpoint
 * Schedules both brand extraction and datastore creation in one call
 */
async function triggerWorkspaceSetup(
  workspaceId: string,
  userToken: string,
  locale?: string
): Promise<void> {
  try {
    console.log('[Workspace Setup] Triggering setup tasks via unified endpoint...');

    const response = await fetch(`/api/workspace/${workspaceId}/setup`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${userToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ locale }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || 'Failed to initialize workspace setup');
    }

    const result = await response.json();
    console.log('[Workspace Setup] ✅ Setup tasks initialized:', result);

    // Log individual task statuses
    if (result.brandExtraction) {
      console.log(`[Workspace Setup]   - Brand extraction: ${result.brandExtraction.status}`);
    }
    if (result.datastoreCreation) {
      console.log(`[Workspace Setup]   - Datastore creation: ${result.datastoreCreation.status}`);
    }
  } catch (error) {
    console.error('[Workspace Setup] ⚠️ Error triggering setup tasks:', error);
    const errorMessage = error instanceof Error ? error.message : 'Failed to initialize workspace setup';
    toast.warning(`${errorMessage}. You can add brand information manually.`);
  }
}

/**
 * Complete workspace setup flow
 *
 * This function handles:
 * 1. Creating the workspace
 * 2. Saving website to brand_dna (if provided)
 * 3. Triggering setup tasks in background (brand extraction + datastore creation)
 * 4. Determining redirect URL
 *
 * @returns WorkspaceSetupResult with workspaceId, shouldShowBrandModal flag, and redirectUrl
 */
export async function setupWorkspace(
  options: WorkspaceSetupOptions
): Promise<WorkspaceSetupResult> {
  const { userId, workspaceName, website, userToken, locale } = options;

  // Step 1: Create workspace
  console.log('[Workspace Setup] Creating workspace...');
  const workspaceId = await DatabaseService.createWorkspace(userId, {
    name: workspaceName,
    description: '',
  });
  console.log('[Workspace Setup] ✅ Workspace created:', workspaceId);

  // Step 2: Handle website setup if provided
  if (website && website.trim()) {
    const normalizedWebsite = normalizeWebsiteUrl(website.trim());

    // Save website to brand_dna first
    await saveWebsiteToBrandDna(workspaceId, normalizedWebsite);

    // Trigger unified setup endpoint (brand extraction + datastore creation)
    // Don't await - let it run in background
    triggerWorkspaceSetup(workspaceId, userToken, locale).catch((error) => {
      console.error('[Workspace Setup] Error triggering setup tasks:', error);
    });

    // Redirect to brand-setup page where user will wait for extraction
    // The brand-setup page polls extractionStatus and shows appropriate UI
    return {
      workspaceId,
      shouldShowBrandModal: true,
      redirectUrl: `/workspace/${workspaceId}/brand-setup?from=workspace`,
    };
  } else {
    // No website provided - just create workspace
    return {
      workspaceId,
      shouldShowBrandModal: false,
      redirectUrl: `/workspace/${workspaceId}/analytics`,
    };
  }
}
