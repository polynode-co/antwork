'use client'

import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, useCallback, useRef } from 'react';
import { UserProfileUpdate } from '@/types/user';
import { DatabaseService } from '@/services/database-service';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import Image from 'next/image';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, doc, setDoc, Timestamp } from 'firebase/firestore';
import type { SocialAccount } from '@/types/database';
import { loadStripe } from '@stripe/stripe-js';
import { Elements } from '@stripe/react-stripe-js';
import { StripePaymentForm } from '@/components/forms/payment/stripe-payment-form';
import {
  ShoppingCart, 
  Users, 
  Briefcase, 
  UserCircle, 
  Store, 
  Megaphone, 
  GraduationCap, 
  HelpCircle,
  Radio,
  ChevronLeft,
  Check
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SocialIconButton } from '@/components/socials/social-icon-button';

const INDUSTRY_OPTIONS = [
  { id: 'ecommerce', label: 'eCommerce', icon: ShoppingCart },
  { id: 'agency', label: 'Agency', icon: Users },
  { id: 'saas', label: 'SaaS', icon: Briefcase },
  { id: 'content-creator', label: 'Content Creator', icon: UserCircle },
  { id: 'marketplace', label: 'Marketplace', icon: Store },
  { id: 'marketing', label: 'Marketing / Advertising', icon: Megaphone },
  { id: 'education', label: 'Education', icon: GraduationCap },
  { id: 'other', label: 'Other', icon: HelpCircle },
];

const REFERRAL_OPTIONS = [
  { id: 'social-media', label: 'Social Media' },
  { id: 'search-engine', label: 'Search Engine' },
  { id: 'friend', label: 'Friend or Colleague' },
  { id: 'blog', label: 'Blog or Article' },
  { id: 'podcast', label: 'Podcast' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'advertisement', label: 'Advertisement' },
  { id: 'other', label: 'Other' },
];


// Initialize Stripe
const stripePromise = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY!);

export default function OnboardingPage() {
  const { user, userProfile, updateUserProfile, refreshUserProfile } = useAuth();
  const { refreshData } = useWorkspace();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isRecoveryMode = searchParams.get('recovery') === 'true';
  const [currentStep, setCurrentStep] = useState(1);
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
    industry: '',
    referralSource: '',
    website: userProfile?.website || '',
  });

  const totalSteps = 5;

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

  // Check if returning from OAuth and restore step
  useEffect(() => {
    if (!user?.uid) return;
    
    const returnStep = getUserLocalStorage('onboarding_return_step');
    const success = searchParams.get('success');
    const error = searchParams.get('error');
    
    console.log('[Onboarding] OAuth callback check:', { success, error, returnStep });
    
    if (returnStep) {
      console.log('[Onboarding] Restoring to step:', returnStep);
      setCurrentStep(parseInt(returnStep));
      removeUserLocalStorage('onboarding_return_step');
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
        'threads_auth_failed': 'Failed to connect Threads. Please try again.',
        'threads_auth_invalid': 'Invalid Threads authentication. Please try again.',
        'token_exchange_failed': 'Failed to authenticate. Please try again.',
        'profile_fetch_failed': 'Failed to fetch profile information. Please try again.',
        'connection_failed': 'Failed to connect social account. Please try again.',
        'missing_parameters': 'Invalid connection request. Please try again.',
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
    console.log('[Onboarding] handleChange:', { field, value, currentStep, workspaceId });
    setFormData(prev => ({ ...prev, [field]: value }));
    
    // Auto-advance to next step for steps 1 and 2 with animation
    if (currentStep === 1 && field === 'industry' && value !== '') {
      console.log('[Onboarding] Saving industry:', value);
      // Save industry to brand_profiles immediately
      if (workspaceId) {
        try {
          const brandProfileRef = doc(db, 'brand_profiles', workspaceId);
          await setDoc(brandProfileRef, {
            industry: value,
            workspaceId: workspaceId,
            updatedAt: Timestamp.now()
          }, { merge: true });
          console.log('[Onboarding] Industry saved successfully');
        } catch (error) {
          console.error('Error saving industry:', error);
        }
      } else {
        console.log('[Onboarding] No workspaceId yet, will save industry later');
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
        return formData.industry !== '';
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
        
        // Save both industry and website to brand profile
        const brandProfileData: Record<string, string | Timestamp> = {
          workspaceId: newWorkspaceId,
          updatedAt: Timestamp.now()
        };
        
        // Only add fields that have values
        if (formData.industry) {
          brandProfileData.industry = formData.industry;
        }
        if (formData.website) {
          brandProfileData.website = formData.website;
        }
        
        console.log('[Onboarding] Saving brand profile data:', brandProfileData);
        const brandProfileRef = doc(db, 'brand_profiles', newWorkspaceId);
        await setDoc(brandProfileRef, brandProfileData, { merge: true });
        console.log('[Onboarding] Brand profile data saved successfully');
      } catch (error) {
        console.error('[Onboarding] Error creating workspace:', error);
        toast.error('Failed to create workspace. Please try again.');
        setIsCreatingWorkspace(false);
        return;
      } finally {
        setIsCreatingWorkspace(false);
      }
    } else if (currentStep === 3 && workspaceId) {
      // Save both industry and website when leaving step 3 if workspace already exists
      console.log('[Onboarding] Updating existing workspace brand profile');
      console.log('[Onboarding] Current formData:', formData);
      try {
        const brandProfileData: Record<string, string | Timestamp> = {
          workspaceId: workspaceId,
          updatedAt: Timestamp.now()
        };
        
        // Only add fields that have values
        if (formData.industry) {
          brandProfileData.industry = formData.industry;
        }
        if (formData.website) {
          brandProfileData.website = formData.website;
        }
        
        console.log('[Onboarding] Saving brand profile data:', brandProfileData);
        const brandProfileRef = doc(db, 'brand_profiles', workspaceId);
        await setDoc(brandProfileRef, brandProfileData, { merge: true });
        console.log('[Onboarding] Brand profile data saved successfully');
      } catch (error) {
        console.error('Error saving brand profile data:', error);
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
      toast.error('Please sign in to continue');
      return;
    }

    setSelectedPlan(plan);
    setIsLoadingPayment(true);

    try {
      // Get user token
      const token = await user.getIdToken();

      // Create SetupIntent
      const response = await fetch('/api/stripe/setup-intent', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      if (!response.ok) {
        throw new Error('Failed to initialize payment');
      }

      const data = await response.json();
      setClientSecret(data.clientSecret);
      setIsLoadingPayment(false);
      
      // Only open modal after we have the clientSecret
      setShowPaymentModal(true);
    } catch (error) {
      console.error('Error initializing payment:', error);
      toast.error('Failed to initialize payment. Please try again.');
      setIsLoadingPayment(false);
    }
  };

  const handlePaymentSuccess = async () => {
    setShowPaymentModal(false);
    
    // Refresh user profile to ensure paymentMethodCollected is updated
    // This prevents the payment guard from redirecting back to onboarding
    await refreshUserProfile();
    
    await handleComplete();
  };

  const handleComplete = async () => {
    if (!user?.uid) {
      toast.error('User not authenticated');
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
          toast.error('Failed to create workspace. Please try again.');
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
      const brandProfileData: Record<string, string | Timestamp> = {
        workspaceId: finalWorkspaceId,
        updatedAt: Timestamp.now()
      };
      
      // Only add industry and website if they have values
      if (formData.industry) {
        brandProfileData.industry = formData.industry;
      }
      if (formData.website) {
        brandProfileData.website = formData.website;
      }
      
      console.log('[Onboarding] Brand profile data to save:', brandProfileData);
      const brandProfileRef = doc(db, 'brand_profiles', finalWorkspaceId);
      await setDoc(brandProfileRef, brandProfileData, { merge: true });
      console.log('[Onboarding] Brand profile saved successfully');
      
      // Step 4: Refresh workspace context and verify
      console.log('[Onboarding] Refreshing workspace data...');
      await refreshData();
      
      // Verify workspace exists before redirecting
      const verifyWorkspace = await DatabaseService.getWorkspacesByUser(user.uid);
      console.log('[Onboarding] Verification: workspaces found:', verifyWorkspace.length);
      
      if (verifyWorkspace.length === 0) {
        console.error('[Onboarding] CRITICAL: No workspace found after creation attempt!');
        toast.error('Failed to create workspace. Please refresh and try again.');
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
      
      toast.success('Welcome to Antwork! 🎉');
      
      console.log('[Onboarding] Redirecting to workspace dashboard...');
      // Use replace instead of push to avoid back button issues
      router.replace(`/workspace/${finalWorkspaceId}/dashboard`);
    } catch (error) {
      console.error('[Onboarding] Error during onboarding completion:', error);
      toast.error('Failed to complete setup. Please try again.');
      isCompletingOnboarding.current = false;
    }
  };

  const handleConnectSocial = async (platform: 'twitter' | 'facebook' | 'instagram' | 'linkedin' | 'youtube') => {
    if (!user?.uid || !workspaceId) {
      toast.error('Please wait while we set up your workspace');
      return;
    }

    // Map platform names to API endpoints
    const platformMap: Record<string, string> = {
      twitter: 'x',
      facebook: 'facebook',
      instagram: 'threads', // Instagram uses Threads API
      linkedin: 'linkedin',
      youtube: 'youtube'
    };

    const apiPlatform = platformMap[platform];
    
    if (!apiPlatform) {
      toast.error(`${platform} connection coming soon!`);
      return;
    }

    if (apiPlatform === 'youtube') {
      toast.error('YouTube connection coming soon!');
      return;
    }

    try {
      // Store current step so we can return here after OAuth
      setUserLocalStorage('onboarding_return_step', '4');
      
      if (apiPlatform === 'threads') {
        const token = await user.getIdToken();
        const url = new URL(`/api/socials/threads`, window.location.origin);
        url.searchParams.set('token', token);
        url.searchParams.set('workspaceId', workspaceId);
        url.searchParams.set('userId', user.uid);
        url.searchParams.set('onboarding', 'true'); // Mark as onboarding flow
        window.location.href = url.toString();
      } else {
        const url = new URL(`/api/socials/${apiPlatform}`, window.location.origin);
        url.searchParams.set('workspaceId', workspaceId);
        url.searchParams.set('userId', user.uid);
        url.searchParams.set('onboarding', 'true'); // Mark as onboarding flow
        window.location.href = url.toString();
      }
    } catch (error) {
      console.error(`Error connecting ${platform}:`, error);
      toast.error(`Failed to connect ${platform}`);
    }
  };

  const getPlatformIcon = (platform: string) => {
    switch (platform) {
      case 'linkedin':
        return { icon: 'in', color: 'bg-[#0A66C2]' };
      case 'x':
        return { icon: '𝕏', color: 'bg-black' };
      case 'facebook':
        return { icon: 'f', color: 'bg-[#1877F2]' };
      case 'threads':
        return { icon: '@', color: 'bg-black' };
      default:
        return { icon: '?', color: 'bg-gray-500' };
    }
  };

  const getPlatformName = (platform: string) => {
    switch (platform) {
      case 'linkedin':
        return 'LinkedIn';
      case 'x':
        return 'X (Twitter)';
      case 'facebook':
        return 'Facebook';
      case 'threads':
        return 'Threads';
      default:
        return platform;
    }
  };

  if (!user || userProfile?.onboardingCompleted) {
    return <BrandedLoading message="Redirecting..." size="sm" />;
  }

  const steps = [
    { number: 1, title: 'What do you do?'},
    { number: 2, title: 'Where did you hear about Antwork?' },
    { number: 3, title: 'Add your website' },
    { number: 4, title: 'Add your social media accounts' },
    { number: 5, title: 'Pick a plan and start your trial' },
  ];

  return (
    <div className="min-h-screen flex bg-white">
      {/* Left Sidebar - Navy Blue with Progress */}
      <div className="w-[400px] bg-palette-navy text-white p-8 flex flex-col relative overflow-hidden">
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
                src="/logo.png" 
                alt="Antwork Logo" 
                width={48} 
                height={48}
                className="object-contain brightness-0 invert"
              />
            </div>
            <h1 className="text-3xl font-bold mb-2">Welcome to Antwork! 👋</h1>
            <p className="text-white/70 text-sm">
              Let&apos;s get your account set up in just a few quick steps. 
              You can always go back and change your answers later.
            </p>
          </div>

          {/* Setup Progress */}
          <div className="mb-6">
            <h3 className="text-sm font-semibold mb-4 text-white/90">Setup Progress</h3>
            <div className="space-y-3">
              {steps.map((step) => (
                <div 
                  key={step.number}
                  className={`flex items-center gap-3 transition-all cursor-pointer hover:bg-white/5 rounded-lg p-2 -mx-2 ${
                    currentStep === step.number ? 'bg-white/10' : ''
                  }`}
                  onClick={() => step.number < currentStep && setCurrentStep(step.number)}
                >
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                    currentStep === step.number 
                      ? 'bg-palette-gold text-palette-navy' 
                      : currentStep > step.number
                      ? 'bg-palette-gold/30 text-palette-gold'
                      : 'bg-white/10 text-white/50'
                  }`}>
                    {step.number}
                  </div>
                  <div className="flex-1">
                    <div className={`text-sm font-medium transition-all ${
                      currentStep === step.number 
                        ? 'text-white' 
                        : currentStep > step.number
                        ? 'text-white/80'
                        : 'text-white/50'
                    }`}>
                      {step.title}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Progress Bar */}
          <div className="mt-auto">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-white/70">Progress</span>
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

      {/* Right Content Area - White */}
      <div className="flex-1 flex flex-col">
        {/* User Avatar in Top Right */}
        <div className="flex justify-end p-6">
          <div className="w-10 h-10 rounded-full bg-palette-navy text-white flex items-center justify-center font-semibold text-sm">
            {user?.email?.[0].toUpperCase() || 'U'}
          </div>
        </div>

        {/* Main Content */}
        <div className="flex-1 flex items-center justify-center px-12 pb-12">
          <div className={`w-full ${currentStep === 5 ? 'max-w-7xl' : currentStep === 4 ? 'max-w-5xl' : 'max-w-2xl'}`}>
            {/* Step 1: What do you do? */}
            {currentStep === 1 && (
              <div className="animate-in fade-in duration-300">
                <h2 className="text-3xl font-bold text-palette-navy mb-3">What do you do?</h2>
                <p className="text-palette-navy/60 mb-8">
                  Please select the option that best describes you/your company and what it does.
                </p>
                
                <div className="grid grid-cols-2 gap-4">
                  {INDUSTRY_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    const isSelected = formData.industry === option.id;
                    return (
                      <button
                        key={option.id}
                        onClick={() => handleChange('industry', option.id)}
                        disabled={isTransitioning}
                        className={`flex items-center gap-3 p-4 rounded-lg border-2 transition-all text-left ${
                          isSelected && isTransitioning
                            ? 'animate-flash-gold'
                            : isSelected
                            ? 'border-palette-gold bg-palette-gold/5'
                            : 'border-gray-200 hover:border-gray-300 bg-white'
                        } ${isTransitioning ? 'pointer-events-none' : ''}`}
                      >
                        <Icon className={`w-5 h-5 ${
                          isSelected ? 'text-palette-navy' : 'text-gray-400'
                        }`} />
                        <span className={`font-medium ${
                          isSelected ? 'text-palette-navy' : 'text-gray-700'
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
                <h2 className="text-3xl font-bold text-palette-navy mb-3">Where did you hear about Antwork?</h2>
                <p className="text-palette-navy/60 mb-8">
                  Help us understand how you discovered us.
                </p>
                
                <div className="grid grid-cols-2 gap-4">
                  {REFERRAL_OPTIONS.map((option) => {
                    const isSelected = formData.referralSource === option.id;
                    return (
                      <button
                        key={option.id}
                        onClick={() => handleChange('referralSource', option.id)}
                        disabled={isTransitioning}
                        className={`flex items-center gap-3 p-4 rounded-lg border-2 transition-all text-left ${
                          isSelected && isTransitioning
                            ? 'animate-flash-gold'
                            : isSelected
                            ? 'border-palette-gold bg-palette-gold/5'
                            : 'border-gray-200 hover:border-gray-300 bg-white'
                        } ${isTransitioning ? 'pointer-events-none' : ''}`}
                      >
                        <Radio className={`w-5 h-5 ${
                          isSelected ? 'text-palette-navy' : 'text-gray-400'
                        }`} />
                        <span className={`font-medium ${
                          isSelected ? 'text-palette-navy' : 'text-gray-700'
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
                <h2 className="text-3xl font-bold text-palette-navy mb-3">Add your website</h2>
                <p className="text-palette-navy/60 mb-8">
                  Help us personalize your experience.
                </p>
                
                <div className="space-y-6 bg-white border border-gray-200 rounded-lg p-6">
                  <div className="space-y-2">
                    <Label htmlFor="website" className="text-sm font-medium text-palette-navy">
                      Website <span className="text-gray-400 text-xs">(optional)</span>
                    </Label>
                    <div className="relative">
                      <Input
                        id="website"
                        type="url"
                        placeholder="example.com"
                        value={formData.website}
                        onChange={(e) => handleChange('website', e.target.value)}
                        className="bg-white border-gray-300 focus:border-palette-gold focus:ring-palette-gold h-12 pl-[59px] text-base rounded-xl placeholder:text-gray-400"
                      />
                      <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center pointer-events-none">
                        <span className="text-gray-500 text-base">https://</span>
                      </div>
                      <button 
                        type="button"
                        className="absolute right-3 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-500 text-xs"
                        onClick={() => {
                          if (formData.website) {
                            window.open(formData.website.startsWith('http') ? formData.website : `https://${formData.website}`, '_blank');
                          }
                        }}
                        disabled={!formData.website}
                      >
                        ℹ
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Step 4: Social Media Accounts */}
            {currentStep === 4 && (
              <div className="animate-in fade-in duration-300">
                <div className="mb-6 p-4 bg-blue-50 border border-blue-200 rounded-lg">
                  <p className="text-sm text-blue-900">
                    💡 <strong>Tip:</strong> You can connect more social accounts later from your workspace settings.
                  </p>
                </div>

                <h2 className="text-3xl font-bold text-palette-navy mb-3">Connect your social accounts</h2>
                <p className="text-palette-navy/60 mb-8">
                  Click on a platform to connect your account
                </p>
                
                {/* Social Icon Buttons */}
                <div className="flex items-center gap-4 flex-wrap mb-8">
                  <SocialIconButton
                    platform="linkedin"
                    onConnect={() => handleConnectSocial('linkedin')}
                    disabled={!workspaceId || isCreatingWorkspace || loadingAccounts}
                  />
                  <SocialIconButton
                    platform="x"
                    onConnect={() => handleConnectSocial('twitter')}
                    disabled={!workspaceId || isCreatingWorkspace || loadingAccounts}
                  />
                  <SocialIconButton
                    platform="facebook"
                    onConnect={() => handleConnectSocial('facebook')}
                    disabled={!workspaceId || isCreatingWorkspace || loadingAccounts}
                  />
                  <SocialIconButton
                    platform="threads"
                    onConnect={() => handleConnectSocial('instagram')}
                    disabled={!workspaceId || isCreatingWorkspace || loadingAccounts}
                  />
                </div>

                {/* Connected Accounts */}
                {loadingAccounts ? (
                  <div className="flex items-center justify-center py-8">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-palette-navy"></div>
                  </div>
                ) : connectedAccounts.length > 0 ? (
                  <div>
                    <h3 className="text-lg font-semibold text-palette-navy mb-4">Connected Accounts</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {connectedAccounts.map((account) => {
                        const platformIcon = getPlatformIcon(account.platform);
                        const platformName = getPlatformName(account.platform);
                        
                        return (
                          <Card key={account.id} className="bg-white border-gray-300 shadow-sm">
                            <CardHeader className="pb-3">
                              <div className="flex items-center gap-3">
                                <div className={`w-10 h-10 rounded-lg ${platformIcon.color} flex items-center justify-center`}>
                                  <span className="text-white text-sm font-bold">{platformIcon.icon}</span>
                                </div>
                                <div>
                                  <CardTitle className="text-base text-palette-navy">{platformName}</CardTitle>
                                  <p className="text-xs text-gray-500">
                                    {account.accountType === 'organization' ? 'Company Page' : 
                                     account.accountType === 'page' ? 'Business Account' : 'Personal Account'}
                                  </p>
                                </div>
                              </div>
                            </CardHeader>
                            <CardContent className="pt-0">
                              <div className="flex items-center gap-3">
                                {account.profileImageUrl && (
                                  <Image
                                    src={account.profileImageUrl}
                                    alt={account.accountName}
                                    width={32}
                                    height={32}
                                    className="w-8 h-8 rounded-full"
                                  />
                                )}
                                <div className="flex-1 min-w-0">
                                  <p className="font-medium text-gray-900 text-sm truncate">{account.accountName}</p>
                                  <p className="text-xs text-gray-500 truncate">{account.accountHandle}</p>
                                </div>
                              </div>
                              <div className="text-xs text-gray-400 mt-3">
                                Connected {account.connectedAt?.toLocaleDateString()}
                              </div>
                            </CardContent>
                          </Card>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            )}

            {/* Step 5: Choose Plan */}
            {currentStep === 5 && (
              <div className="animate-in fade-in duration-300">
                <h2 className="text-3xl font-bold text-palette-navy mb-2">Start your free trial</h2>
                <p className="text-palette-navy/60 mb-8">
                  You&apos;ll get <strong>7 days for free</strong> - you can cancel anytime!
                </p>
                
                <div className="grid grid-cols-4 gap-4 mb-8">
                  {/* Creator Plan */}
                  <div className="p-6 rounded-xl border-2 transition-all bg-white border-gray-200 flex flex-col">
                    <div className="flex items-center gap-3 mb-4">
                      <div className="w-12 h-12 rounded-lg bg-pink-100 flex items-center justify-center">
                        <UserCircle className="w-6 h-6 text-pink-600" />
                      </div>
                      <div>
                        <h3 className="font-bold text-lg text-palette-navy">Creator</h3>
                        <p className="text-sm text-gray-500">Best for individual content creators</p>
                      </div>
                    </div>
                    <div className="text-3xl font-bold text-palette-navy mb-4">
                      €19 <span className="text-sm font-normal text-gray-500">/month</span>
                    </div>
                    <ul className="space-y-2 text-sm text-gray-600 mb-6">
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-palette-gold" />
                        <span>4 social accounts</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-palette-gold" />
                        <span>Posting plan</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-palette-gold" />
                        <span>Analytics</span>
                      </li>
                    </ul>
                    <Button
                      onClick={() => handleStartTrial('creator')}
                      disabled={isLoadingPayment}
                      className="w-full bg-palette-navy text-white hover:bg-palette-navy/90 mt-auto disabled:opacity-50"
                    >
                      {isLoadingPayment && selectedPlan === 'creator' ? 'Loading...' : 'Start free trial'}
                    </Button>
                  </div>

                  {/* Brand Plan */}
                  <div className="p-6 rounded-xl border-2 transition-all bg-white border-gray-200 flex flex-col">
                    <div className="flex items-center gap-3 mb-4">
                      <div className="w-12 h-12 rounded-lg bg-red-100 flex items-center justify-center">
                        <Store className="w-6 h-6 text-red-600" />
                      </div>
                      <div>
                        <h3 className="font-bold text-lg text-palette-navy">Brand</h3>
                        <p className="text-sm text-gray-500">Best for startups and small brands</p>
                      </div>
                    </div>
                    <div className="text-3xl font-bold text-palette-navy mb-4">
                      €29 <span className="text-sm font-normal text-gray-500">/month</span>
                    </div>
                    <ul className="space-y-2 text-sm text-gray-600 mb-6">
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-palette-gold" />
                        <span>10 social accounts</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-palette-gold" />
                        <span>5 workspaces</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-palette-gold" />
                        <span>AI content generation</span>
                      </li>
                    </ul>
                    <Button
                      onClick={() => handleStartTrial('brand')}
                      disabled={isLoadingPayment}
                      className="w-full bg-palette-navy text-white hover:bg-palette-navy/90 mt-auto disabled:opacity-50"
                    >
                      {isLoadingPayment && selectedPlan === 'brand' ? 'Loading...' : 'Start free trial'}
                    </Button>
                  </div>

                  {/* Business Plan - Highlighted */}
                  <div className="p-6 rounded-xl border-2 transition-all border-palette-blue bg-palette-blue relative flex flex-col">
                    <div className="absolute -top-3 right-4 bg-palette-gold text-palette-navy text-xs font-bold px-3 py-1 rounded-full">
                      POPULAR
                    </div>
                    <div className="flex items-center gap-3 mb-4">
                      <div className="w-12 h-12 rounded-lg bg-white flex items-center justify-center">
                        <Briefcase className="w-6 h-6 text-palette-blue" />
                      </div>
                      <div>
                        <h3 className="font-bold text-lg text-white">Business</h3>
                        <p className="text-sm text-white/80">Best for businesses and organizations</p>
                      </div>
                    </div>
                    <div className="text-3xl font-bold mb-4 text-white">
                      €99 <span className="text-sm font-normal text-white/70">/month</span>
                    </div>
                    <ul className="space-y-2 text-sm text-white/90 mb-6">
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-white" />
                        <span>100 social accounts</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-white" />
                        <span>50 workspaces</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-white" />
                        <span>Priority support</span>
                      </li>
                    </ul>
                    <Button
                      onClick={() => handleStartTrial('business')}
                      disabled={isLoadingPayment}
                      className="w-full bg-white text-palette-blue hover:bg-white/90 mt-auto font-semibold disabled:opacity-50"
                    >
                      {isLoadingPayment && selectedPlan === 'business' ? 'Loading...' : 'Start free trial'}
                    </Button>
                  </div>

                  {/* Agency Plan */}
                  <div className="p-6 rounded-xl border-2 transition-all bg-white border-gray-200 flex flex-col">
                    <div className="flex items-center gap-3 mb-4">
                      <div className="w-12 h-12 rounded-lg bg-green-100 flex items-center justify-center">
                        <Users className="w-6 h-6 text-green-600" />
                      </div>
                      <div>
                        <h3 className="font-bold text-lg text-palette-navy">Agency</h3>
                        <p className="text-sm text-gray-500">Best for agencies with multiple clients</p>
                      </div>
                    </div>
                    <div className="text-3xl font-bold text-palette-navy mb-4">
                      €299 <span className="text-sm font-normal text-gray-500">/month</span>
                    </div>
                    <ul className="space-y-2 text-sm text-gray-600 mb-6">
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-palette-gold" />
                        <span>∞ social accounts</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-palette-gold" />
                        <span>∞ workspaces</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-palette-gold" />
                        <span>White Label</span>
                      </li>
                    </ul>
                    <Button
                      onClick={() => handleStartTrial('agency')}
                      disabled={isLoadingPayment}
                      className="w-full bg-palette-navy text-white hover:bg-palette-navy/90 mt-auto disabled:opacity-50"
                    >
                      {isLoadingPayment && selectedPlan === 'agency' ? 'Loading...' : 'Start free trial'}
                    </Button>
                  </div>
                </div>

                {/* Detailed Comparison Table */}
                <div className="mt-12">
                    <h3 className="text-2xl font-bold text-palette-navy mb-6">All features</h3>
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse">
                        <thead>
                          <tr className="border-b-2 border-gray-200">
                            <th className="text-left py-4 px-4 font-semibold text-palette-navy"></th>
                            <th className="text-center py-4 px-4 font-semibold text-palette-navy">Creator</th>
                            <th className="text-center py-4 px-4 font-semibold text-palette-navy">Brand</th>
                            <th className="text-center py-4 px-4 font-semibold text-palette-navy bg-palette-blue/5">Business</th>
                            <th className="text-center py-4 px-4 font-semibold text-palette-navy">Agency</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr className="border-b border-gray-200">
                            <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">Social accounts</td>
                          </tr>
                          <tr className="border-b border-gray-100">
                            <td className="py-3 px-4 text-gray-600">Allowed social accounts</td>
                            <td className="text-center py-3 px-4">4</td>
                            <td className="text-center py-3 px-4">10</td>
                            <td className="text-center py-3 px-4 bg-palette-blue/5">100</td>
                            <td className="text-center py-3 px-4">500</td>
                          </tr>
                          <tr className="border-b border-gray-100">
                            <td className="py-3 px-4 text-gray-600">Social platforms</td>
                            <td className="text-center py-3 px-4">All</td>
                            <td className="text-center py-3 px-4">All</td>
                            <td className="text-center py-3 px-4 bg-palette-blue/5">All</td>
                            <td className="text-center py-3 px-4">All</td>
                          </tr>
                          <tr className="border-b border-gray-200">
                            <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">Scheduling</td>
                          </tr>
                          <tr className="border-b border-gray-100">
                            <td className="py-3 px-4 text-gray-600">Schedule into the future</td>
                            <td className="text-center py-3 px-4">14 days</td>
                            <td className="text-center py-3 px-4">60 days</td>
                            <td className="text-center py-3 px-4 bg-palette-blue/5">Unlimited</td>
                            <td className="text-center py-3 px-4">Unlimited</td>
                          </tr>
                          <tr className="border-b border-gray-100">
                            <td className="py-3 px-4 text-gray-600">Scheduled posts</td>
                            <td className="text-center py-3 px-4">30</td>
                            <td className="text-center py-3 px-4">500</td>
                            <td className="text-center py-3 px-4 bg-palette-blue/5">Unlimited</td>
                            <td className="text-center py-3 px-4">Unlimited</td>
                          </tr>
                          <tr className="border-b border-gray-200">
                            <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">AI</td>
                          </tr>
                          <tr className="border-b border-gray-100">
                            <td className="py-3 px-4 text-gray-600">AI Writing Assistant</td>
                            <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
                            <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
                            <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
                            <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
                          </tr>
                          <tr className="border-b border-gray-100">
                            <td className="py-3 px-4 text-gray-600">AI credits</td>
                            <td className="text-center py-3 px-4">2,500</td>
                            <td className="text-center py-3 px-4">10,000</td>
                            <td className="text-center py-3 px-4 bg-palette-blue/5">50,000</td>
                            <td className="text-center py-3 px-4">100,000</td>
                          </tr>
                          <tr className="border-b border-gray-200">
                            <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">Collaboration</td>
                          </tr>
                          <tr className="border-b border-gray-100">
                            <td className="py-3 px-4 text-gray-600">Workspaces</td>
                            <td className="text-center py-3 px-4">—</td>
                            <td className="text-center py-3 px-4">5</td>
                            <td className="text-center py-3 px-4 bg-palette-blue/5">50</td>
                            <td className="text-center py-3 px-4">100</td>
                          </tr>
                          <tr className="border-b border-gray-100">
                            <td className="py-3 px-4 text-gray-600">Team members</td>
                            <td className="text-center py-3 px-4">—</td>
                            <td className="text-center py-3 px-4">5 / workspace</td>
                            <td className="text-center py-3 px-4 bg-palette-blue/5">20 / workspace</td>
                            <td className="text-center py-3 px-4">20 / workspace</td>
                          </tr>
                          <tr className="border-b border-gray-200">
                            <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">Advanced</td>
                          </tr>
                          <tr className="border-b border-gray-100">
                            <td className="py-3 px-4 text-gray-600">White Label</td>
                            <td className="text-center py-3 px-4">—</td>
                            <td className="text-center py-3 px-4">—</td>
                            <td className="text-center py-3 px-4 bg-palette-blue/5">—</td>
                            <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
                          </tr>
                          <tr className="border-b border-gray-200">
                            <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">Support</td>
                          </tr>
                          <tr className="border-b border-gray-100">
                            <td className="py-3 px-4 text-gray-600">Priority</td>
                            <td className="text-center py-3 px-4 text-gray-500">Medium</td>
                            <td className="text-center py-3 px-4 text-gray-500">High</td>
                            <td className="text-center py-3 px-4 bg-palette-blue/5 text-gray-700">Highest</td>
                            <td className="text-center py-3 px-4 text-gray-700">Highest</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                </div>
              </div>
            )}

            {/* Payment Modal */}
            <Dialog open={showPaymentModal} onOpenChange={setShowPaymentModal}>
              <DialogContent className="sm:max-w-7xl bg-white" onInteractOutside={(e) => e.preventDefault()}>
                <DialogHeader>
                  <DialogTitle className="text-2xl font-bold text-palette-navy">Payment details</DialogTitle>
                </DialogHeader>
                <div className="py-6">
                  <div className="grid grid-cols-[1.5fr_1fr] gap-12">
                    {/* Left Column - Payment Form */}
                    <div>
                      {clientSecret && (
                        <Elements
                          stripe={stripePromise}
                          options={{
                            clientSecret,
                            appearance: {
                              theme: 'stripe',
                              variables: {
                                colorPrimary: '#0F4A8A',
                                colorBackground: '#ffffff',
                                colorText: '#1f2937',
                                colorDanger: '#ef4444',
                                fontFamily: 'system-ui, sans-serif',
                                spacingUnit: '4px',
                                borderRadius: '12px',
                              },
                            },
                          }}
                        >
                          <StripePaymentForm
                            selectedPlan={selectedPlan}
                            onSuccess={handlePaymentSuccess}
                            onCancel={() => setShowPaymentModal(false)}
                          />
                        </Elements>
                      )}
                    </div>

                    {/* Right Column - Plan Summary */}
                    <div className="border-l pl-8">
                      <div className="space-y-6">
                        <div>
                          <h3 className="text-sm font-medium text-gray-500 mb-1">
                            Try FeedHive - <span className="capitalize">{selectedPlan}</span>
                          </h3>
                          <p className="text-4xl font-bold text-palette-navy mb-2">
                            7 days for free
                          </p>
                          <p className="text-lg text-gray-600">
                            Then €{selectedPlan === 'creator' ? '19.00' : selectedPlan === 'brand' ? '29.00' : selectedPlan === 'business' ? '99.00' : '299.00'} / month
                          </p>
                        </div>

                        <div className="flex items-center gap-3 py-4 border-y">
                          {selectedPlan === 'creator' && (
                            <div className="w-10 h-10 rounded-lg bg-pink-100 flex items-center justify-center">
                              <UserCircle className="w-5 h-5 text-pink-600" />
                            </div>
                          )}
                          {selectedPlan === 'brand' && (
                            <div className="w-10 h-10 rounded-lg bg-red-100 flex items-center justify-center">
                              <Store className="w-5 h-5 text-red-600" />
                            </div>
                          )}
                          {selectedPlan === 'business' && (
                            <div className="w-10 h-10 rounded-lg bg-blue-100 flex items-center justify-center">
                              <Briefcase className="w-5 h-5 text-palette-blue" />
                            </div>
                          )}
                          {selectedPlan === 'agency' && (
                            <div className="w-10 h-10 rounded-lg bg-green-100 flex items-center justify-center">
                              <Users className="w-5 h-5 text-green-600" />
                            </div>
                          )}
                          <span className="font-semibold text-lg text-palette-navy capitalize">{selectedPlan}</span>
                        </div>

                        <div className="space-y-3">
                          <div className="flex justify-between">
                            <span className="text-gray-600">Subtotal</span>
                            <span className="font-semibold text-palette-navy">€{selectedPlan === 'creator' ? '19.00' : selectedPlan === 'brand' ? '29.00' : selectedPlan === 'business' ? '99.00' : '299.00'}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-600">Total after trial</span>
                            <span className="font-semibold text-palette-navy">€{selectedPlan === 'creator' ? '19.00' : selectedPlan === 'brand' ? '29.00' : selectedPlan === 'business' ? '99.00' : '299.00'}</span>
                          </div>
                          <div className="flex justify-between text-lg font-bold pt-3 border-t">
                            <span className="text-palette-navy">Total due today</span>
                            <span className="text-palette-navy">€0.00</span>
                          </div>
                        </div>

                        <div className="pt-4">
                          <button className="text-sm text-gray-600 hover:text-gray-900 flex items-center gap-2">
                            <span>Enter Promo Code</span>
                            <ChevronLeft className="w-4 h-4 rotate-[-90deg]" />
                          </button>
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
        <div className="border-t border-gray-200 bg-white px-12 py-6">
          <div className="max-w-2xl mx-auto flex items-center justify-between">
            <div>
              {currentStep > 1 && (
                <Button
                  variant="ghost"
                  onClick={handleBack}
                  className="text-palette-navy hover:bg-gray-100 gap-2"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Back
                </Button>
              )}
            </div>

            <div className="flex items-center gap-3">
              {currentStep === 4 && (
                <Button
                  variant="ghost"
                  onClick={handleSkip}
                  className="text-palette-navy/60 hover:bg-gray-100"
                >
                  Skip
                </Button>
              )}
              
              {/* Only show Continue button for steps 3 and 4 (steps 1 and 2 auto-advance, step 5 has plan buttons) */}
              {currentStep >= 3 && currentStep < totalSteps && (
                <Button
                  onClick={handleNext}
                  disabled={!canProceedStep() || isCreatingWorkspace}
                  className="bg-palette-gold text-palette-navy hover:bg-palette-gold/90 px-8 font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isCreatingWorkspace ? 'Creating workspace...' : 'Continue'}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
} 