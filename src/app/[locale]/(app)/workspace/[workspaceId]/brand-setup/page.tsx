'use client'

import { useAuth } from '@/components/auth/auth-context';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import React, { useEffect, useState, useRef } from 'react';
import { flushSync } from 'react-dom';
import { db } from '@/lib/firebase';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import type { BrandDNA } from '@/types/database';
import { resolveBilingualArray, resolveBilingualString } from '@/types/database';
import { Button } from '@/components/ui/button';
import { Globe, Sparkles, ChevronRight, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { DatabaseService } from '@/services/database-service';
import { useWorkspace } from '@/contexts/workspace-context';
import Image from 'next/image';
import { 
  BasicInformationStep,
  ColorPaletteStep,
  TypographyStep,
  type BrandReviewStepData
} from '@/components/forms/brand-dna/brand-review-steps';
import {
  ToneOfVoiceStep,
  TargetAudienceStep,
  ContentGuidelinesStep,
  MainGoalsStep,
  LanguageStep,
  type ContentGuidelinesStepData
} from '@/components/forms/brand-dna/content-guidelines-steps';
import { useTranslations } from 'next-intl';
import { createDatastore } from '@/services/workspace-setup-service';

// No longer need ExtractedBrandData - using BrandDNA interface from database types

type SetupStep = 'loading' | 'brand-review' | 'content-goals' | 'content-tone' | 'content-audience' | 'content-guidelines' | 'content-language' | 'complete';
type BrandReviewSubStep = 'basic-info' | 'colors' | 'typography';

/**
 * Extract brand name from domain without TLD
 * e.g., "codefa.st" -> "Codefa", "example.com" -> "Example"
 */
function getBrandNameFromDomain(websiteUrl: string): string {
  try {
    const url = new URL(websiteUrl.startsWith('http') ? websiteUrl : `https://${websiteUrl}`);
    const hostname = url.hostname.replace(/^www\./, '');
    const parts = hostname.split('.');
    
    // Get the domain name (before the TLD)
    const domainName = parts.length > 1 ? parts[0] : parts[0];
    
    // Capitalize first letter
    return domainName.charAt(0).toUpperCase() + domainName.slice(1);
  } catch (error) {
    console.error('[Brand Setup] Error extracting brand name from domain:', error);
    return '';
  }
}

export default function BrandSetupPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const { refreshData } = useWorkspace();
  const workspaceId = params.workspaceId as string;
  const t = useTranslations('brandSetup');
  const tToasts = useTranslations('toasts.common');

  // Debug log on every render to track page state
  console.log('[Brand Setup] Page render:', {
    url: typeof window !== 'undefined' ? window.location.href : 'server',
    searchParamsFrom: searchParams.get('from'),
    workspaceId,
    hasUser: !!user,
    authLoading
  });

  const [currentStep, setCurrentStep] = useState<SetupStep>('loading');
  const [brandReviewSubStep, setBrandReviewSubStep] = useState<BrandReviewSubStep>('basic-info');
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('Starting...');
  const [brandDna, setBrandDna] = useState<BrandDNA | null>(null);
  const [website, setWebsite] = useState<string>('');
  const [extractionAttempted, setExtractionAttempted] = useState(false);
  const [contentGuidelinesSuggestions, setContentGuidelinesSuggestions] = useState<Partial<ContentGuidelinesStepData> | null>(null);
  const [contentGuidelinesData, setContentGuidelinesData] = useState<ContentGuidelinesStepData>({
    mainGoals: [],
    toneOfVoice: [],
    additionalGuidance: '',
    targetAudience: [],
    language: 'en',
  });
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  
  // Ref to prevent duplicate extraction calls (React Strict Mode runs effects twice)
  const extractionInProgress = useRef(false);
  // Ref to track if content guidelines have been initialized (prevent overwriting user input)
  const contentGuidelinesInitialized = useRef(false);
  // Track if component has mounted (for search params hydration)
  const [isMounted, setIsMounted] = useState(false);

  // Get locale from params
  const locale = params.locale as string;
  
  // Key for sessionStorage to track navigation state (survives component remounts)
  const navigationKey = `brand-setup-navigating-${workspaceId}`;
  const navigationTimestampKey = `brand-setup-nav-time-${workspaceId}`;

  // Handle from=onboarding query param (complete onboarding after payment redirect)
  const hasCompletedOnboardingRef = useRef(false);

  // Set mounted state on client-side hydration
  useEffect(() => {
    console.log('[Brand Setup] Component mounted');
    setIsMounted(true);
  }, []);

  useEffect(() => {
    // Wait for client-side hydration before reading search params
    if (!isMounted) {
      console.log('[Brand Setup] Waiting for component to mount...');
      return;
    }

    const fromOnboarding = searchParams.get('from') === 'onboarding';

    console.log('[Brand Setup] Onboarding check:', {
      fromOnboarding,
      hasUser: !!user,
      authLoading,
      hasCompleted: hasCompletedOnboardingRef.current,
      isMounted
    });

    // Wait for auth to finish loading before checking
    if (authLoading) {
      console.log('[Brand Setup] Auth still loading, waiting...');
      return;
    }

    if (!fromOnboarding || !user || hasCompletedOnboardingRef.current) {
      console.log('[Brand Setup] Skipping onboarding completion:', { fromOnboarding, hasUser: !!user, hasCompleted: hasCompletedOnboardingRef.current });
      return;
    }

    // Handle onboarding completion - subscription is the source of truth (set by webhook)
    // Trigger datastore creation which is needed for the workspace
    const completeOnboarding = async () => {
      console.log('[Brand Setup] Running completeOnboarding...');
      hasCompletedOnboardingRef.current = true;
      toast.success('Payment complete! Setting up your workspace...');

      try {
        // Trigger datastore creation in the background (same as onboarding page used to do)
        // This is needed because the direct redirect to brand-setup bypasses the onboarding page
        try {
          const token = await user.getIdToken();

          // Get website from brand DNA to trigger datastore creation
          const brandDnaRef = doc(db, 'brand_dna', workspaceId);
          const brandDnaSnap = await getDoc(brandDnaRef);
          const websiteFromDb = brandDnaSnap.exists() ? brandDnaSnap.data()?.brandIdentity?.website?.trim() : '';

          console.log('[Brand Setup] Website from Brand DNA:', websiteFromDb || '(empty)');

          if (websiteFromDb) {
            console.log('[Brand Setup] Triggering datastore creation for website:', websiteFromDb);

            // Don't await - let it run in background
            createDatastore(workspaceId, token)
              .then(() => {
                console.log('[Brand Setup] Datastore creation initiated successfully');
              })
              .catch((error) => {
                console.warn('[Brand Setup] Datastore creation failed:', error);
              });
          } else {
            console.log('[Brand Setup] No website configured, skipping datastore creation');
          }
        } catch (error) {
          console.error('[Brand Setup] Error triggering datastore creation:', error);
          // Don't block - datastore creation is a background task
        }

        // Clean up query param from URL (without page reload)
        if (typeof window !== 'undefined') {
          const url = new URL(window.location.href);
          url.searchParams.delete('from');
          window.history.replaceState({}, '', url.pathname + (url.search || ''));
        }
      } catch (error) {
        console.error('[Brand Setup] Error completing onboarding:', error);
      }
    };

    completeOnboarding();
  }, [user, authLoading, searchParams, workspaceId, isMounted]);

  // Load existing brand data from Brand DNA
  useEffect(() => {
    // Check if we're navigating (persisted across component remounts)
    let isNavigating = false;
    if (typeof window !== 'undefined') {
      isNavigating = sessionStorage.getItem(navigationKey) === 'true';
      
      // Check if navigation flag is stale (older than 2 seconds)
      if (isNavigating) {
        const navTimestamp = sessionStorage.getItem(navigationTimestampKey);
        if (navTimestamp) {
          const elapsedMs = Date.now() - parseInt(navTimestamp, 10);
          if (elapsedMs > 2000) {
            // Clear stale flag
            sessionStorage.removeItem(navigationKey);
            sessionStorage.removeItem(navigationTimestampKey);
            isNavigating = false;
          }
        }
      }
    }
    
    if (!user || !workspaceId) return;
    
    // Skip entire useEffect logic if we're navigating (don't clear flag here!)
    if (isNavigating) {
      return;
    }

    const loadBrandData = async () => {
      let websiteFromDb = '';
      
      try {
        setMessage(t('loading.loadingWorkspace') + '...');
        setProgress(10);

        // Get brand DNA with extracted data
        const brandDnaRef = doc(db, 'brand_dna', workspaceId);
        const brandDnaSnap = await getDoc(brandDnaRef);
        
        if (!brandDnaSnap.exists()) {
          toast.error(tToasts('workspaceNotFound'));
          router.push('/home');
          return;
        }

        const brandData = brandDnaSnap.data();
        websiteFromDb = brandData?.brandIdentity?.website?.trim() || '';

        if (!websiteFromDb) {
          toast.error(tToasts('noWebsiteConfigured'));
          router.push(`/workspace/${workspaceId}/dashboard`);
          return;
        }

        setWebsite(websiteFromDb);
        setProgress(30);
        setMessage(t('loading.extractingBrandIdentity') + '...');

        // Check if brand extraction data already exists
        const existingBranding = brandData?.brandIdentity?.branding;
        const existingBrandName = brandData?.brandIdentity?.brandName;

        if (existingBranding || existingBrandName) {
          // Brand data already exists - load it
          console.log('[Brand Setup] Loading existing brand data from Brand DNA');
          
          const loadedBrandDna: BrandDNA = {
            workspaceId: workspaceId,
            brandIdentity: {
              brandName: existingBrandName,
              website: websiteFromDb,
              branding: existingBranding,
            },
            // Load existing content guidelines from Firestore
            contentGuidelines: brandData?.contentGuidelines || {}
          };
          
          console.log('[Brand Setup] Loaded brand DNA:', {
            hasLogo: !!existingBranding?.logo,
            logoUrl: existingBranding?.logo,
            brandName: existingBrandName,
            hasColors: !!existingBranding?.colors,
            colors: existingBranding?.colors,
            hasTypography: !!existingBranding?.typography,
            typography: existingBranding?.typography,
            hasContentGuidelines: !!brandData?.contentGuidelines,
            contentGuidelines: brandData?.contentGuidelines,
          });
          
          setBrandDna(loadedBrandDna);
          
          // Set logo preview if logo exists
          if (existingBranding?.logo) {
            setLogoPreview(existingBranding.logo);
          }
          
          setProgress(100);
          // Only set to brand-review if we're still in loading state
          // Don't override user navigation to other steps
          if (currentStep === 'loading') {
            setCurrentStep('brand-review');
          }
        } else {
          // No brand data yet - trigger extraction client-side as fallback
          // Prevent duplicate extraction calls (React Strict Mode runs effects twice)
          if (extractionInProgress.current || extractionAttempted) {
            console.log('[Brand Setup] Extraction already in progress or attempted, skipping duplicate call');
            // If extraction was already attempted but we're still in loading state,
            // check if brand data now exists (extraction may have completed)
            if (extractionAttempted && currentStep === 'loading') {
              const brandDnaRef = doc(db, 'brand_dna', workspaceId);
              const brandDnaSnap = await getDoc(brandDnaRef);
              const brandData = brandDnaSnap.data();
              const existingBranding = brandData?.brandIdentity?.branding;
              const existingBrandName = brandData?.brandIdentity?.brandName;
              
              if (existingBranding || existingBrandName) {
                // Data now exists, load it
                const loadedBrandDna: BrandDNA = {
                  workspaceId: workspaceId,
                  brandIdentity: {
                    brandName: existingBrandName,
                    website: websiteFromDb,
                    branding: existingBranding,
                  },
                  // Load existing content guidelines from Firestore
                  contentGuidelines: brandData?.contentGuidelines || {}
                };
                setBrandDna(loadedBrandDna);
                if (existingBranding?.logo) {
                  setLogoPreview(existingBranding.logo);
                }
                setProgress(100);
                // Only set to brand-review if we're still in loading state
                if (currentStep === 'loading') {
                  setCurrentStep('brand-review');
                }
              }
            }
            return;
          }
          
          extractionInProgress.current = true;
          setExtractionAttempted(true);
          console.log('[Brand Setup] No brand data found - triggering extraction');
          setMessage(t('loading.extractingBrandIdentity') + '...');
          setProgress(30);
          
          // Wait a moment to show brand identity extraction step
          await new Promise(resolve => setTimeout(resolve, 500));
          
          // Now show all three content guideline extractions as loading (they happen in parallel on backend)
          flushSync(() => {
            setProgress(50);
            setMessage(t('loading.extractingMainGoals') + ', ' + t('loading.extractingToneAndAudience') + ', ' + t('loading.extractingContentGuidelines') + '...');
          });
          
          // Trigger brand setup initialization
          const token = await user.getIdToken();
        
          try {
            const response = await fetch(`/api/workspace/${workspaceId}/brand-setup/initialize`, {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
                'Accept-Language': locale || 'en',
              },
            });
            
            if (!response.ok) {
              throw new Error('Brand extraction failed');
            }
            
            const result = await response.json();
            
            console.log('[Brand Setup] Client-side extraction result:', {
              hasData: !!result.data,
              hasLogo: !!result.data?.branding?.logo,
              logoUrl: result.data?.branding?.logo,
              brandName: result.data?.brandData?.brandName,
              hasColors: !!result.data?.branding?.colors,
              colors: result.data?.branding?.colors,
              hasTypography: !!result.data?.branding?.typography,
              typography: result.data?.branding?.typography,
            });
            
            if (result.data) {
              // Brief moment to show completion of parallel tasks
              await new Promise(resolve => setTimeout(resolve, 600));
              
              // Convert extracted data to BrandDNA format
              const extractedBrandDna: BrandDNA = {
                workspaceId: workspaceId,
                brandIdentity: {
                  brandName: result.data.brandData?.brandName || getBrandNameFromDomain(websiteFromDb),
                  website: websiteFromDb,
                  branding: result.data.branding,
                },
                contentGuidelines: {}
              };
              
              setBrandDna(extractedBrandDna);
              
              // Set logo preview if logo exists
              if (result.data.branding?.logo) {
                setLogoPreview(result.data.branding.logo);
              }
              
              // Store content guidelines suggestions if available
              // Resolve bilingual content to the current locale for display
              if (result.data.contentGuidelinesSuggestions) {
                const suggestions = result.data.contentGuidelinesSuggestions;
                setContentGuidelinesSuggestions({
                  mainGoals: resolveBilingualArray(suggestions.mainGoals, locale),
                  toneOfVoice: resolveBilingualArray(suggestions.toneOfVoice, locale),
                  targetAudience: resolveBilingualArray(suggestions.targetAudience, locale),
                  additionalGuidance: resolveBilingualString(suggestions.additionalGuidance, locale) ||
                                     suggestions.doNotMention || '', // Fallback to doNotMention for backward compatibility
                  language: suggestions.language || 'en',
                });
              }
              
              // Update progress to completion
              setProgress(100);
              
              // AI selection happens in background during setup-from-onboarding
              
              // Only set to brand-review if we're still in loading state
              if (currentStep === 'loading') {
                setCurrentStep('brand-review');
              }
            }
          } catch (error) {
            console.error('[Brand Setup] Extraction error:', error);
            toast.error(tToasts('failedExtractBrand'));
            
            // Still prepopulate brand name from domain
            const fallbackBrandDna: BrandDNA = {
              workspaceId: workspaceId,
              brandIdentity: {
                brandName: getBrandNameFromDomain(websiteFromDb),
                website: websiteFromDb,
              },
              contentGuidelines: {}
            };
            setBrandDna(fallbackBrandDna);
            // Only set to brand-review if we're still in loading state
            if (currentStep === 'loading') {
              setCurrentStep('brand-review');
            }
          } finally {
            extractionInProgress.current = false;
          }
        }

      } catch (error) {
        console.error('[Brand Setup] Error loading data:', error);
        toast.error(tToasts('failedLoadBrand'));
        // Still prepopulate brand name from domain if we have the website
        if (website) {
          const fallbackBrandDna: BrandDNA = {
            workspaceId: workspaceId,
            brandIdentity: {
              brandName: getBrandNameFromDomain(website),
              website: website,
            },
            contentGuidelines: {}
          };
          setBrandDna(fallbackBrandDna);
        }
        // Only set to brand-review if we're still in loading state
        if (currentStep === 'loading') {
          setCurrentStep('brand-review');
        }
      }
    };

    loadBrandData();
    
    return () => {
      // Reset extraction flag on cleanup
      extractionInProgress.current = false;
      // Clear navigation flags when component unmounts (successful navigation)
      if (typeof window !== 'undefined') {
        const navKey = `brand-setup-navigating-${workspaceId}`;
        const navTimeKey = `brand-setup-nav-time-${workspaceId}`;
        sessionStorage.removeItem(navKey);
        sessionStorage.removeItem(navTimeKey);
      }
    };
  }, [user, workspaceId, router, website, extractionAttempted, locale, t, tToasts, currentStep, navigationKey, navigationTimestampKey]);

  // Removed: mapWebsite function (no longer needed - AI handles page selection in background)


  const handleBrandReviewNext = () => {
    if (brandReviewSubStep === 'basic-info') {
      setBrandReviewSubStep('colors');
    } else if (brandReviewSubStep === 'colors') {
      setBrandReviewSubStep('typography');
    }
  };

  const handleBrandReviewBack = () => {
    if (brandReviewSubStep === 'typography') {
      setBrandReviewSubStep('colors');
    } else if (brandReviewSubStep === 'colors') {
      setBrandReviewSubStep('basic-info');
    }
  };

  const handleBrandReviewSave = () => {
    // Just validate - don't save anything yet
    // All data will be saved at the end after the last step
    
    if (!brandDna) {
      console.error('[Brand Setup] Missing brand data');
      return;
    }

    // Validate required fields
    if (!brandDna.brandIdentity?.brandName || brandDna.brandIdentity.brandName.trim() === '') {
      toast.error(tToasts('enterBrandName'));
      return;
    }

    console.log('[Brand Setup] Validation passed, moving to content guidelines');
    
    // Move to first content guidelines step (no database operations)
    setCurrentStep('content-goals');
  };

  const handleBrandReviewDataChange = (updates: Partial<BrandReviewStepData>) => {
    if (updates.brandDna) {
      setBrandDna(updates.brandDna);
    }
    if (updates.logoPreview !== undefined) {
      setLogoPreview(updates.logoPreview);
    }
    if (updates.selectedFile !== undefined) {
      setSelectedFile(updates.selectedFile);
    }
  };

  const handleFileSelect = async (file: File) => {
    setSelectedFile(file);
    // Create preview URL
    const previewUrl = URL.createObjectURL(file);
    setLogoPreview(previewUrl);
  };


  // Initialize content guidelines data from brand DNA or suggestions
  // Only run once to avoid overwriting user input
  // Uses locale to resolve bilingual content to the correct language
  React.useEffect(() => {
    // Skip if already initialized to preserve user input
    if (contentGuidelinesInitialized.current) {
      return;
    }

    if (brandDna?.contentGuidelines) {
      // Use bilingual resolution helpers - they handle both legacy and bilingual formats
      setContentGuidelinesData({
        mainGoals: resolveBilingualArray(brandDna.contentGuidelines.mainGoals, locale),
        toneOfVoice: resolveBilingualArray(brandDna.contentGuidelines.toneOfVoice, locale),
        additionalGuidance: resolveBilingualString(brandDna.contentGuidelines.additionalGuidance, locale) ||
                           (brandDna.contentGuidelines.doNotMention || ''), // Fallback to doNotMention for backward compatibility
        targetAudience: resolveBilingualArray(brandDna.contentGuidelines.targetAudience, locale),
        language: brandDna.contentGuidelines.language || 'en',
      });
      contentGuidelinesInitialized.current = true;
    } else if (contentGuidelinesSuggestions) {
      // Use suggestions if brand DNA doesn't have content guidelines yet
      // Suggestions from API are already resolved to arrays/strings by the extraction response handler
      setContentGuidelinesData({
        mainGoals: contentGuidelinesSuggestions.mainGoals || [],
        toneOfVoice: contentGuidelinesSuggestions.toneOfVoice || [],
        additionalGuidance: contentGuidelinesSuggestions.additionalGuidance || '',
        targetAudience: contentGuidelinesSuggestions.targetAudience || [],
        language: contentGuidelinesSuggestions.language || 'en',
      });
      contentGuidelinesInitialized.current = true;
    }
  }, [brandDna, contentGuidelinesSuggestions, locale]);

  const handleContentGuidelinesStepChange = (updates: Partial<ContentGuidelinesStepData>) => {
    setContentGuidelinesData(prev => ({ ...prev, ...updates }));
  };

  const handleContentGuidelinesStepNext = () => {
    if (currentStep === 'content-goals') {
      setCurrentStep('content-tone');
    } else if (currentStep === 'content-tone') {
      setCurrentStep('content-audience');
    } else if (currentStep === 'content-audience') {
      setCurrentStep('content-guidelines');
    } else if (currentStep === 'content-guidelines') {
      setCurrentStep('content-language');
    }
  };

  const handleContentGuidelinesStepBack = () => {
    if (currentStep === 'content-language') {
      setCurrentStep('content-guidelines');
    } else if (currentStep === 'content-guidelines') {
      setCurrentStep('content-audience');
    } else if (currentStep === 'content-audience') {
      setCurrentStep('content-tone');
    } else if (currentStep === 'content-tone') {
      setCurrentStep('content-goals');
    } else if (currentStep === 'content-goals') {
      setCurrentStep('brand-review');
    }
  };

  const handleContentGuidelinesSave = async () => {
    if (!workspaceId || !user || !brandDna) {
      console.error('[Brand Setup] Missing workspace ID, user, or brand data');
      await handleComplete();
      return;
    }

    try {
      console.log('[Brand Setup] Saving ALL brand setup data (brand identity + content guidelines)...');

      // Step 1: Handle logo upload if there's a selected file
      let finalLogoUrl = brandDna.brandIdentity?.branding?.logo;
      let logoUploadFailed = false;
      
      if (selectedFile) {
        try {
          console.log('[Brand Setup] Uploading new logo...');
          // Delete old logo if exists
          if (finalLogoUrl) {
            const { StorageService } = await import('@/services/storage-service');
            await StorageService.deleteWorkspaceLogo(finalLogoUrl);
          }
          // Upload new logo
          const { StorageService } = await import('@/services/storage-service');
          finalLogoUrl = await StorageService.uploadWorkspaceLogo(workspaceId, selectedFile);
          console.log('[Brand Setup] Logo uploaded successfully:', finalLogoUrl);
        } catch (uploadError) {
          console.error('[Brand Setup] Logo upload failed:', uploadError);
          logoUploadFailed = true;
          // Keep existing logo URL if upload fails
        }
      }

      // Step 2: Build content guidelines from step data
      // Save in bilingual format to support language switching
      const contentGuidelines: Partial<BrandDNA['contentGuidelines']> = {};

      // Helper to create bilingual structure from user-edited content
      // When user edits, we save their content to both languages to maintain consistency
      const toBilingualArray = (values: string[]) => ({
        en: values,
        es: values,
      });

      const toBilingualString = (value: string) => ({
        en: value,
        es: value,
      });

      if (contentGuidelinesData.mainGoals && contentGuidelinesData.mainGoals.length > 0) {
        contentGuidelines.mainGoals = toBilingualArray(contentGuidelinesData.mainGoals);
      }

      if (contentGuidelinesData.toneOfVoice && contentGuidelinesData.toneOfVoice.length > 0) {
        contentGuidelines.toneOfVoice = toBilingualArray(contentGuidelinesData.toneOfVoice);
      }

      if (contentGuidelinesData.targetAudience && contentGuidelinesData.targetAudience.length > 0) {
        contentGuidelines.targetAudience = toBilingualArray(contentGuidelinesData.targetAudience);
      }

      if (contentGuidelinesData.additionalGuidance && contentGuidelinesData.additionalGuidance.trim()) {
        contentGuidelines.additionalGuidance = toBilingualString(contentGuidelinesData.additionalGuidance.trim());
      }

      // Always save the language (default to 'en' if not set)
      contentGuidelines.language = contentGuidelinesData.language || 'en';

      // Step 3: Build complete brand DNA with logo (excluding undefined values for Firestore)
      const branding = {
        ...brandDna.brandIdentity?.branding,
      };
      
      // Only update logo if we have a valid URL (not undefined)
      if (finalLogoUrl !== undefined) {
        branding.logo = finalLogoUrl;
      }

      const completeBrandDna = {
        ...brandDna,
        brandIdentity: {
          ...brandDna.brandIdentity,
          branding,
        },
        contentGuidelines: Object.fromEntries(
          Object.entries(contentGuidelines).filter(([, value]) => value !== undefined)
        )
      };

      // Step 4: Update workspace name and logo
      const workspaceName = brandDna.brandIdentity?.brandName || 'My Workspace';
      console.log('[Brand Setup] Updating workspace name and logo...');
      await DatabaseService.updateWorkspace(workspaceId, {
        name: workspaceName,
        ...(finalLogoUrl ? { logoUrl: finalLogoUrl } : {}),
      });

      // Step 5: Save complete brand DNA to Firestore
      console.log('[Brand Setup] Saving complete brand DNA to Firestore...');
      const brandDnaRef = doc(db, 'brand_dna', workspaceId);
      await setDoc(brandDnaRef, completeBrandDna as unknown as Record<string, unknown>, { merge: true });

      console.log('[Brand Setup] Brand setup completed successfully!');

      // Step 6: Refresh workspace data
      await refreshData();

      // Show success or warning message
      if (logoUploadFailed) {
        toast.warning('Brand setup complete, but logo upload failed. Please upload logo from settings.');
      } else {
        toast.success(tToasts('brandSetupComplete'));
      }
      
      // Complete setup - redirect to dashboard
      await handleComplete();
    } catch (error) {
      console.error('[Brand Setup] Error saving brand setup data:', error);
      toast.error(tToasts('failedSaveContentGuidelines'));
    }
  };

  // Removed: All page selection handlers (no longer needed - AI handles this automatically in background)

  // Removed: Check datastore useEffect (page-selection step no longer exists)

  const handleComplete = async () => {
    // Set navigation flag in sessionStorage to prevent useEffect from running during navigation
    // This persists across component remounts unlike refs. Also store timestamp to detect stale flags.
    if (typeof window !== 'undefined') {
      sessionStorage.setItem(navigationKey, 'true');
      sessionStorage.setItem(navigationTimestampKey, Date.now().toString());
    }
    
    setCurrentStep('complete');
    
    try {
      console.log('[Brand Setup] Completing setup, refreshing workspace data...');
      
      // Refresh workspace data to ensure context is up to date before redirect
      await refreshData();
      
      console.log('[Brand Setup] Workspace data refreshed, redirecting to dashboard...');
      
      // Use router.replace to avoid back button issues and prevent redirect loops
      router.replace(`/workspace/${workspaceId}/dashboard`);
    } catch (error) {
      console.error('[Brand Setup] Error during completion:', error);
      // Still redirect even if refresh fails
      router.replace(`/workspace/${workspaceId}/dashboard`);
    }
  };

  // Define steps for sidebar - brand review sub-steps are now independent items
  const setupSteps = [
    { number: 1, title: t('review.subSteps.basicInfo'), step: 'brand-review' as SetupStep, subStep: 'basic-info' as BrandReviewSubStep },
    { number: 2, title: t('review.subSteps.colors'), step: 'brand-review' as SetupStep, subStep: 'colors' as BrandReviewSubStep },
    { number: 3, title: t('review.subSteps.typography'), step: 'brand-review' as SetupStep, subStep: 'typography' as BrandReviewSubStep },
    { number: 4, title: t('steps.mainGoals'), step: 'content-goals' as SetupStep },
    { number: 5, title: t('steps.toneOfVoice'), step: 'content-tone' as SetupStep },
    { number: 6, title: t('steps.targetAudience'), step: 'content-audience' as SetupStep },
    { number: 7, title: t('steps.contentGuidelines'), step: 'content-guidelines' as SetupStep },
    { number: 8, title: t('steps.language'), step: 'content-language' as SetupStep },
  ];

  const getCurrentStepNumber = () => {
    if (currentStep === 'brand-review') {
      switch (brandReviewSubStep) {
        case 'basic-info': return 1;
        case 'colors': return 2;
        case 'typography': return 3;
        default: return 1;
      }
    }
    switch (currentStep) {
      case 'content-goals': return 4;
      case 'content-tone': return 5;
      case 'content-audience': return 6;
      case 'content-guidelines': return 7;
      case 'content-language': return 8;
      case 'complete': return 8;
      default: return 0;
    }
  };

  // Don't render anything if we're navigating away (prevents any flash during navigation)
  // Check for stale flags before deciding to skip render
  let isNavigatingNow = false;
  if (typeof window !== 'undefined') {
    isNavigatingNow = sessionStorage.getItem(navigationKey) === 'true';
    if (isNavigatingNow) {
      const navTimestamp = sessionStorage.getItem(navigationTimestampKey);
      if (navTimestamp) {
        const elapsedMs = Date.now() - parseInt(navTimestamp, 10);
        if (elapsedMs > 2000) {
          // Clear stale flag
          sessionStorage.removeItem(navigationKey);
          sessionStorage.removeItem(navigationTimestampKey);
          isNavigatingNow = false;
        }
      }
    }
  }
  
  if (isNavigatingNow) {
    return null;
  }

  if (!user) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 bg-palette-dark overflow-y-auto">
      {/* Loading Step */}
      {currentStep === 'loading' && (
        <div className="min-h-screen flex items-center justify-center bg-palette-dark">
          <div className="flex flex-col items-center max-w-md w-full px-6">
            {/* Animated Icon */}
            <div className="mb-8 relative">
              <div className="absolute inset-0 animate-ping opacity-20">
                <Globe className="w-16 h-16 text-palette-orange" />
              </div>
              <Globe className="w-16 h-16 text-palette-orange animate-pulse" />
            </div>

            {/* Heading */}
            <h2 className="text-3xl font-bold text-white mb-2 text-center">
              {t('loading.title')}
            </h2>
            
            {/* Status Message */}
            <p className="text-palette-orange/80 text-center mb-8 min-h-[24px]">
              {message}
            </p>

            {/* Progress Bar */}
            <div className="w-full mb-8">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-white/60">{t('loading.progress')}</span>
                <span className="text-sm font-semibold text-white">{Math.round(progress)}%</span>
              </div>
              <div className="h-2 bg-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-palette-orange to-palette-orange/80 rounded-full transition-all duration-500 ease-out"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>

            {/* Tasks */}
            <div className="w-full space-y-3">
              <div className={`flex items-center gap-3 p-3 rounded-lg ${progress >= 10 ? 'bg-green-500/10 border border-green-500/30' : 'bg-white/5 border border-white/10'}`}>
                <div className={`flex items-center justify-center w-6 h-6 rounded-full ${progress >= 10 ? 'bg-green-500/20 text-green-500' : 'bg-white/10 text-white/40'}`}>
                  {progress >= 10 ? (<CheckCircle2 className="w-4 h-4" />) : (<div className="w-3 h-3 border-2 border-white/40 border-t-transparent rounded-full animate-spin" />)}
                </div>
                <span className="text-sm text-white/90 font-medium">{t('loading.loadingWorkspace')}</span>
              </div>
              <div className={`flex items-center gap-3 p-3 rounded-lg ${progress >= 30 ? 'bg-green-500/10 border border-green-500/30' : progress >= 10 ? 'bg-palette-orange/10 border border-palette-orange/30' : 'bg-white/5 border border-white/10'}`}>
                <div className={`flex items-center justify-center w-6 h-6 rounded-full ${progress >= 30 ? 'bg-green-500/20 text-green-500' : progress >= 10 ? 'bg-palette-orange/20 text-palette-orange' : 'bg-white/10 text-white/40'}`}>
                  {progress >= 30 ? (<CheckCircle2 className="w-4 h-4" />) : progress >= 10 ? (<div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" />) : (<Sparkles className="w-4 h-4" />)}
                </div>
                <span className="text-sm text-white/90 font-medium">{t('loading.extractingBrandIdentity')}</span>
              </div>
              {/* Last three items run in parallel - all active at once when progress >= 50 */}
              <div className={`flex items-center gap-3 p-3 rounded-lg ${progress >= 100 ? 'bg-green-500/10 border border-green-500/30' : progress >= 50 ? 'bg-palette-orange/10 border border-palette-orange/30' : 'bg-white/5 border border-white/10'}`}>
                <div className={`flex items-center justify-center w-6 h-6 rounded-full ${progress >= 100 ? 'bg-green-500/20 text-green-500' : progress >= 50 ? 'bg-palette-orange/20 text-palette-orange' : 'bg-white/10 text-white/40'}`}>
                  {progress >= 100 ? (<CheckCircle2 className="w-4 h-4" />) : progress >= 50 ? (<div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" />) : (<Sparkles className="w-4 h-4" />)}
                </div>
                <span className="text-sm text-white/90 font-medium">{t('loading.extractingMainGoals')}</span>
              </div>
              <div className={`flex items-center gap-3 p-3 rounded-lg ${progress >= 100 ? 'bg-green-500/10 border border-green-500/30' : progress >= 50 ? 'bg-palette-orange/10 border border-palette-orange/30' : 'bg-white/5 border border-white/10'}`}>
                <div className={`flex items-center justify-center w-6 h-6 rounded-full ${progress >= 100 ? 'bg-green-500/20 text-green-500' : progress >= 50 ? 'bg-palette-orange/20 text-palette-orange' : 'bg-white/10 text-white/40'}`}>
                  {progress >= 100 ? (<CheckCircle2 className="w-4 h-4" />) : progress >= 50 ? (<div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" />) : (<Sparkles className="w-4 h-4" />)}
                </div>
                <span className="text-sm text-white/90 font-medium">{t('loading.extractingToneAndAudience')}</span>
              </div>
              <div className={`flex items-center gap-3 p-3 rounded-lg ${progress >= 100 ? 'bg-green-500/10 border border-green-500/30' : progress >= 50 ? 'bg-palette-orange/10 border border-palette-orange/30' : 'bg-white/5 border border-white/10'}`}>
                <div className={`flex items-center justify-center w-6 h-6 rounded-full ${progress >= 100 ? 'bg-green-500/20 text-green-500' : progress >= 50 ? 'bg-palette-orange/20 text-palette-orange' : 'bg-white/10 text-white/40'}`}>
                  {progress >= 100 ? (<CheckCircle2 className="w-4 h-4" />) : progress >= 50 ? (<div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" />) : (<Sparkles className="w-4 h-4" />)}
                </div>
                <span className="text-sm text-white/90 font-medium">{t('loading.extractingContentGuidelines')}</span>
              </div>
            </div>

            {/* Hint */}
            <p className="text-white/40 text-xs text-center mt-8">
              {t('loading.hint')}
            </p>
          </div>
        </div>
      )}

      {/* Removed: Datastore Creation Loading Step - now happens in background */}

      {/* Brand Review Step */}
      {currentStep === 'brand-review' && brandDna && (
        <div className="min-h-screen flex flex-col md:flex-row bg-palette-dark">
          {/* Left Sidebar - Navy Blue with Progress */}
          <div className="hidden md:flex w-[400px] bg-palette-navy text-white p-8 flex-col relative overflow-hidden border-r border-palette-cream/10">
            {/* Decorative background pattern */}
            <div className="absolute inset-0 opacity-5">
              <div className="absolute top-0 left-0 w-64 h-64 bg-palette-orange rounded-full -translate-x-1/2 -translate-y-1/2"></div>
              <div className="absolute bottom-0 right-0 w-96 h-96 bg-palette-blue rounded-full translate-x-1/3 translate-y-1/3"></div>
            </div>

            <div className="relative z-10 flex flex-col h-full">
              {/* Logo and Welcome */}
              <div className="mb-12">
                <div className="mb-6">
                  <Image 
                    src="/logo.svg" 
                    alt="Antwork Logo" 
                    width={48} 
                    height={48}
                    className="object-contain brightness-0 invert"
                  />
                </div>
                <h1 className="text-3xl font-bold mb-2">{t('sidebar.title')}</h1>
                <p className="text-white/70 text-sm">
                  {t('sidebar.subtitle')}
                </p>
              </div>

              {/* Setup Progress */}
              <div className="mb-6">
                <h3 className="text-sm font-semibold mb-4 text-white/90">{t('sidebar.setupProgress')}</h3>
                <div className="space-y-3">
                  {setupSteps.map((step) => {
                    // Check if this step matches both currentStep AND subStep (for brand review items)
                    const isCurrent = step.subStep 
                      ? (currentStep === step.step && brandReviewSubStep === step.subStep)
                      : (currentStep === step.step);
                    const isCompleted = getCurrentStepNumber() > step.number;
                    const canNavigate = isCompleted || isCurrent;
                    
                    return (
                      <button
                        key={step.number}
                        onClick={() => {
                          if (canNavigate) {
                            setCurrentStep(step.step);
                            // If this step has a subStep, also set the brandReviewSubStep
                            if (step.subStep) {
                              setBrandReviewSubStep(step.subStep);
                            }
                          }
                        }}
                        disabled={!canNavigate}
                        className={`w-full flex items-center gap-3 transition-all rounded-lg p-2 -mx-2 ${
                          isCurrent 
                            ? 'bg-white/10' 
                            : canNavigate
                            ? 'hover:bg-white/5 cursor-pointer' 
                            : 'cursor-not-allowed'
                        }`}
                      >
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                          isCurrent
                            ? 'bg-palette-orange text-white' 
                            : isCompleted
                            ? 'bg-green-500 text-white'
                            : 'bg-white/10 text-white/50'
                        }`}>
                          {isCompleted ? <CheckCircle2 className="w-5 h-5" /> : step.number}
                        </div>
                        <div className="flex-1 text-left">
                          <div className={`text-sm font-medium transition-all ${
                            isCurrent
                              ? 'text-white' 
                              : isCompleted
                              ? 'text-white/80'
                              : 'text-white/50'
                          }`}>
                            {step.title}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Progress Bar */}
              <div className="mt-auto">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm text-white/70">Progress</span>
                  <span className="text-sm font-semibold text-white">{getCurrentStepNumber()} of {setupSteps.length}</span>
                </div>
                <div className="h-2 bg-white/10 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-palette-orange rounded-full transition-all duration-500 ease-out"
                    style={{ width: `${(getCurrentStepNumber() / setupSteps.length) * 100}%` }}
                  ></div>
                </div>
              </div>
            </div>
          </div>

          {/* Mobile Progress Header */}
          <div className="md:hidden bg-palette-navy text-white px-4 py-4">
            <div className="flex items-center gap-3 mb-3">
              <Image 
                src="/logo.svg" 
                alt="Antwork Logo" 
                width={32} 
                height={32}
                className="object-contain brightness-0 invert"
              />
              <div className="flex-1">
                <h1 className="text-lg font-bold">Configuración de Marca</h1>
                <p className="text-xs text-white/70">
                  Paso {getCurrentStepNumber()} de {setupSteps.length}
                </p>
              </div>
            </div>
            <div className="h-2 bg-white/10 rounded-full overflow-hidden">
              <div 
                className="h-full bg-palette-orange rounded-full transition-all duration-500 ease-out"
                style={{ width: `${(getCurrentStepNumber() / setupSteps.length) * 100}%` }}
              ></div>
            </div>
          </div>

          {/* Right Content Area */}
          <div className="flex-1 flex flex-col min-h-screen bg-palette-dark">
            {/* Add padding bottom on mobile for fixed footer */}
            <div className="flex-1 flex items-start md:items-center justify-center px-4 sm:px-6 md:px-12 py-6 md:py-12 pb-24 md:pb-12 overflow-y-auto">
              <div className="w-full max-w-2xl">
                {/* Header */}
                <div className="mb-6 md:mb-8 text-center">
                  <h2 className="text-2xl md:text-4xl font-bold text-white mb-2 md:mb-3">
                    {brandReviewSubStep === 'basic-info' && t('review.subSteps.basicInfo')}
                    {brandReviewSubStep === 'colors' && t('review.subSteps.colors')}
                    {brandReviewSubStep === 'typography' && t('review.subSteps.typography')}
                  </h2>
                  <p className="text-sm md:text-base text-gray-400">
                    {brandReviewSubStep === 'basic-info' && t('review.subSteps.basicInfoDescription')}
                    {brandReviewSubStep === 'colors' && t('review.subSteps.colorsDescription')}
                    {brandReviewSubStep === 'typography' && t('review.subSteps.typographyDescription')}
                  </p>
                </div>

                {/* Content Card */}
                <div className="bg-palette-dark-lighter/50 border border-palette-cream/10 rounded-xl md:rounded-2xl p-4 md:p-8">
                  {brandReviewSubStep === 'basic-info' && (
                    <BasicInformationStep
                      data={{
                        brandDna,
                        logoPreview,
                        selectedFile
                      }}
                      onChange={handleBrandReviewDataChange}
                      onFileSelect={handleFileSelect}
                    />
                  )}
                  {brandReviewSubStep === 'colors' && (
                    <ColorPaletteStep
                      data={{
                        brandDna,
                        logoPreview,
                        selectedFile
                      }}
                      onChange={handleBrandReviewDataChange}
                    />
                  )}
                  {brandReviewSubStep === 'typography' && (
                    <TypographyStep
                      data={{
                        brandDna,
                        logoPreview,
                        selectedFile
                      }}
                      onChange={handleBrandReviewDataChange}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Footer Navigation - Fixed on mobile, static on desktop */}
            <div className="fixed md:relative bottom-0 left-0 right-0 md:bottom-auto md:left-auto md:right-auto mt-auto border-t border-palette-cream/10 bg-palette-dark px-4 sm:px-6 md:px-12 py-3 md:py-4 z-40 safe-area-bottom">
              <div className="max-w-2xl mx-auto flex justify-between items-center gap-3">
                <Button
                  variant="ghost"
                  onClick={handleBrandReviewBack}
                  disabled={brandReviewSubStep === 'basic-info'}
                  className="flex-1 text-palette-cream/70 hover:text-palette-cream hover:bg-palette-cream/10 h-11 md:h-10 text-sm gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ChevronRight className="w-4 h-4 rotate-180" />
                  <span className="font-medium">{t('common.back')}</span>
                </Button>
                <Button
                  onClick={brandReviewSubStep === 'typography' ? handleBrandReviewSave : handleBrandReviewNext}
                  className="flex-1 bg-palette-orange text-white hover:bg-palette-orange/90 gap-1 h-11 md:h-10 text-sm font-medium"
                >
                  <span>{brandReviewSubStep === 'typography' ? t('common.continue') : t('common.next')}</span>
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Content Guidelines Steps */}
      {(currentStep === 'content-goals' || currentStep === 'content-tone' || currentStep === 'content-audience' || currentStep === 'content-guidelines' || currentStep === 'content-language') && brandDna && (
        <div className="min-h-screen flex flex-col md:flex-row bg-palette-dark">
          {/* Left Sidebar - Navy Blue with Progress */}
          <div className="hidden md:flex w-[400px] bg-palette-navy text-white p-8 flex-col relative overflow-hidden border-r border-palette-cream/10">
            {/* Decorative background pattern */}
            <div className="absolute inset-0 opacity-5">
              <div className="absolute top-0 left-0 w-64 h-64 bg-palette-orange rounded-full -translate-x-1/2 -translate-y-1/2"></div>
              <div className="absolute bottom-0 right-0 w-96 h-96 bg-palette-blue rounded-full translate-x-1/3 translate-y-1/3"></div>
            </div>

            <div className="relative z-10 flex flex-col h-full">
              {/* Logo and Welcome */}
              <div className="mb-12">
                <div className="mb-6">
                  <Image 
                    src="/logo.svg" 
                    alt="Antwork Logo" 
                    width={48} 
                    height={48}
                    className="object-contain brightness-0 invert"
                  />
                </div>
                <h1 className="text-3xl font-bold mb-2">{t('sidebar.title')}</h1>
                <p className="text-white/70 text-sm">
                  {t('sidebar.subtitle')}
                </p>
                    </div>

              {/* Setup Progress */}
              <div className="mb-6">
                <h3 className="text-sm font-semibold mb-4 text-white/90">{t('sidebar.setupProgress')}</h3>
                <div className="space-y-3">
                  {setupSteps.map((step) => {
                    // Check if this step matches both currentStep AND subStep (for brand review items)
                    const isCurrent = step.subStep 
                      ? (currentStep === step.step && brandReviewSubStep === step.subStep)
                      : (currentStep === step.step);
                    const isCompleted = getCurrentStepNumber() > step.number;
                    const canNavigate = isCompleted || isCurrent;
                    
                    return (
                      <button
                        key={step.number}
                        onClick={() => {
                          if (canNavigate) {
                            setCurrentStep(step.step);
                            // If this step has a subStep, also set the brandReviewSubStep
                            if (step.subStep) {
                              setBrandReviewSubStep(step.subStep);
                            }
                          }
                        }}
                        disabled={!canNavigate}
                        className={`w-full flex items-center gap-3 transition-all rounded-lg p-2 -mx-2 ${
                          isCurrent 
                            ? 'bg-white/10' 
                            : canNavigate
                            ? 'hover:bg-white/5 cursor-pointer' 
                            : 'cursor-not-allowed'
                        }`}
                      >
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                          isCurrent
                            ? 'bg-palette-orange text-white' 
                            : isCompleted
                            ? 'bg-green-500 text-white'
                            : 'bg-white/10 text-white/50'
                        }`}>
                          {isCompleted ? <CheckCircle2 className="w-5 h-5" /> : step.number}
                        </div>
                        <div className="flex-1 text-left">
                          <div className={`text-sm font-medium transition-all ${
                            isCurrent
                              ? 'text-white' 
                              : isCompleted
                              ? 'text-white/80'
                              : 'text-white/50'
                          }`}>
                            {step.title}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Progress Bar */}
              <div className="mt-auto">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm text-white/70">{t('sidebar.progress')}</span>
                  <span className="text-sm font-semibold text-white">{getCurrentStepNumber()} {t('sidebar.of')} {setupSteps.length}</span>
                              </div>
                <div className="h-2 bg-white/10 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-palette-orange rounded-full transition-all duration-500 ease-out"
                    style={{ width: `${(getCurrentStepNumber() / setupSteps.length) * 100}%` }}
                  ></div>
                            </div>
                        </div>
                      </div>
          </div>

          {/* Mobile Progress Header */}
          <div className="md:hidden bg-palette-navy text-white px-4 py-4">
            <div className="flex items-center gap-3 mb-3">
              <Image 
                src="/logo.svg" 
                alt="Antwork Logo" 
                width={32} 
                height={32}
                className="object-contain brightness-0 invert"
              />
              <div className="flex-1">
                <h1 className="text-lg font-bold">Configuración de Marca</h1>
                <p className="text-xs text-white/70">
                  Paso {getCurrentStepNumber()} de {setupSteps.length}
                </p>
                            </div>
                            </div>
            <div className="h-2 bg-white/10 rounded-full overflow-hidden">
              <div 
                className="h-full bg-palette-orange rounded-full transition-all duration-500 ease-out"
                style={{ width: `${(getCurrentStepNumber() / setupSteps.length) * 100}%` }}
              ></div>
                        </div>
                      </div>

          {/* Right Content Area - Full Screen */}
          <div className="flex-1 flex flex-col min-h-screen bg-palette-dark">
            {/* Add padding bottom on mobile for fixed footer */}
            <div className="flex-1 flex items-start md:items-center justify-center px-4 sm:px-6 md:px-12 py-6 md:py-12 pb-24 md:pb-12 overflow-y-auto">
              <div className="w-full max-w-2xl">
                {/* Header */}
                <div className="mb-6 md:mb-8 text-center">
                  <h2 className="text-2xl md:text-4xl font-bold text-white mb-2 md:mb-3">
                    {currentStep === 'content-goals' && t('contentSteps.goals.title')}
                    {currentStep === 'content-tone' && t('contentSteps.tone.title')}
                    {currentStep === 'content-audience' && t('contentSteps.audience.title')}
                    {currentStep === 'content-guidelines' && t('contentSteps.guidelines.title')}
                    {currentStep === 'content-language' && t('contentSteps.language.title')}
                  </h2>
                  <p className="text-sm md:text-base text-gray-400">
                    {currentStep === 'content-goals' && t('contentSteps.goals.description')}
                    {currentStep === 'content-tone' && t('contentSteps.tone.description')}
                    {currentStep === 'content-audience' && t('contentSteps.audience.description')}
                    {currentStep === 'content-guidelines' && t('contentSteps.guidelines.description')}
                    {currentStep === 'content-language' && t('contentSteps.language.description')}
                  </p>
                </div>

                {/* Content Card */}
                <div className="bg-palette-dark-lighter/50 border border-palette-cream/10 rounded-xl md:rounded-2xl p-4 md:p-8">
                  {currentStep === 'content-goals' && (
                    <MainGoalsStep
                      data={contentGuidelinesData}
                      suggestions={contentGuidelinesSuggestions || undefined}
                      onChange={handleContentGuidelinesStepChange}
                      onNext={handleContentGuidelinesStepNext}
                      onBack={handleContentGuidelinesStepBack}
                      isFirst={true}
                      isLast={false}
                    />
                  )}
                  {currentStep === 'content-tone' && (
                    <ToneOfVoiceStep
                      data={contentGuidelinesData}
                      suggestions={contentGuidelinesSuggestions || undefined}
                      onChange={handleContentGuidelinesStepChange}
                      onNext={handleContentGuidelinesStepNext}
                      onBack={handleContentGuidelinesStepBack}
                      isFirst={false}
                      isLast={false}
                    />
                  )}
                  {currentStep === 'content-audience' && (
                    <TargetAudienceStep
                      data={contentGuidelinesData}
                      suggestions={contentGuidelinesSuggestions || undefined}
                      onChange={handleContentGuidelinesStepChange}
                      onNext={handleContentGuidelinesStepNext}
                      onBack={handleContentGuidelinesStepBack}
                      isFirst={false}
                      isLast={false}
                    />
                  )}
                  {currentStep === 'content-guidelines' && (
                    <ContentGuidelinesStep
                      data={contentGuidelinesData}
                      suggestions={contentGuidelinesSuggestions || undefined}
                      onChange={handleContentGuidelinesStepChange}
                      onNext={handleContentGuidelinesStepNext}
                      onBack={handleContentGuidelinesStepBack}
                      isFirst={false}
                      isLast={false}
                    />
                  )}
                  {currentStep === 'content-language' && (
                    <LanguageStep
                      data={contentGuidelinesData}
                      suggestions={contentGuidelinesSuggestions || undefined}
                      onChange={handleContentGuidelinesStepChange}
                      onNext={handleContentGuidelinesStepNext}
                      onBack={handleContentGuidelinesStepBack}
                      isFirst={false}
                      isLast={true}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Footer Navigation - Fixed on mobile, static on desktop */}
            <div className="fixed md:relative bottom-0 left-0 right-0 md:bottom-auto md:left-auto md:right-auto mt-auto border-t border-palette-cream/10 bg-palette-dark px-4 sm:px-6 md:px-12 py-3 md:py-4 z-40 safe-area-bottom">
              <div className="max-w-2xl mx-auto flex justify-between items-center gap-3">
                <Button
                  variant="ghost"
                  onClick={handleContentGuidelinesStepBack}
                  className="flex-1 text-palette-cream/70 hover:text-palette-cream hover:bg-palette-cream/10 h-11 md:h-10 text-sm gap-1"
                >
                  <ChevronRight className="w-4 h-4 rotate-180" />
                  <span className="font-medium">{t('common.back')}</span>
                </Button>
                {currentStep === 'content-language' ? (
                  <Button
                    onClick={handleContentGuidelinesSave}
                    className="flex-1 bg-palette-orange text-white hover:bg-palette-orange/90 gap-1 h-11 md:h-10 text-sm font-medium"
                    disabled={!contentGuidelinesData.mainGoals.length || !contentGuidelinesData.toneOfVoice.length || !contentGuidelinesData.targetAudience.length}
                  >
                    <span>{t('common.completeSetup')}</span>
                    <CheckCircle2 className="w-4 h-4" />
                  </Button>
                ) : (
                  <Button
                    onClick={handleContentGuidelinesStepNext}
                    className="flex-1 bg-palette-orange text-white hover:bg-palette-orange/90 gap-1 h-11 md:h-10 text-sm font-medium"
                    disabled={
                      (currentStep === 'content-goals' && !contentGuidelinesData.mainGoals.length) ||
                      (currentStep === 'content-tone' && !contentGuidelinesData.toneOfVoice.length) ||
                      (currentStep === 'content-audience' && !contentGuidelinesData.targetAudience.length)
                    }
                  >
                    <span>{t('common.next')}</span>
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Page Selection Step - Removed (AI handles this automatically) */}
    </div>
  );
}

