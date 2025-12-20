'use client'

import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { useBackgroundJobs } from '@/contexts/background-jobs-context';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, useCallback, useRef, Suspense } from 'react';
import { UserProfileUpdate } from '@/types/user';
import { DatabaseService } from '@/services/database-service';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import Image from 'next/image';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, doc, setDoc, getDoc, Timestamp } from 'firebase/firestore';
import type { SocialAccount, BrandDNA, BrandIdentity, TargetAudience } from '@/types/database';
import { loadStripe } from '@stripe/stripe-js';
import { Elements } from '@stripe/react-stripe-js';
import { StripePaymentForm } from '@/components/forms/payment/stripe-payment-form';
import {
  Briefcase, 
  UserCircle, 
  Radio,
  ChevronLeft,
  Info,
  Store,
  Users,
  AlertCircle,
  CheckCircle2,
  Globe,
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

// Initialize Stripe
const config = getConfig();
const stripePromise = loadStripe(config.stripe.publishableKey);



function OnboardingPageContent() {
  const { user, userProfile, updateUserProfile, refreshUserProfile } = useAuth();
  const { refreshData } = useWorkspace();
  const { addJob, updateJob } = useBackgroundJobs();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isRecoveryMode = searchParams.get('recovery') === 'true';
  const t = useTranslations('onboarding');
  const tToasts = useTranslations('onboarding.toasts');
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
  const [isTransitioning, setIsTransitioning] = useState(false);
  const isCompletingOnboarding = useRef(false);
  const hasCompletedRef = useRef(false);
  const [formData, setFormData] = useState({
    brandType: '',
    referralSource: '',
    website: userProfile?.website || '',
  });
  const [isExtracting, setIsExtracting] = useState(false);
  const [showExtractionLoading, setShowExtractionLoading] = useState(false);
  const [websiteError, setWebsiteError] = useState<string | null>(null);
  const websiteValidationTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const totalSteps = 5;

  // Translated options
  const BRAND_TYPE_OPTIONS = [
    { id: 'personal', label: t('brandTypes.personal'), icon: UserCircle },
    { id: 'business', label: t('brandTypes.business'), icon: Briefcase },
  ];

  const REFERRAL_OPTIONS = [
    { id: 'social-media', label: t('referralSources.socialMedia') },
    { id: 'friend', label: t('referralSources.friend') },
    { id: 'advertisement', label: t('referralSources.advertisement') },
    { id: 'google', label: t('referralSources.google') },
    { id: 'large-language-model', label: t('referralSources.largeLanguageModel') },
    { id: 'other', label: t('referralSources.other') },
  ];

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
      return t('steps.step3.validation.invalidUrl');
    }

    // Additional check: must have at least a domain and TLD
    const urlWithoutProtocol = trimmedUrl.replace(/^https?:\/\//, '').replace(/^www\./, '');
    const parts = urlWithoutProtocol.split('.');
    
    if (parts.length < 2 || parts[parts.length - 1].length < 2) {
      return t('steps.step3.validation.invalidDomain');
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
    // Prevent redirect loop during onboarding completion or brand extraction
    if (isCompletingOnboarding.current || hasCompletedRef.current || isExtracting || showExtractionLoading) return;
    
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
  }, [user, userProfile, router, workspaceId, isRecoveryMode, isExtracting, showExtractionLoading]);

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

      const loadedData: { brandType?: string; website?: string; referralSource?: string } = {};
      const completedSteps = new Set<number>([1]); // Always include step 1 as visited

      // Load referralSource from userProfile (saved in step 2)
      if (userProfile?.referralSource) {
        loadedData.referralSource = userProfile.referralSource;
        completedSteps.add(2);
        console.log('[Onboarding] Loaded referralSource from userProfile:', userProfile.referralSource);
      }

      // Load brandType and website from brand_dna (saved in steps 1 and 3)
      if (workspaceId) {
        try {
          const brandDnaRef = doc(db, 'brand_dna', workspaceId);
          const brandDnaSnap = await getDoc(brandDnaRef);
          
          if (brandDnaSnap.exists()) {
            const brandData = brandDnaSnap.data();
            const brandIdentity = brandData?.brandIdentity || {};
            
            if (brandIdentity.brandType) {
              loadedData.brandType = brandIdentity.brandType;
              completedSteps.add(1);
              console.log('[Onboarding] Loaded brandType from brand_dna:', brandIdentity.brandType);
            }
            
            if (brandIdentity.website) {
              loadedData.website = brandIdentity.website;
              completedSteps.add(3);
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

  // Load accounts when workspace is created or step changes to 4
  useEffect(() => {
    if (workspaceId && currentStep === 4) {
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
    
    // If there's an error and we don't have a return step saved, assume we were on step 4 (social connections)
    if (error && !returnStep && currentStep === 1) {
      console.log('[Onboarding] Error detected without return step, restoring to step 4');
      setCurrentStep(4);
      setVisitedSteps(prev => new Set([...Array.from(prev), 4]));
      // Save the return step so it persists across reloads
      setUserLocalStorage('onboarding_return_step', '4');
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
    if (shouldReload && workspaceId && currentStep === 4) {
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
    
    // Auto-advance to next step for steps 1 and 2 with animation
    if (currentStep === 1 && field === 'brandType' && value !== '') {
      console.log('[Onboarding] Saving brand type:', value);
      // Save brandType to brand_dna immediately
      if (workspaceId) {
        try {
          const brandDnaRef = doc(db, 'brand_dna', workspaceId);
          await setDoc(brandDnaRef, {
            workspaceId: workspaceId,
            brandIdentity: {
              brandType: value
            },
            updatedAt: Timestamp.now()
          }, { merge: true });
          console.log('[Onboarding] Brand type saved successfully');
        } catch (error) {
          console.error('Error saving brand type:', error);
        }
      } else {
        console.log('[Onboarding] No workspaceId yet, will save brand type later');
      }
      
      setIsTransitioning(true);
      setTimeout(() => {
        setIsTransitioning(false);
        setCurrentStep(2);
      }, 500); // Delay for animation effect
    } else if (currentStep === 2 && field === 'referralSource' && value !== '') {
      console.log('[Onboarding] Saving referral source:', value);
      // Save referralSource to users collection immediately
      if (user) {
        try {
          await updateUserProfile({ referralSource: value } as UserProfileUpdate);
          console.log('[Onboarding] Referral source saved successfully');
        } catch (error) {
          console.error('Error saving referral source:', error);
        }
      }
      
      setIsTransitioning(true);
      setTimeout(() => {
        setIsTransitioning(false);
        setCurrentStep(3);
      }, 500); // Delay for animation effect
    }
  };

  const canProceedStep = () => {
    switch (currentStep) {
      case 1:
        return formData.brandType !== '';
      case 2:
        return formData.referralSource !== '';
      case 3:
        return true; // All fields are optional in this step
      case 4:
        return true; // Social accounts are optional
      case 5:
        return true; // Plans have individual buttons
      default:
        return false;
    }
  };

  const handleNext = async () => {
    if (!canProceedStep() || currentStep >= totalSteps) return;
    
    // Create workspace before moving to step 4 (social connections) if it doesn't exist
    if (currentStep === 3 && !workspaceId && user?.uid) {
      console.log('[Onboarding] Creating workspace before social connections step...');
      console.log('[Onboarding] Current formData:', formData);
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
        
        // Save both brandType and website to brand DNA
        const brandDnaData: Partial<BrandDNA> = {
          workspaceId: newWorkspaceId,
          updatedAt: Timestamp.now().toDate(),
          brandIdentity: {}
        };
        
        // Only add fields that have values
        if (formData.brandType || formData.website) {
          brandDnaData.brandIdentity = {
            ...(formData.brandType ? { brandType: formData.brandType as 'personal' | 'business' } : {}),
            ...(formData.website ? { website: normalizeWebsiteUrl(formData.website) } : {})
          };
        }
        
        console.log('[Onboarding] Saving brand DNA data:', brandDnaData);
        const brandDnaRef = doc(db, 'brand_dna', newWorkspaceId);
        await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true });
        console.log('[Onboarding] Brand DNA data saved successfully');
      } catch (error) {
        console.error('[Onboarding] Error creating workspace:', error);
        toast.error(tToasts('failedCreateWorkspace'));
        setIsCreatingWorkspace(false);
        return;
      } finally {
        setIsCreatingWorkspace(false);
      }
    } else if (currentStep === 3 && workspaceId) {
      // Save both brandType and website when leaving step 3 if workspace already exists
      console.log('[Onboarding] Updating existing workspace brand DNA');
      console.log('[Onboarding] Current formData:', formData);
      try {
        const brandDnaData: Partial<BrandDNA> = {
          workspaceId: workspaceId,
          updatedAt: Timestamp.now().toDate(),
          brandIdentity: {}
        };
        
        // Only add fields that have values
        if (formData.brandType || formData.website) {
          brandDnaData.brandIdentity = {
            ...(formData.brandType ? { brandType: formData.brandType as 'personal' | 'business' } : {}),
            ...(formData.website ? { website: normalizeWebsiteUrl(formData.website) } : {})
          };
        }
        
        console.log('[Onboarding] Saving brand DNA data:', brandDnaData);
        const brandDnaRef = doc(db, 'brand_dna', workspaceId);
        await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true });
        console.log('[Onboarding] Brand DNA data saved successfully');
      } catch (error) {
        console.error('Error saving brand DNA data:', error);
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
    
    // Refresh user profile to ensure paymentMethodCollected is updated
    // This prevents the payment guard from redirecting back to onboarding
    await refreshUserProfile();
    
    // Try to get website from formData, or load from brand profile if workspace exists
    let websiteToExtract = formData.website?.trim();
    
    // Normalize the URL if present
    if (websiteToExtract) {
      websiteToExtract = normalizeWebsiteUrl(websiteToExtract);
    }
    
    if (!websiteToExtract && workspaceId) {
      try {
        // Try to load website from brand DNA
        const brandDnaRef = doc(db, 'brand_dna', workspaceId);
        const brandDnaSnap = await getDoc(brandDnaRef);
        if (brandDnaSnap.exists()) {
          const brandData = brandDnaSnap.data();
          websiteToExtract = brandData?.brandIdentity?.website?.trim();
          // Update formData with loaded website
          if (websiteToExtract) {
            setFormData(prev => ({ ...prev, website: websiteToExtract! }));
          }
        }
      } catch (error) {
        console.error('[Onboarding] Error loading brand profile:', error);
      }
    }
    
    console.log('[Onboarding] Payment success - checking for website extraction', {
      websiteFromFormData: formData.website,
      websiteToExtract: websiteToExtract,
      workspaceId: workspaceId,
    });
    
    // If website is provided, extract brand information
    if (websiteToExtract && websiteToExtract.length > 0) {
      console.log('[Onboarding] Website found, starting brand extraction');
      // Update formData with the website for consistency
      setFormData(prev => ({ ...prev, website: websiteToExtract! }));
      await handleExtractBrandInfo(websiteToExtract);
    } else {
      console.log('[Onboarding] No website provided, skipping extraction');
      // No website, skip to completion
      await handleComplete();
    }
  };

  const handleExtractBrandInfo = async (website?: string) => {
    // Use provided website or fallback to formData
    let websiteToExtract = website || formData.website?.trim();
    
    // Normalize the URL
    if (websiteToExtract) {
      websiteToExtract = normalizeWebsiteUrl(websiteToExtract);
    }
    
    if (!websiteToExtract || websiteToExtract.length === 0) {
      console.log('[Brand Extraction] No website provided, skipping extraction');
      await handleComplete();
      return;
    }
    
    if (!user?.uid) {
      console.error('[Brand Extraction] Missing user');
      await handleComplete();
      return;
    }

    console.log('[Brand Extraction] Starting extraction', {
      website: websiteToExtract,
      currentWorkspaceId: workspaceId,
    });

    // Ensure workspace exists before extraction
    let targetWorkspaceId = workspaceId;
    if (!targetWorkspaceId) {
      try {
        console.log('[Brand Extraction] Creating workspace before extraction');
        targetWorkspaceId = await DatabaseService.createWorkspace(user.uid, {
          name: 'My Workspace',
          description: ''
        });
        setWorkspaceId(targetWorkspaceId);
        setUserLocalStorage('onboarding_workspace_id', targetWorkspaceId);
        console.log('[Brand Extraction] Workspace created:', targetWorkspaceId);
      } catch (error) {
        console.error('[Brand Extraction] Failed to create workspace:', error);
        toast.error(tToasts('failedCreateWorkspaceNoExtraction'));
        await handleComplete();
        return;
      }
    }

    // Show branded loading modal during extraction
    console.log('[Brand Extraction] Showing loading modal and starting extraction');
    setShowExtractionLoading(true);
    setIsExtracting(true);

    try {
      // Add background job for tracking
      const jobId = addJob({
        title: 'Extracting brand information',
        description: 'Extracting brand information (3 tasks running in parallel)...',
        status: 'running',
        progress: 10,
      });

      const token = await user.getIdToken();
      
      // Track completion count for progress updates
      let completedCount = 0;
      const totalCount = 3;
      
      // Call all three brand extraction endpoints in parallel with progress tracking
      const [brandingResponse, brandDataResponse, targetAudienceResponse] = await Promise.allSettled([
        fetch('/api/ai/brand/extract/branding', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            website: websiteToExtract,
            workspaceId: targetWorkspaceId,
          }),
        }).then(res => {
          completedCount++;
          updateJob(jobId, { 
            description: `Extracting brand information (${completedCount}/${totalCount} completed)...`,
            progress: 10 + (completedCount / totalCount) * 60 
          });
          return res;
        }),
        fetch('/api/ai/brand/extract/brand-data', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            website: websiteToExtract,
            workspaceId: targetWorkspaceId,
          }),
        }).then(res => {
          completedCount++;
          updateJob(jobId, { 
            description: `Extracting brand information (${completedCount}/${totalCount} completed)...`,
            progress: 10 + (completedCount / totalCount) * 60 
          });
          return res;
        }),
        fetch('/api/ai/brand/extract/target-audience', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            website: websiteToExtract,
            workspaceId: targetWorkspaceId,
          }),
        }).then(res => {
          completedCount++;
          updateJob(jobId, { 
            description: `Extracting brand information (${completedCount}/${totalCount} completed)...`,
            progress: 10 + (completedCount / totalCount) * 60 
          });
          return res;
        }),
      ]);

      updateJob(jobId, { 
        description: 'Processing extracted brand data...',
        progress: 75 
      });

      // Process branding response
      let brandingData = null;
      let brandingError = null;
      if (brandingResponse.status === 'fulfilled' && brandingResponse.value.ok) {
        const brandingResult = await brandingResponse.value.json();
        brandingData = brandingResult.data;
      } else {
        console.warn('[Brand Extraction] Branding extraction failed or returned error');
        if (brandingResponse.status === 'rejected') {
          brandingError = brandingResponse.reason;
        } else if (brandingResponse.status === 'fulfilled' && !brandingResponse.value.ok) {
          try {
            const errorData = await brandingResponse.value.json();
            brandingError = errorData;
          } catch {
            brandingError = { error: 'Branding extraction failed' };
          }
        }
      }

      // Process brand-data response
      let brandData = null;
      let brandDataError = null;
      if (brandDataResponse.status === 'fulfilled' && brandDataResponse.value.ok) {
        const brandDataResult = await brandDataResponse.value.json();
        brandData = brandDataResult.data;
      } else {
        console.warn('[Brand Extraction] Brand data extraction failed or returned error');
        if (brandDataResponse.status === 'rejected') {
          brandDataError = brandDataResponse.reason;
        } else if (brandDataResponse.status === 'fulfilled' && !brandDataResponse.value.ok) {
          try {
            const errorData = await brandDataResponse.value.json();
            brandDataError = errorData;
          } catch {
            brandDataError = { error: 'Brand data extraction failed' };
          }
        }
      }

      // Process target-audience response
      let targetAudienceData = null;
      let targetAudienceError = null;
      if (targetAudienceResponse.status === 'fulfilled' && targetAudienceResponse.value.ok) {
        const targetAudienceResult = await targetAudienceResponse.value.json();
        targetAudienceData = targetAudienceResult.data;
      } else {
        console.warn('[Brand Extraction] Target audience extraction failed or returned error');
        if (targetAudienceResponse.status === 'rejected') {
          targetAudienceError = targetAudienceResponse.reason;
        } else if (targetAudienceResponse.status === 'fulfilled' && !targetAudienceResponse.value.ok) {
          try {
            const errorData = await targetAudienceResponse.value.json();
            targetAudienceError = errorData;
          } catch {
            targetAudienceError = { error: 'Target audience extraction failed' };
          }
        }
      }

      // Count successes and failures
      const successCount = [brandingData, brandData, targetAudienceData].filter(Boolean).length;

      // Show warnings for partial success
      if (successCount > 0 && successCount < totalCount) {
        const failedParts = [];
        if (brandingError) failedParts.push('visual branding');
        if (brandDataError) failedParts.push('brand details');
        if (targetAudienceError) failedParts.push('target audience');
        
        toast.warning(`${successCount} of ${totalCount} extractions succeeded. ${failedParts.join(', ')} could not be extracted.`, {
          duration: 5000,
        });
      }

      // Ensure we have at least some data
      if (!brandingData && !brandData && !targetAudienceData) {
        const errorMessage = brandingError?.error || brandDataError?.error || targetAudienceError?.error || 'Failed to extract brand information';
        const errorDetails = brandingError?.details || brandDataError?.details || targetAudienceError?.details;
        const errorSuggestion = brandingError?.suggestion || brandDataError?.suggestion || targetAudienceError?.suggestion;
        
        const fullErrorMessage = errorSuggestion 
          ? `${errorMessage}. ${errorSuggestion}`
          : errorDetails
            ? `${errorMessage}. ${errorDetails}`
            : errorMessage;
        
        updateJob(jobId, { 
          status: 'failed', 
          error: fullErrorMessage,
          progress: 100 
        });
        throw new Error(fullErrorMessage);
      }

      updateJob(jobId, { 
        description: 'Saving brand information...',
        progress: 85 
      });

      // Combine extracted data
      const extractedData = {
        branding: brandingData?.branding || null,
        brandData: brandData?.brandData || null,
        targetAudienceData: targetAudienceData?.targetAudienceData || null,
      };
      
      // Save extracted brand data directly to brand DNA with three blocks
      try {
        const brandDnaData: Partial<BrandDNA> = {
          workspaceId: targetWorkspaceId,
          updatedAt: Timestamp.now().toDate(),
        };
        
        // Build Brand Identity block
        const brandIdentity: Partial<BrandIdentity> = {};
        
        if (websiteToExtract) {
          // Normalize website URL to remove https:// prefix for storage
          brandIdentity.website = normalizeWebsiteUrl(websiteToExtract);
        }
        
        // Save branding information from Firecrawl
        if (extractedData.branding) {
          brandIdentity.branding = extractedData.branding;
        }
        
        // Save structured brand data from Firecrawl to brandIdentity
        if (extractedData.brandData) {
          const brandData = extractedData.brandData;
          
          if (brandData.brandName) brandIdentity.brandName = brandData.brandName;
          if (brandData.brandType) brandIdentity.brandType = brandData.brandType as 'personal' | 'business';
          if (brandData.industry) brandIdentity.industry = brandData.industry;
          if (brandData.tagline) brandIdentity.tagline = brandData.tagline;
          if (brandData.mission) brandIdentity.mission = brandData.mission;
          if (brandData.values && Array.isArray(brandData.values)) {
            // Keep as array for BrandDNA
            brandIdentity.values = brandData.values;
          }
          if (brandData.competitiveDifferentiators) {
            brandIdentity.competitiveDifferentiators = brandData.competitiveDifferentiators;
          }
          // Add personality fields from branding scrape
          if (brandData.tone) brandIdentity.tone = brandData.tone;
          if (brandData.energy) brandIdentity.energy = brandData.energy;
        }
        
        // Only add brandIdentity if it has data
        if (Object.keys(brandIdentity).length > 0) {
          brandDnaData.brandIdentity = brandIdentity;
        }
        
        // Build Content Guidelines block (include toneOfVoice from brandData as array)
        if (extractedData.brandData?.toneOfVoice) {
          // Convert toneOfVoice string to array (comma-separated values)
          const toneOfVoiceArray = typeof extractedData.brandData.toneOfVoice === 'string'
            ? extractedData.brandData.toneOfVoice.split(',').map((t: string) => t.trim()).filter((t: string) => t)
            : Array.isArray(extractedData.brandData.toneOfVoice)
            ? extractedData.brandData.toneOfVoice
            : [];
          
          if (toneOfVoiceArray.length > 0) {
            brandDnaData.contentGuidelines = {
              toneOfVoice: toneOfVoiceArray
            };
          }
        }
        
        // Build Target Audience block
        if (extractedData.targetAudienceData) {
          const audienceData = extractedData.targetAudienceData;
          
          // Convert target audience data to structured format (individual fields)
          const targetAudienceFields: Partial<TargetAudience> = {};
          
          // Text-based first question: target audience
          if (audienceData.targetAudience && typeof audienceData.targetAudience === 'string' && audienceData.targetAudience.trim().length > 0) {
            targetAudienceFields.targetAudience = audienceData.targetAudience;
          }
          
          // Demographics - only include if not empty
          if (audienceData.ageRange && Array.isArray(audienceData.ageRange) && audienceData.ageRange.length > 0) {
            targetAudienceFields.ageRange = audienceData.ageRange;
          }
          if (audienceData.gender) {
            targetAudienceFields.gender = audienceData.gender;
          }
          if (audienceData.location && Array.isArray(audienceData.location) && audienceData.location.length > 0) {
            targetAudienceFields.location = audienceData.location;
          }
          if (audienceData.incomeLevel) {
            targetAudienceFields.incomeLevel = audienceData.incomeLevel;
          }
          if (audienceData.businessType) {
            targetAudienceFields.businessType = audienceData.businessType;
          }
          
          // Psychographics
          if (audienceData.interests && Array.isArray(audienceData.interests) && audienceData.interests.length > 0) {
            targetAudienceFields.interests = audienceData.interests;
          }
          if (audienceData.lifestyle && Array.isArray(audienceData.lifestyle) && audienceData.lifestyle.length > 0) {
            targetAudienceFields.lifestyle = audienceData.lifestyle;
          }
          
          // Pain Points & Goals
          if (audienceData.painPoints && typeof audienceData.painPoints === 'string' && audienceData.painPoints.trim().length > 0) {
            targetAudienceFields.painPoints = audienceData.painPoints;
          }
          if (audienceData.goals && typeof audienceData.goals === 'string' && audienceData.goals.trim().length > 0) {
            targetAudienceFields.goals = audienceData.goals;
          }
          
          // Behavior & Habits
          if (audienceData.buyingMotivations && Array.isArray(audienceData.buyingMotivations) && audienceData.buyingMotivations.length > 0) {
            targetAudienceFields.buyingMotivations = audienceData.buyingMotivations;
          }
          if (audienceData.decisionStyle && Array.isArray(audienceData.decisionStyle) && audienceData.decisionStyle.length > 0) {
            targetAudienceFields.decisionStyle = audienceData.decisionStyle;
          }
          
          // Digital Behavior
          if (audienceData.favoritePlatforms && Array.isArray(audienceData.favoritePlatforms) && audienceData.favoritePlatforms.length > 0) {
            targetAudienceFields.favoritePlatforms = audienceData.favoritePlatforms;
          }
          if (audienceData.influencers && typeof audienceData.influencers === 'string' && audienceData.influencers.trim().length > 0) {
            targetAudienceFields.influencers = audienceData.influencers;
          }
          
          // Brand Relationship
          if (audienceData.brandPerception && Array.isArray(audienceData.brandPerception) && audienceData.brandPerception.length > 0) {
            targetAudienceFields.brandPerception = audienceData.brandPerception;
          }
          
          // Only save if we have at least some data
          if (Object.keys(targetAudienceFields).length > 0) {
            brandDnaData.targetAudience = targetAudienceFields;
            console.log('[Brand Extraction] Target audience data saved:', {
              ageRangeCount: targetAudienceFields.ageRange?.length || 0,
              locationCount: targetAudienceFields.location?.length || 0,
              interestsCount: targetAudienceFields.interests?.length || 0,
              hasPainPoints: !!targetAudienceFields.painPoints,
              hasGoals: !!targetAudienceFields.goals,
              platformsCount: targetAudienceFields.favoritePlatforms?.length || 0,
              hasGender: !!targetAudienceFields.gender,
              hasIncomeLevel: !!targetAudienceFields.incomeLevel,
              hasBusinessType: !!targetAudienceFields.businessType,
            });
          } else {
            console.warn('[Brand Extraction] No target audience data to save (all fields empty)');
          }
        }
        
        // Update workspace name with extracted brand name (or website URL as fallback)
        let workspaceName = 'My Workspace';
        
        // Use extracted brand name if available
        if (extractedData.brandData?.brandName) {
          workspaceName = extractedData.brandData.brandName;
        } else if (websiteToExtract) {
          try {
            // Extract domain from website URL as fallback
            let urlString = websiteToExtract.trim();
            if (!urlString.startsWith('http://') && !urlString.startsWith('https://')) {
              urlString = `https://${urlString}`;
            }
            const url = new URL(urlString);
            workspaceName = url.hostname.replace(/^www\./, ''); // Remove www. prefix
          } catch (error) {
            console.warn('[Brand Extraction] Failed to parse website URL for workspace name:', error);
            // Keep default "My Workspace" if URL parsing fails
          }
        }
        
        // Update workspace with name and logo from branding
        await DatabaseService.updateWorkspace(targetWorkspaceId, {
          name: workspaceName,
          ...(extractedData.branding?.logo ? { logoUrl: extractedData.branding.logo } : {})
        });
        
        // Save brand DNA
        const brandDnaRef = doc(db, 'brand_dna', targetWorkspaceId);
        await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true });
        
        console.log('[Brand Extraction] Brand DNA saved successfully');
        console.log('[Brand Extraction] Workspace name updated to:', workspaceName);
        console.log('[Brand Extraction] Branding data saved:', {
          hasLogo: !!extractedData.branding?.logo,
          hasColors: !!extractedData.branding?.colors,
          fontCount: extractedData.branding?.fonts?.length || 0,
        });
        console.log('[Brand Extraction] Structured brand data saved:', {
          brandName: brandIdentity.brandName,
          brandType: brandIdentity.brandType,
          industry: brandIdentity.industry,
          tagline: brandIdentity.tagline,
          hasMission: !!brandIdentity.mission,
          valuesCount: brandIdentity.values?.length || 0,
          hasTargetAudience: !!brandDnaData.targetAudience,
          toneOfVoice: brandDnaData.contentGuidelines?.toneOfVoice,
          hasDifferentiators: !!brandIdentity.competitiveDifferentiators,
        });
        
        // Refresh workspace data to update name and logo
        await refreshData();
        
        // Mark job as complete with success count
        const finalSuccessMessage = successCount === totalCount
          ? 'Brand information extracted successfully!'
          : `${successCount} of ${totalCount} extractions completed`;
        
        updateJob(jobId, { 
          status: 'completed', 
          description: finalSuccessMessage,
          progress: 100 
        });
      } catch (saveError) {
        console.error('[Brand Extraction] Error saving brand profile:', saveError);
        // Continue anyway - user can edit later
        updateJob(jobId, { 
          status: 'completed', 
          description: 'Brand information extracted (save warning)',
          progress: 100 
        });
      }
      
      // Close loading modal and redirect to brand profile page
      setShowExtractionLoading(false);
      
      // Mark that we're completing onboarding to prevent redirects
      isCompletingOnboarding.current = true;
      
      // Redirect to dashboard with query param to open brand DNA modal
      window.location.href = `/workspace/${targetWorkspaceId}/dashboard?openBrandDna=true`;
    } catch (error) {
      console.error('[Brand Extraction] Error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Failed to extract brand information';
      
      // Update job status if jobId exists
      if (typeof jobId !== 'undefined') {
        updateJob(jobId, { 
          status: 'failed', 
          error: errorMessage,
          progress: 100 
        });
      }
      
      toast.error(tToasts('failedExtractBrand'));
      // Close loading modal and continue with onboarding
      setShowExtractionLoading(false);
      await handleComplete();
    } finally {
      setIsExtracting(false);
    }
  };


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
      
      // Only include fields that have values to avoid overwriting with empty strings
      const brandDnaData: Partial<BrandDNA> = {
        workspaceId: finalWorkspaceId,
        updatedAt: Timestamp.now().toDate(),
        brandIdentity: {}
      };
      
      // Only add brandType and website if they have values
      if (formData.brandType || formData.website) {
        brandDnaData.brandIdentity = {
          ...(formData.brandType ? { brandType: formData.brandType as 'personal' | 'business' } : {}),
          ...(formData.website ? { website: formData.website } : {})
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
      
      toast.success(tToasts('welcome'));
      
      console.log('[Onboarding] Redirecting to workspace dashboard...');
      // Use replace instead of push to avoid back button issues
      router.replace(`/workspace/${finalWorkspaceId}/dashboard`);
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
        
        // Save form data to brand DNA if available
        const brandDnaData: Partial<BrandDNA> = {
          workspaceId: newWorkspaceId,
          updatedAt: Timestamp.now().toDate(),
          brandIdentity: {}
        };
        
        if (formData.brandType || formData.website) {
          brandDnaData.brandIdentity = {
            ...(formData.brandType ? { brandType: formData.brandType as 'personal' | 'business' } : {}),
            ...(formData.website ? { website: formData.website } : {})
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
      setUserLocalStorage('onboarding_return_step', '4');
      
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
    { number: 1, title: t('steps.step1.title')},
    { number: 2, title: t('steps.step2.title') },
    { number: 3, title: t('steps.step3.title') },
    { number: 4, title: t('steps.step4.title') },
    { number: 5, title: t('steps.step5.title') },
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
        <div className="flex-1 flex items-center justify-center px-4 sm:px-6 md:px-12 pb-12 pt-6 md:pt-12">
          <div className={`w-full ${currentStep === 5 ? 'max-w-7xl' : currentStep === 4 ? 'max-w-5xl' : 'max-w-2xl'}`}>
            {/* Step 1: Which type of brand would you like to start working? */}
            {currentStep === 1 && (
              <div className="animate-in fade-in duration-300">
                <div className="flex items-start gap-2 mb-3">
                  <h2 className="text-2xl md:text-3xl font-bold text-palette-cream">{t('steps.step1.title')}</h2>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button className="mt-1.5 text-palette-cream/60 hover:text-palette-cream transition-colors">
                          <Info className="w-5 h-5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs bg-palette-navy text-white">
                        <p>{t('steps.step1.tooltip')}</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <p className="text-palette-cream/70 mb-6 md:mb-8 text-sm md:text-base">
                  {t('steps.step1.description')}
                </p>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:gap-4">
                  {BRAND_TYPE_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    const isSelected = formData.brandType === option.id;
                    return (
                      <button
                        key={option.id}
                        onClick={() => handleChange('brandType', option.id)}
                        disabled={isTransitioning}
                        className={`flex items-center gap-3 p-3 md:p-4 rounded-lg border-2 transition-all text-left ${
                          isSelected && isTransitioning
                            ? 'animate-flash-gold'
                            : isSelected
                            ? 'border-palette-orange bg-palette-orange/10'
                            : 'border-palette-cream/10 hover:border-palette-cream/20 bg-[#2a2a2a]'
                        } ${isTransitioning ? 'pointer-events-none' : ''}`}
                      >
                        <Icon className={`w-5 h-5 flex-shrink-0 ${
                          isSelected ? 'text-palette-orange' : 'text-palette-cream/60'
                        }`} />
                        <span className={`font-medium text-sm md:text-base ${
                          isSelected ? 'text-palette-cream' : 'text-palette-cream/80'
                        }`}>
                          {option.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Step 2: Where did you hear about us? */}
            {currentStep === 2 && (
              <div className="animate-in fade-in duration-300">
                <h2 className="text-2xl md:text-3xl font-bold text-palette-cream mb-3">{t('steps.step2.title')}</h2>
                <p className="text-palette-cream/70 mb-6 md:mb-8 text-sm md:text-base">
                  {t('steps.step2.description')}
                </p>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:gap-4">
                  {REFERRAL_OPTIONS.map((option) => {
                    const isSelected = formData.referralSource === option.id;
                    return (
                      <button
                        key={option.id}
                        onClick={() => handleChange('referralSource', option.id)}
                        disabled={isTransitioning}
                        className={`flex items-center gap-3 p-3 md:p-4 rounded-lg border-2 transition-all text-left ${
                          isSelected && isTransitioning
                            ? 'animate-flash-gold'
                            : isSelected
                            ? 'border-palette-orange bg-palette-orange/10'
                            : 'border-palette-cream/10 hover:border-palette-cream/20 bg-[#2a2a2a]'
                        } ${isTransitioning ? 'pointer-events-none' : ''}`}
                      >
                        <Radio className={`w-5 h-5 flex-shrink-0 ${
                          isSelected ? 'text-palette-orange' : 'text-palette-cream/60'
                        }`} />
                        <span className={`font-medium text-sm md:text-base ${
                          isSelected ? 'text-palette-cream' : 'text-palette-cream/80'
                        }`}>
                          {option.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Step 3: Website */}
            {currentStep === 3 && (
              <div className="animate-in fade-in duration-300">
                <h2 className="text-2xl md:text-3xl font-bold text-palette-cream mb-3">{t('steps.step3.title')}</h2>
                <p className="text-palette-cream/70 mb-6 md:mb-8 text-sm md:text-base">
                  {t('steps.step3.description')}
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
                      className={`bg-[#2a2a2a] border-2 border-palette-cream/10 transition-all duration-200 h-14 pl-24 pr-14 text-base rounded-xl shadow-sm hover:shadow-md focus:shadow-lg overflow-hidden ${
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

            {/* Step 4: Social Media Accounts */}
            {currentStep === 4 && (
              <div className="animate-in fade-in duration-300">
                <div className="mb-4 md:mb-6 p-3 md:p-4 bg-[#2a2a2a] border border-palette-cream/10 rounded-lg">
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
                  {/* Hidden for MVP - X (Twitter) */}
                  {/* <SocialIconButton
                    platform="x"
                    onConnect={() => handleConnectSocial('twitter')}
                    disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5}
                  /> */}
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
                  {/* Hidden for MVP - Pinterest */}
                  {/* <SocialIconButton
                    platform="pinterest"
                    onConnect={() => handleConnectSocial('pinterest')}
                    disabled={isCreatingWorkspace || loadingAccounts || connectedAccounts.length >= 5}
                  /> */}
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

            {/* Step 5: Choose Plan */}
            {currentStep === 5 && (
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
              <DialogContent className="sm:max-w-7xl bg-white max-h-[90vh] overflow-y-auto" onInteractOutside={(e) => e.preventDefault()}>
                <DialogHeader>
                  <DialogTitle className="text-xl md:text-2xl font-bold text-palette-navy">{t('payment.title')}</DialogTitle>
                </DialogHeader>
                <div className="py-4 md:py-6">
                  <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_1fr] gap-6 lg:gap-12">
                    {/* Left Column - Payment Form */}
                    <div>
                      {isLoadingPayment ? (
                        <div className="flex items-center justify-center py-8">
                          <div className="text-center">
                            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900 mx-auto mb-4"></div>
                            <p className="text-gray-600">{t('payment.loading')}</p>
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
                          });
                          
                          return (
                            <Elements
                              stripe={stripePromise}
                              options={{
                                clientSecret,
                                appearance: {
                                  theme: 'stripe',
                                  variables: {
                                    colorPrimary: '#FFC700',
                                    colorBackground: '#ffffff',
                                    colorText: '#183b4e',
                                    colorDanger: '#ef4444',
                                    fontFamily: 'system-ui, sans-serif',
                                    spacingUnit: '4px',
                                    borderRadius: '12px',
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
                          <p className="text-red-600 mb-4">{t('payment.failed')}</p>
                          <Button
                            onClick={() => handleStartTrial(selectedPlan)}
                            className="bg-green-500 text-white hover:bg-green-600"
                          >
                            {t('payment.tryAgain')}
                          </Button>
                        </div>
                      )}
                    </div>

                    {/* Right Column - Plan Summary */}
                    <div className="lg:border-l lg:border-gray-200 lg:pl-8 pt-6 lg:pt-0 border-t lg:border-t-0 border-gray-200">
                      <div className="space-y-4 md:space-y-6">
                        <div className="flex items-center gap-3">
                          {selectedPlan === 'starter' && (
                            <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl bg-pink-100 flex items-center justify-center">
                              <UserCircle className="w-5 h-5 md:w-6 md:h-6 text-pink-600" />
                            </div>
                          )}
                          {selectedPlan === 'growth' && (
                            <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl bg-red-100 flex items-center justify-center">
                              <Store className="w-5 h-5 md:w-6 md:h-6 text-red-600" />
                            </div>
                          )}
                          {selectedPlan === 'business' && (
                            <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl bg-blue-100 flex items-center justify-center">
                              <Briefcase className="w-5 h-5 md:w-6 md:h-6 text-palette-blue" />
                            </div>
                          )}
                          {selectedPlan === 'agency' && (
                            <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl bg-green-100 flex items-center justify-center">
                              <Users className="w-5 h-5 md:w-6 md:h-6 text-green-600" />
                            </div>
                          )}
                          <span className="font-semibold text-lg md:text-xl text-palette-navy capitalize">{selectedPlan}</span>
                        </div>

                        <div className="bg-gradient-to-br from-palette-navy/5 to-palette-blue/5 rounded-2xl p-4 md:p-6">
                          <h3 className="text-xs md:text-sm font-medium text-gray-600 mb-2">
                            {t('payment.summary.title', { plan: selectedPlan })}
                          </h3>
                          <p className="text-3xl md:text-4xl font-bold text-palette-navy mb-2">
                            {t('payment.summary.freeTrial', { days: 7 })}
                          </p>
                          <p className="text-base md:text-lg text-gray-600">
                            {t('payment.summary.thenPrice', { amount: selectedPlan === 'starter' ? '19.00' : selectedPlan === 'growth' ? '29.00' : selectedPlan === 'business' ? '89.00' : '249.00' })}
                          </p>
                        </div>

                        <div className="space-y-3 md:space-y-4 bg-gray-50 rounded-xl p-4 md:p-5">
                          <div className="flex justify-between items-center">
                            <span className="text-sm md:text-base text-gray-700 font-medium">{t('payment.summary.subtotal')}</span>
                            <span className="font-bold text-base md:text-lg text-palette-navy">€{selectedPlan === 'starter' ? '19.00' : selectedPlan === 'growth' ? '29.00' : selectedPlan === 'business' ? '89.00' : '249.00'}</span>
                          </div>
                          
                          <div className="h-px bg-gray-200"></div>
                          
                          <div className="flex justify-between items-center">
                            <span className="text-sm md:text-base text-gray-700 font-medium">{t('payment.summary.totalAfterTrial')}</span>
                            <span className="font-bold text-base md:text-lg text-palette-navy">€{selectedPlan === 'starter' ? '19.00' : selectedPlan === 'growth' ? '29.00' : selectedPlan === 'business' ? '89.00' : '249.00'}</span>
                          </div>
                          
                          <div className="h-px bg-gray-200"></div>
                          
                          <div className="flex justify-between items-center">
                            <span className="text-palette-navy font-bold text-base md:text-lg">{t('payment.summary.totalDueToday')}</span>
                            <span className="text-palette-navy font-bold text-xl md:text-2xl">€0.00</span>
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
              {(currentStep === 3 || currentStep === 4) && (
                <Button
                  variant="ghost"
                  onClick={handleSkip}
                  className="text-palette-cream/60 hover:bg-palette-cream/10 hover:text-palette-cream/80 text-sm md:text-base"
                  size="sm"
                >
                  {t('navigation.skip')}
                </Button>
              )}
              
              {/* Only show Continue button for steps 3 and 4 (steps 1 and 2 auto-advance, step 5 has plan buttons) */}
              {currentStep >= 3 && currentStep < totalSteps && (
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