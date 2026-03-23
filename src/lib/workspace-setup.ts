/**
 * Workspace Setup Logic
 *
 * Shared server-side logic for initializing workspace setup tasks.
 * Used by both the API endpoint and Stripe webhook.
 */

import { CloudTasksService } from '@/services/cloud-tasks-service';
import { getAdminDb } from '@/lib/firebase-admin';

export interface WorkspaceSetupOptions {
  workspaceId: string;
  userId: string;
  locale?: string;
  brandingOnly?: boolean; // Skip content guidelines generation, extract only logo/colors/typography
}

export interface WorkspaceSetupResult {
  success: boolean;
  brandExtraction?: {
    status: 'scheduled' | 'already_in_progress' | 'skipped';
    taskName?: string;
    reason?: string;
  };
}

/**
 * Initialize workspace setup tasks (brand extraction)
 *
 * This is the single source of truth for triggering setup tasks.
 * It checks current state and only triggers tasks if needed.
 */
export async function initializeWorkspaceSetup(
  options: WorkspaceSetupOptions
): Promise<WorkspaceSetupResult> {
  const { workspaceId, userId, locale, brandingOnly } = options;
  const adminDb = getAdminDb();

  console.log(`[Workspace Setup] Initializing setup for workspace ${workspaceId}`);

  const result: WorkspaceSetupResult = {
    success: true,
  };

  // Get brand_dna to check website and extraction status
  const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
  const brandDnaDoc = await brandDnaRef.get();

  if (!brandDnaDoc.exists) {
    console.log(`[Workspace Setup] ⚠️ Brand DNA not found for workspace ${workspaceId}`);
    return {
      success: false,
      brandExtraction: { status: 'skipped', reason: 'Brand DNA not found' },
    };
  }

  const brandDna = brandDnaDoc.data();
  const website = brandDna?.brandIdentity?.website?.trim();

  if (!website) {
    console.log(`[Workspace Setup] ℹ️ No website configured for workspace ${workspaceId}`);
    return {
      success: true,
      brandExtraction: { status: 'skipped', reason: 'No website configured' },
    };
  }

  const websiteUrl = website.startsWith('http') ? website : `https://${website}`;
  console.log(`[Workspace Setup] 🌐 Website: ${websiteUrl}`);

  // Handle Brand Extraction
  const extractionStatus = brandDna?.extractionStatus;
  const existingBranding = brandDna?.brandIdentity?.branding;
  const existingBrandName = brandDna?.brandIdentity?.brandName;

  if (extractionStatus === 'queued' || extractionStatus === 'extracting' || extractionStatus === 'extracting_guidelines') {
    console.log(`[Workspace Setup] ℹ️ Brand extraction already ${extractionStatus}`);
    result.brandExtraction = { status: 'already_in_progress' };
  } else if (extractionStatus === 'completed' && (existingBranding || existingBrandName)) {
    console.log(`[Workspace Setup] ℹ️ Brand extraction already completed`);
    result.brandExtraction = { status: 'skipped', reason: 'Already completed' };
  } else if (!extractionStatus || extractionStatus === 'failed') {
    // Schedule brand extraction
    console.log(`[Workspace Setup] 🚀 Scheduling brand extraction...`);
    try {
      const taskName = await CloudTasksService.scheduleBrandExtraction({
        workspaceId,
        userId,
        website: websiteUrl,
        locale,
        brandingOnly,
      });

      // Update brand_dna with queued status
      await brandDnaRef.update({
        extractionStatus: 'queued',
        extractionTaskName: taskName,
        extractionAttempt: 0,
        updatedAt: new Date(),
      });

      console.log(`[Workspace Setup] ✅ Brand extraction scheduled: ${taskName}`);
      result.brandExtraction = { status: 'scheduled', taskName };
    } catch (error) {
      console.error('[Workspace Setup] ❌ Error scheduling brand extraction:', error);
      result.brandExtraction = {
        status: 'skipped',
        reason: error instanceof Error ? error.message : 'Failed to schedule',
      };
    }
  } else {
    result.brandExtraction = { status: 'skipped', reason: `Unknown status: ${extractionStatus}` };
  }

  console.log(`[Workspace Setup] ✅ Setup initialization complete for workspace ${workspaceId}`);
  return result;
}
