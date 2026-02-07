'use client'

import { useAuth } from '@/components/auth/auth-context';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import React, { useEffect, useState, useRef } from 'react';
import { db } from '@/lib/firebase';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import type { BrandDNA, ContentGuidelines } from '@/types/database';
import { resolveBilingualArray, resolveBilingualString, isBilingualStringArray, isBilingualString } from '@/types/database';
import { Button } from '@/components/ui/button';
import { Sparkles, ChevronRight, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { DatabaseService } from '@/services/database-service';
import { useWorkspace } from '@/contexts/workspace-context';
import Image from 'next/image';
import {
  BasicInformationStep,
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
// Note: Brand extraction and datastore creation are now triggered server-side
// in the Stripe webhook (checkout.session.completed) for onboarding flows

// No longer need ExtractedBrandData - using BrandDNA interface from database types

type SetupStep = 'loading' | 'brand-review' | 'content-goals' | 'content-tone' | 'content-audience' | 'content-guidelines' | 'content-language' | 'complete';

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

/**
 * Get favicon URL from website using Google's favicon service
 * This provides a reliable way to get favicons during loading
 */
function getFaviconUrl(websiteUrl: string): string | null {
  try {
    const url = new URL(websiteUrl.startsWith('http') ? websiteUrl : `https://${websiteUrl}`);
    const domain = url.hostname;
    // Use Google's favicon service for reliable favicon fetching
    return `https://www.google.com/s2/favicons?domain=${domain}&sz=128`;
  } catch {
    return null;
  }
}

/**
 * Get clean domain name from website URL (without protocol and www)
 * e.g., "https://www.example.com/page" -> "example.com"
 */
function getDomainFromUrl(websiteUrl: string): string {
  try {
    const url = new URL(websiteUrl.startsWith('http') ? websiteUrl : `https://${websiteUrl}`);
    return url.hostname.replace(/^www\./, '');
  } catch {
    return websiteUrl;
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
  const [progress, setProgress] = useState(0);
  const [, setMessage] = useState('Starting...');
  const [brandDna, setBrandDna] = useState<BrandDNA | null>(null);
  const [website, setWebsite] = useState<string>('');
  const [contentGuidelinesSuggestions, setContentGuidelinesSuggestions] = useState<Partial<ContentGuidelinesStepData> | null>(null);
  // Store the raw bilingual suggestions from Firestore to preserve both languages when saving
  const [rawBilingualSuggestions, setRawBilingualSuggestions] = useState<Partial<ContentGuidelines> | null>(null);
  const [contentGuidelinesData, setContentGuidelinesData] = useState<ContentGuidelinesStepData>({
    mainGoals: [],
    toneOfVoice: [],
    additionalGuidance: '',
    targetAudience: [],
    language: 'en',
  });
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [faviconError, setFaviconError] = useState(false);

  // Cloud Tasks extraction status tracking
  const [extractionStatus, setExtractionStatus] = useState<BrandDNA['extractionStatus']>(undefined);
  const [showSkipOption, setShowSkipOption] = useState(false);
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const extractionStartTimeRef = useRef<number | null>(null);
  const pollCountRef = useRef(0); // Track number of polls before fallback
  const isFirstPollRef = useRef(true); // Track if this is the first poll (for detecting already-completed extraction on page load)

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

    // Redirect guard: if brand data already has content guidelines (completed in onboarding),
    // redirect to dashboard instead of showing the brand-setup wizard again.
    // This handles stale bookmarks/URLs after the new onboarding flow.
    const checkAndRedirect = async () => {
      try {
        const brandDnaRef = doc(db, 'brand_dna', workspaceId);
        const brandDnaSnap = await getDoc(brandDnaRef);
        if (brandDnaSnap.exists()) {
          const brandData = brandDnaSnap.data();
          const mainGoals = brandData?.contentGuidelines?.mainGoals;
          const hasMainGoals = Array.isArray(mainGoals)
            ? mainGoals.length > 0
            : mainGoals && typeof mainGoals === 'object' && (mainGoals.en?.length > 0 || mainGoals.es?.length > 0);
          if (hasMainGoals) {
            console.log('[Brand Setup] Brand data already has content guidelines from onboarding, redirecting to dashboard');
            hasCompletedOnboardingRef.current = true;
            router.replace(`/workspace/${workspaceId}/dashboard`);
            return;
          }
        }
      } catch (error) {
        console.error('[Brand Setup] Error checking brand data for redirect guard:', error);
      }

      // No existing content guidelines - proceed with normal onboarding completion
      console.log('[Brand Setup] Running completeOnboarding (from=onboarding)...');
      hasCompletedOnboardingRef.current = true;
      toast.success('Payment complete! Setting up your workspace...');

      // Clean up query param from URL (without page reload)
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.delete('from');
        window.history.replaceState({}, '', url.pathname + (url.search || ''));
      }
    };

    checkAndRedirect();
  }, [user, authLoading, searchParams, workspaceId, isMounted, router]);

  // Poll for brand extraction status (Cloud Tasks approach)
  // This replaces the old direct HTTP call with polling for task completion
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

    // Poll for extraction status
    const pollExtractionStatus = async () => {
      try {
        const brandDnaRef = doc(db, 'brand_dna', workspaceId);
        const brandDnaSnap = await getDoc(brandDnaRef);

        if (!brandDnaSnap.exists()) {
          toast.error(tToasts('workspaceNotFound'));
          router.push('/home');
          return;
        }

        const brandData = brandDnaSnap.data();
        const websiteFromDb = brandData?.brandIdentity?.website?.trim() || '';
        const status = brandData?.extractionStatus as BrandDNA['extractionStatus'];
        const existingBranding = brandData?.brandIdentity?.branding;
        const existingBrandName = brandData?.brandIdentity?.brandName;

        // Set website if not already set
        if (websiteFromDb && !website) {
          setWebsite(websiteFromDb);
        }

        // Validate website exists
        if (!websiteFromDb) {
          toast.error(tToasts('noWebsiteConfigured'));
          router.push(`/workspace/${workspaceId}/dashboard`);
          return;
        }

        // Update extraction status
        setExtractionStatus(status);

        // Track when extraction started for timeout logic
        if ((status === 'extracting' || status === 'queued' || status === 'extracting_guidelines') && !extractionStartTimeRef.current) {
          extractionStartTimeRef.current = Date.now();
        }

        // Show skip option after 45 seconds
        if (extractionStartTimeRef.current) {
          const elapsed = Date.now() - extractionStartTimeRef.current;
          if (elapsed > 90000 && (status === 'extracting' || status === 'retrying' || status === 'queued' || status === 'extracting_guidelines')) {
            setShowSkipOption(true);
          }
        }

        // Update progress based on status
        if (status === 'queued') {
          setProgress(25);
          setMessage(t('loading.loadingWorkspace') + '...');
        } else if (status === 'extracting') {
          setProgress(40);
          setMessage(t('loading.extractingBrandIdentity') + '...');
        } else if (status === 'retrying') {
          setProgress(50);
          setMessage(t('loading.extractingBrandIdentity') + '...');
        } else if (status === 'extracting_guidelines') {
          setProgress(60);
          setMessage(t('loading.extractingContentGuidelines') + '...');
        }

        // Check if extraction completed with data
        if (status === 'completed' && (existingBranding || existingBrandName)) {
          // Stop polling
          if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
          }

          console.log('[Brand Setup] Cloud Tasks branding extraction completed');

          // Check if this is the first poll - if so, extraction was already complete before page load
          // In this case, skip the loading animation entirely
          const wasAlreadyCompleted = isFirstPollRef.current;
          isFirstPollRef.current = false;

          if (wasAlreadyCompleted) {
            console.log('[Brand Setup] Extraction was already complete on page load, skipping loading animation');

            // Load the extracted branding data immediately
            const loadedBrandDna: BrandDNA = {
              workspaceId,
              brandIdentity: {
                brandName: existingBrandName,
                website: websiteFromDb,
                branding: existingBranding,
              },
              contentGuidelines: brandData?.contentGuidelines || {},
            };

            setBrandDna(loadedBrandDna);
            if (existingBranding?.logo) {
              setLogoPreview(existingBranding.logo);
            }

            // Load existing content guidelines suggestions if available
            if (brandData?.contentGuidelinesSuggestions) {
              const suggestions = brandData.contentGuidelinesSuggestions;
              setRawBilingualSuggestions(suggestions);
              setContentGuidelinesSuggestions({
                mainGoals: resolveBilingualArray(suggestions.mainGoals, locale),
                toneOfVoice: resolveBilingualArray(suggestions.toneOfVoice, locale),
                targetAudience: resolveBilingualArray(suggestions.targetAudience, locale),
                additionalGuidance: resolveBilingualString(suggestions.additionalGuidance, locale) ||
                                   suggestions.doNotMention || '',
                language: suggestions.language || 'en',
              });
            }

            setProgress(100);
            if (currentStep === 'loading') {
              setCurrentStep('brand-review');
            }
            return;
          }

          // Extraction just completed while we were polling
          // Content guidelines are now generated server-side and stored in Firestore

          // Load content guidelines suggestions from Firestore if available
          if (brandData?.contentGuidelinesSuggestions) {
            const suggestions = brandData.contentGuidelinesSuggestions;
            setRawBilingualSuggestions(suggestions);
            setContentGuidelinesSuggestions({
              mainGoals: resolveBilingualArray(suggestions.mainGoals, locale),
              toneOfVoice: resolveBilingualArray(suggestions.toneOfVoice, locale),
              targetAudience: resolveBilingualArray(suggestions.targetAudience, locale),
              additionalGuidance: resolveBilingualString(suggestions.additionalGuidance, locale) ||
                                 suggestions.doNotMention || '',
              language: suggestions.language || 'en',
            });
            console.log('[Brand Setup] Content guidelines loaded from Firestore');
          }

          // Load the extracted branding data
          const loadedBrandDna: BrandDNA = {
            workspaceId,
            brandIdentity: {
              brandName: existingBrandName,
              website: websiteFromDb,
              branding: existingBranding,
            },
            contentGuidelines: brandData?.contentGuidelines || {},
          };

          setBrandDna(loadedBrandDna);
          if (existingBranding?.logo) {
            setLogoPreview(existingBranding.logo);
          }

          setProgress(100);
          if (currentStep === 'loading') {
            setCurrentStep('brand-review');
          }
          return;
        }

        // Check if data already exists (no Cloud Tasks status)
        if (!status && (existingBranding || existingBrandName)) {
          // Stop polling
          if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
          }

          console.log('[Brand Setup] Existing brand data found (no Cloud Tasks status)');

          const loadedBrandDna: BrandDNA = {
            workspaceId,
            brandIdentity: {
              brandName: existingBrandName,
              website: websiteFromDb,
              branding: existingBranding,
            },
            contentGuidelines: brandData?.contentGuidelines || {},
          };

          // Load content guidelines suggestions if available
          if (brandData?.contentGuidelinesSuggestions) {
            const suggestions = brandData.contentGuidelinesSuggestions;
            setRawBilingualSuggestions(suggestions);
            setContentGuidelinesSuggestions({
              mainGoals: resolveBilingualArray(suggestions.mainGoals, locale),
              toneOfVoice: resolveBilingualArray(suggestions.toneOfVoice, locale),
              targetAudience: resolveBilingualArray(suggestions.targetAudience, locale),
              additionalGuidance: resolveBilingualString(suggestions.additionalGuidance, locale) ||
                                 suggestions.doNotMention || '',
              language: suggestions.language || 'en',
            });
          }

          setBrandDna(loadedBrandDna);
          if (existingBranding?.logo) {
            setLogoPreview(existingBranding.logo);
          }

          setProgress(100);
          if (currentStep === 'loading') {
            setCurrentStep('brand-review');
          }
          return;
        }

        // Handle failure
        if (status === 'failed') {
          // Stop polling
          if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
          }

          console.log('[Brand Setup] Cloud Tasks extraction failed:', brandData?.extractionError);

          // Show manual entry with prepopulated brand name
          const fallbackBrandDna: BrandDNA = {
            workspaceId,
            brandIdentity: {
              brandName: getBrandNameFromDomain(websiteFromDb),
              website: websiteFromDb,
            },
            contentGuidelines: {},
          };

          setBrandDna(fallbackBrandDna);
          if (currentStep === 'loading') {
            setCurrentStep('brand-review');
          }
          toast.error(brandData?.extractionError || tToasts('failedExtractBrand'));
          return;
        }

        // Mark first poll as complete (used to detect already-completed extraction on page load)
        isFirstPollRef.current = false;

        // Increment poll counter
        pollCountRef.current += 1;

        // If no status and no data after 10 polls (20 seconds), go to manual entry
        // Brand extraction is triggered server-side by the Stripe webhook for onboarding flows
        // and by setupWorkspace() for workspace creation flows
        // We wait longer because the webhook can take 5+ seconds to complete
        if (!status && !existingBranding && !existingBrandName && pollCountRef.current >= 10) {
          console.log('[Brand Setup] No extraction status or data after', pollCountRef.current, 'polls, proceeding to manual entry');

          // Stop polling
          if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
          }

          // Create default brand DNA for manual entry
          const fallbackBrandDna: BrandDNA = {
            workspaceId,
            brandIdentity: {
              brandName: getBrandNameFromDomain(websiteFromDb),
              website: websiteFromDb,
            },
            contentGuidelines: {},
          };

          setBrandDna(fallbackBrandDna);
          setProgress(100);
          if (currentStep === 'loading') {
            setCurrentStep('brand-review');
          }
        }
      } catch (error) {
        console.error('[Brand Setup] Polling error:', error);
      }
    };

    // Initial check
    pollExtractionStatus();

    // Start polling every 2 seconds
    pollIntervalRef.current = setInterval(pollExtractionStatus, 2000);

    return () => {
      // Cleanup polling on unmount
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
      pollCountRef.current = 0;
      // Clear navigation flags when component unmounts (successful navigation)
      if (typeof window !== 'undefined') {
        const navKey = `brand-setup-navigating-${workspaceId}`;
        const navTimeKey = `brand-setup-nav-time-${workspaceId}`;
        sessionStorage.removeItem(navKey);
        sessionStorage.removeItem(navTimeKey);
      }
    };
  }, [user, workspaceId, router, website, locale, t, tToasts, currentStep, navigationKey, navigationTimestampKey]);

  // Removed: mapWebsite function (no longer needed - AI handles page selection in background)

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
      // The user edits content in their current locale - preserve the AI-generated content for the other locale
      const contentGuidelines: Partial<BrandDNA['contentGuidelines']> = {};

      const currentLang = locale === 'es' ? 'es' : 'en';
      const otherLang = currentLang === 'en' ? 'es' : 'en';

      // Helper to create bilingual array: user's edits for current locale, AI suggestion for other locale
      const toBilingualArray = (values: string[], rawField: typeof rawBilingualSuggestions extends null ? never : 'mainGoals' | 'toneOfVoice' | 'targetAudience') => {
        const rawValue = rawBilingualSuggestions?.[rawField];
        const otherLangValues = rawValue && isBilingualStringArray(rawValue)
          ? rawValue[otherLang] || []
          : values; // Fallback to duplicating if no bilingual suggestion exists
        return {
          [currentLang]: values,
          [otherLang]: otherLangValues,
        } as { en: string[]; es: string[] };
      };

      // Helper to create bilingual string: user's edits for current locale, AI suggestion for other locale
      const toBilingualString = (value: string) => {
        const rawValue = rawBilingualSuggestions?.additionalGuidance;
        const otherLangValue = rawValue && isBilingualString(rawValue)
          ? rawValue[otherLang] || ''
          : value; // Fallback to duplicating if no bilingual suggestion exists
        return {
          [currentLang]: value,
          [otherLang]: otherLangValue,
        } as { en: string; es: string };
      };

      if (contentGuidelinesData.mainGoals && contentGuidelinesData.mainGoals.length > 0) {
        contentGuidelines.mainGoals = toBilingualArray(contentGuidelinesData.mainGoals, 'mainGoals');
      }

      if (contentGuidelinesData.toneOfVoice && contentGuidelinesData.toneOfVoice.length > 0) {
        contentGuidelines.toneOfVoice = toBilingualArray(contentGuidelinesData.toneOfVoice, 'toneOfVoice');
      }

      if (contentGuidelinesData.targetAudience && contentGuidelinesData.targetAudience.length > 0) {
        contentGuidelines.targetAudience = toBilingualArray(contentGuidelinesData.targetAudience, 'targetAudience');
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

  // Handle skip extraction - allows user to proceed with manual entry
  // Extraction continues in background via Cloud Tasks
  const handleSkipExtraction = () => {
    console.log('[Brand Setup] User skipped extraction, proceeding to manual entry');

    // Stop polling
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }

    // Create fallback brand DNA with just the website
    const fallbackBrandDna: BrandDNA = {
      workspaceId,
      brandIdentity: {
        brandName: getBrandNameFromDomain(website),
        website,
      },
      contentGuidelines: {},
    };

    setBrandDna(fallbackBrandDna);
    setCurrentStep('brand-review');
    toast.info(t('loading.skippedExtraction'));
  };

  // Define steps for sidebar - all brand identity merged into one step
  const setupSteps = [
    { number: 1, title: t('review.subSteps.basicInfo'), step: 'brand-review' as SetupStep },
    { number: 2, title: t('steps.mainGoals'), step: 'content-goals' as SetupStep },
    { number: 3, title: t('steps.toneOfVoice'), step: 'content-tone' as SetupStep },
    { number: 4, title: t('steps.targetAudience'), step: 'content-audience' as SetupStep },
    { number: 5, title: t('steps.contentGuidelines'), step: 'content-guidelines' as SetupStep },
    { number: 6, title: t('steps.language'), step: 'content-language' as SetupStep },
  ];

  const getCurrentStepNumber = () => {
    switch (currentStep) {
      case 'brand-review': return 1;
      case 'content-goals': return 2;
      case 'content-tone': return 3;
      case 'content-audience': return 4;
      case 'content-guidelines': return 5;
      case 'content-language': return 6;
      case 'complete': return 6;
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
            {/* Brand Logo/Favicon or Antwork Logo */}
            <div className="mb-6 relative">
              {logoPreview ? (
                <Image
                  src={logoPreview}
                  alt="Brand Logo"
                  width={80}
                  height={80}
                  className="rounded-full object-contain bg-white/10 p-2"
                />
              ) : website && getFaviconUrl(website) && !faviconError ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={getFaviconUrl(website)!}
                  alt="Brand Favicon"
                  width={64}
                  height={64}
                  className="rounded-lg object-contain bg-white p-3"
                  onError={() => setFaviconError(true)}
                />
              ) : (
                <Image
                  src="/logo.svg"
                  alt="Antwork Logo"
                  width={64}
                  height={64}
                  className="rounded-lg object-contain bg-white/10 p-3"
                />
              )}
            </div>

            {/* Domain Name */}
            {website && (
              <p className="text-palette-orange font-semibold text-lg mb-2 text-center">
                {getDomainFromUrl(website)}
              </p>
            )}

            {/* Heading */}
            <h2 className="text-2xl font-bold text-white mb-6 text-center">
              {t('loading.title')}
            </h2>

            {/* Progress Bar */}
            <div className="w-full mb-6">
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
            <div className="w-full space-y-2">
              {/* Step 1: Loading workspace */}
              <div className={`flex items-center gap-3 p-3 rounded-lg ${progress >= 20 ? 'bg-green-500/10 border border-green-500/30' : 'bg-palette-orange/10 border border-palette-orange/30'}`}>
                <div className={`flex items-center justify-center w-6 h-6 rounded-full ${progress >= 20 ? 'bg-green-500/20 text-green-500' : 'bg-palette-orange/20 text-palette-orange'}`}>
                  {progress >= 20 ? (<CheckCircle2 className="w-4 h-4" />) : (<div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" />)}
                </div>
                <span className="text-sm text-white/90">{t('loading.loadingWorkspace')}</span>
              </div>
              {/* Step 2: Extracting brand identity */}
              <div className={`flex items-center gap-3 p-3 rounded-lg ${progress >= 60 ? 'bg-green-500/10 border border-green-500/30' : progress >= 20 ? 'bg-palette-orange/10 border border-palette-orange/30' : 'bg-white/5 border border-white/10'}`}>
                <div className={`flex items-center justify-center w-6 h-6 rounded-full ${progress >= 60 ? 'bg-green-500/20 text-green-500' : progress >= 20 ? 'bg-palette-orange/20 text-palette-orange' : 'bg-white/10 text-white/40'}`}>
                  {progress >= 60 ? (<CheckCircle2 className="w-4 h-4" />) : progress >= 20 ? (<div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" />) : (<Sparkles className="w-4 h-4" />)}
                </div>
                <div className="flex-1">
                  <span className="text-sm text-white/90">{t('loading.extractingBrandIdentity')}</span>
                  {extractionStatus === 'retrying' && (
                    <p className="text-xs text-palette-orange/80 mt-0.5">{t('loading.retrying')}</p>
                  )}
                </div>
              </div>
              {/* Step 3: Extracting content guidelines */}
              <div className={`flex items-center gap-3 p-3 rounded-lg ${progress >= 100 ? 'bg-green-500/10 border border-green-500/30' : progress >= 60 ? 'bg-palette-orange/10 border border-palette-orange/30' : 'bg-white/5 border border-white/10'}`}>
                <div className={`flex items-center justify-center w-6 h-6 rounded-full ${progress >= 100 ? 'bg-green-500/20 text-green-500' : progress >= 60 ? 'bg-palette-orange/20 text-palette-orange' : 'bg-white/10 text-white/40'}`}>
                  {progress >= 100 ? (<CheckCircle2 className="w-4 h-4" />) : progress >= 60 ? (<div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" />) : (<Sparkles className="w-4 h-4" />)}
                </div>
                <span className="text-sm text-white/90">{t('loading.extractingContentGuidelines')}</span>
              </div>
            </div>

            {/* Skip option - shown after 45 seconds */}
            {showSkipOption && (
              <div className="mt-6 text-center">
                <p className="text-white/60 text-sm mb-3">
                  {t('loading.takingLonger')}
                </p>
                <Button
                  variant="ghost"
                  onClick={handleSkipExtraction}
                  className="text-palette-orange hover:text-palette-orange/80 hover:bg-palette-orange/10"
                >
                  {t('loading.skipAndEnterManually')}
                </Button>
              </div>
            )}

            {/* Hint - only show if skip option is not visible */}
            {!showSkipOption && (
              <p className="text-white/40 text-xs text-center mt-6">
                {t('loading.hint')}
              </p>
            )}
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
                    const isCurrent = currentStep === step.step;
                    const isCompleted = getCurrentStepNumber() > step.number;
                    const canNavigate = isCompleted || isCurrent;

                    return (
                      <button
                        key={step.number}
                        onClick={() => {
                          if (canNavigate) {
                            setCurrentStep(step.step);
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
              <div className="w-full max-w-3xl">
                {/* Header */}
                <div className="mb-6 md:mb-8 text-center">
                  <h2 className="text-2xl md:text-4xl font-bold text-white mb-2 md:mb-3">
                    {t('review.subSteps.basicInfo')}
                  </h2>
                  <p className="text-sm md:text-base text-gray-400">
                    {t('review.subSteps.basicInfoDescription')}
                  </p>
                </div>

                {/* Brand Identity - Logo, Name, Colors, Typography */}
                <BasicInformationStep
                  data={{
                    brandDna,
                    logoPreview,
                    selectedFile
                  }}
                  onChange={handleBrandReviewDataChange}
                  onFileSelect={handleFileSelect}
                />
              </div>
            </div>

            {/* Footer Navigation - Fixed on mobile, static on desktop */}
            <div className="fixed md:relative bottom-0 left-0 right-0 md:bottom-auto md:left-auto md:right-auto mt-auto border-t border-palette-cream/10 bg-palette-dark px-4 sm:px-6 md:px-12 py-3 md:py-4 z-40 safe-area-bottom">
              <div className="max-w-3xl mx-auto flex justify-end">
                <Button
                  onClick={handleBrandReviewSave}
                  className="bg-palette-orange hover:bg-palette-orange text-white gap-1 h-11 md:h-10 text-sm font-medium px-8"
                >
                  <span>{t('common.continue')}</span>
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
                    const isCurrent = currentStep === step.step;
                    const isCompleted = getCurrentStepNumber() > step.number;
                    const canNavigate = isCompleted || isCurrent;

                    return (
                      <button
                        key={step.number}
                        onClick={() => {
                          if (canNavigate) {
                            setCurrentStep(step.step);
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
              <div className="w-full max-w-3xl">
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

                {/* Content Steps - No card wrapper for full-width content */}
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

            {/* Footer Navigation - Fixed on mobile, static on desktop */}
            <div className="fixed md:relative bottom-0 left-0 right-0 md:bottom-auto md:left-auto md:right-auto mt-auto border-t border-palette-cream/10 bg-palette-dark px-4 sm:px-6 md:px-12 py-3 md:py-4 z-40 safe-area-bottom">
              <div className="max-w-3xl mx-auto flex justify-between items-center gap-3">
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
                    className="flex-1 bg-palette-orange hover:bg-palette-orange text-white gap-1 h-11 md:h-10 text-sm font-medium"
                    disabled={!contentGuidelinesData.mainGoals.length || !contentGuidelinesData.toneOfVoice.length || !contentGuidelinesData.targetAudience.length}
                  >
                    <span>{t('common.completeSetup')}</span>
                    <CheckCircle2 className="w-4 h-4" />
                  </Button>
                ) : (
                  <Button
                    onClick={handleContentGuidelinesStepNext}
                    className="flex-1 bg-palette-orange hover:bg-palette-orange text-white gap-1 h-11 md:h-10 text-sm font-medium"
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

