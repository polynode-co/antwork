/**
 * Centralized Workspace Setup Service
 * 
 * Handles the complete workspace creation and setup flow:
 * 1. Creates workspace
 * 2. Saves website to brand_dna (if provided)
 * 3. Triggers brand extraction in background (if website provided)
 * 4. Triggers datastore creation in background (if website provided)
 * 5. Checks for branding data and determines if modal should be shown
 * 
 * Used by both onboarding and workspace creation dialog.
 */

import { DatabaseService } from './database-service';
import { BrandDNA } from '@/types/database';
import { doc, getDoc, setDoc, Timestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { toast } from 'sonner';

export interface WorkspaceSetupOptions {
  userId: string;
  workspaceName: string;
  website?: string;
  userToken: string;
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
 * Prepare website URL for API calls (ensure it has protocol)
 */
function prepareWebsiteForApi(url: string): string {
  if (!url || url.trim() === '') {
    return '';
  }
  const normalized = normalizeWebsiteUrl(url);
  return normalized.startsWith('http://') || normalized.startsWith('https://')
    ? normalized
    : `https://${normalized}`;
}

/**
 * Check if branding data exists in brand_dna
 */
async function hasBrandingData(workspaceId: string): Promise<boolean> {
  try {
    const brandDnaRef = doc(db, 'brand_dna', workspaceId);
    const brandDnaSnap = await getDoc(brandDnaRef);
    
    if (brandDnaSnap.exists()) {
      const brandDna = brandDnaSnap.data() as BrandDNA;
      const branding = brandDna.brandIdentity?.branding;
      
      if (branding) {
        // Check if any branding data exists
        const hasLogo = !!branding.logo;
        const hasColors = !!branding.colors;
        const hasFonts = !!(branding.fonts && branding.fonts.length > 0);
        
        return hasLogo || hasColors || hasFonts;
      }
    }
    
    return false;
  } catch (error) {
    console.error('[Workspace Setup] Error checking branding data:', error);
    return false;
  }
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
 * Trigger brand extraction (non-blocking)
 */
export async function extractBrandInfo(workspaceId: string, website: string, userToken: string): Promise<void> {
  try {
    const websiteUrl = prepareWebsiteForApi(website);
    console.log('[Workspace Setup] Starting brand extraction...');
    
    const response = await fetch(`/api/ai/brand/extract/quick-branding`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${userToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        website: websiteUrl,
        workspaceId,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || 'Brand extraction failed');
    }

    const result = await response.json();
    console.log('[Workspace Setup] ✅ Brand extraction completed:', result);
  } catch (error) {
    console.error('[Workspace Setup] ⚠️ Error during brand extraction:', error);
    const errorMessage = error instanceof Error ? error.message : 'Failed to extract brand information';
    toast.warning(`${errorMessage}. You can add brand information manually.`);
  }
}

/**
 * Schedule datastore creation via Cloud Tasks (non-blocking)
 * The actual creation happens asynchronously in the background.
 */
export async function createDatastore(workspaceId: string, userToken: string): Promise<void> {
  try {
    console.log('[Workspace Setup] Scheduling datastore creation via Cloud Tasks...');

    const response = await fetch(`/api/workspace/${workspaceId}/search/setup-from-onboarding`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${userToken}`,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || 'Failed to schedule datastore creation');
    }

    const result = await response.json();

    if (result.status === 'creating') {
      console.log('[Workspace Setup] ✅ Datastore creation scheduled:', result.taskName || 'task scheduled');
    } else if (result.message === 'Search already configured') {
      console.log('[Workspace Setup] ✅ Datastore already exists');
    } else {
      console.log('[Workspace Setup] ✅ Datastore setup response:', result);
    }
  } catch (error) {
    console.error('[Workspace Setup] ⚠️ Error scheduling datastore creation:', error);
    const errorMessage = error instanceof Error ? error.message : 'Failed to schedule datastore creation';
    // Don't show toast for datastore errors as it's a background operation
    console.warn(`[Workspace Setup] ${errorMessage}. Datastore can be created later from settings.`);
  }
}

/**
 * Complete workspace setup flow
 * 
 * This function handles:
 * 1. Creating the workspace
 * 2. Saving website to brand_dna (if provided)
 * 3. Triggering brand extraction in background (if website provided)
 * 4. Triggering datastore creation in background (if website provided)
 * 5. Determining if brand modal should be shown
 * 
 * @returns WorkspaceSetupResult with workspaceId, shouldShowBrandModal flag, and redirectUrl
 */
export async function setupWorkspace(
  options: WorkspaceSetupOptions
): Promise<WorkspaceSetupResult> {
  const { userId, workspaceName, website, userToken } = options;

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
    
    // Run brand extraction and datastore creation in background (non-blocking)
    const setupPromises: Promise<void>[] = [];
    
    // Brand extraction
    setupPromises.push(extractBrandInfo(workspaceId, normalizedWebsite, userToken));
    
    // Datastore creation - starts immediately in background
    setupPromises.push(createDatastore(workspaceId, userToken));
    
    // Don't wait for these to complete - they run in background
    Promise.all(setupPromises).catch((error) => {
      console.error('[Workspace Setup] Error in background setup:', error);
    });
    
    // Always add showBrand query param when website is provided
    // The dashboard will check if branding data exists when it sees this param
    // Even if extraction hasn't completed yet, the dashboard will show modal once data is ready
    return {
      workspaceId,
      shouldShowBrandModal: true, // Will be checked by dashboard
      redirectUrl: `/workspace/${workspaceId}/dashboard?showBrand=true`,
    };
  } else {
    // No website provided - just create workspace
    return {
      workspaceId,
      shouldShowBrandModal: false,
      redirectUrl: `/workspace/${workspaceId}/dashboard`,
    };
  }
}

/**
 * Check if branding data exists and return redirect URL with appropriate query param
 * Useful for checking after brand extraction completes
 */
export async function getWorkspaceRedirectUrl(
  workspaceId: string,
  basePath: string = '/dashboard'
): Promise<string> {
  const hasBranding = await hasBrandingData(workspaceId);
  return `/workspace/${workspaceId}${basePath}${hasBranding ? '?showBrand=true' : ''}`;
}

