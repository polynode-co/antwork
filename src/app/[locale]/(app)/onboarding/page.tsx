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
import { collection, query, where, getDocs, doc, setDoc, getDoc, Timestamp, onSnapshot } from 'firebase/firestore';
import type { SocialAccount, BrandDNA, BrandIdentity, TargetAudience, BrandExtraction } from '@/types/database';
import { BrandExtractionFlow } from '@/components/forms/brand-extraction/brand-extraction-flow';
import type { ExtractedBrandData } from '@/components/forms/brand-extraction/brand-extraction-review-v2';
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
  ChevronRight,
  ChevronDown,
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
    website: userProfile?.website || '',
  });
  const [isExtracting, setIsExtracting] = useState(false);
  const [showExtractionLoading, setShowExtractionLoading] = useState(false);
  const [websiteError, setWebsiteError] = useState<string | null>(null);
  const websiteValidationTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [extractedBrandData, setExtractedBrandData] = useState<ExtractedBrandData | null>(null);
  const [extractionJobId, setExtractionJobId] = useState<string | null>(null);
  const [extractionProgress, setExtractionProgress] = useState<number>(0);
  const [extractionMessage, setExtractionMessage] = useState<string>('Starting...');
  
  // Page selection state
  const [websitePages, setWebsitePages] = useState<Array<{url: string; title?: string; description?: string}>>([]);
  const [selectedPages, setSelectedPages] = useState<Set<string>>(new Set());
  const [isLoadingPages, setIsLoadingPages] = useState(false);
  const [pagesError, setPagesError] = useState<string | null>(null);
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());

  const totalSteps = 4;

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

  // Load accounts when workspace is created or step changes to 3
  useEffect(() => {
    if (workspaceId && currentStep === 3) {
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
      setVisitedSteps(prev => new Set([...Array.from(prev), 3]));
      // Save the return step so it persists across reloads
      setUserLocalStorage('onboarding_return_step', '3');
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
    if (shouldReload && workspaceId && currentStep === 3) {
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
        return selectedPages.size > 0 && selectedPages.size <= 20; // Must select 1-20 pages
      case 3:
        return true; // Social accounts are optional
      case 4:
        return true; // Plans have individual buttons
      default:
        return false;
    }
  };

  const handleNext = async () => {
    if (!canProceedStep() || currentStep >= totalSteps) return;
    
    // Handle step 1: website entry - create workspace and map pages if website provided
    if (currentStep === 1 && formData.website) {
      // Create workspace if it doesn't exist
      if (!workspaceId && user?.uid) {
        console.log('[Onboarding] Creating workspace before mapping pages...');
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
          
          // Save website to brand DNA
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
          
          // Map website immediately after creating workspace
          await handleMapWebsite(newWorkspaceId);
        } catch (error) {
          console.error('[Onboarding] Error creating workspace:', error);
          toast.error(tToasts('failedCreateWorkspace'));
          setIsCreatingWorkspace(false);
          return;
        } finally {
          setIsCreatingWorkspace(false);
        }
      } else if (workspaceId) {
        // Workspace already exists, just map the website
        await handleMapWebsite(workspaceId);
      }
      
      setCurrentStep(2);
      return;
    }
    
    // Create workspace before moving to step 3 (social connections) if it doesn't exist
    if (currentStep === 2 && !workspaceId && user?.uid) {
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
        
        // Save website to brand DNA
        const brandDnaData: Partial<BrandDNA> = {
          workspaceId: newWorkspaceId,
          updatedAt: Timestamp.now().toDate(),
          brandIdentity: {}
        };
        
        // Only add website if it has a value
        if (formData.website) {
          brandDnaData.brandIdentity = {
            website: normalizeWebsiteUrl(formData.website)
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
    } else if (currentStep === 2 && workspaceId) {
      // Save website and selected pages when leaving step 2 if workspace already exists
      console.log('[Onboarding] Updating existing workspace brand DNA with selected pages');
      console.log('[Onboarding] Current formData:', formData);
      console.log('[Onboarding] Selected pages:', Array.from(selectedPages));
      try {
        const brandDnaData: Partial<BrandDNA> = {
          workspaceId: workspaceId,
          updatedAt: Timestamp.now().toDate(),
          brandIdentity: {
            ...(formData.website ? { website: normalizeWebsiteUrl(formData.website) } : {}),
            ...(selectedPages.size > 0 ? { selectedPages: Array.from(selectedPages) } : {})
          }
        };
        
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
      // If skipping step 1 (website), clear pages
      if (currentStep === 1) {
        setWebsitePages([]);
        setSelectedPages(new Set());
      }
      setCurrentStep(currentStep + 1);
    }
  };

  const handleMapWebsite = async (targetWorkspaceId?: string) => {
    const wsId = targetWorkspaceId || workspaceId;
    
    if (!formData.website || !wsId) {
      console.log('[Onboarding] No website or workspace to map', { website: formData.website, wsId });
      return;
    }

    setIsLoadingPages(true);
    setPagesError(null);

    try {
      const token = await user?.getIdToken();
      if (!token) {
        throw new Error('Not authenticated');
      }

      console.log('[Onboarding] Calling map-website API for workspace:', wsId);
      const response = await fetch(`/api/workspace/${wsId}/map-website`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          website: formData.website,
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to map website');
      }

      const data = await response.json();
      console.log('[Onboarding] Mapped pages:', data.links?.length || 0);

      setWebsitePages(data.links || []);
      
      // Auto-expand root domains
      if (data.links && data.links.length > 0) {
        const rootDomains = new Set<string>();
        data.links.forEach((page: {url: string}) => {
          try {
            const url = new URL(page.url);
            rootDomains.add(url.origin);
          } catch (error) {
            console.error('Error parsing URL for expansion:', page.url, error);
          }
        });
        setExpandedNodes(new Set(rootDomains));
      }
      
      // Auto-select the first page (usually homepage)
      if (data.links && data.links.length > 0) {
        const firstPage = data.links[0].url;
        setSelectedPages(new Set([firstPage]));
      }

    } catch (error) {
      console.error('[Onboarding] Error mapping website:', error);
      setPagesError('Failed to load pages from website. Please try again.');
      toast.error(tToasts('failedLoadPages'));
    } finally {
      setIsLoadingPages(false);
    }
  };

  const handleTogglePage = (url: string) => {
    setSelectedPages(prev => {
      const newSet = new Set(prev);
      if (newSet.has(url)) {
        newSet.delete(url);
      } else {
        // Limit to 20 pages
        if (newSet.size >= 20) {
          toast.error('Maximum 20 pages can be selected during onboarding');
          return prev;
        }
        newSet.add(url);
      }
      return newSet;
    });
  };

  const handleSelectAll = () => {
    const pagesToSelect = websitePages.slice(0, 20).map(p => p.url);
    setSelectedPages(new Set(pagesToSelect));
  };

  const handleDeselectAll = () => {
    setSelectedPages(new Set());
  };

  const toggleNodeExpanded = (path: string) => {
    setExpandedNodes(prev => {
      const newSet = new Set(prev);
      if (newSet.has(path)) {
        newSet.delete(path);
      } else {
        newSet.add(path);
      }
      return newSet;
    });
  };


  // Build tree structure from URLs
  interface TreeNode {
    name: string;
    path: string;
    url?: string;
    title?: string;
    description?: string;
    children: Map<string, TreeNode>;
    isLeaf: boolean;
  }

  const buildTree = (pages: Array<{url: string; title?: string; description?: string}>): TreeNode => {
    const root: TreeNode = {
      name: 'root',
      path: '',
      children: new Map(),
      isLeaf: false,
    };

    pages.forEach(page => {
      try {
        const url = new URL(page.url);
        const pathParts = url.pathname.split('/').filter(Boolean);
        
        let currentNode = root;
        let currentPath = url.origin;

        // Add domain as first level if not already added
        if (!currentNode.children.has(url.host)) {
          currentNode.children.set(url.host, {
            name: url.host,
            path: url.origin,
            children: new Map(),
            isLeaf: false,
          });
        }
        currentNode = currentNode.children.get(url.host)!;

        // Handle root path (homepage)
        if (pathParts.length === 0) {
          currentNode.url = page.url;
          currentNode.title = page.title;
          currentNode.description = page.description;
          // Don't set isLeaf here - will be determined later
          return;
        }

        // Build path hierarchy
        pathParts.forEach((part, index) => {
          currentPath += '/' + part;
          const isLast = index === pathParts.length - 1;

          if (!currentNode.children.has(part)) {
            currentNode.children.set(part, {
              name: part,
              path: currentPath,
              children: new Map(),
              isLeaf: false,
            });
          }

          currentNode = currentNode.children.get(part)!;

          if (isLast) {
            currentNode.url = page.url;
            currentNode.title = page.title;
            currentNode.description = page.description;
            // Don't set isLeaf here - will be determined later
          }
        });
      } catch (error) {
        console.error('Error parsing URL:', page.url, error);
      }
    });

    // Post-process: set isLeaf based on whether node has children
    const updateIsLeaf = (node: TreeNode) => {
      node.isLeaf = node.children.size === 0;
      node.children.forEach(child => updateIsLeaf(child));
    };
    updateIsLeaf(root);

    return root;
  };

  // Recursive tree node component
  const TreeNodeComponent = ({ node, depth = 0, isLastChild = false }: { node: TreeNode; depth?: number; isLastChild?: boolean }) => {
    const isExpanded = expandedNodes.has(node.path);
    const hasChildren = node.children.size > 0;
    const isSelected = node.url ? selectedPages.has(node.url) : false;
    const isDisabled = node.url && !isSelected && selectedPages.size >= 20;

    const handleFolderClick = () => {
      // Only folders can be clicked to expand/collapse
      if (hasChildren && !node.isLeaf) {
        toggleNodeExpanded(node.path);
      }
    };

    // Don't render root node
    if (node.name === 'root') {
      // Helper to check if a domain is a root domain (not a subdomain)
      const isRootDomain = (domainName: string, allDomains: TreeNode[]): boolean => {
        // If it's the shortest domain, it's likely the root
        const isShortest = allDomains.every(d => d.name.length >= domainName.length);
        if (isShortest) return true;
        
        // If other domains end with this domain (with a dot prefix), it's the root
        // e.g., "app.feedhive.com" ends with ".feedhive.com", so "feedhive.com" is root
        const isSuffixOfOthers = allDomains.some(d => 
          d.name !== domainName && d.name.endsWith('.' + domainName)
        );
        
        // Root domains typically have 1 dot (like "feedhive.com") while subdomains have 2+ (like "app.feedhive.com")
        const dotCount = (domainName.match(/\./g) || []).length;
        
        return (dotCount <= 1 && isSuffixOfOthers) || isShortest;
      };
      
      const allChildren = Array.from(node.children.values());
      
      // Sort children: root domains first, then subdomains, then folders, then files
      const sortedChildren = allChildren.sort((a, b) => {
        const aIsRoot = isRootDomain(a.name, allChildren);
        const bIsRoot = isRootDomain(b.name, allChildren);
        
        // Root domains before subdomains
        if (aIsRoot && !bIsRoot) return -1;
        if (!aIsRoot && bIsRoot) return 1;
        
        // Root domains (nodes with URL at depth 0) first within same type
        if (a.url && !b.url) return -1;
        if (!a.url && b.url) return 1;
        
        // Folders before files
        if (!a.isLeaf && b.isLeaf) return -1;
        if (a.isLeaf && !b.isLeaf) return 1;
        
        // Alphabetical within same type
        return a.name.localeCompare(b.name);
      });
      
      return (
        <>
          {sortedChildren.map((child, index) => (
            <TreeNodeComponent 
              key={child.path} 
              node={child} 
              depth={0}
              isLastChild={index === sortedChildren.length - 1}
            />
          ))}
        </>
      );
    }

    return (
      <div className="relative">
        {/* Hierarchy bar */}
        {depth > 0 && (
          <>
            {/* Vertical line connecting to parent - only if not last child */}
            {!isLastChild && (
              <div 
                className="absolute top-0 bottom-0 border-l-2 border-palette-cream/10"
                style={{ left: `${(depth - 1) * 24 + 12}px` }}
              />
            )}
            {/* Horizontal line to node */}
            <div 
              className="absolute top-5 border-t-2 border-palette-cream/10"
              style={{ 
                left: `${(depth - 1) * 24 + 12}px`,
                width: '12px'
              }}
            />
            {/* Vertical line from parent to this node (short segment) */}
            <div 
              className="absolute top-0 border-l-2 border-palette-cream/10"
              style={{ 
                left: `${(depth - 1) * 24 + 12}px`,
                height: '20px'
              }}
            />
          </>
        )}
        
        <div
          className={`flex items-start gap-2 p-2 rounded-lg transition-all bg-[#222222] ${
            hasChildren && !node.isLeaf 
              ? 'cursor-pointer'
              : node.isLeaf && node.url
              ? 'cursor-pointer'
              : ''
          }`}
          style={{ marginLeft: `${depth * 24}px` }}
          onClick={
            hasChildren && !node.isLeaf 
              ? handleFolderClick 
              : node.isLeaf && node.url && !isDisabled
              ? () => handleTogglePage(node.url!)
              : undefined
          }
        >
          {/* Expand/Collapse Button */}
          {hasChildren && (
            <div className="flex-shrink-0 mt-0.5 text-palette-cream/60">
              {isExpanded ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </div>
          )}

          {/* Content */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              {/* Checkbox aligned with title */}
              {node.url && (
                <label 
                  className="relative flex items-center cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                  }}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={(e) => {
                      e.stopPropagation();
                      if (!isDisabled) {
                        handleTogglePage(node.url!);
                      }
                    }}
                    disabled={isDisabled}
                    className="sr-only"
                  />
                  <div className={`w-3.5 h-3.5 rounded border-2 flex items-center justify-center transition-all flex-shrink-0 ${
                    isSelected
                      ? 'bg-palette-orange border-palette-orange'
                      : isDisabled
                      ? 'border-palette-cream/20 bg-[#222222] opacity-50 cursor-not-allowed'
                      : 'border-palette-cream/40 bg-[#222222] hover:border-palette-cream/60 hover:bg-palette-cream/5'
                  }`}>
                    {isSelected && (
                      <svg className="w-2.5 h-2.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </div>
                </label>
              )}
              <p className={`text-sm font-medium truncate ${
                node.isLeaf ? 'text-palette-cream' : 'text-palette-cream/80'
              }`}>
                {node.name}
              </p>
            </div>
            {node.url && (
              <p className="text-palette-cream/40 text-xs truncate mt-0.5">
                {node.url}
              </p>
            )}
          </div>
        </div>

        {/* Children */}
        {hasChildren && isExpanded && (
          <div className="mt-1 space-y-1">
            {Array.from(node.children.values())
              .sort((a, b) => {
                // Root domains (nodes with URL) first
                if (a.url && !b.url) return -1;
                if (!a.url && b.url) return 1;
                // Folders before files
                if (!a.isLeaf && b.isLeaf) return -1;
                if (a.isLeaf && !b.isLeaf) return 1;
                // Alphabetical within same type
                return a.name.localeCompare(b.name);
              })
              .map((child, index, array) => (
                <TreeNodeComponent 
                  key={child.path} 
                  node={child} 
                  depth={depth + 1}
                  isLastChild={index === array.length - 1}
                />
              ))}
          </div>
        )}
      </div>
    );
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
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:734',message:'Payment success handler entry',data:{workspaceId,hasWebsite:!!formData.website,website:formData.website},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
    // #endregion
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
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:751',message:'Loading website from brand DNA',data:{workspaceId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H2'})}).catch(()=>{});
        // #endregion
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
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:763',message:'Error loading brand DNA',data:{error:error instanceof Error ? error.message : String(error)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H2'})}).catch(()=>{});
        // #endregion
        console.error('[Onboarding] Error loading brand profile:', error);
      }
    }
    
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:770',message:'Before extraction decision',data:{websiteToExtract,hasWebsite:!!websiteToExtract,workspaceId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H3'})}).catch(()=>{});
    // #endregion
    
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
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:787',message:'About to call handleExtractBrandInfo',data:{websiteToExtract},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
      // #endregion
      await handleExtractBrandInfo(websiteToExtract);
    } else {
      console.log('[Onboarding] No website provided, skipping extraction');
      // No website, skip to completion
      await handleComplete();
    }
  };

  const handleSaveReviewedBrandData = async (reviewedData: ExtractedBrandData) => {
    if (!workspaceId || !user) {
      console.error('[Brand Extraction] Missing workspace ID or user');
      return;
    }

    try {
      console.log('[Brand Extraction] Saving reviewed brand data...');

      const brandDnaData: Partial<BrandDNA> = {
        workspaceId,
        updatedAt: Timestamp.now().toDate(),
      };

      // Build Brand Identity from reviewed data
      const brandIdentity: Partial<BrandIdentity> = {};

      if (formData.website) {
        brandIdentity.website = normalizeWebsiteUrl(formData.website);
      }

      if (reviewedData.branding) {
        brandIdentity.branding = reviewedData.branding;
      }

      if (reviewedData.brandData) {
        const brandData = reviewedData.brandData;
        if (brandData.brandName) brandIdentity.brandName = brandData.brandName;
        if (brandData.brandType) brandIdentity.brandType = brandData.brandType;
        if (brandData.industry) brandIdentity.industry = brandData.industry;
        if (brandData.tagline) brandIdentity.tagline = brandData.tagline;
        if (brandData.mission) brandIdentity.mission = brandData.mission;
        if (brandData.values) brandIdentity.values = brandData.values;
        if (brandData.competitiveDifferentiators) {
          brandIdentity.competitiveDifferentiators = brandData.competitiveDifferentiators;
        }
        if (brandData.tone) brandIdentity.tone = brandData.tone;
        if (brandData.energy) brandIdentity.energy = brandData.energy;
      }

      if (Object.keys(brandIdentity).length > 0) {
        brandDnaData.brandIdentity = brandIdentity;
      }

      // Build Target Audience from reviewed data
      if (reviewedData.targetAudience) {
        const audienceData = reviewedData.targetAudience;
        const targetAudienceFields: Partial<TargetAudience> = {};

        // Handle flat structure from ExtractedBrandData
        if (audienceData.targetAudience) {
          targetAudienceFields.targetAudience = audienceData.targetAudience;
        }
        if (audienceData.ageRange) {
          targetAudienceFields.ageRange = audienceData.ageRange;
        }
        if (audienceData.gender) {
          targetAudienceFields.gender = audienceData.gender;
        }
        if (audienceData.location) {
          targetAudienceFields.location = audienceData.location;
        }
        if (audienceData.incomeLevel) {
          targetAudienceFields.incomeLevel = audienceData.incomeLevel;
        }
        if (audienceData.businessType) {
          targetAudienceFields.businessType = audienceData.businessType;
        }
        if (audienceData.interests) {
          targetAudienceFields.interests = audienceData.interests;
        }
        if (audienceData.lifestyle) {
          targetAudienceFields.lifestyle = audienceData.lifestyle;
        }
        if (audienceData.painPoints) {
          targetAudienceFields.painPoints = audienceData.painPoints;
        }
        if (audienceData.goals) {
          targetAudienceFields.goals = audienceData.goals;
        }
        if (audienceData.buyingMotivations) {
          targetAudienceFields.buyingMotivations = audienceData.buyingMotivations;
        }
        if (audienceData.favoritePlatforms) {
          targetAudienceFields.favoritePlatforms = audienceData.favoritePlatforms;
        }

        if (Object.keys(targetAudienceFields).length > 0) {
          brandDnaData.targetAudience = targetAudienceFields;
        }
      }

      // Update workspace name
      let workspaceName = 'My Workspace';
      if (reviewedData.brandData?.brandName) {
        workspaceName = reviewedData.brandData.brandName;
      }

      await DatabaseService.updateWorkspace(workspaceId, {
        name: workspaceName,
        ...(reviewedData.branding?.logo ? { logoUrl: reviewedData.branding.logo } : {}),
      });

      // Save brand DNA
      const brandDnaRef = doc(db, 'brand_dna', workspaceId);
      await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true });

      console.log('[Brand Extraction] Brand DNA saved successfully');

      // Refresh workspace data
      await refreshData();

      // Clear extraction state
      setExtractedBrandData(null);
      setExtractionJobId(null);

      // Continue with onboarding
      await handleComplete();
    } catch (error) {
      console.error('[Brand Extraction] Error saving reviewed brand data:', error);
      toast.error('Failed to save brand information');
    }
  };

  const handleExtractBrandInfo = async (website?: string) => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:919',message:'handleExtractBrandInfo entry',data:{website,formDataWebsite:formData.website,workspaceId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
    // #endregion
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

    // Show full-screen loader during extraction
    console.log('[Brand Extraction] Starting extraction with loader');
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:967',message:'Before setIsExtracting(true)',data:{targetWorkspaceId,websiteToExtract},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H5'})}).catch(()=>{});
    // #endregion
    setIsExtracting(true);
    setExtractionProgress(10);
    setExtractionMessage('Starting extraction...');
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:972',message:'After setIsExtracting(true)',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H5'})}).catch(()=>{});
    // #endregion

    try {
      const token = await user.getIdToken();
      
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:979',message:'Before trigger-extraction API call',data:{targetWorkspaceId,websiteToExtract},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
      // #endregion
      // Use trigger-extraction API which handles Firestore progress tracking
      const triggerResponse = await fetch(`/api/workspace/${targetWorkspaceId}/trigger-extraction`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ 
          website: websiteToExtract.startsWith('http://') || websiteToExtract.startsWith('https://')
            ? websiteToExtract
            : `https://${websiteToExtract}`
        }),
      });

      if (!triggerResponse.ok) {
        throw new Error('Failed to trigger extraction');
      }

      const triggerResult = await triggerResponse.json();
      console.log('[Brand Extraction] Extraction triggered:', triggerResult);
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:1001',message:'After trigger-extraction API call',data:{triggerResult},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
      // #endregion

      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:1006',message:'Before creating extractionRef with static imports',data:{hasDb:!!db,hasDoc:!!doc,hasOnSnapshot:!!onSnapshot},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H3',runId:'post-fix'})}).catch(()=>{});
      // #endregion
      // Now listen to Firestore for progress updates (using static imports)
      const extractionRef = doc(db, 'brand_extractions', targetWorkspaceId);
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:1011',message:'After creating extractionRef',data:{extractionRefPath:`brand_extractions/${targetWorkspaceId}`},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H3',runId:'post-fix'})}).catch(()=>{});
      // #endregion
      
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:1020',message:'Before addJob for background tracking',data:{targetWorkspaceId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H2'})}).catch(()=>{});
      // #endregion
      // Add background job for UI tracking
      const jobId = addJob({
        type: 'brand-extraction',
        title: 'Extracting brand information',
        description: 'Starting...',
        progress: 10,
        workspaceId: targetWorkspaceId,
      });
      setExtractionJobId(jobId);
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:1031',message:'After addJob, before onSnapshot',data:{jobId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H2'})}).catch(()=>{});
      // #endregion

      return new Promise((resolve, reject) => {
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:1037',message:'Inside Promise, before onSnapshot call',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H5'})}).catch(()=>{});
        // #endregion
        const unsubscribe = onSnapshot(
          extractionRef,
          (docSnapshot) => {
            // #region agent log
            fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'onboarding/page.tsx:1044',message:'onSnapshot callback triggered',data:{exists:docSnapshot.exists()},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H5'})}).catch(()=>{});
            // #endregion
            if (!docSnapshot.exists()) {
              return;
            }

            const extractionData = docSnapshot.data();
            console.log('[Brand Extraction] Firestore update:', extractionData);

            // Update background job with Firestore progress
            if (extractionData.progress !== undefined) {
              updateJob(jobId, {
                progress: extractionData.progress,
                description: extractionData.message || 'Extracting...',
              });
              // Also update local state for the extraction flow component
              setExtractionProgress(extractionData.progress);
              setExtractionMessage(extractionData.message || 'Extracting...');
            }

            if (extractionData.status === 'completed') {
              unsubscribe();
              console.log('[Brand Extraction] Extraction completed');
              resolve(extractionData.data);
            } else if (extractionData.status === 'failed') {
              unsubscribe();
              console.error('[Brand Extraction] Extraction failed:', extractionData.error);
              reject(new Error(extractionData.error || 'Extraction failed'));
            }
          },
          (error) => {
            console.error('[Brand Extraction] Firestore listener error:', error);
            unsubscribe();
            reject(error);
          }
        );
      }).then((data) => {
        const extractionData = data as BrandExtraction['data'];
        // Data is from Firestore extraction result
        const brandingData = extractionData?.branding || null;
        const brandData = extractionData?.brandData || null;
        const targetAudienceData = extractionData?.targetAudience || null;
        const insights = extractionData?.insights || null;

        console.log('[Brand Extraction] Received data from Firestore:', {
          hasBranding: !!brandingData,
          hasBrandData: !!brandData,
          hasTargetAudience: !!targetAudienceData,
          hasInsights: !!insights,
        });

        // Ensure we have at least some data
        if (!brandingData && !brandData && !targetAudienceData) {
          updateJob(jobId, { 
            status: 'failed', 
            error: 'No brand information could be extracted',
            progress: 100 
          });
          throw new Error('No brand information could be extracted');
        }

        // Prepare data for review flow
        const reviewData: ExtractedBrandData = {
          branding: brandingData || undefined,
          brandData: brandData || undefined,
          targetAudience: targetAudienceData || undefined,
          insights: insights || undefined,
        };

        setExtractedBrandData(reviewData);

        // Mark job as complete
        updateJob(jobId, { 
          status: 'completed', 
          description: 'Brand extraction complete!',
          progress: 100 
        });

        // Stop extraction state to trigger review flow
        setIsExtracting(false);

        console.log('[Brand Extraction] Extraction flow completed successfully');

        // Don't save or redirect yet - let the review flow handle it
        return;
      });
    } catch (error) {
      console.error('[Brand Extraction] Error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Failed to extract brand information';
      
      toast.error(errorMessage);
      // Close loading modal and continue with onboarding
      setShowExtractionLoading(false);
      setIsExtracting(false);
      await handleComplete();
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
      
      // Step 6: Trigger Vertex AI Search datastore creation (non-blocking)
      console.log('[Onboarding] Triggering Vertex AI Search setup...');
      if (user) {
        const token = await user.getIdToken();
        // Fire and forget - don't wait for this to complete
        fetch(`/api/workspace/${finalWorkspaceId}/search/setup-from-onboarding`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        }).then(async (response) => {
          if (response.ok) {
            console.log('[Onboarding] ✅ Vertex AI Search setup initiated successfully');
          } else {
            const error = await response.json().catch(() => ({}));
            console.warn('[Onboarding] ⚠️ Vertex AI Search setup failed:', error);
          }
        }).catch((error) => {
          console.warn('[Onboarding] ⚠️ Error triggering Vertex AI Search setup:', error);
        });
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
      setUserLocalStorage('onboarding_return_step', '3');
      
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
    { number: 1, title: t('steps.step3.title') },
    { number: 2, title: t('steps.step2.title') },
    { number: 3, title: t('steps.step4.title') },
    { number: 4, title: t('steps.step5.title') },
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
        <div className={`flex-1 flex px-4 sm:px-6 md:px-12 pb-12 pt-6 md:pt-12 ${currentStep === 2 ? '' : 'items-center justify-center'}`}>
          <div className={`w-full ${currentStep === 4 ? 'max-w-7xl' : currentStep === 3 ? 'max-w-5xl' : currentStep === 2 ? '' : 'max-w-2xl'}`}>
            {/* Step 1: Website */}
            {currentStep === 1 && (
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

            {/* Step 2: Page Selection */}
            {currentStep === 2 && (
              <div className="animate-in fade-in duration-300 flex flex-col h-full">
                <h2 className="text-2xl md:text-3xl font-bold text-palette-cream mb-3">{t('steps.step2.title')}</h2>
                <p className="text-palette-cream/70 mb-6 text-sm md:text-base">
                  {t('steps.step2.description')}
                </p>

                {isLoadingPages ? (
                  <div className="flex flex-col items-center justify-center py-12">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-palette-gold mb-4"></div>
                    <p className="text-palette-cream/70">Loading pages from your website...</p>
                  </div>
                ) : pagesError ? (
                  <div className="bg-red-50 border-2 border-red-200 rounded-xl p-6 text-center">
                    <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-3" />
                    <p className="text-red-700 font-medium">{pagesError}</p>
                    <Button
                      onClick={handleMapWebsite}
                      className="mt-4 bg-red-500 hover:bg-red-600 text-white"
                    >
                      Try Again
                    </Button>
                  </div>
                ) : websitePages.length > 0 ? (
                  <div className="flex flex-col flex-1 min-h-0 space-y-4">
                    <div className="flex items-center justify-between bg-[#222222] border border-palette-cream/10 rounded-lg p-4 flex-shrink-0">
                      <div>
                        <p className="text-palette-cream font-medium">
                          {selectedPages.size} of {Math.min(websitePages.length, 20)} pages selected
                        </p>
                        <p className="text-palette-cream/60 text-sm">
                          Select up to 20 pages to include in your brand knowledge
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleSelectAll}
                          className="text-palette-cream hover:bg-palette-cream/10"
                        >
                          Select First 20
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleDeselectAll}
                          className="text-palette-cream hover:bg-palette-cream/10"
                        >
                          Deselect All
                        </Button>
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto space-y-1 bg-[#222222] border border-palette-cream/10 rounded-lg p-4 min-h-0">
                      <TreeNodeComponent node={buildTree(websitePages)} />
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-12 bg-[#222222] border border-palette-cream/10 rounded-lg">
                    <p className="text-palette-cream/70">No pages found</p>
                  </div>
                )}
              </div>
            )}

            {/* Step 3: Social Media Accounts */}
            {currentStep === 3 && (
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

            {/* Step 4: Choose Plan */}
            {currentStep === 4 && (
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
              {(currentStep === 1 || currentStep === 2 || currentStep === 3) && (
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

      {/* Brand Extraction Flow - Full-screen loader + review */}
      {(isExtracting || extractedBrandData) && workspaceId && (
        <BrandExtractionFlow
          jobId={extractionJobId || undefined}
          extractedData={extractedBrandData}
          isExtracting={isExtracting}
          progress={extractionProgress}
          message={extractionMessage}
          workspaceId={workspaceId}
          onSave={handleSaveReviewedBrandData}
        />
      )}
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