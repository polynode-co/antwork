'use client'

import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { useSubscription } from '@/hooks/use-subscription';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useRouter, useSearchParams, useParams } from 'next/navigation';
import { useEffect, useState, useCallback, useRef, Suspense } from 'react';
import React from 'react';
import { DatabaseService } from '@/services/database-service';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import Image from 'next/image';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, doc, setDoc, getDoc, Timestamp } from 'firebase/firestore';
import type { SocialAccount, BrandDNA, ContentGuidelines } from '@/types/database';
import { resolveBilingualArray, resolveBilingualString, isBilingualStringArray, isBilingualString } from '@/types/database';
import {
  ChevronLeft,
  AlertCircle,
  CheckCircle2,
  Globe,
  Info,
  Sparkles,
} from 'lucide-react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { SocialIconButton } from '@/components/socials/social-icon-button';
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account';
import { PlanCard } from '@/components/pricing/plan-card';
import { PLANS } from '@/components/pricing/plan-data';
import { PlanComparisonTable } from '@/components/pricing/plan-comparison-table';
import { validateWebsiteFormat, normalizeWebsiteUrl, extractDomain, isValidDomainFormat } from '@/lib/website-validation';
import {
  BasicInformationStep,
  type BrandReviewStepData
} from '@/components/forms/brand-dna/brand-review-steps';
import {
  MainGoalsStep,
  ToneOfVoiceStep,
  TargetAudienceStep,
  ContentGuidelinesStep,
  LanguageStep,
  type ContentGuidelinesStepData
} from '@/components/forms/brand-dna/content-guidelines-steps';

/**
 * Extract brand name from domain without TLD
 */
function getBrandNameFromDomain(websiteUrl: string): string {
  try {
    const url = new URL(websiteUrl.startsWith('http') ? websiteUrl : `https://${websiteUrl}`);
    const hostname = url.hostname.replace(/^www\./, '');
    const parts = hostname.split('.');
    const domainName = parts[0];
    return domainName.charAt(0).toUpperCase() + domainName.slice(1);
  } catch {
    return '';
  }
}

/**
 * Get favicon URL from website using Google's favicon service
 */
function getFaviconFromWebsite(websiteUrl: string): string | null {
  try {
    const url = new URL(websiteUrl.startsWith('http') ? websiteUrl : `https://${websiteUrl}`);
    return `https://www.google.com/s2/favicons?domain=${url.hostname}&sz=128`;
  } catch {
    return null;
  }
}

/**
 * Get clean domain name from website URL
 */
function getDomainFromUrl(websiteUrl: string): string {
  try {
    const url = new URL(websiteUrl.startsWith('http') ? websiteUrl : `https://${websiteUrl}`);
    return url.hostname.replace(/^www\./, '');
  } catch {
    return websiteUrl;
  }
}

function OnboardingPageContent() {
  const { user, userProfile } = useAuth();
  useWorkspace(); // Keep context mounted for workspace data
  const { subscription, loading: subscriptionLoading } = useSubscription();
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = useParams();
  const locale = (params.locale as string) || 'en';
  const isRecoveryMode = searchParams.get('recovery') === 'true';
  const t = useTranslations('onboarding');
  const tToasts = useTranslations('onboarding.toasts');
  const tSetup = useTranslations('brandSetup');

  // Core state
  const [currentStep, setCurrentStep] = useState(1);
  const [hasInitializedStep, setHasInitializedStep] = useState(false);
  const [isResolvingStep, setIsResolvingStep] = useState(true); // True until we've determined the correct starting step
  const [visitedSteps, setVisitedSteps] = useState<Set<number>>(new Set([1]));
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);
  const [connectedAccounts, setConnectedAccounts] = useState<SocialAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<string>('');
  const [isLoadingPayment, setIsLoadingPayment] = useState(false);
  const isCompletingOnboarding = useRef(false);
  const hasCompletedRef = useRef(false);
  const pendingPaymentSuccess = useRef(false);
  const pendingPaymentCanceled = useRef(false);
  const hasCheckedWorkspace = useRef(false);
  const hasRedirectedCompleted = useRef(false);
  const hasLoadedInitialWebsite = useRef(false);

  // Website state
  const [formData, setFormData] = useState({
    website: userProfile?.website || '',
  });
  const [websiteError, setWebsiteError] = useState<string | null>(null);
  const [isValidatingWebsite, setIsValidatingWebsite] = useState(false);
  const [websiteServerValidated, setWebsiteServerValidated] = useState(false);
  const [faviconUrl, setFaviconUrl] = useState<string | null>(null);
  const [faviconError, setFaviconError] = useState(false);
  const websiteValidationTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const faviconTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Brand extraction state (new)
  const [brandDna, setBrandDna] = useState<BrandDNA | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [extractionStatus, setExtractionStatus] = useState<BrandDNA['extractionStatus']>(undefined);
  const [extractionProgress, setExtractionProgress] = useState(0);
  const [showSkipExtraction, setShowSkipExtraction] = useState(false);
  const [extractionFaviconError, setExtractionFaviconError] = useState(false);
  const extractionStartTimeRef = useRef<number | null>(null);
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const pollCountRef = useRef(0);
  const extractionTriggeredRef = useRef(false);
  const autoTriggerRef = useRef(false); // Track if auto-trigger from landing page was attempted
  const hasResumedStepRef = useRef(false); // Track if we've already resumed to the correct step on mount

  // Content guidelines state (new)
  const [contentGuidelinesData, setContentGuidelinesData] = useState<ContentGuidelinesStepData>({
    mainGoals: [],
    toneOfVoice: [],
    additionalGuidance: '',
    targetAudience: [],
    language: 'en',
  });
  const [contentGuidelinesSuggestions, setContentGuidelinesSuggestions] = useState<Partial<ContentGuidelinesStepData> | null>(null);
  const [rawBilingualSuggestions, setRawBilingualSuggestions] = useState<Partial<ContentGuidelines> | null>(null);
  const contentGuidelinesInitialized = useRef(false);

  // Dynamic step calculation
  const hasWebsite = !!formData.website?.trim();
  // TEMPORARY: Skip payment step when env var is set (to allow free trial onboarding)
  const skipPayment = process.env.NEXT_PUBLIC_SKIP_PAYMENT_STEP === 'true';
  const totalSteps = hasWebsite ? (skipPayment ? 9 : 10) : (skipPayment ? 2 : 3);

  // Map logical step numbers to step content
  // With website (10 steps): 1=website, 2=extraction, 3=brandReview, 4=goals, 5=tone, 6=audience, 7=guidelines, 8=language, 9=social, 10=payment
  // Without website (3 steps): 1=website, 2=social, 3=payment
  // When skipPayment: payment step is removed, last step is social
  const getStepType = (step: number): string => {
    if (hasWebsite) {
      switch (step) {
        case 1: return 'website';
        case 2: return 'extraction';
        case 3: return 'brandReview';
        case 4: return 'goals';
        case 5: return 'tone';
        case 6: return 'audience';
        case 7: return 'guidelines';
        case 8: return 'language';
        case 9: return 'social';
        case 10: return skipPayment ? 'social' : 'payment';
        default: return 'website';
      }
    } else {
      switch (step) {
        case 1: return 'website';
        case 2: return 'social';
        case 3: return skipPayment ? 'social' : 'payment';
        default: return 'website';
      }
    }
  };

  const getSocialStep = () => hasWebsite ? 9 : 2;
  const getPaymentStep = () => hasWebsite ? 10 : 3;

  // Client-side website URL validation
  const validateWebsite = (url: string): string | null => {
    const errorKey = validateWebsiteFormat(url);
    if (errorKey) {
      return t(`steps.step3.validation.${errorKey}`);
    }
    return null;
  };

  // Server-side website validation
  const validateWebsiteServer = useCallback(async (url: string): Promise<{ valid: boolean; error?: string; warning?: string }> => {
    if (!url || url.trim() === '') {
      return { valid: true };
    }

    try {
      const response = await fetch('/api/validate-website', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ website: url }),
      });

      const data = await response.json();

      if (!data.valid) {
        switch (data.errorType) {
          case 'dns':
            return { valid: false, error: t('steps.step3.validation.domainNotFound') };
          case 'timeout':
            return { valid: true, warning: t('steps.step3.validation.websiteTimeout') };
          case 'ssl':
            return { valid: true, warning: t('steps.step3.validation.sslError') };
          case 'reachability':
            return { valid: true, warning: t('steps.step3.validation.websiteUnreachable') };
          case 'format':
            return { valid: false, error: t('steps.step3.validation.invalidUrl') };
          default:
            return { valid: true };
        }
      }

      return { valid: true };
    } catch {
      console.warn('[Onboarding] Failed to validate website server-side');
      return { valid: true };
    }
  }, [t]);

  // ========== Payment success handler ==========
  const handlePaymentSuccess = useCallback(async () => {
    if (!user?.uid || !workspaceId) {
      console.error('[Onboarding] Missing user or workspace after payment');
      toast.error('Something went wrong. Please refresh and try again.');
      return;
    }

    isCompletingOnboarding.current = true;
    hasCompletedRef.current = true;

    try {
      console.log('[Onboarding] Payment success - brand data already saved, redirecting to dashboard');
      toast.success('Payment setup complete! Setting up your workspace...');

      // Clean up onboarding localStorage
      if (typeof window !== 'undefined') {
        localStorage.removeItem('antwork_pending_website');
        localStorage.removeItem('antwork_onboarding_return_step');
        if (workspaceId) localStorage.removeItem(`antwork_onboarding_visited_${workspaceId}`);
      }

      // Brand data was already saved before checkout in handleStartTrial
      // Always redirect to dashboard (brand setup was done pre-payment)
      // Trigger guided tour for new users
      window.location.href = `/workspace/${workspaceId}/chat?showTour=true`;
    } catch (error) {
      console.error('[Onboarding] Error during payment success handling:', error);
      toast.error('Setup complete, but something went wrong. Please refresh.');
      isCompletingOnboarding.current = false;
    }
  }, [user, workspaceId]);

  // ========== Cleanup timeouts on unmount ==========
  useEffect(() => {
    // Safety timeout: if step resolution hasn't completed within 3s, show whatever we have
    const safetyTimeout = setTimeout(() => {
      setIsResolvingStep(false);
    }, 3000);

    return () => {
      clearTimeout(safetyTimeout);
      if (websiteValidationTimeoutRef.current) {
        clearTimeout(websiteValidationTimeoutRef.current);
      }
      if (faviconTimeoutRef.current) {
        clearTimeout(faviconTimeoutRef.current);
      }
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
      }
    };
  }, []);

  // ========== Fetch favicon when website URL changes ==========
  useEffect(() => {
    if (!formData.website || formData.website.length < 4) {
      setFaviconUrl(null);
      setFaviconError(false);
      return;
    }

    if (faviconTimeoutRef.current) {
      clearTimeout(faviconTimeoutRef.current);
    }

    faviconTimeoutRef.current = setTimeout(() => {
      try {
        const domain = extractDomain(formData.website);

        if (!domain || !isValidDomainFormat(domain)) {
          setFaviconUrl(null);
          setFaviconError(false);
          return;
        }

        const favicon = `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;
        setFaviconUrl(favicon);
        setFaviconError(false);
      } catch {
        setFaviconUrl(null);
        setFaviconError(false);
      }
    }, 500);

    return () => {
      if (faviconTimeoutRef.current) {
        clearTimeout(faviconTimeoutRef.current);
      }
    };
  }, [formData.website]);

  // ========== Redirect logic ==========
  useEffect(() => {
    if (isCompletingOnboarding.current || hasCompletedRef.current) return;

    if (isRecoveryMode) {
      console.log('[Onboarding] Recovery mode detected, allowing workspace recreation');
      if (user?.uid) {
        sessionStorage.removeItem(`onboarding_completed_redirect_${user.uid}`);
        sessionStorage.removeItem(`onboarding_loop_detected_${user.uid}`);
      }
      return;
    }

    const success = searchParams.get('success');
    const error = searchParams.get('error');
    const isReturningFromOAuth = success || error;
    const isOnOnboardingPage = typeof window !== 'undefined' && window.location.pathname.includes('/onboarding');
    const hasRedirectedToHome = user?.uid && sessionStorage.getItem(`onboarding_completed_redirect_${user.uid}`) === 'true';
    const redirectLoopCheck = user?.uid && sessionStorage.getItem(`onboarding_loop_detected_${user.uid}`) === 'true';

    if (!user) {
      if (isReturningFromOAuth) {
        console.log('[Onboarding] Returning from OAuth, waiting for auth to hydrate...');
        return;
      }
      if (isOnOnboardingPage) {
        router.push('/login');
      }
    } else if (subscription && !subscriptionLoading && !hasRedirectedCompleted.current && !hasRedirectedToHome && !redirectLoopCheck && isOnOnboardingPage) {
      console.log('[Onboarding] User has subscription, redirecting to home');
      hasRedirectedCompleted.current = true;
      if (user?.uid) {
        sessionStorage.setItem(`onboarding_completed_redirect_${user.uid}`, 'true');
        sessionStorage.setItem(`onboarding_loop_detected_${user.uid}`, 'true');
      }
      window.location.href = '/home';
    } else if (redirectLoopCheck && subscription && isOnOnboardingPage) {
      console.log('[Onboarding] Redirect loop detected - showing onboarding form instead of redirecting');
    }
  }, [user, router, isRecoveryMode, searchParams, subscription, subscriptionLoading]);

  // ========== Check or create workspace on mount ==========
  useEffect(() => {
    const checkOrCreateWorkspace = async () => {
      if (!user?.uid) return;

      if (subscription && !subscriptionLoading) {
        console.log('[Onboarding] User has subscription, skipping workspace check');
        return;
      }

      if (hasCheckedWorkspace.current) return;
      hasCheckedWorkspace.current = true;

      console.log('[Onboarding] Checking for existing workspaces in database...');

      try {
        const existingWorkspaces = await DatabaseService.getWorkspacesByUser(user.uid);
        console.log('[Onboarding] Found existing workspaces:', existingWorkspaces.length);

        if (existingWorkspaces.length > 0) {
          const firstWorkspace = existingWorkspaces[0];
          console.log('[Onboarding] Using existing workspace:', firstWorkspace.id);
          setWorkspaceId(prev => prev !== firstWorkspace.id ? firstWorkspace.id : prev);
        } else {
          console.log('[Onboarding] No existing workspace found. Creating workspace now...');
          try {
            const newWorkspaceId = await DatabaseService.createWorkspace(user.uid, {
              name: 'My Workspace',
              description: ''
            });
            console.log('[Onboarding] Successfully created workspace:', newWorkspaceId);
            setWorkspaceId(newWorkspaceId);
          } catch (createError) {
            console.error('[Onboarding] Error creating workspace:', createError);
          }
        }
      } catch (error) {
        console.error('[Onboarding] Error checking workspaces:', error);
      }
    };

    checkOrCreateWorkspace();
  }, [user, subscription, subscriptionLoading]);

  // ========== Load initial website from URL params or localStorage ==========
  useEffect(() => {
    if (hasLoadedInitialWebsite.current) return;

    const loadInitialWebsite = () => {
      const websiteParam = searchParams.get('website');
      if (websiteParam) {
        const decodedWebsite = decodeURIComponent(websiteParam);
        console.log('[Onboarding] Loading website from URL param:', decodedWebsite);
        setFormData(prev => ({ ...prev, website: decodedWebsite }));
        hasLoadedInitialWebsite.current = true;

        // Persist to localStorage so it survives reloads
        if (typeof window !== 'undefined') {
          localStorage.setItem('antwork_pending_website', decodedWebsite);
        }
        return;
      }

      if (typeof window !== 'undefined') {
        const pendingWebsite = localStorage.getItem('antwork_pending_website');
        if (pendingWebsite) {
          console.log('[Onboarding] Loading website from localStorage:', pendingWebsite);
          setFormData(prev => ({ ...prev, website: pendingWebsite }));
          hasLoadedInitialWebsite.current = true;
          // Keep in localStorage so it survives further reloads
          return;
        }
      }
    };

    loadInitialWebsite();
  }, [searchParams]);

  // ========== Load saved answers from database ==========
  useEffect(() => {
    const loadSavedAnswers = async () => {
      if (!user?.uid) return;

      if (hasLoadedInitialWebsite.current) {
        console.log('[Onboarding] Website already loaded from URL/localStorage, skipping brand_dna load');
        // Website came from URL/localStorage — resume effect will run and resolve step
        return;
      }

      console.log('[Onboarding] Loading saved answers...', { workspaceId, hasUserProfile: !!userProfile });

      const loadedData: { website?: string } = {};
      const completedSteps = new Set<number>([1]);

      if (workspaceId) {
        try {
          const brandDnaRef = doc(db, 'brand_dna', workspaceId);
          const brandDnaSnap = await getDoc(brandDnaRef);

          if (brandDnaSnap.exists()) {
            const brandData = brandDnaSnap.data();
            const brandIdentity = brandData?.brandIdentity || {};

            if (brandIdentity.website) {
              loadedData.website = brandIdentity.website;
              completedSteps.add(1);
              console.log('[Onboarding] Loaded website from brand_dna:', brandIdentity.website);
            }
          }
        } catch (error) {
          console.error('[Onboarding] Error loading brand_dna:', error);
        }
      }

      if (Object.keys(loadedData).length > 0 && !formData.website) {
        console.log('[Onboarding] Restoring formData:', loadedData);
        setFormData(prev => ({ ...prev, ...loadedData }));
        hasLoadedInitialWebsite.current = true;
        setVisitedSteps(prev => {
          const updated = new Set(prev);
          completedSteps.forEach(step => updated.add(step));
          return updated;
        });
      } else if (workspaceId) {
        // No saved website found — no extraction to resume, clear loading state
        setIsResolvingStep(false);
      }
    };

    loadSavedAnswers();
  }, [user?.uid, workspaceId, userProfile, formData.website]);

  // ========== Auto-trigger extraction from landing page ==========
  useEffect(() => {
    if (autoTriggerRef.current) return;
    if (hasResumedStepRef.current) return; // OAuth return already set the step
    if (!workspaceId || !user?.uid) return;
    if (!hasLoadedInitialWebsite.current) return;

    // Check if website was pre-populated from landing page
    const websiteFromParam = searchParams.get('website');
    const websiteFromStorage = typeof window !== 'undefined' ? localStorage.getItem('antwork_pending_website') : null;
    const isFromLandingPage = !!websiteFromParam || !!websiteFromStorage;

    if (!isFromLandingPage || !formData.website?.trim()) return;

    autoTriggerRef.current = true;

    const autoTrigger = async () => {
      try {
        // Check if extraction was already triggered/completed for this workspace
        const brandDnaRef = doc(db, 'brand_dna', workspaceId);
        const brandDnaSnap = await getDoc(brandDnaRef);

        // After async fetch, check if another handler (e.g. OAuth return) already claimed the step
        if (hasResumedStepRef.current) {
          setIsResolvingStep(false);
          return;
        }

        if (brandDnaSnap.exists()) {
          const brandData = brandDnaSnap.data();
          const status = brandData?.extractionStatus;

          if (status === 'completed' || status === 'queued' || status === 'extracting' || status === 'extracting_guidelines') {
            console.log('[Onboarding] Extraction already in progress/completed, skipping auto-trigger');
            extractionTriggeredRef.current = true;

            if (status === 'completed') {
              // Load existing brand data and skip to brand review
              const existingBranding = brandData?.brandIdentity?.branding;
              const existingBrandName = brandData?.brandIdentity?.brandName;
              const websiteFromDb = brandData?.brandIdentity?.website?.trim() || '';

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
              if (existingBranding?.logo) setLogoPreview(existingBranding.logo);

              if (brandData?.contentGuidelines) {
                const suggestions = brandData.contentGuidelines;
                setRawBilingualSuggestions(suggestions);
                setContentGuidelinesSuggestions({
                  mainGoals: resolveBilingualArray(suggestions.mainGoals, locale),
                  toneOfVoice: resolveBilingualArray(suggestions.toneOfVoice, locale),
                  targetAudience: resolveBilingualArray(suggestions.targetAudience, locale),
                  additionalGuidance: resolveBilingualString(suggestions.additionalGuidance, locale) || suggestions.doNotMention || '',
                  language: suggestions.language || 'en',
                });

              }

              setExtractionProgress(100);
              setCurrentStep(3); // Skip to brand review
            } else {
              // In progress - go to extraction loading
              setCurrentStep(2);
            }
            setIsResolvingStep(false);
            return;
          }
        }

        // Save website to brand_dna and trigger extraction
        console.log('[Onboarding] Auto-triggering extraction from landing page');
        const normalizedWebsite = normalizeWebsiteUrl(formData.website);

        await setDoc(
          brandDnaRef,
          {
            workspaceId,
            brandIdentity: { website: normalizedWebsite },
            updatedAt: Timestamp.now(),
          },
          { merge: true }
        );

        // Trigger brand extraction (pre-payment)
        const token = await user.getIdToken();
        await fetch(`/api/workspace/${workspaceId}/setup`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({ locale }),
        });

        extractionTriggeredRef.current = true;
        setCurrentStep(2); // Go directly to extraction loading
      } catch (error) {
        console.error('[Onboarding] Auto-trigger extraction error:', error);
        // Don't block - user can still proceed manually
      } finally {
        setIsResolvingStep(false);
      }
    };

    autoTrigger();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, user?.uid, formData.website]);

  // ========== Resume at correct step on page reload ==========
  // This handles the case where the user reloads the page after extraction has started/completed.
  // The auto-trigger effect only handles the landing page flow; this handles all other reloads.
  // IMPORTANT: This effect controls `isResolvingStep` which gates ALL rendering. Nothing shows
  // until this completes, preventing flicker of step 1 when the user should be on a later step.
  useEffect(() => {
    if (hasResumedStepRef.current) return;
    if (autoTriggerRef.current) {
      // Auto-trigger handles its own step logic and will clear isResolvingStep
      setIsResolvingStep(false);
      return;
    }
    if (!workspaceId || !user?.uid) return;
    // Wait until we know whether there's a website (either from URL/localStorage or brand_dna)
    if (!hasLoadedInitialWebsite.current && !formData.website) return;

    const resumeStep = async () => {
      try {
        const brandDnaRef = doc(db, 'brand_dna', workspaceId);
        const brandDnaSnap = await getDoc(brandDnaRef);

        // After the async fetch, check if another handler (e.g. OAuth return) already claimed the step
        if (hasResumedStepRef.current) {
          setIsResolvingStep(false);
          return;
        }

        if (!brandDnaSnap.exists()) {
          setIsResolvingStep(false);
          return;
        }

        const brandData = brandDnaSnap.data();
        const status = brandData?.extractionStatus;
        const existingBranding = brandData?.brandIdentity?.branding;
        const existingBrandName = brandData?.brandIdentity?.brandName;
        const websiteFromDb = brandData?.brandIdentity?.website?.trim() || '';

        // No extraction ever happened - stay on step 1
        if (!status && !existingBranding && !existingBrandName) {
          setIsResolvingStep(false);
          return;
        }

        hasResumedStepRef.current = true;
        extractionTriggeredRef.current = true;

        if (status === 'completed' && (existingBranding || existingBrandName)) {
          console.log('[Onboarding] Resuming: extraction completed, loading brand data');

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
          if (existingBranding?.logo) setLogoPreview(existingBranding.logo);

          if (brandData?.contentGuidelines) {
            const suggestions = brandData.contentGuidelines;
            setRawBilingualSuggestions(suggestions);
            setContentGuidelinesSuggestions({
              mainGoals: resolveBilingualArray(suggestions.mainGoals, locale),
              toneOfVoice: resolveBilingualArray(suggestions.toneOfVoice, locale),
              targetAudience: resolveBilingualArray(suggestions.targetAudience, locale),
              additionalGuidance: resolveBilingualString(suggestions.additionalGuidance, locale) || suggestions.doNotMention || '',
              language: suggestions.language || 'en',
            });

          }

          // Restore website in formData if not already set
          if (websiteFromDb && !formData.website) {
            setFormData(prev => ({ ...prev, website: websiteFromDb }));
            hasLoadedInitialWebsite.current = true;
          }

          setExtractionProgress(100);
          setCurrentStep(3); // Brand review
        } else if (status === 'queued' || status === 'extracting' || status === 'extracting_guidelines' || status === 'retrying') {
          console.log('[Onboarding] Resuming: extraction in progress, going to loading step');

          if (websiteFromDb && !formData.website) {
            setFormData(prev => ({ ...prev, website: websiteFromDb }));
            hasLoadedInitialWebsite.current = true;
          }

          setCurrentStep(2); // Extraction loading
        } else if (status === 'failed') {
          console.log('[Onboarding] Resuming: extraction failed, going to brand review with fallback');

          const fallbackBrandDna: BrandDNA = {
            workspaceId,
            brandIdentity: {
              brandName: getBrandNameFromDomain(websiteFromDb),
              website: websiteFromDb,
            },
            contentGuidelines: {},
          };
          setBrandDna(fallbackBrandDna);

          if (websiteFromDb && !formData.website) {
            setFormData(prev => ({ ...prev, website: websiteFromDb }));
            hasLoadedInitialWebsite.current = true;
          }

          setExtractionProgress(100);
          setCurrentStep(3); // Brand review with fallback data
        }
      } catch (error) {
        console.error('[Onboarding] Error resuming step:', error);
      } finally {
        setIsResolvingStep(false);
      }
    };

    resumeStep();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, user?.uid, formData.website]);

  // ========== Handle Stripe Checkout return ==========
  useEffect(() => {
    const sessionKey = 'payment_canceled_toast_shown';

    const success = searchParams.get('success');
    const canceled = searchParams.get('canceled');

    if (success === 'true' && !pendingPaymentSuccess.current) {
      console.log('[Onboarding] Payment success detected, setting pending flag');
      pendingPaymentSuccess.current = true;
    }

    const hasShownToast = typeof window !== 'undefined' && sessionStorage.getItem(sessionKey) === 'true';

    if (canceled === 'true' && !pendingPaymentCanceled.current && !hasShownToast) {
      console.log('[Onboarding] Payment canceled detected, setting pending flag');
      pendingPaymentCanceled.current = true;
    }

    if (pendingPaymentSuccess.current) {
      if (!user?.uid || !workspaceId) {
        console.log('[Onboarding] Waiting for user and workspace to load...');
        return;
      }

      pendingPaymentSuccess.current = false;

      console.log('[Onboarding] Payment successful, completing onboarding...');
      toast.success(tToasts('paymentSuccess'));

      const completeOnboarding = async () => {
        try {
          isCompletingOnboarding.current = true;
          hasCompletedRef.current = true;

          await handlePaymentSuccess();

          if (window.location.pathname.includes('/onboarding')) {
            router.replace('/onboarding');
          }
        } catch (error) {
          console.error('[Onboarding] Error completing onboarding:', error);
          toast.error('Something went wrong. Please refresh and try again.');
        }
      };

      completeOnboarding();
    } else if (pendingPaymentCanceled.current) {
      if (typeof window !== 'undefined') {
        sessionStorage.setItem(sessionKey, 'true');
      }

      pendingPaymentCanceled.current = false;
      console.log('[Onboarding] Payment canceled, showing toast');
      toast.error(tToasts('paymentCanceled'));
      router.replace('/onboarding');
    }

    if (!canceled && typeof window !== 'undefined' && sessionStorage.getItem(sessionKey) === 'true') {
      sessionStorage.removeItem(sessionKey);
    }
  }, [searchParams, user, workspaceId, formData.website, handlePaymentSuccess, router, tToasts]);

  // ========== Load connected social accounts ==========
  const loadConnectedAccounts = useCallback(async () => {
    if (!user?.uid || !workspaceId) return;

    try {
      setLoadingAccounts(true);
      const accountsRef = collection(db, 'social_accounts');
      const q = query(
        accountsRef,
        where('workspaceId', '==', workspaceId),
        where('ownerId', '==', user.uid),
        where('isActive', '==', true)
      );
      const snapshot = await getDocs(q);

      const accountsData: SocialAccount[] = [];
      snapshot.docs.forEach((docSnap) => {
        const data = docSnap.data();
        const account = {
          id: docSnap.id,
          ...data,
          connectedAt: data.connectedAt?.toDate(),
          lastSyncAt: data.lastSyncAt?.toDate(),
          expiresAt: data.expiresAt?.toDate(),
        } as SocialAccount;
        accountsData.push(account);
      });

      setConnectedAccounts(accountsData);
    } catch (error) {
      console.error('Error loading social accounts:', error);
    } finally {
      setLoadingAccounts(false);
    }
  }, [user?.uid, workspaceId]);

  // Load accounts when reaching the social step
  useEffect(() => {
    const socialStep = getSocialStep();
    if (workspaceId && currentStep === socialStep) {
      loadConnectedAccounts();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, currentStep, loadConnectedAccounts]);

  // ========== Track visited steps (with localStorage persistence) ==========
  useEffect(() => {
    setVisitedSteps(prev => {
      const updated = new Set([...Array.from(prev), currentStep]);
      if (workspaceId && typeof window !== 'undefined') {
        localStorage.setItem(`antwork_onboarding_visited_${workspaceId}`, JSON.stringify(Array.from(updated)));
      }
      return updated;
    });
  }, [currentStep, workspaceId]);

  // Restore visited steps from localStorage when workspaceId is available
  useEffect(() => {
    if (!workspaceId || typeof window === 'undefined') return;
    const saved = localStorage.getItem(`antwork_onboarding_visited_${workspaceId}`);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as number[];
        setVisitedSteps(prev => new Set([...Array.from(prev), ...parsed]));
      } catch { /* ignore invalid data */ }
    }
  }, [workspaceId]);

  // ========== OAuth return handling ==========
  useEffect(() => {
    const success = searchParams.get('success');
    const error = searchParams.get('error');

    const isReturningFromOAuth = success || error;
    if (isReturningFromOAuth) {
      // Use saved step from before OAuth redirect (prevents wrong step when hasWebsite isn't loaded yet)
      const savedStepStr = typeof window !== 'undefined' ? localStorage.getItem('antwork_onboarding_return_step') : null;
      const returnStep = savedStepStr ? parseInt(savedStepStr, 10) : getSocialStep();
      if (savedStepStr) {
        localStorage.removeItem('antwork_onboarding_return_step');
      }
      // Prevent the resume step effect from overriding our step
      hasResumedStepRef.current = true;

      if (currentStep !== returnStep) {
        console.log('[Onboarding] Returning from OAuth, navigating to step', returnStep);
        setCurrentStep(returnStep);
        setVisitedSteps(prev => new Set([...Array.from(prev), returnStep]));
        setHasInitializedStep(true);
        setIsResolvingStep(false);
        return;
      }
    }

    if (!hasInitializedStep) {
      setHasInitializedStep(true);
    }

    if (!user?.uid) return;

    if (success) {
      const platformNames: Record<string, string> = {
        'linkedin_connected': 'LinkedIn',
        'x_connected': 'X (Twitter)',
        'facebook_connected': 'Facebook',
        'threads_connected': 'Threads',
        'youtube_connected': 'YouTube',
        'instagram_connected': 'Instagram',
        'tiktok_connected': 'TikTok',
        'pinterest_connected': 'Pinterest',
      };

      const platformName = platformNames[success] || 'Social account';
      toast.success(`${platformName} connected successfully!`);

      const newUrl = new URL(window.location.href);
      newUrl.searchParams.delete('success');
      window.history.replaceState({}, '', newUrl.pathname);

      if (workspaceId) {
        loadConnectedAccounts();
      }
    }

    if (error) {
      const errorMessages: Record<string, string> = {
        'linkedin_auth_failed': 'Failed to connect LinkedIn. Please try again.',
        'x_auth_failed': 'Failed to connect X (Twitter). Please try again.',
        'facebook_auth_failed': 'Failed to connect Facebook. Please try again.',
        'facebook_invalid_scope': 'Facebook connection failed due to invalid permissions.',
        'facebook_user_denied': 'Facebook connection was cancelled. Please try again.',
        'threads_auth_failed': 'Failed to connect Threads. Please try again.',
        'threads_auth_invalid': 'Invalid Threads authentication. Please try again.',
        'token_exchange_failed': 'Failed to authenticate. Please try again.',
        'profile_fetch_failed': 'Failed to fetch profile information. Please try again.',
        'connection_failed': 'Failed to connect social account. Please try again.',
        'missing_parameters': 'Invalid connection request. Please try again.',
        'social_limit_reached': 'You have reached the maximum number of social accounts allowed during onboarding.',
        'account_limit_reached': 'You have reached the limit of 5 social accounts during onboarding.',
      };

      const errorMessage = errorMessages[error] || 'Failed to connect social account. Please try again.';
      toast.error(errorMessage);

      const newUrl = new URL(window.location.href);
      newUrl.searchParams.delete('error');
      window.history.replaceState({}, '', newUrl.pathname);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, currentStep, user?.uid, workspaceId, loadConnectedAccounts, hasInitializedStep]);

  // ========== Brand extraction polling (step 2) ==========
  useEffect(() => {
    if (!user || !workspaceId) return;
    if (getStepType(currentStep) !== 'extraction') return;

    const pollExtractionStatus = async () => {
      try {
        const brandDnaRef = doc(db, 'brand_dna', workspaceId);
        const brandDnaSnap = await getDoc(brandDnaRef);

        if (!brandDnaSnap.exists()) return;

        const brandData = brandDnaSnap.data();
        const status = brandData?.extractionStatus as BrandDNA['extractionStatus'];
        const existingBranding = brandData?.brandIdentity?.branding;
        const existingBrandName = brandData?.brandIdentity?.brandName;
        const websiteFromDb = brandData?.brandIdentity?.website?.trim() || '';

        setExtractionStatus(status);

        // Track extraction start time for timeout
        if ((status === 'extracting' || status === 'queued' || status === 'extracting_guidelines') && !extractionStartTimeRef.current) {
          extractionStartTimeRef.current = Date.now();
        }

        // Show skip option after 90 seconds
        if (extractionStartTimeRef.current) {
          const elapsed = Date.now() - extractionStartTimeRef.current;
          if (elapsed > 90000 && (status === 'extracting' || status === 'retrying' || status === 'queued' || status === 'extracting_guidelines')) {
            setShowSkipExtraction(true);
          }
        }

        // Update progress based on status
        if (status === 'queued') setExtractionProgress(25);
        else if (status === 'extracting') setExtractionProgress(40);
        else if (status === 'retrying') setExtractionProgress(50);
        else if (status === 'extracting_guidelines') setExtractionProgress(60);

        // Extraction completed
        if (status === 'completed' && (existingBranding || existingBrandName)) {
          if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
          }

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
          if (existingBranding?.logo) setLogoPreview(existingBranding.logo);

          if (brandData?.contentGuidelines) {
            const suggestions = brandData.contentGuidelines;
            setRawBilingualSuggestions(suggestions);
            setContentGuidelinesSuggestions({
              mainGoals: resolveBilingualArray(suggestions.mainGoals, locale),
              toneOfVoice: resolveBilingualArray(suggestions.toneOfVoice, locale),
              targetAudience: resolveBilingualArray(suggestions.targetAudience, locale),
              additionalGuidance: resolveBilingualString(suggestions.additionalGuidance, locale) || suggestions.doNotMention || '',
              language: suggestions.language || 'en',
            });

          }

          setExtractionProgress(100);

          // Auto-advance to brand review after a brief delay
          setTimeout(() => {
            setCurrentStep(3);
          }, 800);
          return;
        }

        // Extraction failed
        if (status === 'failed') {
          if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
          }

          const fallbackBrandDna: BrandDNA = {
            workspaceId,
            brandIdentity: {
              brandName: getBrandNameFromDomain(websiteFromDb || formData.website),
              website: websiteFromDb || formData.website,
            },
            contentGuidelines: {},
          };

          setBrandDna(fallbackBrandDna);
          toast.error(brandData?.extractionError || tToasts('failedExtractBrand'));
          setCurrentStep(3); // Proceed to brand review with fallback
          return;
        }

        // No status after many polls - fallback
        pollCountRef.current += 1;
        if (!status && !existingBranding && !existingBrandName && pollCountRef.current >= 15) {
          if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
          }

          const fallbackBrandDna: BrandDNA = {
            workspaceId,
            brandIdentity: {
              brandName: getBrandNameFromDomain(websiteFromDb || formData.website),
              website: websiteFromDb || formData.website,
            },
            contentGuidelines: {},
          };

          setBrandDna(fallbackBrandDna);
          setExtractionProgress(100);
          setCurrentStep(3);
        }
      } catch (error) {
        console.error('[Onboarding] Polling error:', error);
      }
    };

    // Initial check
    pollExtractionStatus();

    // Start polling every 2 seconds
    pollIntervalRef.current = setInterval(pollExtractionStatus, 2000);

    return () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
      pollCountRef.current = 0;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, workspaceId, currentStep, locale]);

  // ========== Initialize content guidelines from brand data ==========
  React.useEffect(() => {
    if (contentGuidelinesInitialized.current) return;

    if (brandDna?.contentGuidelines) {
      setContentGuidelinesData({
        mainGoals: resolveBilingualArray(brandDna.contentGuidelines.mainGoals, locale),
        toneOfVoice: resolveBilingualArray(brandDna.contentGuidelines.toneOfVoice, locale),
        additionalGuidance: resolveBilingualString(brandDna.contentGuidelines.additionalGuidance, locale) ||
                           (brandDna.contentGuidelines.doNotMention || ''),
        targetAudience: resolveBilingualArray(brandDna.contentGuidelines.targetAudience, locale),
        language: brandDna.contentGuidelines.language || 'en',
      });
      contentGuidelinesInitialized.current = true;
    } else if (contentGuidelinesSuggestions) {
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

  // ========== Handlers ==========

  const handleChange = async (field: string, value: string) => {
    try {
      console.log('[Onboarding] handleChange:', { field, value, currentStep, workspaceId });
    } catch {
      // Silently ignore console errors from browser extensions
    }

    setFormData(prev => ({ ...prev, [field]: value }));

    if (field === 'website') {
      setWebsiteServerValidated(false);

      if (websiteValidationTimeoutRef.current) {
        clearTimeout(websiteValidationTimeoutRef.current);
      }

      websiteValidationTimeoutRef.current = setTimeout(() => {
        const error = validateWebsite(value);
        setWebsiteError(error);
      }, 300);

      if (typeof window !== 'undefined') {
        if (value.trim()) {
          localStorage.setItem('antwork_pending_website', value.trim());
        } else {
          localStorage.removeItem('antwork_pending_website');
        }
      }
    }
  };

  const canProceedStep = () => {
    const stepType = getStepType(currentStep);
    switch (stepType) {
      case 'website': return true;
      case 'extraction': return false; // Auto-advances
      case 'brandReview': return true;
      case 'goals': return contentGuidelinesData.mainGoals.length > 0;
      case 'tone': return contentGuidelinesData.toneOfVoice.length > 0;
      case 'audience': return contentGuidelinesData.targetAudience.length > 0;
      case 'guidelines': return true; // Optional
      case 'language': return true;
      case 'social': return connectedAccounts.length > 0;
      case 'payment': return true;
      default: return false;
    }
  };

  const handleNext = async () => {
    if (!canProceedStep() || currentStep >= totalSteps) return;

    const stepType = getStepType(currentStep);

    // Handle step 1: website entry
    if (stepType === 'website') {
      if (!user?.uid) {
        toast.error(tToasts('userNotAuthenticated'));
        return;
      }

      if (isCreatingWorkspace) {
        console.log('[Onboarding] Workspace setup already in progress');
        return;
      }

      // Server-side website validation if website is provided
      if (formData.website && !websiteServerValidated) {
        setIsValidatingWebsite(true);
        const validationResult = await validateWebsiteServer(formData.website);
        setIsValidatingWebsite(false);

        if (!validationResult.valid) {
          setWebsiteError(validationResult.error || t('steps.step3.validation.invalidUrl'));
          return;
        }

        if (validationResult.warning) {
          toast.info(validationResult.warning);
        }

        setWebsiteServerValidated(true);
        setWebsiteError(null);
      }

      setIsCreatingWorkspace(true);

      try {
        console.log('[Onboarding] Checking database for existing workspace...');
        const existingWorkspaces = await DatabaseService.getWorkspacesByUser(user.uid);

        let targetWorkspaceId: string;

        if (existingWorkspaces.length > 0) {
          targetWorkspaceId = existingWorkspaces[0].id;
          console.log('[Onboarding] Using existing workspace:', targetWorkspaceId);
          setWorkspaceId(prev => prev !== targetWorkspaceId ? targetWorkspaceId : prev);
        } else {
          console.log('[Onboarding] No existing workspace found, creating new workspace...');
          targetWorkspaceId = await DatabaseService.createWorkspace(user.uid, {
            name: 'My Workspace',
            description: ''
          });
          console.log('[Onboarding] Successfully created workspace:', targetWorkspaceId);
          setWorkspaceId(prev => prev !== targetWorkspaceId ? targetWorkspaceId : prev);
        }

        // Always create a brand_dna doc for the workspace
        // For no-website users (social-first), this creates a minimal doc
        // that AI routes can gracefully handle
        if (!formData.website) {
          const brandDnaRef = doc(db, 'brand_dna', targetWorkspaceId);
          await setDoc(brandDnaRef, {
            workspaceId: targetWorkspaceId,
            brandIdentity: {},
            contentGuidelines: {},
            createdAt: Timestamp.now(),
            updatedAt: Timestamp.now(),
          } as unknown as Record<string, unknown>, { merge: true });
          console.log('[Onboarding] Created minimal brand DNA for social-first user');
        }

        // Save website to brand DNA if provided
        if (formData.website) {
          const normalizedWebsite = normalizeWebsiteUrl(formData.website);
          const brandDnaData: Partial<BrandDNA> = {
            workspaceId: targetWorkspaceId,
            updatedAt: Timestamp.now().toDate(),
            brandIdentity: {
              website: normalizedWebsite
            }
          };

          console.log('[Onboarding] Saving brand DNA data:', brandDnaData);
          const brandDnaRef = doc(db, 'brand_dna', targetWorkspaceId);
          await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true });
          console.log('[Onboarding] Brand DNA data saved successfully');

          // Trigger brand extraction (pre-payment)
          if (!extractionTriggeredRef.current) {
            try {
              const token = await user.getIdToken();
              await fetch(`/api/workspace/${targetWorkspaceId}/setup`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${token}`,
                },
                body: JSON.stringify({ locale }),
              });
              extractionTriggeredRef.current = true;
              console.log('[Onboarding] Brand extraction triggered');
            } catch (error) {
              console.error('[Onboarding] Error triggering brand extraction:', error);
              // Don't block progression
            }
          }
        }
      } catch (error) {
        console.error('[Onboarding] Error in workspace setup:', error);
        toast.error(tToasts('failedCreateWorkspace'));
        setIsCreatingWorkspace(false);
        return;
      } finally {
        setIsCreatingWorkspace(false);
      }
    }

    setCurrentStep(currentStep + 1);
  };

  const handleBack = () => {
    if (currentStep <= 1) return;

    const stepType = getStepType(currentStep);

    // If extraction has been triggered, don't allow going back to step 1
    if (extractionTriggeredRef.current && currentStep === 2) return;

    // If on brand review or later brand steps, don't go back to extraction or website
    if (stepType === 'brandReview' && extractionTriggeredRef.current) return;

    setCurrentStep(currentStep - 1);
  };

  const handleSkipWebsite = () => {
    // Clear website so the flow switches to the 3-step (no-website) path
    setFormData(prev => ({ ...prev, website: '' }));
    setWebsiteError(null);
    setWebsiteServerValidated(false);
    if (typeof window !== 'undefined') {
      localStorage.removeItem('antwork_pending_website');
    }
    // Advance to step 2 (which is now the social step in the 3-step flow)
    setCurrentStep(2);
  };

  const handleSkipExtraction = () => {
    console.log('[Onboarding] User skipped extraction, proceeding to brand review');

    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }

    const fallbackBrandDna: BrandDNA = {
      workspaceId: workspaceId || '',
      brandIdentity: {
        brandName: getBrandNameFromDomain(formData.website),
        website: formData.website,
      },
      contentGuidelines: {},
    };

    setBrandDna(fallbackBrandDna);
    toast.info(t('steps.brandExtraction.skippedExtraction'));
    setCurrentStep(3); // Advance to brand review
  };

  const handleBrandReviewDataChange = (updates: Partial<BrandReviewStepData>) => {
    if (updates.brandDna) setBrandDna(updates.brandDna);
    if (updates.logoPreview !== undefined) setLogoPreview(updates.logoPreview);
    if (updates.selectedFile !== undefined) setSelectedFile(updates.selectedFile);
  };

  const handleFileSelect = async (file: File) => {
    setSelectedFile(file);
    const previewUrl = URL.createObjectURL(file);
    setLogoPreview(previewUrl);
  };

  const handleContentGuidelinesChange = (updates: Partial<ContentGuidelinesStepData>) => {
    setContentGuidelinesData(prev => ({ ...prev, ...updates }));
  };

  // No-op for step navigation within content guidelines (handled by parent)
  const noopNext = () => {};
  const noopBack = () => {};

  // TEMPORARY: Complete onboarding with free trial (no payment)
  const handleCompleteFreeTrial = async () => {
    if (!user || !workspaceId) return;

    setIsLoadingPayment(true);
    isCompletingOnboarding.current = true;

    try {
      // Save brand data before completing (same logic as handleStartTrial)
      if (brandDna && hasWebsite) {
        try {
          console.log('[Onboarding] Saving brand data before free trial activation...');
          let finalLogoUrl = brandDna.brandIdentity?.branding?.logo;
          if (selectedFile) {
            try {
              if (finalLogoUrl) {
                const { StorageService } = await import('@/services/storage-service');
                await StorageService.deleteWorkspaceLogo(finalLogoUrl);
              }
              const { StorageService } = await import('@/services/storage-service');
              finalLogoUrl = await StorageService.uploadWorkspaceLogo(workspaceId, selectedFile);
            } catch (uploadError) {
              console.error('[Onboarding] Logo upload failed:', uploadError);
            }
          }

          const contentGuidelines: Partial<BrandDNA['contentGuidelines']> = {};
          const currentLang = locale === 'es' ? 'es' : 'en';
          const otherLang = currentLang === 'en' ? 'es' : 'en';

          const toBilingualArray = (values: string[], rawField: 'mainGoals' | 'toneOfVoice' | 'targetAudience') => {
            const rawValue = rawBilingualSuggestions?.[rawField];
            const otherLangValues = rawValue && isBilingualStringArray(rawValue)
              ? rawValue[otherLang] || []
              : values;
            return { [currentLang]: values, [otherLang]: otherLangValues } as { en: string[]; es: string[] };
          };

          const toBilingualString = (value: string) => {
            const rawValue = rawBilingualSuggestions?.additionalGuidance;
            const otherLangValue = rawValue && isBilingualString(rawValue)
              ? rawValue[otherLang] || ''
              : value;
            return { [currentLang]: value, [otherLang]: otherLangValue } as { en: string; es: string };
          };

          if (contentGuidelinesData.mainGoals?.length > 0) {
            contentGuidelines.mainGoals = toBilingualArray(contentGuidelinesData.mainGoals, 'mainGoals');
          }
          if (contentGuidelinesData.toneOfVoice?.length > 0) {
            contentGuidelines.toneOfVoice = toBilingualArray(contentGuidelinesData.toneOfVoice, 'toneOfVoice');
          }
          if (contentGuidelinesData.targetAudience?.length > 0) {
            contentGuidelines.targetAudience = toBilingualArray(contentGuidelinesData.targetAudience, 'targetAudience');
          }
          if (contentGuidelinesData.additionalGuidance?.trim()) {
            contentGuidelines.additionalGuidance = toBilingualString(contentGuidelinesData.additionalGuidance.trim());
          }
          contentGuidelines.language = contentGuidelinesData.language || 'en';

          const branding = { ...brandDna.brandIdentity?.branding };
          if (finalLogoUrl !== undefined) branding.logo = finalLogoUrl;

          const completeBrandDna = {
            ...brandDna,
            brandIdentity: { ...brandDna.brandIdentity, branding },
            contentGuidelines: Object.fromEntries(
              Object.entries(contentGuidelines).filter(([, value]) => value !== undefined)
            ),
            updatedAt: Timestamp.now(),
          };

          const workspaceName = brandDna.brandIdentity?.brandName || 'My Workspace';
          await DatabaseService.updateWorkspace(workspaceId, {
            name: workspaceName,
            ...(finalLogoUrl ? { logoUrl: finalLogoUrl } : {}),
          });

          const brandDnaRef = doc(db, 'brand_dna', workspaceId);
          await setDoc(brandDnaRef, completeBrandDna as unknown as Record<string, unknown>, { merge: true });
          console.log('[Onboarding] Brand data saved before free trial');
        } catch (error) {
          console.error('[Onboarding] Error saving brand data:', error);
        }
      }

      // Activate free trial
      const token = await user.getIdToken();
      const response = await fetch('/api/user/activate-free-trial', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to activate free trial');
      }

      hasCompletedRef.current = true;
      toast.success('Welcome! Your free trial has started.');

      // Clean up localStorage and subscription cache so the workspace loads fresh data
      if (typeof window !== 'undefined') {
        localStorage.removeItem('antwork_pending_website');
        localStorage.removeItem('antwork_onboarding_return_step');
        if (workspaceId) localStorage.removeItem(`antwork_onboarding_visited_${workspaceId}`);
        // Clear subscription cache so workspace picks up the new trialing subscription
        if (user.uid) {
          sessionStorage.removeItem(`antwork_sub_${user.uid}`);
        }
      }

      // Redirect to workspace
      window.location.href = `/workspace/${workspaceId}/chat?from=onboarding&showTour=true`;
    } catch (error) {
      console.error('[Onboarding] Free trial activation error:', error);
      toast.error('Something went wrong. Please try again.');
      isCompletingOnboarding.current = false;
      setIsLoadingPayment(false);
    }
  };

  const handleStartTrial = async (plan: string) => {
    if (!user) {
      toast.error(tToasts('mustSignIn'));
      return;
    }

    if (!workspaceId) {
      toast.error('Please complete previous steps first');
      return;
    }

    setSelectedPlan(plan);
    setIsLoadingPayment(true);

    try {
      const { getMonthlyPriceId } = await import('@/lib/stripe-price-ids');
      const priceId = getMonthlyPriceId(plan as 'starter' | 'growth' | 'business' | 'agency');
      const token = await user.getIdToken();

      // Save complete brand data to Firestore BEFORE redirecting to Stripe
      if (brandDna && hasWebsite) {
        try {
          console.log('[Onboarding] Saving complete brand data before checkout...');

          // Handle logo upload if there's a selected file
          let finalLogoUrl = brandDna.brandIdentity?.branding?.logo;
          if (selectedFile) {
            try {
              if (finalLogoUrl) {
                const { StorageService } = await import('@/services/storage-service');
                await StorageService.deleteWorkspaceLogo(finalLogoUrl);
              }
              const { StorageService } = await import('@/services/storage-service');
              finalLogoUrl = await StorageService.uploadWorkspaceLogo(workspaceId, selectedFile);
            } catch (uploadError) {
              console.error('[Onboarding] Logo upload failed:', uploadError);
            }
          }

          // Build content guidelines in bilingual format
          const contentGuidelines: Partial<BrandDNA['contentGuidelines']> = {};
          const currentLang = locale === 'es' ? 'es' : 'en';
          const otherLang = currentLang === 'en' ? 'es' : 'en';

          const toBilingualArray = (values: string[], rawField: 'mainGoals' | 'toneOfVoice' | 'targetAudience') => {
            const rawValue = rawBilingualSuggestions?.[rawField];
            const otherLangValues = rawValue && isBilingualStringArray(rawValue)
              ? rawValue[otherLang] || []
              : values;
            return { [currentLang]: values, [otherLang]: otherLangValues } as { en: string[]; es: string[] };
          };

          const toBilingualString = (value: string) => {
            const rawValue = rawBilingualSuggestions?.additionalGuidance;
            const otherLangValue = rawValue && isBilingualString(rawValue)
              ? rawValue[otherLang] || ''
              : value;
            return { [currentLang]: value, [otherLang]: otherLangValue } as { en: string; es: string };
          };

          if (contentGuidelinesData.mainGoals?.length > 0) {
            contentGuidelines.mainGoals = toBilingualArray(contentGuidelinesData.mainGoals, 'mainGoals');
          }
          if (contentGuidelinesData.toneOfVoice?.length > 0) {
            contentGuidelines.toneOfVoice = toBilingualArray(contentGuidelinesData.toneOfVoice, 'toneOfVoice');
          }
          if (contentGuidelinesData.targetAudience?.length > 0) {
            contentGuidelines.targetAudience = toBilingualArray(contentGuidelinesData.targetAudience, 'targetAudience');
          }
          if (contentGuidelinesData.additionalGuidance?.trim()) {
            contentGuidelines.additionalGuidance = toBilingualString(contentGuidelinesData.additionalGuidance.trim());
          }
          contentGuidelines.language = contentGuidelinesData.language || 'en';

          // Build complete brand DNA
          const branding = { ...brandDna.brandIdentity?.branding };
          if (finalLogoUrl !== undefined) branding.logo = finalLogoUrl;

          const completeBrandDna = {
            ...brandDna,
            brandIdentity: { ...brandDna.brandIdentity, branding },
            contentGuidelines: Object.fromEntries(
              Object.entries(contentGuidelines).filter(([, value]) => value !== undefined)
            ),
            updatedAt: Timestamp.now(),
          };

          // Update workspace name and logo
          const workspaceName = brandDna.brandIdentity?.brandName || 'My Workspace';
          await DatabaseService.updateWorkspace(workspaceId, {
            name: workspaceName,
            ...(finalLogoUrl ? { logoUrl: finalLogoUrl } : {}),
          });

          // Save brand DNA
          const brandDnaRef = doc(db, 'brand_dna', workspaceId);
          await setDoc(brandDnaRef, completeBrandDna as unknown as Record<string, unknown>, { merge: true });
          console.log('[Onboarding] Complete brand data saved before checkout');
        } catch (error) {
          console.error('[Onboarding] Error saving brand data before checkout:', error);
          // Don't block checkout
        }
      }

      // Always redirect to dashboard after payment (brand setup was done pre-payment)
      const successRedirectUrl = `${window.location.origin}/workspace/${workspaceId}/chat?from=onboarding&showTour=true`;

      // Create Stripe Checkout session
      const response = await fetch('/api/stripe/create-checkout-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          priceId,
          userEmail: user.email,
          userName: user.displayName || (userProfile ? `${userProfile.firstName || ''} ${userProfile.lastName || ''}`.trim() : '') || '',
          successUrl: successRedirectUrl,
          cancelUrl: `${window.location.origin}/onboarding?canceled=true`,
          metadata: {
            workspaceId,
            onboarding: 'true',
          },
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.error('Checkout session error:', errorData);

        if (response.status === 409) {
          toast.success('You already have an active subscription! Continuing with setup...');
          setIsLoadingPayment(false);
          window.location.href = '/home';
          return;
        }

        if (response.status === 400 && errorData.redirectToPortal) {
          toast.error('You already have a subscription. Please manage it from your billing portal.');
          setIsLoadingPayment(false);
          return;
        }

        throw new Error(errorData.error || 'Failed to create checkout session');
      }

      const data = await response.json();

      if (data.url) {
        window.location.href = data.url;
      } else {
        throw new Error('No checkout URL returned');
      }
    } catch (error) {
      console.error('Error creating checkout session:', error);
      toast.error(tToasts('failedInitializePayment'));
      setIsLoadingPayment(false);
    }
  };

  const handleConnectSocial = async (platform: 'twitter' | 'facebook' | 'instagram' | 'linkedin' | 'youtube' | 'threads' | 'tiktok' | 'pinterest') => {
    if (!user?.uid) {
      toast.error('Please sign in to continue');
      return;
    }

    if (connectedAccounts.length >= 5) {
      toast.error(tToasts('socialLimitReached'));
      return;
    }

    if (!workspaceId) {
      console.error('[Onboarding] No workspace found when trying to connect social account');
      toast.error(tToasts('failedCreateWorkspace'));
      return;
    }

    const targetWorkspaceId = workspaceId;
    const platformMap: Record<string, string> = {
      twitter: 'x', facebook: 'facebook', instagram: 'instagram',
      linkedin: 'linkedin', youtube: 'youtube', threads: 'threads',
      tiktok: 'tiktok', pinterest: 'pinterest'
    };

    const apiPlatform = platformMap[platform];
    if (!apiPlatform) {
      toast.error(`${platform} connection coming soon!`);
      return;
    }

    try {
      // Save current step so we can return to it after OAuth redirect
      localStorage.setItem('antwork_onboarding_return_step', String(currentStep));

      if (apiPlatform === 'threads') {
        const token = await user.getIdToken();
        const url = new URL(`/api/socials/threads/connect`, window.location.origin);
        url.searchParams.set('token', token);
        url.searchParams.set('workspaceId', targetWorkspaceId);
        url.searchParams.set('userId', user.uid);
        url.searchParams.set('onboarding', 'true');
        window.location.href = url.toString();
      } else {
        const url = new URL(`/api/socials/${apiPlatform}/connect`, window.location.origin);
        url.searchParams.set('workspaceId', targetWorkspaceId);
        url.searchParams.set('userId', user.uid);
        url.searchParams.set('onboarding', 'true');
        window.location.href = url.toString();
      }
    } catch (error) {
      console.error(`Error connecting ${platform}:`, error);
      toast.error(`Failed to connect ${platform}`);
    }
  };

  // ========== Render guards ==========

  const success = searchParams.get('success');
  const error = searchParams.get('error');
  const isReturningFromOAuth = success || error;
  const loopWasDetected = user?.uid ? sessionStorage.getItem(`onboarding_loop_detected_${user.uid}`) === 'true' : false;

  if (!user) {
    if (!isReturningFromOAuth) {
      return <BrandedLoading message={t('loading.redirecting')} size="sm" />;
    }
  } else if (subscription && !subscriptionLoading && !loopWasDetected && !isRecoveryMode) {
    return <BrandedLoading message={t('loading.redirecting')} size="sm" />;
  }

  // Show loading while determining the correct starting step (prevents flicker of step 1)
  if (isResolvingStep) {
    return <BrandedLoading message={t('loading.redirecting')} size="sm" />;
  }

  // Build step list for sidebar
  // Steps 4-7 already have emojis in their translation keys (brandSetup.steps.*)
  const steps = hasWebsite
    ? [
        { number: 1, title: `🌐 ${t('steps.step3.title')}` },
        { number: 2, title: `🔍 ${t('steps.brandExtraction.title')}` },
        { number: 3, title: `🎨 ${t('steps.brandReview.title')}` },
        { number: 4, title: tSetup('steps.mainGoals') },
        { number: 5, title: tSetup('steps.toneOfVoice') },
        { number: 6, title: tSetup('steps.targetAudience') },
        { number: 7, title: tSetup('steps.contentGuidelines') },
        { number: 8, title: `🌍 ${t('steps.language.title')}` },
        { number: 9, title: `📱 ${t('steps.step4.title')}` },
        { number: 10, title: `💳 ${t('steps.step5.title')}` },
      ]
    : [
        { number: 1, title: `🌐 ${t('steps.step3.title')}` },
        { number: 2, title: `📱 ${t('steps.step4.title')}` },
        { number: 3, title: `💳 ${t('steps.step5.title')}` },
      ];

  const stepType = getStepType(currentStep);
  const paymentStep = getPaymentStep();

  // Determine max-width for content area
  const getContentMaxWidth = () => {
    if (stepType === 'payment') return 'max-w-7xl';
    if (stepType === 'social') return 'max-w-5xl';
    if (stepType === 'brandReview' || stepType === 'goals' || stepType === 'tone' || stepType === 'audience' || stepType === 'guidelines' || stepType === 'language') return 'max-w-3xl';
    return 'max-w-2xl';
  };

  // Determine if footer should show Continue button (not on payment, extraction, or website steps)
  const showContinueButton = stepType !== 'payment' && stepType !== 'extraction' && stepType !== 'website';

  // Hide back button on steps 1 (website), 2 (extraction), and 3 (brand review)
  const hideBackButton = stepType === 'website' || stepType === 'extraction' || stepType === 'brandReview';

  // Determine if back button should be disabled
  const isBackDisabled = currentStep === 1
    || (stepType === 'extraction' && extractionTriggeredRef.current)
    || (stepType === 'brandReview' && extractionTriggeredRef.current);

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-palette-dark">
      {/* Left Sidebar - Navy Blue with Progress - Hidden on Mobile */}
      <div className="hidden md:flex w-[400px] bg-palette-navy text-white p-8 flex-col relative overflow-hidden border-r border-palette-cream/10">
        <div className="absolute inset-0 opacity-5">
          <div className="absolute top-0 left-0 w-64 h-64 bg-palette-gold rounded-full -translate-x-1/2 -translate-y-1/2"></div>
          <div className="absolute bottom-0 right-0 w-96 h-96 bg-palette-blue rounded-full translate-x-1/3 translate-y-1/3"></div>
        </div>

        <div className="relative z-10 flex flex-col h-full">
          <div className="mb-12">
            <div className="mb-6">
              <Image src="/logo.svg" alt="Antwork Logo" width={48} height={48} className="object-contain brightness-0 invert" />
            </div>
            <h1 className="text-3xl font-bold mb-2">{t('welcome.title')}</h1>
            <p className="text-white/70 text-sm">{t('welcome.subtitleExtended')}</p>
          </div>

          <div className="mb-6">
            <h3 className="text-sm font-semibold mb-4 text-white/90">{t('steps.setupProgress')}</h3>
            <div className="space-y-3">
              {steps.map((step) => {
                const isVisited = visitedSteps.has(step.number);
                const isCurrent = currentStep === step.number;
                const isExtractionStep = hasWebsite && step.number === 2;
                const isExtractionInProgress = extractionTriggeredRef.current && extractionProgress < 100;
                const isClickable = isVisited && !(isExtractionStep && extractionTriggeredRef.current) && !(extractionTriggeredRef.current && step.number === 1) && !(isExtractionInProgress && step.number > 2);

                return (
                  <div
                    key={step.number}
                    className={`flex items-center gap-3 transition-all rounded-lg p-2 -mx-2 ${
                      isCurrent ? 'bg-white/10' : ''
                    } ${
                      isClickable
                        ? 'cursor-pointer hover:bg-white/5'
                        : 'cursor-not-allowed opacity-60'
                    }`}
                    onClick={() => {
                      if (isClickable) {
                        setCurrentStep(step.number);
                      }
                    }}
                  >
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                      isCurrent
                        ? 'bg-white text-palette-navy'
                        : isVisited && !isCurrent
                        ? 'bg-white/30 text-white'
                        : 'bg-white/10 text-white/50'
                    }`}>
                      {isExtractionStep && isCurrent && extractionProgress < 100 ? (
                        <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      ) : isVisited && !isCurrent ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        step.number
                      )}
                    </div>
                    <div className="flex-1">
                      <div className={`text-sm font-medium transition-all ${
                        isCurrent ? 'text-white'
                        : isVisited ? 'text-white/80'
                        : 'text-white/50'
                      }`}>
                        {step.title}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-auto">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-white/70">{t('steps.progress')}</span>
              <span className="text-sm font-semibold text-white">{currentStep} of {totalSteps}</span>
            </div>
            <div className="h-2 bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-palette-gold rounded-full transition-all duration-500 ease-out"
                style={{ width: `${(currentStep / totalSteps) * 100}%` }}
              ></div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Progress Header */}
      <div className="md:hidden bg-palette-navy text-white px-4 py-4">
        <div className="flex items-center gap-3 mb-3">
          <Image src="/logo.svg" alt="Antwork Logo" width={32} height={32} className="object-contain brightness-0 invert" />
          <div className="flex-1">
            <h1 className="text-lg font-bold">{t('welcome.mobileTitle')}</h1>
            <p className="text-xs text-white/70">
              Step {currentStep} of {totalSteps}
            </p>
          </div>
        </div>
        <div className="h-2 bg-white/10 rounded-full overflow-hidden">
          <div
            className="h-full bg-palette-gold rounded-full transition-all duration-500 ease-out"
            style={{ width: `${(currentStep / totalSteps) * 100}%` }}
          ></div>
        </div>
        <div className="mt-3">
          <p className="text-xs text-white/80">{steps[currentStep - 1]?.title}</p>
        </div>
      </div>

      {/* Right Content Area */}
      <div className="flex-1 flex flex-col">
        <div className="flex-1 flex px-4 sm:px-6 md:px-12 pb-24 md:pb-12 pt-6 md:pt-12 items-start md:items-center justify-center overflow-y-auto">
          <div className={`w-full ${getContentMaxWidth()}`}>
            {!hasInitializedStep && (
              <div className="flex items-center justify-center py-12">
                <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-palette-gold"></div>
              </div>
            )}

            {/* Step: Website */}
            {hasInitializedStep && stepType === 'website' && (
              <div className="animate-in fade-in duration-300">
                <div className="flex items-center gap-2 mb-3">
                  <h2 className="text-2xl md:text-3xl font-bold text-palette-cream">{t('steps.step3.title')}</h2>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button className="text-palette-cream/60 hover:text-palette-cream transition-colors">
                          <Info className="w-5 h-5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-xs bg-palette-navy text-white border-palette-cream/20 p-4">
                        <p className="text-sm">
                          We&apos;ll use your website to create a personalized knowledge base for AI-powered content generation:
                        </p>
                        <ul className="mt-2 space-y-1 text-xs text-white/90 list-disc pl-4">
                          <li>Discover all pages on your website</li>
                          <li>AI selects the most relevant pages for social media content</li>
                          <li>Index selected pages for brand-accurate content generation</li>
                          <li>You can review and adjust pages anytime in your Knowledge Base</li>
                        </ul>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <p className="text-palette-cream/70 mb-6 md:mb-8 text-sm md:text-base">
                  {t('steps.step3.description')}
                </p>

                <div className="space-y-4">
                  <div className="relative group">
                    <div className="absolute left-4 top-1/2 -translate-y-1/2 flex items-center pointer-events-none z-10">
                      {faviconUrl && !faviconError && !websiteError ? (
                        <div className="w-5 h-5 relative flex items-center justify-center">
                          <Image
                            src={faviconUrl}
                            alt="Website favicon"
                            width={20}
                            height={20}
                            className="w-full h-full object-contain rounded-sm"
                            onError={() => {
                              setFaviconError(true);
                              setFaviconUrl(null);
                            }}
                            unoptimized
                          />
                        </div>
                      ) : (
                        <Globe className={`w-5 h-5 transition-colors duration-200 ${
                          websiteError ? 'text-red-500'
                          : formData.website ? 'text-green-500'
                          : 'text-palette-cream/60 group-hover:text-palette-gold'
                        }`} />
                      )}
                    </div>

                    <div className="absolute left-12 top-1/2 -translate-y-1/2 flex items-center pointer-events-none z-10">
                      <span className={`text-sm font-medium transition-colors ${
                        websiteError ? 'text-red-400'
                        : formData.website ? 'text-palette-cream'
                        : 'text-palette-cream/60'
                      }`}>
                        https://
                      </span>
                    </div>

                    <Input
                      id="website"
                      type="text"
                      placeholder={t('steps.step3.placeholder')}
                      value={formData.website}
                      onChange={(e) => {
                        const value = e.target.value;
                        try { handleChange('website', value); } catch { setFormData(prev => ({ ...prev, website: value })); }
                      }}
                      onBlur={(e) => {
                        const err = validateWebsite(e.target.value);
                        setWebsiteError(err);
                      }}
                      className={`!bg-white/10 border-2 transition-all duration-200 h-12 pl-24 pr-12 text-base rounded-lg ${
                        websiteError
                          ? 'border-red-500/50 focus:border-red-500 focus:ring-2 focus:ring-red-500/20'
                          : formData.website
                          ? 'border-green-500/50 focus:border-green-500 focus:ring-2 focus:ring-green-500/20'
                          : 'border-palette-cream/20 focus:border-palette-gold focus:ring-2 focus:ring-palette-gold/20 hover:border-palette-gold/50'
                      } text-palette-cream placeholder:text-palette-cream/40`}
                    />

                    {websiteError && (
                      <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none animate-in fade-in">
                        <div className="flex items-center justify-center w-6 h-6 rounded-full bg-red-500/20">
                          <AlertCircle className="w-4 h-4 text-red-400" />
                        </div>
                      </div>
                    )}
                    {!websiteError && formData.website && (
                      <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none animate-in fade-in">
                        <div className="flex items-center justify-center w-6 h-6 rounded-full bg-green-500/20">
                          <CheckCircle2 className="w-4 h-4 text-green-400" />
                        </div>
                      </div>
                    )}
                  </div>

                  {websiteError && (
                    <div className="flex items-start gap-3 p-3 bg-red-500/10 border border-red-500/30 rounded-lg animate-in fade-in slide-in-from-top-1">
                      <div className="flex-shrink-0 mt-0.5"><AlertCircle className="w-4 h-4 text-red-400" /></div>
                      <p className="text-sm text-red-300 leading-relaxed">{websiteError}</p>
                    </div>
                  )}
                  {/* Big Extract Brand DNA button */}
                  {formData.website && !websiteError && (
                    <Button
                      onClick={handleNext}
                      disabled={!canProceedStep() || isValidatingWebsite || isCreatingWorkspace}
                      className="w-full bg-palette-orange text-white hover:bg-palette-orange/90 font-semibold disabled:opacity-50 disabled:cursor-not-allowed h-14 text-base mt-2"
                    >
                      {isValidatingWebsite ? t('navigation.validating') : isCreatingWorkspace ? t('navigation.creatingWorkspace') : t('steps.step3.extractBrandDna')}
                    </Button>
                  )}

                  {/* Skip / proceed without website */}
                  <button
                    onClick={handleSkipWebsite}
                    disabled={isCreatingWorkspace}
                    className="text-sm text-palette-cream/50 hover:text-palette-cream/80 transition-colors mt-2 mx-auto block disabled:opacity-40"
                  >
                    👉 {t('steps.step3.optional')}
                  </button>
                </div>
              </div>
            )}

            {/* Step: Brand Extraction Loading */}
            {hasInitializedStep && stepType === 'extraction' && (
              <div className="animate-in fade-in duration-300">
                <div className="flex flex-col items-center max-w-md w-full mx-auto">
                  {/* Brand Logo/Favicon */}
                  <div className="mb-6 relative">
                    {logoPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={logoPreview} alt="Brand Logo" width={80} height={80} className="rounded-full object-contain bg-white/10 p-2" />
                    ) : formData.website && getFaviconFromWebsite(formData.website) && !extractionFaviconError ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={getFaviconFromWebsite(formData.website)!}
                        alt="Brand Favicon"
                        width={64}
                        height={64}
                        className="rounded-lg object-contain bg-white p-3"
                        onError={() => setExtractionFaviconError(true)}
                      />
                    ) : (
                      <Image src="/logo.svg" alt="Antwork Logo" width={64} height={64} className="rounded-lg object-contain bg-white/10 p-3" />
                    )}
                  </div>

                  {/* Domain Name */}
                  {formData.website && (
                    <p className="text-palette-orange font-semibold text-lg mb-2 text-center">
                      {getDomainFromUrl(formData.website)}
                    </p>
                  )}

                  <h2 className="text-2xl font-bold text-white mb-6 text-center">
                    {t('steps.brandExtraction.title')}
                  </h2>

                  {/* Progress Bar */}
                  <div className="w-full mb-6">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm text-white/60">{t('steps.brandExtraction.progress')}</span>
                      <span className="text-sm font-semibold text-white">{Math.round(extractionProgress)}%</span>
                    </div>
                    <div className="h-2 bg-white/10 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-palette-orange to-palette-orange/80 rounded-full transition-all duration-500 ease-out"
                        style={{ width: `${extractionProgress}%` }}
                      />
                    </div>
                  </div>

                  {/* Task indicators */}
                  <div className="w-full space-y-2">
                    <div className={`flex items-center gap-3 p-3 rounded-lg ${extractionProgress >= 20 ? 'bg-green-500/10 border border-green-500/30' : 'bg-palette-orange/10 border border-palette-orange/30'}`}>
                      <div className={`flex items-center justify-center w-6 h-6 rounded-full ${extractionProgress >= 20 ? 'bg-green-500/20 text-green-500' : 'bg-palette-orange/20 text-palette-orange'}`}>
                        {extractionProgress >= 20 ? <CheckCircle2 className="w-4 h-4" /> : <div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" />}
                      </div>
                      <span className="text-sm text-white/90">{t('steps.brandExtraction.loadingWorkspace')}</span>
                    </div>

                    <div className={`flex items-center gap-3 p-3 rounded-lg ${extractionProgress >= 60 ? 'bg-green-500/10 border border-green-500/30' : extractionProgress >= 20 ? 'bg-palette-orange/10 border border-palette-orange/30' : 'bg-white/5 border border-white/10'}`}>
                      <div className={`flex items-center justify-center w-6 h-6 rounded-full ${extractionProgress >= 60 ? 'bg-green-500/20 text-green-500' : extractionProgress >= 20 ? 'bg-palette-orange/20 text-palette-orange' : 'bg-white/10 text-white/40'}`}>
                        {extractionProgress >= 60 ? <CheckCircle2 className="w-4 h-4" /> : extractionProgress >= 20 ? <div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" /> : <Sparkles className="w-4 h-4" />}
                      </div>
                      <div className="flex-1">
                        <span className="text-sm text-white/90">{t('steps.brandExtraction.extractingBrandIdentity')}</span>
                        {extractionStatus === 'retrying' && (
                          <p className="text-xs text-palette-orange/80 mt-0.5">{t('steps.brandExtraction.retrying')}</p>
                        )}
                      </div>
                    </div>

                    <div className={`flex items-center gap-3 p-3 rounded-lg ${extractionProgress >= 100 ? 'bg-green-500/10 border border-green-500/30' : extractionProgress >= 60 ? 'bg-palette-orange/10 border border-palette-orange/30' : 'bg-white/5 border border-white/10'}`}>
                      <div className={`flex items-center justify-center w-6 h-6 rounded-full ${extractionProgress >= 100 ? 'bg-green-500/20 text-green-500' : extractionProgress >= 60 ? 'bg-palette-orange/20 text-palette-orange' : 'bg-white/10 text-white/40'}`}>
                        {extractionProgress >= 100 ? <CheckCircle2 className="w-4 h-4" /> : extractionProgress >= 60 ? <div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" /> : <Sparkles className="w-4 h-4" />}
                      </div>
                      <span className="text-sm text-white/90">{t('steps.brandExtraction.extractingContentGuidelines')}</span>
                    </div>
                  </div>

                  {/* Skip option */}
                  {showSkipExtraction && (
                    <div className="mt-6 text-center">
                      <p className="text-white/60 text-sm mb-3">{t('steps.brandExtraction.takingLonger')}</p>
                      <Button
                        variant="ghost"
                        onClick={handleSkipExtraction}
                        className="text-palette-orange hover:text-palette-orange/80 hover:bg-palette-orange/10"
                      >
                        {t('steps.brandExtraction.skip')}
                      </Button>
                    </div>
                  )}

                  {!showSkipExtraction && (
                    <p className="text-white/40 text-xs text-center mt-6">{t('steps.brandExtraction.hint')}</p>
                  )}
                </div>
              </div>
            )}

            {/* Step: Brand Review */}
            {hasInitializedStep && stepType === 'brandReview' && brandDna && (
              <div className="animate-in fade-in duration-300">
                <div className="mb-6 md:mb-8 text-center">
                  <h2 className="text-2xl md:text-3xl font-bold text-white mb-2 md:mb-3">
                    {t('steps.brandReview.title')}
                  </h2>
                  <p className="text-sm md:text-base text-gray-400">
                    {t('steps.brandReview.description')}
                  </p>
                </div>
                <BasicInformationStep
                  data={{ brandDna, logoPreview, selectedFile }}
                  onChange={handleBrandReviewDataChange}
                  onFileSelect={handleFileSelect}
                />
              </div>
            )}

            {/* Step: Main Goals */}
            {hasInitializedStep && stepType === 'goals' && (
              <div className="animate-in fade-in duration-300">
                <div className="mb-6 md:mb-8 text-center">
                  <h2 className="text-2xl md:text-4xl font-bold text-white mb-2 md:mb-3">
                    {tSetup('contentSteps.goals.title')}
                  </h2>
                  <p className="text-sm md:text-base text-gray-400">
                    {tSetup('contentSteps.goals.description')}
                  </p>
                </div>
                <MainGoalsStep
                  data={contentGuidelinesData}
                  suggestions={contentGuidelinesSuggestions || undefined}
                  onChange={handleContentGuidelinesChange}
                  onNext={noopNext}
                  onBack={noopBack}
                  isFirst={true}
                  isLast={false}
                />
              </div>
            )}

            {/* Step: Tone of Voice */}
            {hasInitializedStep && stepType === 'tone' && (
              <div className="animate-in fade-in duration-300">
                <div className="mb-6 md:mb-8 text-center">
                  <h2 className="text-2xl md:text-4xl font-bold text-white mb-2 md:mb-3">
                    {tSetup('contentSteps.tone.title')}
                  </h2>
                  <p className="text-sm md:text-base text-gray-400">
                    {tSetup('contentSteps.tone.description')}
                  </p>
                </div>
                <ToneOfVoiceStep
                  data={contentGuidelinesData}
                  suggestions={contentGuidelinesSuggestions || undefined}
                  onChange={handleContentGuidelinesChange}
                  onNext={noopNext}
                  onBack={noopBack}
                  isFirst={false}
                  isLast={false}
                />
              </div>
            )}

            {/* Step: Target Audience */}
            {hasInitializedStep && stepType === 'audience' && (
              <div className="animate-in fade-in duration-300">
                <div className="mb-6 md:mb-8 text-center">
                  <h2 className="text-2xl md:text-4xl font-bold text-white mb-2 md:mb-3">
                    {tSetup('contentSteps.audience.title')}
                  </h2>
                  <p className="text-sm md:text-base text-gray-400">
                    {tSetup('contentSteps.audience.description')}
                  </p>
                </div>
                <TargetAudienceStep
                  data={contentGuidelinesData}
                  suggestions={contentGuidelinesSuggestions || undefined}
                  onChange={handleContentGuidelinesChange}
                  onNext={noopNext}
                  onBack={noopBack}
                  isFirst={false}
                  isLast={false}
                />
              </div>
            )}

            {/* Step: Additional Guidance */}
            {hasInitializedStep && stepType === 'guidelines' && (
              <div className="animate-in fade-in duration-300">
                <div className="mb-6 md:mb-8 text-center">
                  <h2 className="text-2xl md:text-4xl font-bold text-white mb-2 md:mb-3">
                    {tSetup('contentSteps.guidelines.title')}
                  </h2>
                  <p className="text-sm md:text-base text-gray-400">
                    {tSetup('contentSteps.guidelines.description')}
                  </p>
                </div>
                <ContentGuidelinesStep
                  data={contentGuidelinesData}
                  suggestions={contentGuidelinesSuggestions || undefined}
                  onChange={handleContentGuidelinesChange}
                  onNext={noopNext}
                  onBack={noopBack}
                  isFirst={false}
                  isLast={false}
                />
              </div>
            )}

            {/* Step: Language */}
            {hasInitializedStep && stepType === 'language' && (
              <div className="animate-in fade-in duration-300">
                <div className="mb-6 md:mb-8 text-center">
                  <h2 className="text-2xl md:text-4xl font-bold text-white mb-2 md:mb-3">
                    {tSetup('contentSteps.language.title')}
                  </h2>
                  <p className="text-sm md:text-base text-gray-400">
                    {tSetup('contentSteps.language.description')}
                  </p>
                </div>
                <LanguageStep
                  data={contentGuidelinesData}
                  suggestions={contentGuidelinesSuggestions || undefined}
                  onChange={handleContentGuidelinesChange}
                  onNext={noopNext}
                  onBack={noopBack}
                  isFirst={false}
                  isLast={true}
                />
              </div>
            )}

            {/* Step: Social Media Accounts */}
            {hasInitializedStep && stepType === 'social' && (
              <div className="animate-in fade-in duration-300">
                <div className="mb-4 md:mb-6 p-3 md:p-4 bg-palette-dark border border-palette-cream/10 rounded-lg">
                  <p className="text-xs md:text-sm text-palette-cream/80">{t('steps.step4.tip')}</p>
                </div>

                <h2 className="text-2xl md:text-3xl font-bold text-palette-cream mb-3">{t('steps.step4.title')}</h2>
                <p className="text-palette-cream/70 mb-6 md:mb-8 text-sm md:text-base">{t('steps.step4.description')}</p>

                <div className="flex items-center gap-3 md:gap-4 flex-wrap mb-6 md:mb-8">
                  <SocialIconButton platform="linkedin" onConnect={() => handleConnectSocial('linkedin')} disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5} />
                  <SocialIconButton platform="youtube" onConnect={() => handleConnectSocial('youtube')} disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5} />
                  <SocialIconButton platform="x" onConnect={() => handleConnectSocial('twitter')} disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5} />
                  <SocialIconButton platform="facebook" onConnect={() => handleConnectSocial('facebook')} disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5} />
                  <SocialIconButton platform="instagram" onConnect={() => handleConnectSocial('instagram')} disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5} />
                  <SocialIconButton platform="tiktok" onConnect={() => handleConnectSocial('tiktok')} disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5} />
                  <SocialIconButton platform="pinterest" onConnect={() => handleConnectSocial('pinterest')} disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5} />
                  <SocialIconButton platform="threads" onConnect={() => handleConnectSocial('threads')} disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5} />
                </div>

                {loadingAccounts ? (
                  <BrandedLoading variant="inline" message={t('steps.step4.loadingAccounts')} size="sm" />
                ) : connectedAccounts.length > 0 ? (
                  <div>
                    <h3 className="text-base md:text-lg font-semibold text-palette-cream mb-3 md:mb-4">{t('steps.step4.connectedAccounts')}</h3>
                    <div className="flex flex-wrap gap-6 sm:gap-8">
                      {connectedAccounts.map((account) => (
                        <div key={account.id} className="w-[120px] sm:w-[140px] flex-shrink-0">
                          <ConnectedSocialAccount account={account} showDisconnect={false} size="md" />
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  hasWebsite && (
                    <p className="text-sm text-palette-cream/50 mt-4">{t('steps.step4.requiredHint')}</p>
                  )
                )}
              </div>
            )}

            {/* Step: Choose Plan */}
            {hasInitializedStep && stepType === 'payment' && (
              <div className="animate-in fade-in duration-300 mt-4 md:mt-20">
                <h2 className="text-2xl md:text-3xl font-bold text-palette-cream mb-2">{t('steps.step5.subtitle')}</h2>
                <p className="text-palette-cream/70 mb-6 md:mb-8 text-sm md:text-base">
                  {t('steps.step5.description', { days: 7 })}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6 md:mb-8 ">
                  <PlanCard planId="starter" name={PLANS.starter.name} description={PLANS.starter.onboardingDescription} price={PLANS.starter.price} features={PLANS.starter.features} isPopular={PLANS.starter.isPopular} buttonText={t('steps.step5.buttonText')} buttonOnClick={() => handleStartTrial('starter')} isLoading={isLoadingPayment && selectedPlan === 'starter'} disabled={isLoadingPayment} variant="onboarding" />
                  <PlanCard planId="growth" name={PLANS.growth.name} description={PLANS.growth.onboardingDescription} price={PLANS.growth.price} features={PLANS.growth.features} isPopular={PLANS.growth.isPopular} buttonText={t('steps.step5.buttonText')} buttonOnClick={() => handleStartTrial('growth')} isLoading={isLoadingPayment && selectedPlan === 'growth'} disabled={isLoadingPayment} variant="onboarding" />
                  <PlanCard planId="business" name={PLANS.business.name} description={PLANS.business.onboardingDescription} price={PLANS.business.price} features={PLANS.business.features} isPopular={PLANS.business.isPopular} buttonText={t('steps.step5.buttonText')} buttonOnClick={() => handleStartTrial('business')} isLoading={isLoadingPayment && selectedPlan === 'business'} disabled={isLoadingPayment} variant="onboarding" />
                  <PlanCard planId="agency" name={PLANS.agency.name} description={PLANS.agency.onboardingDescription} price={PLANS.agency.price} features={PLANS.agency.features} isPopular={PLANS.agency.isPopular} buttonText={t('steps.step5.buttonText')} buttonOnClick={() => handleStartTrial('agency')} isLoading={isLoadingPayment && selectedPlan === 'agency'} disabled={isLoadingPayment} variant="onboarding" />
                </div>

                <div className="mt-6 md:mt-12 overflow-x-auto">
                  <PlanComparisonTable />
                </div>
              </div>
            )}

          </div>
        </div>

        {/* Footer Navigation - hidden when no buttons to show */}
        {(!hideBackButton || (showContinueButton && currentStep < paymentStep) || (skipPayment && currentStep === totalSteps)) && (
          <div className="fixed md:relative bottom-0 left-0 right-0 md:bottom-auto md:left-auto md:right-auto border-t border-palette-cream/10 bg-palette-dark px-4 sm:px-6 md:px-12 py-3 md:py-4 z-40 safe-area-bottom">
            <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
              {!hideBackButton && (
                <Button
                  variant="ghost"
                  onClick={handleBack}
                  disabled={isBackDisabled}
                  className="flex-1 text-palette-cream hover:bg-palette-cream/10 hover:text-palette-cream gap-1 h-11 md:h-10 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span className="text-sm font-medium">{t('navigation.back')}</span>
                </Button>
              )}

              {/* TEMPORARY: "Start Free Trial" button when payment is skipped and on last step */}
              {skipPayment && currentStep === totalSteps ? (
                <Button
                  onClick={handleCompleteFreeTrial}
                  disabled={isLoadingPayment || connectedAccounts.length === 0}
                  className="flex-1 bg-palette-orange text-white hover:bg-palette-orange/90 font-semibold disabled:opacity-50 disabled:cursor-not-allowed h-11 md:h-10 text-sm"
                >
                  {isLoadingPayment ? t('navigation.validating') : 'Start Free Trial'}
                </Button>
              ) : showContinueButton && currentStep < paymentStep ? (
                <Button
                  onClick={handleNext}
                  disabled={!canProceedStep() || isValidatingWebsite || isCreatingWorkspace}
                  className="flex-1 bg-palette-orange text-white hover:bg-palette-orange/90 font-semibold disabled:opacity-50 disabled:cursor-not-allowed h-11 md:h-10 text-sm"
                >
                  {isValidatingWebsite ? t('navigation.validating') : t('navigation.continue')}
                </Button>
              ) : null}
            </div>
          </div>
        )}
      </div>

    </div>
  );
}

export default function OnboardingPage() {
  const tCommon = useTranslations('common');
  return (
    <Suspense fallback={<BrandedLoading message={tCommon('loading')} />}>
      <OnboardingPageContent />
    </Suspense>
  );
}
