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
import Image from 'next/image';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, doc, setDoc, getDoc, Timestamp } from 'firebase/firestore';
import type { SocialAccount, BrandDNA } from '@/types/database';
import {
  AlertCircle,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import { AntworkLogo } from '@/components/ui/antwork-logo';
import { SocialIconButton } from '@/components/socials/social-icon-button';
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account';
import { normalizeWebsiteUrl } from '@/lib/website-validation';
import { WorkspaceSetupForm } from '@/components/onboarding/workspace-setup-form';
import type { WorkspaceSetupResult } from '@/components/onboarding/workspace-setup-form';
import Link from 'next/link';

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

/**
 * Get platform display name
 */
function getPlatformName(platform: string): string {
  const names: Record<string, string> = {
    linkedin: 'LinkedIn',
    youtube: 'YouTube',
    x: 'X',
    twitter: 'X',
    facebook: 'Facebook',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    pinterest: 'Pinterest',
    threads: 'Threads',
  };
  return names[platform] || platform;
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

  // Core state
  const [currentStep, setCurrentStep] = useState(1);
  const [hasInitializedStep, setHasInitializedStep] = useState(false);
  const [isResolvingStep, setIsResolvingStep] = useState(true);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);
  const [connectedAccounts, setConnectedAccounts] = useState<SocialAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [isLoadingPayment, setIsLoadingPayment] = useState(false);
  const isCompletingOnboarding = useRef(false);
  const hasCompletedRef = useRef(false);
  const pendingPaymentSuccess = useRef(false);
  const pendingPaymentCanceled = useRef(false);
  const hasRedirectedCompleted = useRef(false);
  const hasLoadedInitialWebsite = useRef(false);
  const hasResumedStepRef = useRef(false);

  // Website state (used for polling reference in step 2)
  const [formData, setFormData] = useState({
    website: userProfile?.website || '',
  });

  // Language defaults to current locale
  const selectedLanguage = locale;

  // Extraction / voice profile state (step 2)
  const [extractionStatus, setExtractionStatus] = useState<BrandDNA['extractionStatus']>(undefined);
  const [extractionProgress, setExtractionProgress] = useState(0);
  const [showSkipExtraction, setShowSkipExtraction] = useState(false);
  const extractionStartTimeRef = useRef<number | null>(null);
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const pollCountRef = useRef(0);
  const extractionTriggeredRef = useRef(false);

  // Step logic — always 2 steps
  const totalSteps = 2;
  const getStepType = (step: number): string => {
    switch (step) {
      case 1: return 'setup';
      case 2: return 'connect';
      default: return 'setup';
    }
  };

  // MCP clients data
  const mcpClients: { name: string; logo: string; href: string; invert?: boolean }[] = [
    { name: 'Claude Code', logo: '/claude-code-bot-icon.png', href: '/docs/mcp/claude-code' },
    { name: 'ChatGPT', logo: '/mcp-clients/chatgpt-logo.png', href: '/docs/mcp/chatgpt', invert: true },
    { name: 'VS Code', logo: '/vscode-logo.png', href: '/docs/mcp/vscode' },
    { name: 'Cursor', logo: '/cursor-logo.png', href: '/docs/mcp/cursor' },
  ];

  // Note: Website validation is now handled by WorkspaceSetupForm

  // ========== Cleanup timeouts on unmount ==========
  useEffect(() => {
    const safetyTimeout = setTimeout(() => {
      setIsResolvingStep(false);
    }, 3000);

    return () => {
      clearTimeout(safetyTimeout);
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
      }
    };
  }, []);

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

  // ========== Check for existing workspace on mount (for returning users) ==========
  useEffect(() => {
    const checkExistingWorkspace = async () => {
      if (!user?.uid || workspaceId) return;
      if (subscription && !subscriptionLoading) return;

      try {
        const existingWorkspaces = await DatabaseService.getWorkspacesByUser(user.uid);
        if (existingWorkspaces.length > 0) {
          const firstWorkspace = existingWorkspaces[0];
          console.log('[Onboarding] Found existing workspace:', firstWorkspace.id);
          setWorkspaceId(firstWorkspace.id);
        }
      } catch (error) {
        console.error('[Onboarding] Error checking workspaces:', error);
      }
    };

    checkExistingWorkspace();
  }, [user?.uid, workspaceId, subscription, subscriptionLoading]);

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
          return;
        }
      }
    };

    loadInitialWebsite();
  }, [searchParams]);

  // ========== Load saved website from brand_dna ==========
  useEffect(() => {
    const loadSavedAnswers = async () => {
      if (!user?.uid) return;

      if (hasLoadedInitialWebsite.current) {
        return;
      }

      if (workspaceId) {
        try {
          const brandDnaRef = doc(db, 'brand_dna', workspaceId);
          const brandDnaSnap = await getDoc(brandDnaRef);

          if (brandDnaSnap.exists()) {
            const brandData = brandDnaSnap.data();
            const brandIdentity = brandData?.brandIdentity || {};

            if (brandIdentity.website) {
              setFormData(prev => ({ ...prev, website: brandIdentity.website }));
              hasLoadedInitialWebsite.current = true;
              console.log('[Onboarding] Loaded website from brand_dna:', brandIdentity.website);
            }

          }
        } catch (error) {
          console.error('[Onboarding] Error loading brand_dna:', error);
        }
      }

      setIsResolvingStep(false);
    };

    loadSavedAnswers();
  }, [user?.uid, workspaceId]);

  // ========== Resume at correct step on page reload ==========
  useEffect(() => {
    if (hasResumedStepRef.current) return;
    if (!workspaceId || !user?.uid) return;

    const resumeStep = async () => {
      try {
        // Check if voice profiles are already in progress/done
        const accountsRef = collection(db, 'social_accounts');
        const q = query(
          accountsRef,
          where('workspaceId', '==', workspaceId),
          where('ownerId', '==', user.uid),
          where('isActive', '==', true)
        );
        const snapshot = await getDocs(q);

        if (snapshot.empty) {
          // No accounts yet — stay on step 1
          setIsResolvingStep(false);
          return;
        }

        const accounts: SocialAccount[] = [];
        snapshot.docs.forEach((docSnap) => {
          const data = docSnap.data();
          accounts.push({
            id: docSnap.id,
            ...data,
            connectedAt: data.connectedAt?.toDate(),
            lastSyncAt: data.lastSyncAt?.toDate(),
            expiresAt: data.expiresAt?.toDate(),
          } as SocialAccount);
        });
        setConnectedAccounts(accounts);

        // Check if all voice profiles are done
        const allDone = accounts.every(a =>
          a.voiceProfileStatus === 'completed' || a.voiceProfileStatus === 'failed' || !a.voiceProfileStatus
        );
        const anyInProgress = accounts.some(a =>
          a.voiceProfileStatus === 'pending' || a.voiceProfileStatus === 'fetching' || a.voiceProfileStatus === 'analyzing'
        );

        if (anyInProgress) {
          hasResumedStepRef.current = true;
          extractionTriggeredRef.current = true;
          setCurrentStep(2);
        } else if (allDone && accounts.length > 0) {
          // All done — check if we should redirect or show step 2 briefly
          // If extraction already completed, redirect to dashboard
          const brandDnaRef = doc(db, 'brand_dna', workspaceId);
          const brandDnaSnap = await getDoc(brandDnaRef);
          const brandData = brandDnaSnap.data();
          const extractionDone = !brandData?.brandIdentity?.website || brandData?.extractionStatus === 'completed' || brandData?.extractionStatus === 'failed';

          if (extractionDone) {
            // Everything done — stay on step 1, user can proceed or we should complete
            // Don't auto-redirect — let user click Continue
          }
        }
      } catch (error) {
        console.error('[Onboarding] Error resuming step:', error);
      } finally {
        setIsResolvingStep(false);
      }
    };

    resumeStep();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, user?.uid]);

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

          if (typeof window !== 'undefined') {
            localStorage.removeItem('antwork_pending_website');
            localStorage.removeItem('antwork_onboarding_return_step');
            if (workspaceId) localStorage.removeItem(`antwork_onboarding_visited_${workspaceId}`);
          }

          window.location.href = `/workspace/${workspaceId}/compose?showTour=true`;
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
  }, [searchParams, user, workspaceId, router, tToasts]);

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

  // Load accounts when workspace is available (step 1 shows socials)
  useEffect(() => {
    if (workspaceId && user?.uid) {
      loadConnectedAccounts();
    }
  }, [workspaceId, user?.uid, loadConnectedAccounts]);

  // ========== OAuth return handling ==========
  useEffect(() => {
    const success = searchParams.get('success');
    const error = searchParams.get('error');

    const isReturningFromOAuth = success || error;
    if (isReturningFromOAuth) {
      // Return to step 2 (connect) since that's where socials are now
      const savedStepStr = typeof window !== 'undefined' ? localStorage.getItem('antwork_onboarding_return_step') : null;
      const returnStep = savedStepStr ? parseInt(savedStepStr, 10) : 2;
      if (savedStepStr) {
        localStorage.removeItem('antwork_onboarding_return_step');
      }
      hasResumedStepRef.current = true;

      if (currentStep !== returnStep) {
        console.log('[Onboarding] Returning from OAuth, navigating to step', returnStep);
        setCurrentStep(returnStep);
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

  // ========== Voice profile + extraction polling (step 2) ==========
  useEffect(() => {
    if (!user || !workspaceId) return;
    if (getStepType(currentStep) !== 'connect') return;

    const pollStatus = async () => {
      try {
        // Poll voice profiles for each connected account
        const accountsRef = collection(db, 'social_accounts');
        const q = query(
          accountsRef,
          where('workspaceId', '==', workspaceId),
          where('ownerId', '==', user.uid),
          where('isActive', '==', true)
        );
        const snapshot = await getDocs(q);

        const accounts: SocialAccount[] = [];
        snapshot.docs.forEach((docSnap) => {
          const data = docSnap.data();
          accounts.push({
            id: docSnap.id,
            ...data,
            connectedAt: data.connectedAt?.toDate(),
            lastSyncAt: data.lastSyncAt?.toDate(),
            expiresAt: data.expiresAt?.toDate(),
          } as SocialAccount);
        });
        setConnectedAccounts(accounts);

        // Check brand extraction status if website was provided
        let extractionDone = true;
        if (formData.website?.trim()) {
          const brandDnaRef = doc(db, 'brand_dna', workspaceId);
          const brandDnaSnap = await getDoc(brandDnaRef);
          if (brandDnaSnap.exists()) {
            const brandData = brandDnaSnap.data();
            const status = brandData?.extractionStatus as BrandDNA['extractionStatus'];
            setExtractionStatus(status);

            if (status === 'queued' || status === 'extracting' || status === 'extracting_guidelines' || status === 'retrying') {
              extractionDone = false;
            }
          }
        }

        // Calculate composite progress
        const voiceTotal = accounts.length;
        const voiceDone = accounts.filter(a =>
          a.voiceProfileStatus === 'completed' || a.voiceProfileStatus === 'failed' || !a.voiceProfileStatus
        ).length;
        const voiceProgress = voiceTotal > 0 ? (voiceDone / voiceTotal) : 1;

        // Website extraction progress (0 or 1 for simplicity, weighted 20% if present)
        const hasWebsite = !!formData.website?.trim();
        const extractionWeight = hasWebsite ? 0.2 : 0;
        const voiceWeight = 1 - extractionWeight;

        const compositeProgress = (voiceProgress * voiceWeight + (extractionDone ? 1 : 0.5) * extractionWeight) * 100;
        setExtractionProgress(Math.round(compositeProgress));

        // Track start time for timeout
        if (!extractionStartTimeRef.current) {
          extractionStartTimeRef.current = Date.now();
        }

        // Show skip option after 60 seconds
        if (extractionStartTimeRef.current) {
          const elapsed = Date.now() - extractionStartTimeRef.current;
          if (elapsed > 60000) {
            setShowSkipExtraction(true);
          }
        }

        // Auto-complete when everything is done
        const allVoiceDone = voiceDone === voiceTotal;
        if (allVoiceDone && extractionDone) {
          if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
          }
          setExtractionProgress(100);

          // Auto-complete after a brief delay to show 100%
          setTimeout(() => {
            handleCompleteOnboarding();
          }, 1200);
          return;
        }

        // Timeout fallback after many polls
        pollCountRef.current += 1;
        if (pollCountRef.current >= 60) { // 2min at 2s intervals
          if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
          }
          // Complete anyway — voice profiles will finish in background
          handleCompleteOnboarding();
        }
      } catch (error) {
        console.error('[Onboarding] Polling error:', error);
      }
    };

    // Initial check
    pollStatus();

    // Start polling every 2 seconds
    pollIntervalRef.current = setInterval(pollStatus, 2000);

    return () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
      pollCountRef.current = 0;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, workspaceId, currentStep]);

  // ========== Handlers ==========

  // ========== WorkspaceSetupForm submit handler (step 1) ==========
  const handleWorkspaceSetupSubmit = async (result: WorkspaceSetupResult) => {
    if (!user?.uid) {
      toast.error(tToasts('userNotAuthenticated'));
      return;
    }

    setIsCreatingWorkspace(true);

    try {
      let targetWorkspaceId = workspaceId;

      if (!targetWorkspaceId) {
        const existingWorkspaces = await DatabaseService.getWorkspacesByUser(user.uid);

        if (existingWorkspaces.length > 0) {
          targetWorkspaceId = existingWorkspaces[0].id;
          setWorkspaceId(targetWorkspaceId);
        } else {
          targetWorkspaceId = await DatabaseService.createWorkspace(user.uid, {
            name: result.workspaceName,
            description: ''
          });
          setWorkspaceId(targetWorkspaceId);
        }
      }

      // Save brand_dna with website (if provided) and language
      const brandDnaRef = doc(db, 'brand_dna', targetWorkspaceId);
      const brandDnaData: Record<string, unknown> = {
        workspaceId: targetWorkspaceId,
        updatedAt: Timestamp.now(),
        contentGuidelines: {
          language: result.language,
        },
      };

      if (result.website) {
        const normalizedWebsite = normalizeWebsiteUrl(result.website);
        brandDnaData.brandIdentity = { website: normalizedWebsite };
        // Store in formData so polling can reference it
        setFormData(prev => ({ ...prev, website: result.website || '' }));
      } else {
        brandDnaData.brandIdentity = {};
      }

      await setDoc(brandDnaRef, brandDnaData, { merge: true });
      console.log('[Onboarding] Brand DNA saved with language:', result.language);

      // Trigger brand extraction if website provided (branding only — no content guidelines)
      if (result.website && !extractionTriggeredRef.current) {
        try {
          const token = await user.getIdToken();
          await fetch(`/api/workspace/${targetWorkspaceId}/setup`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`,
            },
            body: JSON.stringify({ locale, brandingOnly: true }),
          });
          extractionTriggeredRef.current = true;
          console.log('[Onboarding] Brand extraction triggered (branding only)');
        } catch (error) {
          console.error('[Onboarding] Error triggering brand extraction:', error);
        }
      }

      // Store website in localStorage for persistence
      if (result.website && typeof window !== 'undefined') {
        localStorage.setItem('antwork_pending_website', result.website);
      }

      // Advance to step 2
      setCurrentStep(2);
    } catch (error) {
      console.error('[Onboarding] Error in setup:', error);
      toast.error(tToasts('failedCreateWorkspace'));
    } finally {
      setIsCreatingWorkspace(false);
    }
  };

  const handleCompleteOnboarding = async () => {
    if (!user || !workspaceId) return;
    if (isCompletingOnboarding.current || hasCompletedRef.current) return;

    setIsLoadingPayment(true);
    isCompletingOnboarding.current = true;

    try {
      // Activate free plan
      const token = await user.getIdToken();
      const response = await fetch('/api/user/activate-free-plan', {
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

      // Clean up localStorage
      if (typeof window !== 'undefined') {
        localStorage.removeItem('antwork_pending_website');
        localStorage.removeItem('antwork_onboarding_return_step');
        if (workspaceId) localStorage.removeItem(`antwork_onboarding_visited_${workspaceId}`);
        if (user.uid) {
          sessionStorage.removeItem(`antwork_sub_${user.uid}`);
        }
      }

      // Redirect to workspace
      window.location.href = `/workspace/${workspaceId}/compose?from=onboarding&showTour=true`;
    } catch (error) {
      console.error('[Onboarding] Free trial activation error:', error);
      toast.error('Something went wrong. Please try again.');
      isCompletingOnboarding.current = false;
      setIsLoadingPayment(false);
    }
  };

  const handleSkipExtraction = () => {
    console.log('[Onboarding] User skipped extraction, completing onboarding');

    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }

    handleCompleteOnboarding();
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
      // Create workspace if needed
      try {
        const existingWorkspaces = await DatabaseService.getWorkspacesByUser(user.uid);
        let targetWorkspaceId: string;

        if (existingWorkspaces.length > 0) {
          targetWorkspaceId = existingWorkspaces[0].id;
        } else {
          targetWorkspaceId = await DatabaseService.createWorkspace(user.uid, {
            name: 'My Workspace',
            description: ''
          });
        }
        setWorkspaceId(targetWorkspaceId);

        // Create minimal brand_dna
        const brandDnaRef = doc(db, 'brand_dna', targetWorkspaceId);
        await setDoc(brandDnaRef, {
          workspaceId: targetWorkspaceId,
          brandIdentity: {},
          contentGuidelines: { language: selectedLanguage },
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        }, { merge: true });

        initiateOAuth(platform, targetWorkspaceId);
      } catch (error) {
        console.error('[Onboarding] Error creating workspace for social connect:', error);
        toast.error(tToasts('failedCreateWorkspace'));
      }
      return;
    }

    initiateOAuth(platform, workspaceId);
  };

  const initiateOAuth = async (platform: string, targetWorkspaceId: string) => {
    if (!user?.uid) return;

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

  if (isResolvingStep) {
    return <BrandedLoading message={t('loading.redirecting')} size="sm" />;
  }

  // Build step list for sidebar
  const steps = [
    { number: 1, title: t('steps.workspaceSetup.sidebarTitle') },
    { number: 2, title: t('steps.connectAccounts.sidebarTitle') },
  ];

  const stepType = getStepType(currentStep);

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#0A0A0A]">
      {/* Left Sidebar - Hidden on Mobile */}
      <div className="hidden md:flex w-[400px] bg-[#111111] text-white p-10 flex-col border-r border-[#222222]">
        <div className="flex flex-col h-full">
          <div className="mb-12">
            <div className="mb-8">
              <AntworkLogo />
            </div>
            <h1 className="text-2xl font-bold mb-2">{t('welcome.title')}</h1>
            <p className="text-[#555555] text-sm leading-relaxed">{t('welcome.subtitleExtended')}</p>
          </div>

          <div className="mb-6">
            <h3 className="text-sm font-semibold mb-4 text-white/90">{t('steps.setupProgress')}</h3>
            <div className="space-y-3">
              {steps.map((step) => {
                const isCurrent = currentStep === step.number;
                const isDone = currentStep > step.number;

                return (
                  <div
                    key={step.number}
                    className="flex items-center gap-3 py-2"
                  >
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center font-jetbrains text-xs font-bold transition-all ${
                      isCurrent
                        ? 'bg-palette-orange text-[#0A0A0A]'
                        : isDone
                        ? 'bg-emerald-500 text-white'
                        : 'border border-[#222222] text-[#555555]'
                    }`}>
                      {isDone ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : isCurrent && stepType === 'connect' ? (
                        <div className="w-3 h-3 border-2 border-[#0A0A0A] border-t-transparent rounded-full animate-spin" />
                      ) : (
                        step.number
                      )}
                    </div>
                    <div className="flex-1">
                      <div className={`text-[13px] font-medium transition-all ${
                        isCurrent ? 'text-white font-semibold'
                        : isDone ? 'text-emerald-500'
                        : 'text-[#555555]'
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
            <span className="font-jetbrains text-[11px] text-[#555555]">Step {currentStep} of {totalSteps}</span>
            <div className="h-[3px] bg-[#1a1a1a] rounded-full overflow-hidden mt-2">
              <div
                className="h-full bg-palette-orange rounded-full transition-all duration-500 ease-out"
                style={{ width: `${(currentStep / totalSteps) * 100}%` }}
              ></div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Progress Header */}
      <div className="md:hidden bg-[#111111] text-white px-4 py-4">
        <div className="flex items-center gap-3 mb-3">
          <AntworkLogo size="sm" />
          <div className="flex-1">
            <h1 className="text-lg font-bold">{t('welcome.mobileTitle')}</h1>
            <p className="text-xs text-white/70">
              Step {currentStep} of {totalSteps}
            </p>
          </div>
        </div>
        <div className="h-2 bg-white/10 rounded-full overflow-hidden">
          <div
            className="h-full bg-palette-orange rounded-full transition-all duration-500 ease-out"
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
          <div className={`w-full ${stepType === 'setup' ? 'max-w-md' : 'max-w-3xl'}`}>
            {!hasInitializedStep && (
              <div className="flex items-center justify-center py-12">
                <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-palette-orange"></div>
              </div>
            )}

            {/* Step 1: Workspace Setup — Name + Website + Language */}
            {hasInitializedStep && stepType === 'setup' && (
              <div className="animate-in fade-in duration-300">
                <div className="mb-8">
                  <h2 className="text-2xl md:text-3xl font-bold text-white mb-3">Create your workspace</h2>
                  <p className="text-white/50 text-sm">
                    Set up your workspace name, website, and preferred language.
                  </p>
                </div>

                <WorkspaceSetupForm
                  onSubmit={handleWorkspaceSetupSubmit}
                  initialWebsite={formData.website}
                  submitLabel={isCreatingWorkspace ? t('navigation.creatingWorkspace') : t('navigation.continue')}
                />
              </div>
            )}

            {/* Step 2: Connect Accounts — Social connections (optional) + MCP clients + polling */}
            {hasInitializedStep && stepType === 'connect' && (
              <div className="animate-in fade-in duration-300 space-y-8">
                {/* Social Connections */}
                <div>
                  <h2 className="text-2xl md:text-3xl font-bold text-white mb-3">{t('steps.step4.title')}</h2>
                  <p className="text-white/70 mb-2 text-sm md:text-base">{t('steps.step4.description')}</p>
                  <p className="text-white/50 mb-6 text-xs md:text-sm">
                    We&apos;ll analyze your recent posts to learn your unique voice, tone, and content themes — so every AI-generated post sounds like you.
                  </p>

                  <div className="flex items-center gap-3 md:gap-4 flex-wrap mb-6">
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
                      <h3 className="text-base font-semibold text-white mb-3">{t('steps.step4.connectedAccounts')}</h3>
                      <div className="flex flex-wrap gap-6 sm:gap-8">
                        {connectedAccounts.map((account) => (
                          <div key={account.id} className="w-[120px] sm:w-[140px] flex-shrink-0">
                            <ConnectedSocialAccount account={account} showDisconnect={false} size="md" />
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Divider */}
                <div className="border-t border-[#222222]" />

                {/* MCP Clients Section */}
                <div>
                  <h3 className="text-lg font-semibold text-white mb-2">{t('steps.connectAccounts.mcpTitle')}</h3>
                  <p className="text-white/50 mb-4 text-sm">
                    Use Antwork directly from your favorite AI-powered tools via MCP.
                  </p>
                  <div className="flex items-center gap-4 flex-wrap">
                    {mcpClients.map((client) => (
                      <Link
                        key={client.name}
                        href={client.href}
                        target="_blank"
                        className="flex items-center gap-2 px-3 py-2 bg-white/5 border border-[#222222] hover:border-palette-orange/50 hover:bg-white/10 transition-all rounded-lg"
                      >
                        <Image
                          src={client.logo}
                          alt={client.name}
                          width={24}
                          height={24}
                          className={`object-contain ${client.invert ? 'invert' : ''}`}
                          unoptimized
                        />
                        <span className="text-sm text-white/80 font-medium">{client.name}</span>
                      </Link>
                    ))}
                  </div>
                </div>

                {/* Voice profile + extraction polling indicators (visible when accounts are connected) */}
                {connectedAccounts.some(a =>
                  a.voiceProfileStatus === 'pending' || a.voiceProfileStatus === 'fetching' || a.voiceProfileStatus === 'analyzing'
                ) && (
                  <>
                    <div className="border-t border-[#222222]" />
                    <div>
                      <h3 className="text-lg font-semibold text-white mb-3">{t('steps.brandExtraction.title')}</h3>
                      <p className="text-white/60 text-sm mb-4">
                        Analyzing your social content to understand your unique voice
                      </p>

                      {/* Progress Bar */}
                      <div className="w-full mb-4">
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

                      {/* Per-account voice profile indicators */}
                      <div className="w-full space-y-2">
                        {connectedAccounts.map((account) => {
                          const status = account.voiceProfileStatus;
                          const isDone = status === 'completed' || status === 'failed' || !status;
                          const isActive = status === 'pending' || status === 'fetching' || status === 'analyzing';
                          const isFailed = status === 'failed';

                          return (
                            <div
                              key={account.id}
                              className={`flex items-center gap-3 p-3 rounded-lg ${
                                isDone && !isFailed ? 'bg-green-500/10 border border-green-500/30'
                                : isActive ? 'bg-palette-orange/10 border border-palette-orange/30'
                                : isFailed ? 'bg-red-500/10 border border-red-500/30'
                                : 'bg-white/5 border border-white/10'
                              }`}
                            >
                              <div className={`flex items-center justify-center w-6 h-6 rounded-full ${
                                isDone && !isFailed ? 'bg-green-500/20 text-green-500'
                                : isActive ? 'bg-palette-orange/20 text-palette-orange'
                                : isFailed ? 'bg-red-500/20 text-red-500'
                                : 'bg-white/10 text-white/40'
                              }`}>
                                {isDone && !isFailed ? <CheckCircle2 className="w-4 h-4" />
                                : isActive ? <div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" />
                                : isFailed ? <AlertCircle className="w-4 h-4" />
                                : <Sparkles className="w-4 h-4" />}
                              </div>
                              <div className="flex-1">
                                <span className="text-sm text-white/90">
                                  {getPlatformName(account.platform)} — @{(account.accountHandle || account.accountName || 'account').replace(/^@/, '')}
                                </span>
                                {isActive && (
                                  <p className="text-xs text-palette-orange/80 mt-0.5">
                                    {status === 'fetching' ? 'Fetching posts...' : status === 'analyzing' ? 'Analyzing voice...' : 'Queued...'}
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })}

                        {/* Website extraction indicator */}
                        {formData.website?.trim() && (
                          <div className={`flex items-center gap-3 p-3 rounded-lg ${
                            extractionStatus === 'completed' || extractionStatus === 'failed' ? 'bg-green-500/10 border border-green-500/30'
                            : 'bg-palette-orange/10 border border-palette-orange/30'
                          }`}>
                            <div className={`flex items-center justify-center w-6 h-6 rounded-full ${
                              extractionStatus === 'completed' || extractionStatus === 'failed' ? 'bg-green-500/20 text-green-500'
                              : 'bg-palette-orange/20 text-palette-orange'
                            }`}>
                              {extractionStatus === 'completed' || extractionStatus === 'failed'
                                ? <CheckCircle2 className="w-4 h-4" />
                                : <div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" />
                              }
                            </div>
                            <div className="flex-1">
                              <span className="text-sm text-white/90">
                                Website — {getDomainFromUrl(formData.website)}
                              </span>
                              {extractionStatus && extractionStatus !== 'completed' && extractionStatus !== 'failed' && (
                                <p className="text-xs text-palette-orange/80 mt-0.5">
                                  {t('steps.brandExtraction.extractingBrandIdentity')}
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Skip option for long extraction */}
                      {showSkipExtraction && (
                        <div className="mt-4 text-center">
                          <p className="text-white/60 text-sm mb-3">{t('steps.brandExtraction.takingLonger')}</p>
                          <Button
                            variant="ghost"
                            onClick={handleSkipExtraction}
                            className="text-palette-orange hover:text-palette-orange/80 hover:bg-palette-orange/10"
                          >
                            {isLoadingPayment ? 'Setting up...' : 'Skip & Start Using Antwork'}
                          </Button>
                        </div>
                      )}
                    </div>
                  </>
                )}

              </div>
            )}

          </div>
        </div>

        {/* Footer Navigation — Step 2 (Connect) always shows Skip & Continue */}
        {stepType === 'connect' && (
          <div className="fixed md:relative bottom-0 left-0 right-0 md:bottom-auto md:left-auto md:right-auto border-t border-[#222222] bg-[#0A0A0A] px-4 sm:px-6 md:px-12 py-3 md:py-4 z-40 safe-area-bottom">
            <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
              <Button
                onClick={() => handleCompleteOnboarding()}
                disabled={isLoadingPayment}
                className="flex-1 bg-palette-orange text-white hover:bg-palette-orange/90 font-semibold disabled:opacity-50 disabled:cursor-not-allowed h-11 md:h-10 text-sm"
              >
                {isLoadingPayment ? t('navigation.creatingWorkspace') : connectedAccounts.length > 0 ? t('navigation.continue') : t('steps.connectAccounts.skipAndContinue')}
              </Button>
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
