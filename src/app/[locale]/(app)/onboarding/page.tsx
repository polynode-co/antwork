'use client'

import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, useCallback, useRef, Suspense } from 'react';
import { UserProfileUpdate } from '@/types/user';
import { DatabaseService } from '@/services/database-service';
import { getWorkspaceRedirectUrl } from '@/services/workspace-setup-service';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import Image from 'next/image';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, doc, setDoc, getDoc, Timestamp } from 'firebase/firestore';
import type { SocialAccount, BrandDNA } from '@/types/database';
import {
  ChevronLeft,
  AlertCircle,
  CheckCircle2,
  Globe,
  Info,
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

function OnboardingPageContent() {
  const { user, userProfile, updateUserProfile } = useAuth();
  const { refreshData } = useWorkspace();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isRecoveryMode = searchParams.get('recovery') === 'true';
  const t = useTranslations('onboarding');
  const tToasts = useTranslations('onboarding.toasts');
  // Always initialize at step 1 to avoid hydration mismatch (server doesn't have window)
  // We'll check OAuth params after mount and update step accordingly
  const [currentStep, setCurrentStep] = useState(1);
  const [hasInitializedStep, setHasInitializedStep] = useState(false); // Track if we've determined the correct initial step
  const [visitedSteps, setVisitedSteps] = useState<Set<number>>(new Set([1])); // Track visited steps
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);
  const [connectedAccounts, setConnectedAccounts] = useState<SocialAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<string>('');
  const [isLoadingPayment, setIsLoadingPayment] = useState(false);
  const isCompletingOnboarding = useRef(false);
  const hasCompletedRef = useRef(false);
  const pendingPaymentSuccess = useRef(false); // Track payment success even if URL changes
  const pendingPaymentCanceled = useRef(false); // Track payment canceled to prevent duplicate toasts
  const hasCheckedWorkspace = useRef(false); // Prevent workspace check from running multiple times
  const hasRedirectedCompleted = useRef(false); // Prevent multiple redirects for completed users
  const hasLoadedInitialWebsite = useRef(false); // Prevent loading website multiple times
  const [formData, setFormData] = useState({
    website: userProfile?.website || '',
  });
  const [websiteError, setWebsiteError] = useState<string | null>(null);
  const websiteValidationTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  
  const totalSteps = 3;

  // Website URL validation
  const validateWebsite = (url: string): string | null => {
    if (!url || url.trim() === '') {
      return null; // Empty is allowed (optional field)
    }

    // Remove any leading/trailing whitespace
    const trimmedUrl = url.trim();
    
    // Check for valid domain format
    // Allow domains with or without protocol, with optional www
    const domainPattern = /^(https?:\/\/)?(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&//=]*)$/;
    
    if (!domainPattern.test(trimmedUrl)) {
      return t('steps.step1.validation.invalidUrl');
    }

    // Additional check: must have at least a domain and TLD
    const urlWithoutProtocol = trimmedUrl.replace(/^https?:\/\//, '').replace(/^www\./, '');
    const parts = urlWithoutProtocol.split('.');
    
    if (parts.length < 2 || parts[parts.length - 1].length < 2) {
      return t('steps.step1.validation.invalidDomain');
    }

    return null;
  };

  // Normalize website URL for storage (remove https:// prefix since it's shown in UI)
  const normalizeWebsiteUrl = useCallback((url: string): string => {
    if (!url || url.trim() === '') {
      return '';
    }
    const trimmed = url.trim();
    // Remove https:// or http:// prefix if user entered it
    return trimmed.replace(/^https?:\/\//, '');
  }, []);

  const handlePaymentSuccess = useCallback(async () => {
    if (!user?.uid || !workspaceId) {
      console.error('[Onboarding] Missing user or workspace after payment');
      toast.error('Something went wrong. Please refresh and try again.');
      return;
    }
    
    // Mark onboarding as completed - payment setup is the final step
    console.log('[Onboarding] Marking onboarding as completed after payment success...');
    isCompletingOnboarding.current = true;
    hasCompletedRef.current = true;
    
    try {
      // Update user profile in the background (don't await) to avoid re-render before redirect
      // The redirect needs to happen immediately to prevent showing "Redirecting..." screen
      // Set both flags together - paymentMethodCollected is used by guards, onboardingCompleted for legacy
      updateUserProfile({
        onboardingCompleted: true,
        paymentMethodCollected: true
      } as UserProfileUpdate).catch((error) => {
        console.error('[Onboarding] Error updating user profile:', error);
      });
      
      console.log('[Onboarding] Onboarding completed successfully');
      
      // Try to get website from formData, or load from brand profile if workspace exists
      let websiteToExtract = formData.website?.trim();
      
      // Normalize the URL if present
      if (websiteToExtract) {
        websiteToExtract = normalizeWebsiteUrl(websiteToExtract);
      }
      
      // ALWAYS load from database to ensure we have the latest data
      if (workspaceId) {
        try {
          const brandDnaRef = doc(db, 'brand_dna', workspaceId);
          const brandDnaSnap = await getDoc(brandDnaRef);
          if (brandDnaSnap.exists()) {
            const brandData = brandDnaSnap.data();
            const dbWebsite = brandData?.brandIdentity?.website?.trim();
            if (dbWebsite) {
              websiteToExtract = dbWebsite;
              setFormData(prev => ({ ...prev, website: dbWebsite }));
              console.log('[Onboarding] Using website from database:', websiteToExtract);
            }
          }
        } catch (error) {
          console.error('[Onboarding] Error loading brand profile:', error);
        }
      }
      
      console.log('[Onboarding] Payment success - checking for website', {
        websiteFromFormData: formData.website,
        websiteToExtract: websiteToExtract,
        workspaceId: workspaceId,
      });
      
      // If website is provided, redirect to centralized brand setup flow
      if (websiteToExtract && websiteToExtract.length > 0 && workspaceId) {
        console.log('[Onboarding] Redirecting to brand setup with website:', websiteToExtract);
        
        // Save website to Brand DNA before redirecting
        try {
          const brandDnaRef = doc(db, 'brand_dna', workspaceId);
          await setDoc(
            brandDnaRef,
            {
              workspaceId,
              brandIdentity: {
                website: websiteToExtract,
              },
              updatedAt: Timestamp.now(),
            },
            { merge: true }
          );
          console.log('[Onboarding] Website saved to Brand DNA');
        } catch (error) {
          console.error('[Onboarding] Error saving website to Brand DNA:', error);
        }
        
        // Trigger brand extraction and datastore creation (same as workspace dropdown)
        // Using the exported helper functions from workspace-setup-service
        try {
          const token = await user.getIdToken();
          
          console.log('[Onboarding] Starting brand extraction and datastore creation...');
          
          // Import the helper functions from workspace-setup-service
          // These are the EXACT SAME functions used by the workspace dropdown
          const { extractBrandInfo, createDatastore } = await import('@/services/workspace-setup-service');
          
          // Initiate background tasks but don't wait for them - redirect immediately
          // The brand setup page will handle showing loading state while tasks complete
          Promise.allSettled([
            extractBrandInfo(workspaceId, websiteToExtract, token),
            createDatastore(workspaceId, token)
          ]).then((tasks) => {
            // Log results for debugging (but don't block on completion)
            tasks.forEach((result, index) => {
              const taskName = index === 0 ? 'Brand extraction' : 'Datastore creation';
              if (result.status === 'rejected') {
                console.warn(`[Onboarding] ${taskName} failed:`, result.reason);
              } else {
                console.log(`[Onboarding] ${taskName} initiated successfully`);
              }
            });
            
            console.log('[Onboarding] Background tasks completed (brand extraction + datastore creation)');
          }).catch((error) => {
            console.error('[Onboarding] Error in background setup:', error);
          });
        } catch (error) {
          console.error('[Onboarding] Error triggering background setup:', error);
          // Don't block onboarding flow - these are non-critical background tasks
        }
        
        toast.success('Payment setup complete! Setting up your workspace...');
        
        // Redirect to brand setup page immediately (using window.location for forceful navigation)
        // This bypasses React Router to ensure immediate redirect before profile updates trigger re-render
        window.location.href = `/workspace/${workspaceId}/brand-setup?from=onboarding`;
      } else {
        console.log('[Onboarding] No website provided, redirecting to dashboard');
        toast.success('Welcome to Antwork! 🎉');
        
        // Redirect directly to dashboard (using window.location for forceful navigation)
        const redirectUrl = await getWorkspaceRedirectUrl(workspaceId, '/dashboard');
        window.location.href = redirectUrl;
      }
    } catch (error) {
      console.error('[Onboarding] Error during payment success handling:', error);
      toast.error('Setup complete, but something went wrong. Please refresh.');
      isCompletingOnboarding.current = false;
    }
  }, [user, workspaceId, formData.website, updateUserProfile, normalizeWebsiteUrl]);

  // Cleanup validation timeout on unmount
  useEffect(() => {
    return () => {
      if (websiteValidationTimeoutRef.current) {
        clearTimeout(websiteValidationTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    // Prevent redirect loop during onboarding completion
    if (isCompletingOnboarding.current || hasCompletedRef.current) return;
    
    // Skip redirect if in recovery mode (user is being sent back to fix missing workspace)
    if (isRecoveryMode) {
      console.log('[Onboarding] Recovery mode detected, allowing workspace recreation');
      
      // Reset onboardingCompleted to false to allow user to complete onboarding again
      // This handles the edge case where the user's database was wiped but their auth account still exists
      if (user?.uid && userProfile?.onboardingCompleted) {
        console.log('[Onboarding] Resetting onboardingCompleted flag in recovery mode');
        updateUserProfile({
          onboardingCompleted: false
        } as UserProfileUpdate).catch((error) => {
          console.error('[Onboarding] Error resetting onboardingCompleted flag:', error);
        });
        
        // Clear any redirect flags
        sessionStorage.removeItem(`onboarding_completed_redirect_${user.uid}`);
        sessionStorage.removeItem(`onboarding_loop_detected_${user.uid}`);
      }
      
      return;
    }
    
    // Check if we're returning from OAuth (success or error params)
    const success = searchParams.get('success');
    const error = searchParams.get('error');
    const isReturningFromOAuth = success || error;
    
    // CRITICAL: Only check/redirect if we're actually on the onboarding page
    // Don't redirect if user is actively completing onboarding (payment in progress)
    const isOnOnboardingPage = typeof window !== 'undefined' && window.location.pathname.includes('/onboarding');
    
    // Check if we've already redirected a completed user to /home (persisted in sessionStorage)
    const hasRedirectedToHome = user?.uid && sessionStorage.getItem(`onboarding_completed_redirect_${user.uid}`) === 'true';
    
    // Check if we're in a redirect loop (home sent us back but we were just there)
    const redirectLoopCheck = user?.uid && sessionStorage.getItem(`onboarding_loop_detected_${user.uid}`) === 'true';
    
    if (!user) {
      // If returning from OAuth, don't redirect to login - just wait for auth to hydrate
      // The user was already authenticated before connecting the social account
      if (isReturningFromOAuth) {
        console.log('[Onboarding] Returning from OAuth, waiting for auth to hydrate...');
        return;
      }
      if (isOnOnboardingPage) {
        router.push('/login');
      }
    } else if (userProfile?.onboardingCompleted && !hasRedirectedCompleted.current && !hasRedirectedToHome && !redirectLoopCheck && isOnOnboardingPage) {
      // Only redirect to home if user EXPLICITLY lands on onboarding page with already completed onboarding
      // Don't redirect if they're just passing through during payment flow
      // Don't redirect if we've detected a redirect loop
      // Use forceful redirect and ref guard to prevent loop
      console.log('[Onboarding] User has completed onboarding, redirecting to home');
      hasRedirectedCompleted.current = true;
      // Persist that we've redirected to /home to prevent re-triggering
      if (user?.uid) {
        sessionStorage.setItem(`onboarding_completed_redirect_${user.uid}`, 'true');
        // Set a flag to detect if we get redirected back (indicates a loop)
        sessionStorage.setItem(`onboarding_loop_detected_${user.uid}`, 'true');
      }
      window.location.href = '/home';
    } else if (redirectLoopCheck && userProfile?.onboardingCompleted && isOnOnboardingPage) {
      // We've detected a redirect loop - don't redirect, show the onboarding form
      // DO NOT clear the flags here - they must persist so the render check can see them
      // The flags will be cleared when the user successfully reaches a workspace dashboard
      console.log('[Onboarding] Redirect loop detected - showing onboarding form instead of redirecting');
    }
  }, [user, userProfile, router, isRecoveryMode, searchParams, updateUserProfile]);

  // Check for existing workspace on mount (database is single source of truth)
  // If no workspace exists, create one immediately so it's available for all steps
  useEffect(() => {
    const checkOrCreateWorkspace = async () => {
      if (!user?.uid) {
        return;
      }

      // Don't check workspaces if user has completed onboarding - they should be redirected
      if (userProfile?.onboardingCompleted) {
        console.log('[Onboarding] User has completed onboarding, skipping workspace check');
        return;
      }

      // Prevent multiple simultaneous checks (React Strict Mode + re-renders)
      if (hasCheckedWorkspace.current) {
        console.log('[Onboarding] Workspace check already performed, skipping...');
        return;
      }

      hasCheckedWorkspace.current = true;

      console.log('[Onboarding] Checking for existing workspaces in database...');

      try {
        // Check database for existing workspaces
        const existingWorkspaces = await DatabaseService.getWorkspacesByUser(user.uid);
        console.log('[Onboarding] Found existing workspaces:', existingWorkspaces.length);

        if (existingWorkspaces.length > 0) {
          // Use the first existing workspace
          const firstWorkspace = existingWorkspaces[0];
          console.log('[Onboarding] Using existing workspace:', firstWorkspace.id);
          setWorkspaceId(prev => {
            // Only update if different to prevent unnecessary re-renders
            if (prev !== firstWorkspace.id) {
              return firstWorkspace.id;
            }
            return prev;
          });
        } else {
          // Create workspace immediately so it's available for all onboarding steps
          // This ensures social account connections work even if user skips Step 1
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
            // Don't set workspaceId to null - leave it undefined so we can retry
          }
        }
      } catch (error) {
        console.error('[Onboarding] Error checking workspaces:', error);
      }
    };

    checkOrCreateWorkspace();
  }, [user, userProfile]);

  // Load initial website from URL params or localStorage on first mount
  useEffect(() => {
    if (hasLoadedInitialWebsite.current) return;

    const loadInitialWebsite = () => {
      // Check URL params first (highest priority)
      const websiteParam = searchParams.get('website');
      if (websiteParam) {
        const decodedWebsite = decodeURIComponent(websiteParam);
        console.log('[Onboarding] Loading website from URL param:', decodedWebsite);
        setFormData(prev => ({ ...prev, website: decodedWebsite }));
        hasLoadedInitialWebsite.current = true;

        // Clear localStorage since we've loaded it
        if (typeof window !== 'undefined') {
          localStorage.removeItem('antwork_pending_website');
        }
        return;
      }

      // Check localStorage (second priority)
      if (typeof window !== 'undefined') {
        const pendingWebsite = localStorage.getItem('antwork_pending_website');
        if (pendingWebsite) {
          console.log('[Onboarding] Loading website from localStorage:', pendingWebsite);
          setFormData(prev => ({ ...prev, website: pendingWebsite }));
          hasLoadedInitialWebsite.current = true;

          // Clear localStorage after loading
          localStorage.removeItem('antwork_pending_website');
          return;
        }
      }

      // Don't mark as loaded if no website found - allow loadSavedAnswers to load from brand_dna
      // hasLoadedInitialWebsite will be set to true by loadSavedAnswers if it loads from database
    };

    loadInitialWebsite();
  }, [searchParams]);

  // Load saved answers from database when workspace or userProfile is available
  useEffect(() => {
    const loadSavedAnswers = async () => {
      if (!user?.uid) return;

      // Skip if we already loaded website from URL/localStorage
      if (hasLoadedInitialWebsite.current) {
        console.log('[Onboarding] Website already loaded from URL/localStorage, skipping brand_dna load');
        return;
      }

      console.log('[Onboarding] Loading saved answers...', { workspaceId, hasUserProfile: !!userProfile });

      const loadedData: { website?: string } = {};
      const completedSteps = new Set<number>([1]); // Always include step 1 as visited

      // Load website from brand_dna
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

      // Update formData if we found any saved answers
      if (Object.keys(loadedData).length > 0 && !formData.website) {
        console.log('[Onboarding] Restoring formData:', loadedData);
        setFormData(prev => ({
          ...prev,
          ...loadedData
        }));

        // Mark as loaded since we successfully loaded from database
        hasLoadedInitialWebsite.current = true;

        // Update visitedSteps to include completed steps
        setVisitedSteps(prev => {
          const updated = new Set(prev);
          completedSteps.forEach(step => updated.add(step));
          return updated;
        });
      }
    };

    loadSavedAnswers();
  }, [user?.uid, workspaceId, userProfile, formData.website]);

  // Handle return from Stripe Checkout
  useEffect(() => {
    // Persistent latch key for preventing duplicate toasts across rapid re-renders
    const sessionKey = 'payment_canceled_toast_shown';

    const success = searchParams.get('success');
    const canceled = searchParams.get('canceled');

    // Latch the payment success state when we first see it
    if (success === 'true' && !pendingPaymentSuccess.current) {
      console.log('[Onboarding] Payment success detected, setting pending flag');
      pendingPaymentSuccess.current = true;
    }

    // Check persistent latch in sessionStorage to prevent duplicate toasts across rapid re-renders
    const hasShownToast = typeof window !== 'undefined' && sessionStorage.getItem(sessionKey) === 'true';
    
    // Latch the payment canceled state when we first see it (if not already shown)
    if (canceled === 'true' && !pendingPaymentCanceled.current && !hasShownToast) {
      console.log('[Onboarding] Payment canceled detected, setting pending flag');
      pendingPaymentCanceled.current = true;
    }

    // Process payment success when conditions are met (even if URL param is gone)
    if (pendingPaymentSuccess.current) {
      // Wait for user and workspace to be loaded before processing payment success
      if (!user?.uid || !workspaceId) {
        console.log('[Onboarding] Waiting for user and workspace to load...');
        return;
      }
      
      // Clear the flag immediately to prevent duplicate processing
      pendingPaymentSuccess.current = false;
      
      // Payment successful - complete onboarding
      console.log('[Onboarding] Payment successful, completing onboarding...');
      
      toast.success(tToasts('paymentSuccess'));
      
      // Complete onboarding - await it to prevent router.replace conflicts
      const completeOnboarding = async () => {
        try {
          // Set flags to prevent any further onboarding logic from running
          isCompletingOnboarding.current = true;
          hasCompletedRef.current = true;
          
          await handlePaymentSuccess();
          
          // Clean up URL only if we're still on onboarding page (handlePaymentSuccess might have redirected)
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
      // Set persistent flag in sessionStorage BEFORE showing toast to prevent duplicates
      if (typeof window !== 'undefined') {
        sessionStorage.setItem(sessionKey, 'true');
      }
      
      // Clear the flag immediately to prevent duplicate toasts
      pendingPaymentCanceled.current = false;
      
      // Payment canceled
      console.log('[Onboarding] Payment canceled, showing toast');
      toast.error(tToasts('paymentCanceled'));
      
      // Clean up URL using router.replace() to update Next.js router state
      // This ensures searchParams gets updated, preventing duplicate effect runs
      router.replace('/onboarding');
    }
    
    // Clean up sessionStorage flag when URL is cleaned (canceled param is gone)
    if (!canceled && typeof window !== 'undefined' && sessionStorage.getItem(sessionKey) === 'true') {
      sessionStorage.removeItem(sessionKey);
    }
  }, [searchParams, user, workspaceId, formData.website, handlePaymentSuccess, router, tToasts]);

  // Load connected social accounts
  const loadConnectedAccounts = useCallback(async () => {
    if (!user?.uid || !workspaceId) {
      console.log('Skipping loadConnectedAccounts - missing user or workspaceId', { userId: user?.uid, workspaceId });
      return;
    }

    try {
      console.log('Loading connected accounts for workspace:', workspaceId);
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

      console.log('Loaded connected accounts:', accountsData.length);
      setConnectedAccounts(accountsData);
    } catch (error) {
      console.error('Error loading social accounts:', error);
    } finally {
      setLoadingAccounts(false);
    }
  }, [user?.uid, workspaceId]);

  // Load accounts when workspace is created or step changes to 2 (social connections)
  useEffect(() => {
    if (workspaceId && currentStep === 2) {
      loadConnectedAccounts();
    }
  }, [workspaceId, currentStep, loadConnectedAccounts]);

  // Track visited steps - mark current step as visited whenever it changes
  useEffect(() => {
    setVisitedSteps(prev => new Set([...Array.from(prev), currentStep]));
  }, [currentStep]);

  // Check if returning from OAuth (success or error) - run this ASAP after mount
  // This determines the initial step to prevent flash of step 1 when returning from OAuth
  useEffect(() => {
    const success = searchParams.get('success');
    const error = searchParams.get('error');

    // If we have OAuth params, immediately navigate to step 2 (don't wait for user)
    // This happens on client-side only after hydration, avoiding SSR mismatch
    const isReturningFromOAuth = success || error;
    if (isReturningFromOAuth && currentStep !== 2) {
      console.log('[Onboarding] Returning from OAuth, navigating to Step 2');
      setCurrentStep(2);
      setVisitedSteps(prev => new Set([...Array.from(prev), 2]));
      // Mark step as initialized so UI can render step 2 immediately
      setHasInitializedStep(true);
      return; // Early return - don't process toast/cleanup yet
    }

    // Mark step as initialized for non-OAuth cases (normal page load)
    if (!hasInitializedStep) {
      setHasInitializedStep(true);
    }

    if (!user?.uid) return;

    // Check if there's a success message from social connection
    if (success) {
      // Map success codes to platform names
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
      toast.success(`${platformName} connected successfully! 🎉`);

      // Clean URL immediately to prevent duplicate toasts on re-render
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.delete('success');
      window.history.replaceState({}, '', newUrl.pathname);

      // Reload accounts if workspaceId is available
      if (workspaceId) {
        console.log('[Onboarding] Reloading connected accounts after OAuth success');
        loadConnectedAccounts();
      }
    }

    // Check if there's an error message from social connection
    if (error) {
      // Map error codes to user-friendly messages
      const errorMessages: Record<string, string> = {
        'linkedin_auth_failed': 'Failed to connect LinkedIn. Please try again.',
        'x_auth_failed': 'Failed to connect X (Twitter). Please try again.',
        'facebook_auth_failed': 'Failed to connect Facebook. Please try again.',
        'facebook_invalid_scope': 'Facebook connection failed due to invalid permissions. Please contact support or check your Facebook app settings.',
        'facebook_user_denied': 'Facebook connection was cancelled. Please try again.',
        'threads_auth_failed': 'Failed to connect Threads. Please try again.',
        'threads_auth_invalid': 'Invalid Threads authentication. Please try again.',
        'token_exchange_failed': 'Failed to authenticate. Please try again.',
        'profile_fetch_failed': 'Failed to fetch profile information. Please try again.',
        'connection_failed': 'Failed to connect social account. Please try again.',
        'missing_parameters': 'Invalid connection request. Please try again.',
        'social_limit_reached': 'You have reached the maximum number of social accounts allowed during onboarding. Please complete setup to upgrade your plan.',
        'account_limit_reached': 'You have reached the limit of 5 social accounts during onboarding. You can connect more accounts after completing setup from your workspace settings.',
      };

      const errorMessage = errorMessages[error] || 'Failed to connect social account. Please try again.';
      console.log('[Onboarding] Showing error toast:', errorMessage);
      toast.error(errorMessage);

      // Clean URL
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.delete('error');
      window.history.replaceState({}, '', newUrl.pathname);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, currentStep, user?.uid, workspaceId, loadConnectedAccounts, hasInitializedStep]);

  const handleChange = async (field: string, value: string) => {
    // Prevent console errors from browser extensions by using try-catch
    try {
      console.log('[Onboarding] handleChange:', { field, value, currentStep, workspaceId });
    } catch {
      // Silently ignore console errors from browser extensions
    }

    setFormData(prev => ({ ...prev, [field]: value }));

    // Validate website URL with debouncing
    if (field === 'website') {
      // Clear previous timeout
      if (websiteValidationTimeoutRef.current) {
        clearTimeout(websiteValidationTimeoutRef.current);
      }

      // Set new timeout for validation (debounce)
      websiteValidationTimeoutRef.current = setTimeout(() => {
        const error = validateWebsite(value);
        setWebsiteError(error);
      }, 300); // Wait 300ms after user stops typing

      // Persist website to localStorage so it survives OAuth redirects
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
    switch (currentStep) {
      case 1:
        return true; // Website is optional
      case 2:
        return true; // Social accounts are optional
      case 3:
        return true; // Plans have individual buttons
      default:
        return false;
    }
  };

  const handleNext = async () => {
    if (!canProceedStep() || currentStep >= totalSteps) return;
    
    // Handle step 1: website entry - ensure workspace exists and save website
    if (currentStep === 1) {
      if (!user?.uid) {
        toast.error(tToasts('userNotAuthenticated'));
        return;
      }
      
      // Prevent multiple concurrent workspace creation attempts
      if (isCreatingWorkspace) {
        console.log('[Onboarding] Workspace setup already in progress');
        return;
      }
      
      setIsCreatingWorkspace(true);
      
      try {
        // ALWAYS check database first to prevent duplicates
        console.log('[Onboarding] Checking database for existing workspace...');
        const existingWorkspaces = await DatabaseService.getWorkspacesByUser(user.uid);
        
        let targetWorkspaceId: string;
        
        if (existingWorkspaces.length > 0) {
          // Use existing workspace
          targetWorkspaceId = existingWorkspaces[0].id;
          console.log('[Onboarding] Using existing workspace:', targetWorkspaceId);
          setWorkspaceId(prev => prev !== targetWorkspaceId ? targetWorkspaceId : prev);
        } else {
          // Create new workspace only if none exists
          console.log('[Onboarding] No existing workspace found, creating new workspace...');
          
          targetWorkspaceId = await DatabaseService.createWorkspace(user.uid, {
            name: 'My Workspace',
            description: ''
          });
          console.log('[Onboarding] Successfully created workspace:', targetWorkspaceId);
          setWorkspaceId(prev => prev !== targetWorkspaceId ? targetWorkspaceId : prev);
        }
        
        // Save website to brand DNA if provided
        if (formData.website) {
          const brandDnaData: Partial<BrandDNA> = {
            workspaceId: targetWorkspaceId,
            updatedAt: Timestamp.now().toDate(),
            brandIdentity: {
              website: normalizeWebsiteUrl(formData.website)
            }
          };
          
          console.log('[Onboarding] Saving brand DNA data:', brandDnaData);
          const brandDnaRef = doc(db, 'brand_dna', targetWorkspaceId);
          await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true });
          console.log('[Onboarding] Brand DNA data saved successfully');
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
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
    }
  };

  const handleSkip = () => {
    if (currentStep < totalSteps) {
      setCurrentStep(currentStep + 1);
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
      // Dynamically import the price IDs helper
      const { getMonthlyPriceId } = await import('@/lib/stripe-price-ids');
      const priceId = getMonthlyPriceId(plan as 'starter' | 'growth' | 'business' | 'agency');

      // Create Stripe Checkout session
      const response = await fetch('/api/stripe/create-checkout-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          priceId,
          customerId: user.uid,
          userEmail: user.email,
          userName: user.displayName || (userProfile ? `${userProfile.firstName || ''} ${userProfile.lastName || ''}`.trim() : '') || '',
          successUrl: `${window.location.origin}/onboarding?success=true`,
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
        
        // Handle 409 Conflict - user already has an active subscription
        if (response.status === 409) {
          console.log('[Onboarding] User already has an active subscription, skipping payment step');
          toast.success('You already have an active subscription! Continuing with setup...');
          setIsLoadingPayment(false);
          
          // Mark payment as collected and skip to completion
          await updateUserProfile({
            paymentMethodCollected: true
          } as UserProfileUpdate);
          
          // Complete onboarding
          handleComplete();
          return;
        }
        
        // Handle 400 - redirect to portal for plan changes
        if (response.status === 400 && errorData.redirectToPortal) {
          toast.error('You already have a subscription. Please manage it from your billing portal.');
          setIsLoadingPayment(false);
          return;
        }
        
        throw new Error(errorData.error || 'Failed to create checkout session');
      }

      const data = await response.json();
      console.log('[Onboarding] Checkout session created:', { sessionId: data.sessionId });

      // Redirect to Stripe Checkout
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


  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const handleComplete = async () => {
    if (!user?.uid) {
      toast.error(tToasts('userNotAuthenticated'));
      return;
    }

    // Prevent redirect loop by blocking the useEffect redirect
    isCompletingOnboarding.current = true;
    hasCompletedRef.current = true;

    try {
      console.log('[Onboarding] Starting completion process...');
      
      // Workspace should already exist from step 1
      if (!workspaceId) {
        console.error('[Onboarding] CRITICAL: No workspace found after creation attempt!');
        toast.error(tToasts('failedCreateWorkspaceRefresh'));
        isCompletingOnboarding.current = false;
        return;
      }
      
      const finalWorkspaceId = workspaceId;
      console.log('[Onboarding] Using workspace:', finalWorkspaceId);
      
      // Step 1: Mark onboarding as completed in users collection
      // Set both flags together - paymentMethodCollected is used by guards, onboardingCompleted for legacy
      console.log('[Onboarding] Marking onboarding as completed...');
      await updateUserProfile({
        onboardingCompleted: true,
        paymentMethodCollected: true
      } as UserProfileUpdate);
      
      // Step 2: Create/update brand profile with all collected data
      console.log('[Onboarding] Saving brand profile...');
      console.log('[Onboarding] Current formData:', formData);
      
      // Only include website if it has a value to avoid overwriting with empty strings
      const brandDnaData: Partial<BrandDNA> = {
        workspaceId: finalWorkspaceId,
        updatedAt: Timestamp.now().toDate(),
        brandIdentity: {}
      };
      
      // Only add website if it has a value
      if (formData.website) {
        brandDnaData.brandIdentity = {
          website: formData.website
        };
      }
      
      console.log('[Onboarding] Brand DNA data to save:', brandDnaData);
      const brandDnaRef = doc(db, 'brand_dna', finalWorkspaceId);
      await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true });
      console.log('[Onboarding] Brand DNA saved successfully');
      
      // Step 3: Refresh workspace context and verify
      console.log('[Onboarding] Refreshing workspace data...');
      await refreshData();
      
      // Verify workspace exists before redirecting
      const verifyWorkspace = await DatabaseService.getWorkspacesByUser(user.uid);
      console.log('[Onboarding] Verification: workspaces found:', verifyWorkspace.length);
      
      if (verifyWorkspace.length === 0) {
        console.error('[Onboarding] CRITICAL: No workspace found after creation attempt!');
        toast.error(tToasts('failedCreateWorkspaceRefresh'));
        isCompletingOnboarding.current = false;
        return;
      }
      
      // Step 4: Clean up onboarding flag in localStorage (tour completed flag)
      console.log('[Onboarding] Cleaning up localStorage...');
      if (typeof window !== 'undefined') {
        localStorage.removeItem('antwork_tour_completed');
      }
      
      // Step 5: Check if branding data was extracted and add query param to show modal
      let redirectUrl = `/workspace/${finalWorkspaceId}/dashboard`;
      try {
        redirectUrl = await getWorkspaceRedirectUrl(finalWorkspaceId, '/dashboard');
        if (redirectUrl.includes('showBrand=true')) {
          console.log('[Onboarding] Branding data found, will show brand modal');
        }
      } catch (error) {
        console.error('[Onboarding] Error checking branding data:', error);
        // Continue with redirect even if check fails
      }
      
      // Note: Vertex AI Search datastore creation now starts automatically in the background
      // immediately after workspace creation (if website was provided)
      // See workspace-setup-service.ts for the datastore creation trigger
      
      toast.success(tToasts('welcome'));
      
      console.log('[Onboarding] Redirecting to workspace dashboard...', { redirectUrl });
      // Use replace instead of push to avoid back button issues
      router.replace(redirectUrl);
    } catch (error) {
      console.error('[Onboarding] Error during onboarding completion:', error);
      toast.error(tToasts('failedCompleteSetup'));
      isCompletingOnboarding.current = false;
    }
  };

  const handleConnectSocial = async (platform: 'twitter' | 'facebook' | 'instagram' | 'linkedin' | 'youtube' | 'threads' | 'tiktok' | 'pinterest') => {
    if (!user?.uid) {
      toast.error('Please sign in to continue');
      return;
    }

    // Check account limit during onboarding (5 accounts max)
    if (connectedAccounts.length >= 5) {
      toast.error(tToasts('socialLimitReached'));
      return;
    }

    // Workspace should already exist from step 1
    // If it doesn't exist, something went wrong - show error
    if (!workspaceId) {
      console.error('[Onboarding] No workspace found when trying to connect social account');
      toast.error(tToasts('failedCreateWorkspace'));
      return;
    }
    
    const targetWorkspaceId = workspaceId;

    // Map platform names to API endpoints
    const platformMap: Record<string, string> = {
      twitter: 'x',
      facebook: 'facebook',
      instagram: 'instagram',
      linkedin: 'linkedin',
      youtube: 'youtube',
      threads: 'threads',
      tiktok: 'tiktok',
      pinterest: 'pinterest'
    };

    const apiPlatform = platformMap[platform];
    
    if (!apiPlatform) {
      toast.error(`${platform} connection coming soon!`);
      return;
    }

    // YouTube is now supported, no need to block it

    try {
      if (apiPlatform === 'threads') {
        const token = await user.getIdToken();
        const url = new URL(`/api/socials/threads/connect`, window.location.origin);
        url.searchParams.set('token', token);
        url.searchParams.set('workspaceId', targetWorkspaceId);
        url.searchParams.set('userId', user.uid);
        url.searchParams.set('onboarding', 'true'); // Mark as onboarding flow
        window.location.href = url.toString();
      } else {
        const url = new URL(`/api/socials/${apiPlatform}/connect`, window.location.origin);
        url.searchParams.set('workspaceId', targetWorkspaceId);
        url.searchParams.set('userId', user.uid);
        url.searchParams.set('onboarding', 'true'); // Mark as onboarding flow
        window.location.href = url.toString();
      }
    } catch (error) {
      console.error(`Error connecting ${platform}:`, error);
      toast.error(`Failed to connect ${platform}`);
    }
  };


  // Check if we're returning from OAuth - if so, don't show loading screen while auth hydrates
  const success = searchParams.get('success');
  const error = searchParams.get('error');
  const isReturningFromOAuth = success || error;
  
  // Check if loop was detected - if so, don't show redirecting screen, show onboarding form
  const loopWasDetected = user?.uid ? sessionStorage.getItem(`onboarding_loop_detected_${user.uid}`) === 'true' : false;
  
  if (!user) {
    // If returning from OAuth, show the onboarding page even without user (auth will hydrate)
    if (!isReturningFromOAuth) {
      return <BrandedLoading message={t('loading.redirecting')} size="sm" />;
    }
  } else if (userProfile?.onboardingCompleted && !loopWasDetected && !isRecoveryMode) {
    // Only show redirecting if loop was NOT detected and NOT in recovery mode
    return <BrandedLoading message={t('loading.redirecting')} size="sm" />;
  }

  const steps = [
    { number: 1, title: t('steps.step3.title') }, // Website
    { number: 2, title: t('steps.step4.title') }, // Social connections
    { number: 3, title: t('steps.step5.title') }, // Plan selection
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-palette-dark">
      {/* Left Sidebar - Navy Blue with Progress - Hidden on Mobile */}
      <div className="hidden md:flex w-[400px] bg-palette-navy text-white p-8 flex-col relative overflow-hidden border-r border-palette-cream/10">
        {/* Decorative background pattern */}
        <div className="absolute inset-0 opacity-5">
          <div className="absolute top-0 left-0 w-64 h-64 bg-palette-gold rounded-full -translate-x-1/2 -translate-y-1/2"></div>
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
            <h1 className="text-3xl font-bold mb-2">{t('welcome.title')}</h1>
            <p className="text-white/70 text-sm">
              {t('welcome.subtitleExtended')}
            </p>
          </div>

          {/* Setup Progress */}
          <div className="mb-6">
            <h3 className="text-sm font-semibold mb-4 text-white/90">{t('steps.setupProgress')}</h3>
            <div className="space-y-3">
              {steps.map((step) => {
                const isVisited = visitedSteps.has(step.number);
                const isCurrent = currentStep === step.number;
                const isClickable = isVisited;
                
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
                        : isVisited
                        ? 'bg-white/30 text-white'
                        : 'bg-white/10 text-white/50'
                    }`}>
                      {step.number}
                    </div>
                    <div className="flex-1">
                      <div className={`text-sm font-medium transition-all ${
                        isCurrent
                          ? 'text-white' 
                          : isVisited
                          ? 'text-white/80'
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

          {/* Progress Bar */}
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

      {/* Mobile Progress Header - Shown only on Mobile */}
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
        {/* Main Content */}
        <div className="flex-1 flex px-4 sm:px-6 md:px-12 pb-12 pt-6 md:pt-12 items-center justify-center">
          <div className={`w-full ${currentStep === 3 ? 'max-w-7xl' : currentStep === 2 ? 'max-w-5xl' : 'max-w-2xl'}`}>
            {/* Show loading state until we've determined the correct initial step (prevents flash when returning from OAuth) */}
            {!hasInitializedStep && (
              <div className="flex items-center justify-center py-12">
                <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-palette-gold"></div>
              </div>
            )}

            {/* Step 1: Website */}
            {hasInitializedStep && currentStep === 1 && (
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
                      <TooltipContent 
                        side="right" 
                        className="max-w-xs bg-palette-navy text-white border-palette-cream/20 p-4"
                      >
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
                  We&apos;ll analyze your website to create AI-powered, on-brand content.
                </p>
                
                <div className="space-y-4">
                  <div className="relative group">
                    {/* Globe icon on the left */}
                    <div className={`absolute left-4 top-1/2 -translate-y-1/2 z-10 transition-colors duration-200 ${
                      websiteError 
                        ? 'text-red-500' 
                        : !websiteError && formData.website
                        ? 'text-green-500'
                        : 'text-palette-cream/60 group-hover:text-palette-gold'
                    }`}>
                      <Globe className="w-5 h-5" />
                    </div>
                    
                    {/* https:// prefix */}
                    <div className="absolute left-12 top-1/2 -translate-y-1/2 flex items-center pointer-events-none z-10">
                      <span className={`text-sm font-medium transition-colors ${
                        websiteError 
                          ? 'text-red-400' 
                          : !websiteError && formData.website
                          ? 'text-green-500'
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
                        // Prevent errors by using a controlled input
                        try {
                          handleChange('website', value);
                        } catch {
                          // Silently handle any errors from browser extensions
                          setFormData(prev => ({ ...prev, website: value }));
                        }
                      }}
                      onBlur={(e) => {
                        // Validate on blur
                        const error = validateWebsite(e.target.value);
                        setWebsiteError(error);
                      }}
                      className={`bg-palette-dark border-2 border-palette-cream/10 transition-all duration-200 h-14 pl-24 pr-14 text-base rounded-xl shadow-sm hover:shadow-md focus:shadow-lg overflow-hidden ${
                        websiteError 
                          ? 'border-red-500/50 focus:border-red-500 focus:ring-2 focus:ring-red-500/20' 
                          : !websiteError && formData.website
                          ? 'border-green-500/50 focus:border-green-500 focus:ring-2 focus:ring-green-500/20'
                          : 'focus:border-palette-orange focus:ring-2 focus:ring-palette-orange/20 hover:border-palette-orange/50'
                      } ${
                        formData.website 
                          ? 'font-semibold text-palette-cream' 
                          : 'font-normal text-palette-cream/70 placeholder:text-palette-cream/40'
                      }`}
                    />
                    
                    {/* Status icon on the right */}
                    {websiteError && (
                      <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none animate-in fade-in">
                        <div className="flex items-center justify-center w-6 h-6 rounded-full bg-red-100">
                          <AlertCircle className="w-4 h-4 text-red-500" />
                        </div>
                      </div>
                    )}
                    {!websiteError && formData.website && (
                      <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none animate-in fade-in">
                        <div className="flex items-center justify-center w-6 h-6 rounded-full bg-green-100">
                          <CheckCircle2 className="w-4 h-4 text-green-500" />
                        </div>
                      </div>
                    )}
                  </div>
                  
                  {websiteError && (
                    <div className="flex items-start gap-3 p-4 bg-red-50 border-2 border-red-200 rounded-xl shadow-sm animate-in fade-in slide-in-from-top-1">
                      <div className="flex-shrink-0 mt-0.5">
                        <AlertCircle className="w-5 h-5 text-red-600" />
                      </div>
                      <p className="text-sm text-red-700 leading-relaxed font-medium">
                        {websiteError}
                      </p>
                    </div>
                  )}
                  {!websiteError && formData.website && (
                    <div className="flex items-start gap-3 p-4 bg-green-50 border-2 border-green-200 rounded-xl shadow-sm animate-in fade-in slide-in-from-top-1">
                      <div className="flex-shrink-0 mt-0.5">
                        <CheckCircle2 className="w-5 h-5 text-green-600" />
                      </div>
                      <p className="text-sm text-green-700 leading-relaxed font-medium">
                        {t('steps.step3.validation.looksGood')}
                      </p>
                    </div>
                  )}
                  {!formData.website && (
                    <p className="text-xs text-palette-cream/50 italic text-center">
                      {t('steps.step3.optional')}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Step 2: Social Media Accounts (previously step 3) */}
            {hasInitializedStep && currentStep === 2 && (
              <div className="animate-in fade-in duration-300">
                <div className="mb-4 md:mb-6 p-3 md:p-4 bg-palette-dark border border-palette-cream/10 rounded-lg">
                  <p className="text-xs md:text-sm text-palette-cream/80">
                    {t('steps.step4.tip')}
                  </p>
                </div>

                <h2 className="text-2xl md:text-3xl font-bold text-palette-cream mb-3">{t('steps.step4.title')}</h2>
                <p className="text-palette-cream/70 mb-6 md:mb-8 text-sm md:text-base">
                  {t('steps.step4.description')}
                </p>
                
                {/* Social Icon Buttons */}
                <div className="flex items-center gap-3 md:gap-4 flex-wrap mb-6 md:mb-8">
                  <SocialIconButton
                    platform="linkedin"
                    onConnect={() => handleConnectSocial('linkedin')}
                    disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5}
                  />
                  <SocialIconButton
                    platform="youtube"
                    onConnect={() => handleConnectSocial('youtube')}
                    disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5}
                  />
                  <SocialIconButton
                    platform="x"
                    onConnect={() => handleConnectSocial('twitter')}
                    disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5}
                  />
                  <SocialIconButton
                    platform="facebook"
                    onConnect={() => handleConnectSocial('facebook')}
                    disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5}
                  />
                  <SocialIconButton
                    platform="instagram"
                    onConnect={() => handleConnectSocial('instagram')}
                    disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5}
                  />
                  {/* Hidden for MVP - Reddit */}
                  {/* <SocialIconButton
                    platform="reddit"
                    onConnect={() => handleConnectSocial('reddit')}
                    disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5}
                  /> */}
                  <SocialIconButton
                    platform="tiktok"
                    onConnect={() => handleConnectSocial('tiktok')}
                    disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5}
                  />
                  <SocialIconButton
                    platform="pinterest"
                    onConnect={() => handleConnectSocial('pinterest')}
                    disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5}
                  />
                  <SocialIconButton
                    platform="threads"
                    onConnect={() => handleConnectSocial('threads')}
                    disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5}
                  />
                </div>

                {/* Connected Accounts */}
                {loadingAccounts ? (
                  <BrandedLoading variant="inline" message={t('steps.step4.loadingAccounts')} size="sm" />
                ) : connectedAccounts.length > 0 ? (
                  <div>
                    <h3 className="text-base md:text-lg font-semibold text-palette-cream mb-3 md:mb-4">{t('steps.step4.connectedAccounts')}</h3>
                    <div className="flex flex-wrap gap-6 sm:gap-8">
                      {connectedAccounts.map((account) => (
                        <div key={account.id} className="w-[120px] sm:w-[140px] flex-shrink-0">
                        <ConnectedSocialAccount
                          account={account}
                          showDisconnect={false}
                          size="md"
                        />
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            )}

            {/* Step 3: Choose Plan (previously step 4) */}
            {hasInitializedStep && currentStep === 3 && (
              <div className="animate-in fade-in duration-300 mt-4 md:mt-20">
                <h2 className="text-2xl md:text-3xl font-bold text-palette-cream mb-2">{t('steps.step5.subtitle')}</h2>
                <p className="text-palette-cream/70 mb-6 md:mb-8 text-sm md:text-base">
                  {t('steps.step5.description', { days: 7 })}
                </p>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6 md:mb-8">
                  <PlanCard
                    planId="starter"
                    name={PLANS.starter.name}
                    description={PLANS.starter.onboardingDescription}
                    price={PLANS.starter.price}
                    features={PLANS.starter.features}
                    isPopular={PLANS.starter.isPopular}
                    buttonText={t('steps.step5.buttonText')}
                    buttonOnClick={() => handleStartTrial('starter')}
                    isLoading={isLoadingPayment && selectedPlan === 'starter'}
                    disabled={isLoadingPayment}
                    variant="onboarding"
                  />
                  <PlanCard
                    planId="growth"
                    name={PLANS.growth.name}
                    description={PLANS.growth.onboardingDescription}
                    price={PLANS.growth.price}
                    features={PLANS.growth.features}
                    isPopular={PLANS.growth.isPopular}
                    buttonText={t('steps.step5.buttonText')}
                    buttonOnClick={() => handleStartTrial('growth')}
                    isLoading={isLoadingPayment && selectedPlan === 'growth'}
                    disabled={isLoadingPayment}
                    variant="onboarding"
                  />
                  <PlanCard
                    planId="business"
                    name={PLANS.business.name}
                    description={PLANS.business.onboardingDescription}
                    price={PLANS.business.price}
                    features={PLANS.business.features}
                    isPopular={PLANS.business.isPopular}
                    buttonText={t('steps.step5.buttonText')}
                    buttonOnClick={() => handleStartTrial('business')}
                    isLoading={isLoadingPayment && selectedPlan === 'business'}
                    disabled={isLoadingPayment}
                    variant="onboarding"
                  />
                  <PlanCard
                    planId="agency"
                    name={PLANS.agency.name}
                    description={PLANS.agency.onboardingDescription}
                    price={PLANS.agency.price}
                    features={PLANS.agency.features}
                    isPopular={PLANS.agency.isPopular}
                    buttonText={t('steps.step5.buttonText')}
                    buttonOnClick={() => handleStartTrial('agency')}
                    isLoading={isLoadingPayment && selectedPlan === 'agency'}
                    disabled={isLoadingPayment}
                    variant="onboarding"
                  />
                </div>

                {/* Detailed Comparison Table */}
                <div className="mt-6 md:mt-12 overflow-x-auto">
                  <PlanComparisonTable />
                </div>
              </div>
            )}

          </div>
        </div>

        {/* Footer Navigation */}
        <div className="border-t border-palette-cream/10 bg-palette-dark px-4 sm:px-6 md:px-12 py-4 md:py-6">
          <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
            <div>
              {currentStep > 1 && (
                <Button
                  variant="ghost"
                  onClick={handleBack}
                  className="text-palette-cream hover:bg-palette-cream/10 hover:text-palette-cream gap-2 text-sm md:text-base"
                  size="sm"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">{t('navigation.back')}</span>
                </Button>
              )}
            </div>

            <div className="flex items-center gap-2 md:gap-3">
              {(currentStep === 1 || currentStep === 2) && (
                <Button
                  variant="ghost"
                  onClick={handleSkip}
                  className="text-palette-cream/60 hover:bg-palette-cream/10 hover:text-palette-cream/80 text-sm md:text-base"
                  size="sm"
                >
                  {t('navigation.skip')}
                </Button>
              )}
              
              {/* Only show Continue button for steps 1-3 (step 4 has plan buttons) */}
              {currentStep >= 1 && currentStep < totalSteps && (
                <Button
                  onClick={handleNext}
                  disabled={!canProceedStep() || isCreatingWorkspace}
                  className="bg-palette-navy text-white hover:bg-palette-navy/90 px-4 md:px-8 font-semibold disabled:opacity-50 disabled:cursor-not-allowed text-sm md:text-base"
                  size="sm"
                >
                  {isCreatingWorkspace ? t('navigation.creatingWorkspace') : t('navigation.continue')}
                </Button>
              )}
            </div>
          </div>
        </div>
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