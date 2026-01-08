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
import { loadStripe } from '@stripe/stripe-js';
import { Elements } from '@stripe/react-stripe-js';
import { StripePaymentForm } from '@/components/forms/payment/stripe-payment-form';
import {
  Briefcase, 
  UserCircle, 
  ChevronLeft,
  Store,
  Users,
  AlertCircle,
  CheckCircle2,
  Globe,
  Info,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { getConfig } from '@/lib/config';
import { useTheme } from '@/contexts/theme-context';

// Initialize Stripe
const config = getConfig();
const stripePromise = loadStripe(config.stripe.publishableKey);



function OnboardingPageContent() {
  const { user, userProfile, updateUserProfile, refreshUserProfile } = useAuth();
  const { refreshData } = useWorkspace();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isRecoveryMode = searchParams.get('recovery') === 'true';
  const t = useTranslations('onboarding');
  const tToasts = useTranslations('onboarding.toasts');
  const { theme } = useTheme();
  const [currentStep, setCurrentStep] = useState(1);
  const [visitedSteps, setVisitedSteps] = useState<Set<number>>(new Set([1])); // Track visited steps, start with step 1
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);
  const [connectedAccounts, setConnectedAccounts] = useState<SocialAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<string>('');
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [isLoadingPayment, setIsLoadingPayment] = useState(false);
  const isCompletingOnboarding = useRef(false);
  const hasCompletedRef = useRef(false);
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
  const normalizeWebsiteUrl = (url: string): string => {
    if (!url || url.trim() === '') {
      return '';
    }
    const trimmed = url.trim();
    // Remove https:// or http:// prefix if user entered it
    return trimmed.replace(/^https?:\/\//, '');
  };

  // Helper functions for user-scoped localStorage
  const getUserStorageKey = useCallback((key: string) => {
    if (!user?.uid) return key;
    return `${key}_${user.uid}`;
  }, [user?.uid]);

  const getUserLocalStorage = useCallback((key: string): string | null => {
    if (!user?.uid) return null;
    return localStorage.getItem(getUserStorageKey(key));
  }, [user?.uid, getUserStorageKey]);

  const setUserLocalStorage = useCallback((key: string, value: string) => {
    if (!user?.uid) return;
    localStorage.setItem(getUserStorageKey(key), value);
  }, [user?.uid, getUserStorageKey]);

  const removeUserLocalStorage = useCallback((key: string) => {
    if (!user?.uid) return;
    localStorage.removeItem(getUserStorageKey(key));
  }, [user?.uid, getUserStorageKey]);

  // Clear old non-scoped keys on mount to prevent conflicts
  useEffect(() => {
    if (user?.uid) {
      // Clean up old shared localStorage keys if they exist
      const oldWorkspaceId = localStorage.getItem('onboarding_workspace_id');
      const oldIsOnboarding = localStorage.getItem('is_onboarding');
      const oldReturnStep = localStorage.getItem('onboarding_return_step');
      const oldReloadAccounts = localStorage.getItem('reload_social_accounts');
      
      if (oldWorkspaceId || oldIsOnboarding || oldReturnStep || oldReloadAccounts) {
        console.log('[Onboarding] Cleaning up old non-scoped localStorage keys');
        localStorage.removeItem('onboarding_workspace_id');
        localStorage.removeItem('is_onboarding');
        localStorage.removeItem('onboarding_return_step');
        localStorage.removeItem('reload_social_accounts');
      }
    }
  }, [user?.uid]);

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
      return;
    }
    
    if (!user) {
      router.push('/login');
    } else if (userProfile?.onboardingCompleted && workspaceId) {
      // Only redirect to home if user lands on onboarding page with already completed onboarding
      // AND they have a workspaceId (meaning they're not in recovery mode)
      // This shouldn't happen during the normal flow
      console.log('[Onboarding] User has completed onboarding, redirecting to home');
      router.push('/home');
    }
  }, [user, userProfile, router, workspaceId, isRecoveryMode]);

  // Check for existing workspace on mount (for users returning to onboarding)
  useEffect(() => {
    const checkExistingWorkspace = async () => {
      if (!user?.uid || workspaceId) {
        return;
      }
      
      console.log('[Onboarding] Checking for existing workspaces...');
      
      // First check user-scoped localStorage
      const existingWorkspaceId = getUserLocalStorage('onboarding_workspace_id');
      if (existingWorkspaceId) {
        console.log('[Onboarding] Found workspace ID in localStorage:', existingWorkspaceId);
        
        // Verify this workspace actually belongs to this user
        try {
          const workspaces = await DatabaseService.getWorkspacesByUser(user.uid);
          const workspaceExists = workspaces.some(w => w.id === existingWorkspaceId);
          
          if (workspaceExists) {
            console.log('[Onboarding] Verified workspace belongs to current user');
            setWorkspaceId(existingWorkspaceId);
            return;
          } else {
            console.warn('[Onboarding] Workspace in localStorage does not belong to current user, clearing');
            removeUserLocalStorage('onboarding_workspace_id');
          }
        } catch (error) {
          console.error('[Onboarding] Error verifying workspace:', error);
          removeUserLocalStorage('onboarding_workspace_id');
        }
      }

      try {
        // Check if user already has workspaces in the database
        const existingWorkspaces = await DatabaseService.getWorkspacesByUser(user.uid);
        console.log('[Onboarding] Found existing workspaces:', existingWorkspaces.length);
        
        if (existingWorkspaces.length > 0) {
          // Use the first existing workspace
          const firstWorkspace = existingWorkspaces[0];
          console.log('[Onboarding] Using existing workspace:', firstWorkspace.id);
          setWorkspaceId(firstWorkspace.id);
          setUserLocalStorage('onboarding_workspace_id', firstWorkspace.id);
          setUserLocalStorage('is_onboarding', 'true');
        } else {
          console.log('[Onboarding] No existing workspace found. Will create after payment setup.');
        }
      } catch (error) {
        console.error('[Onboarding] Error checking workspaces:', error);
      }
    };

    checkExistingWorkspace();
  }, [user, workspaceId, getUserLocalStorage, removeUserLocalStorage, setUserLocalStorage]);

  // Load saved answers from database when workspace or userProfile is available
  useEffect(() => {
    const loadSavedAnswers = async () => {
      if (!user?.uid) return;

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
      if (Object.keys(loadedData).length > 0) {
        console.log('[Onboarding] Restoring formData:', loadedData);
        setFormData(prev => ({
          ...prev,
          ...loadedData
        }));
        
        // Update visitedSteps to include completed steps
        setVisitedSteps(prev => {
          const updated = new Set(prev);
          completedSteps.forEach(step => updated.add(step));
          return updated;
        });
      }
    };

    loadSavedAnswers();
  }, [user?.uid, workspaceId, userProfile]);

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

  // Check if returning from OAuth and restore step
  useEffect(() => {
    if (!user?.uid) return;
    
    const returnStep = getUserLocalStorage('onboarding_return_step');
    const success = searchParams.get('success');
    const error = searchParams.get('error');
    
    console.log('[Onboarding] OAuth callback check:', { success, error, returnStep });
    
    // If there's an error and we don't have a return step saved, assume we were on step 3 (social connections)
    if (error && !returnStep && currentStep === 1) {
      console.log('[Onboarding] Error detected without return step, restoring to step 3');
      setCurrentStep(3);
      setVisitedSteps(prev => new Set([...Array.from(prev), 2]));
      // Save the return step so it persists across reloads
      setUserLocalStorage('onboarding_return_step', '2');
    } else if (returnStep) {
      console.log('[Onboarding] Restoring to step:', returnStep);
      const stepNum = parseInt(returnStep);
      setCurrentStep(stepNum);
      setVisitedSteps(prev => new Set([...Array.from(prev), stepNum]));
      // Only remove return step on success, keep it on error so it persists
      if (success) {
        removeUserLocalStorage('onboarding_return_step');
      }
    }
    
    // Check if there's a success message from social connection
    if (success) {
      console.log('[Onboarding] Success param detected:', success);
      // Map success codes to platform names
      const platformNames: Record<string, string> = {
        'linkedin_connected': 'LinkedIn',
        'x_connected': 'X (Twitter)',
        'facebook_connected': 'Facebook',
        'threads_connected': 'Threads',
        'youtube_connected': 'YouTube',
        'instagram_connected': 'Instagram',
        'reddit_connected': 'Reddit',
        'tiktok_connected': 'TikTok',
        'pinterest_connected': 'Pinterest',
      };
      
      const platformName = platformNames[success] || 'Social account';
      console.log('[Onboarding] Showing success toast for:', platformName);
      toast.success(`${platformName} connected successfully! 🎉`);
      
      // Clean URL
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.delete('success');
      window.history.replaceState({}, '', newUrl.pathname);
      
      // Set a flag to trigger account reload once workspaceId is available
      setUserLocalStorage('reload_social_accounts', 'true');
    }
    
    // Check if there's an error message from social connection
    if (error) {
      console.log('[Onboarding] Error param detected:', error);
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
  }, [user?.uid, searchParams]);

  // Reload accounts when returning from OAuth and workspaceId is available
  useEffect(() => {
    if (!user?.uid) return;
    
    const shouldReload = getUserLocalStorage('reload_social_accounts');
    console.log('OAuth reload check:', { shouldReload, workspaceId, currentStep });
    if (shouldReload && workspaceId && currentStep === 2) {
      console.log('Triggering account reload after OAuth success');
      removeUserLocalStorage('reload_social_accounts');
      loadConnectedAccounts();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, currentStep, loadConnectedAccounts, user?.uid]);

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
    
    // Handle step 1: website entry - create workspace if needed and save website
    if (currentStep === 1) {
      if (!workspaceId && user?.uid) {
        console.log('[Onboarding] Creating workspace...');
        setIsCreatingWorkspace(true);
        
        try {
          const newWorkspaceId = await DatabaseService.createWorkspace(user.uid, {
            name: 'My Workspace',
            description: ''
          });
          console.log('[Onboarding] Successfully created workspace:', newWorkspaceId);
          setWorkspaceId(newWorkspaceId);
          setUserLocalStorage('onboarding_workspace_id', newWorkspaceId);
          setUserLocalStorage('is_onboarding', 'true');
          
          // Save website to brand DNA if provided
          if (formData.website) {
            const brandDnaData: Partial<BrandDNA> = {
              workspaceId: newWorkspaceId,
              updatedAt: Timestamp.now().toDate(),
              brandIdentity: {
                website: normalizeWebsiteUrl(formData.website)
              }
            };
            
            console.log('[Onboarding] Saving brand DNA data:', brandDnaData);
            const brandDnaRef = doc(db, 'brand_dna', newWorkspaceId);
            await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true });
            console.log('[Onboarding] Brand DNA data saved successfully');
          }
        } catch (error) {
          console.error('[Onboarding] Error creating workspace:', error);
          toast.error(tToasts('failedCreateWorkspace'));
          setIsCreatingWorkspace(false);
          return;
        } finally {
          setIsCreatingWorkspace(false);
        }
      } else if (workspaceId && formData.website) {
        // Update existing workspace with website
        try {
          const brandDnaData: Partial<BrandDNA> = {
            workspaceId: workspaceId,
            updatedAt: Timestamp.now().toDate(),
            brandIdentity: {
              website: normalizeWebsiteUrl(formData.website)
            }
          };
          
          const brandDnaRef = doc(db, 'brand_dna', workspaceId);
          await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true });
          console.log('[Onboarding] Website saved to brand DNA');
        } catch (error) {
          console.error('Error saving website:', error);
        }
      }
    }
    
    // Create workspace before moving to step 2 (social connections) if it doesn't exist
    if (currentStep === 1 && !workspaceId && user?.uid) {
      console.log('[Onboarding] Creating workspace before proceeding...');
      setIsCreatingWorkspace(true);
      
      try {
        const newWorkspaceId = await DatabaseService.createWorkspace(user.uid, {
          name: 'My Workspace',
          description: ''
        });
        console.log('[Onboarding] Successfully created workspace:', newWorkspaceId);
        setWorkspaceId(newWorkspaceId);
        setUserLocalStorage('onboarding_workspace_id', newWorkspaceId);
        setUserLocalStorage('is_onboarding', 'true');
      } catch (error) {
        console.error('[Onboarding] Error creating workspace:', error);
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

    setSelectedPlan(plan);
    setIsLoadingPayment(true);

    try {
      // Get user token
      const token = await user.getIdToken();

      // Create SetupIntent for payment method collection
      const response = await fetch('/api/stripe/setup-intent', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          workspaceId: workspaceId,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.error('SetupIntent API error:', errorData);
        throw new Error(errorData.error || 'Failed to initialize payment');
      }

      const data = await response.json();
      console.log('[Onboarding] SetupIntent response:', { 
        hasClientSecret: !!data.clientSecret, 
        customerId: data.customerId,
        setupIntentId: data.setupIntentId,
        clientSecretPrefix: data.clientSecret?.substring(0, 20),
        error: data.error,
        details: data.details,
      });
      
      if (!response.ok) {
        const errorMsg = data.error || 'Failed to create setup intent';
        console.error('[Onboarding] SetupIntent API error:', data);
        throw new Error(errorMsg);
      }
      
      if (!data.clientSecret) {
        console.error('[Onboarding] No client secret in response:', data);
        throw new Error('No client secret returned from server');
      }
      
      setClientSecret(data.clientSecret);
      setIsLoadingPayment(false);
      
      // Open modal with payment form
      setShowPaymentModal(true);
    } catch (error) {
      console.error('Error initializing payment:', error);
      toast.error(tToasts('failedInitializePayment'));
      setIsLoadingPayment(false);
    }
  };

  const handlePaymentSuccess = async () => {
    setShowPaymentModal(false);
    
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
      await updateUserProfile({
        onboardingCompleted: true
      } as UserProfileUpdate);
      
      // Refresh user profile to ensure paymentMethodCollected is updated
      await refreshUserProfile();
      
      // Clean up onboarding localStorage
      console.log('[Onboarding] Cleaning up localStorage...');
      if (typeof window !== 'undefined') {
        localStorage.removeItem('antwork_tour_completed');
        removeUserLocalStorage('onboarding_workspace_id');
        removeUserLocalStorage('is_onboarding');
      }
      
      console.log('[Onboarding] ✅ Onboarding completed successfully');
      
      // Try to get website from formData, or load from brand profile if workspace exists
      let websiteToExtract = formData.website?.trim();
      
      // Normalize the URL if present
      if (websiteToExtract) {
        websiteToExtract = normalizeWebsiteUrl(websiteToExtract);
      }
      
      if (!websiteToExtract && workspaceId) {
        try {
          const brandDnaRef = doc(db, 'brand_dna', workspaceId);
          const brandDnaSnap = await getDoc(brandDnaRef);
          if (brandDnaSnap.exists()) {
            const brandData = brandDnaSnap.data();
            websiteToExtract = brandData?.brandIdentity?.website?.trim();
            if (websiteToExtract) {
              setFormData(prev => ({ ...prev, website: websiteToExtract! }));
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
          console.log('[Onboarding] ✅ Website saved to Brand DNA');
        } catch (error) {
          console.error('[Onboarding] Error saving website to Brand DNA:', error);
        }
        
        toast.success('Payment setup complete! Setting up your workspace...');
        
        // Redirect to brand setup page
        router.push(`/brand-setup/${workspaceId}?from=onboarding`);
      } else {
        console.log('[Onboarding] No website provided, redirecting to dashboard');
        toast.success('Welcome to Antwork! 🎉');
        
        // Redirect directly to dashboard
        const redirectUrl = await getWorkspaceRedirectUrl(workspaceId, '/dashboard');
        router.replace(redirectUrl);
      }
    } catch (error) {
      console.error('[Onboarding] Error during payment success handling:', error);
      toast.error('Setup complete, but something went wrong. Please refresh.');
      isCompletingOnboarding.current = false;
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
      
      // Step 1: Create workspace if it doesn't exist (this happens AFTER payment setup)
      let finalWorkspaceId = workspaceId;
      
      if (!finalWorkspaceId) {
        console.log('[Onboarding] Creating workspace after payment setup...');
        try {
          finalWorkspaceId = await DatabaseService.createWorkspace(user.uid, {
            name: 'My Workspace',
            description: ''
          });
          console.log('[Onboarding] Successfully created workspace:', finalWorkspaceId);
          setWorkspaceId(finalWorkspaceId);
          setUserLocalStorage('onboarding_workspace_id', finalWorkspaceId);
        } catch (workspaceError) {
          console.error('[Onboarding] Failed to create workspace:', workspaceError);
          toast.error(tToasts('failedCreateWorkspace'));
          isCompletingOnboarding.current = false;
          return;
        }
      } else {
        console.log('[Onboarding] Using existing workspace:', finalWorkspaceId);
      }
      
      // Step 2: Mark onboarding as completed in users collection
      console.log('[Onboarding] Marking onboarding as completed...');
      await updateUserProfile({
        onboardingCompleted: true
      } as UserProfileUpdate);
      
      // Step 3: Create/update brand profile with all collected data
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
      
      // Step 4: Refresh workspace context and verify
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
      
      // Step 5: Clean up onboarding localStorage
      console.log('[Onboarding] Cleaning up localStorage...');
      if (typeof window !== 'undefined') {
        localStorage.removeItem('antwork_tour_completed');
        removeUserLocalStorage('onboarding_workspace_id');
        removeUserLocalStorage('is_onboarding');
      }
      
      // Step 6: Check if branding data was extracted and add query param to show modal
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
      
      // Note: Vertex AI Search datastore creation is now triggered after payment confirmation
      // See stripe-payment-form.tsx for the setup trigger (happens in Step 4)
      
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

  const handleConnectSocial = async (platform: 'twitter' | 'facebook' | 'instagram' | 'linkedin' | 'youtube' | 'threads' | 'reddit' | 'tiktok' | 'pinterest') => {
    if (!user?.uid) {
      toast.error('Please sign in to continue');
      return;
    }

    // Check account limit during onboarding (5 accounts max)
    if (connectedAccounts.length >= 5) {
      toast.error(tToasts('socialLimitReached'));
      return;
    }

    // Create workspace if it doesn't exist
    let targetWorkspaceId = workspaceId;
    if (!targetWorkspaceId) {
      console.log('[Onboarding] Creating workspace before connecting social account...');
      setIsCreatingWorkspace(true);
      
      try {
        const newWorkspaceId = await DatabaseService.createWorkspace(user.uid, {
          name: 'My Workspace',
          description: ''
        });
        console.log('[Onboarding] Successfully created workspace:', newWorkspaceId);
        targetWorkspaceId = newWorkspaceId;
        setWorkspaceId(newWorkspaceId);
        setUserLocalStorage('onboarding_workspace_id', newWorkspaceId);
        setUserLocalStorage('is_onboarding', 'true');
        
        // Save website to brand DNA if available
        const brandDnaData: Partial<BrandDNA> = {
          workspaceId: newWorkspaceId,
          updatedAt: Timestamp.now().toDate(),
          brandIdentity: {}
        };
        
        if (formData.website) {
          brandDnaData.brandIdentity = {
            website: formData.website
          };
        }
        
        if (Object.keys(brandDnaData.brandIdentity || {}).length > 0) {
          console.log('[Onboarding] Saving brand DNA data:', brandDnaData);
          const brandDnaRef = doc(db, 'brand_dna', newWorkspaceId);
          await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true });
        }
      } catch (error) {
        console.error('[Onboarding] Error creating workspace:', error);
        toast.error(tToasts('failedCreateWorkspace'));
        setIsCreatingWorkspace(false);
        return;
      } finally {
        setIsCreatingWorkspace(false);
      }
    }

    // Map platform names to API endpoints
    const platformMap: Record<string, string> = {
      twitter: 'x',
      facebook: 'facebook',
      instagram: 'instagram',
      linkedin: 'linkedin',
      youtube: 'youtube',
      threads: 'threads',
      reddit: 'reddit',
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
      // Store current step so we can return here after OAuth
      setUserLocalStorage('onboarding_return_step', '2');
      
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


  if (!user || userProfile?.onboardingCompleted) {
    return <BrandedLoading message={t('loading.redirecting')} size="sm" />;
  }

  const steps = [
    { number: 1, title: t('steps.step3.title') }, // Website
    { number: 2, title: t('steps.step4.title') }, // Social connections
    { number: 3, title: t('steps.step5.title') }, // Plan selection
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#222222]">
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
            {/* Step 1: Website */}
            {currentStep === 1 && (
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
                      className={`bg-[#222222] border-2 border-palette-cream/10 transition-all duration-200 h-14 pl-24 pr-14 text-base rounded-xl shadow-sm hover:shadow-md focus:shadow-lg overflow-hidden ${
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
            {currentStep === 2 && (
              <div className="animate-in fade-in duration-300">
                <div className="mb-4 md:mb-6 p-3 md:p-4 bg-[#222222] border border-palette-cream/10 rounded-lg">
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
            {currentStep === 3 && (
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

            {/* Payment Modal */}
            <Dialog open={showPaymentModal} onOpenChange={setShowPaymentModal}>
              <DialogContent className="sm:max-w-7xl bg-white dark:bg-[#222222] max-h-[90vh] overflow-y-auto" onInteractOutside={(e) => e.preventDefault()}>
                <DialogHeader>
                  <DialogTitle className="text-xl md:text-2xl font-bold text-palette-navy dark:text-palette-cream">{t('payment.title')}</DialogTitle>
                </DialogHeader>
                <div className="py-4 md:py-6">
                  <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_1fr] gap-6 lg:gap-12">
                    {/* Left Column - Payment Form */}
                    <div>
                      {isLoadingPayment ? (
                        <div className="flex items-center justify-center py-8">
                          <div className="text-center">
                            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900 dark:border-palette-cream mx-auto mb-4"></div>
                            <p className="text-gray-600 dark:text-gray-400">{t('payment.loading')}</p>
                          </div>
                        </div>
                      ) : clientSecret ? (
                        (() => {
                          // Debug logging
                          console.log('[Payment] Rendering Elements with:', {
                            hasStripePromise: !!stripePromise,
                            hasClientSecret: !!clientSecret,
                            clientSecretPrefix: clientSecret?.substring(0, 20),
                            selectedPlan,
                            theme,
                          });
                          
                          const isDark = theme === 'dark';
                          
                          return (
                            <Elements
                              stripe={stripePromise}
                              options={{
                                clientSecret,
                                appearance: {
                                  theme: isDark ? 'night' : 'stripe',
                                  variables: {
                                    colorPrimary: '#FF6D1F',
                                    colorBackground: isDark ? '#222222' : '#ffffff',
                                    colorText: isDark ? '#FAF3E1' : '#183b4e',
                                    colorDanger: '#ef4444',
                                    colorSuccess: '#22c55e',
                                    colorWarning: '#f59e0b',
                                    colorTextSecondary: isDark ? '#F5E7C6' : '#6b7280',
                                    colorTextPlaceholder: isDark ? '#9ca3af' : '#9ca3af',
                                    borderRadius: '12px',
                                    fontFamily: 'system-ui, sans-serif',
                                    spacingUnit: '4px',
                                  },
                                },
                                loader: 'auto',
                              }}
                            >
                              <StripePaymentForm
                                selectedPlan={selectedPlan}
                                onSuccess={handlePaymentSuccess}
                                onCancel={() => setShowPaymentModal(false)}
                              />
                            </Elements>
                          );
                        })()
                      ) : (
                        <div className="text-center py-8">
                          <p className="text-red-600 dark:text-red-400 mb-4">{t('payment.failed')}</p>
                          <Button
                            onClick={() => handleStartTrial(selectedPlan)}
                            className="bg-green-500 dark:bg-green-600 text-white hover:bg-green-600 dark:hover:bg-green-700"
                          >
                            {t('payment.tryAgain')}
                          </Button>
                        </div>
                      )}
                    </div>

                    {/* Right Column - Plan Summary */}
                    <div className="lg:border-l lg:border-gray-200 dark:lg:border-palette-cream/20 lg:pl-8 pt-6 lg:pt-0 border-t lg:border-t-0 border-gray-200 dark:border-palette-cream/20">
                      <div className="space-y-4 md:space-y-6">
                        <div className="flex items-center gap-3">
                          {selectedPlan === 'starter' && (
                            <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl bg-pink-100 dark:bg-pink-900/30 flex items-center justify-center">
                              <UserCircle className="w-5 h-5 md:w-6 md:h-6 text-pink-600 dark:text-pink-400" />
                            </div>
                          )}
                          {selectedPlan === 'growth' && (
                            <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl bg-red-100 dark:bg-red-900/30 flex items-center justify-center">
                              <Store className="w-5 h-5 md:w-6 md:h-6 text-red-600 dark:text-red-400" />
                            </div>
                          )}
                          {selectedPlan === 'business' && (
                            <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
                              <Briefcase className="w-5 h-5 md:w-6 md:h-6 text-palette-blue dark:text-blue-400" />
                            </div>
                          )}
                          {selectedPlan === 'agency' && (
                            <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                              <Users className="w-5 h-5 md:w-6 md:h-6 text-green-600 dark:text-green-400" />
                            </div>
                          )}
                          <span className="font-semibold text-lg md:text-xl text-palette-navy dark:text-palette-cream capitalize">{selectedPlan}</span>
                        </div>

                        <div className="bg-gradient-to-br from-palette-navy/5 dark:from-palette-cream/5 to-palette-blue/5 dark:to-palette-orange/10 rounded-2xl p-4 md:p-6">
                          <h3 className="text-xs md:text-sm font-medium text-gray-600 dark:text-gray-400 mb-2">
                            {t('payment.summary.title', { plan: selectedPlan })}
                          </h3>
                          <p className="text-3xl md:text-4xl font-bold text-palette-navy dark:text-palette-cream mb-2">
                            {t('payment.summary.freeTrial', { days: 7 })}
                          </p>
                          <p className="text-base md:text-lg text-gray-600 dark:text-gray-400">
                            {t('payment.summary.thenPrice', { amount: selectedPlan === 'starter' ? '19.00' : selectedPlan === 'growth' ? '29.00' : selectedPlan === 'business' ? '89.00' : '249.00' })}
                          </p>
                        </div>

                        <div className="space-y-3 md:space-y-4 bg-gray-50 dark:bg-[#2a2a2a] rounded-xl p-4 md:p-5 border border-gray-200 dark:border-palette-cream/10">
                          <div className="flex justify-between items-center">
                            <span className="text-sm md:text-base text-gray-700 dark:text-gray-300 font-medium">{t('payment.summary.subtotal')}</span>
                            <span className="font-bold text-base md:text-lg text-palette-navy dark:text-palette-cream">€{selectedPlan === 'starter' ? '19.00' : selectedPlan === 'growth' ? '29.00' : selectedPlan === 'business' ? '89.00' : '249.00'}</span>
                          </div>
                          
                          <div className="h-px bg-gray-200 dark:bg-palette-cream/20"></div>
                          
                          <div className="flex justify-between items-center">
                            <span className="text-sm md:text-base text-gray-700 dark:text-gray-300 font-medium">{t('payment.summary.totalAfterTrial')}</span>
                            <span className="font-bold text-base md:text-lg text-palette-navy dark:text-palette-cream">€{selectedPlan === 'starter' ? '19.00' : selectedPlan === 'growth' ? '29.00' : selectedPlan === 'business' ? '89.00' : '249.00'}</span>
                          </div>
                          
                          <div className="h-px bg-gray-200 dark:bg-palette-cream/20"></div>
                          
                          <div className="flex justify-between items-center">
                            <span className="text-palette-navy dark:text-palette-cream font-bold text-base md:text-lg">{t('payment.summary.totalDueToday')}</span>
                            <span className="text-palette-navy dark:text-palette-cream font-bold text-xl md:text-2xl">€0.00</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </DialogContent>
            </Dialog>


          </div>
        </div>

        {/* Footer Navigation */}
        <div className="border-t border-palette-cream/10 bg-[#222222] px-4 sm:px-6 md:px-12 py-4 md:py-6">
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