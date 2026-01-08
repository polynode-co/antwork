'use client'

import { useAuth } from '@/components/auth/auth-context';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import React, { useEffect, useState, useRef } from 'react';
import { db } from '@/lib/firebase';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import type { BrandDNA } from '@/types/database';
import { Button } from '@/components/ui/button';
import { Globe, Sparkles, ChevronRight, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { DatabaseService } from '@/services/database-service';
import { useWorkspace } from '@/contexts/workspace-context';
import Image from 'next/image';
import { BrandIdentityStep } from '@/components/forms/brand-dna/brand-identity-step';
import { 
  ToneOfVoiceStep, 
  TargetAudienceStep, 
  ContentGuidelinesStep,
  type ContentGuidelinesStepData 
} from '@/components/forms/brand-dna/content-guidelines-steps';

// No longer need ExtractedBrandData - using BrandDNA interface from database types

type SetupStep = 'loading' | 'brand-review' | 'content-tone' | 'content-audience' | 'content-guidelines' | 'complete';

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
  const { user } = useAuth();
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const { refreshData } = useWorkspace();
  const workspaceId = params.workspaceId as string;
  const fromOnboarding = searchParams.get('from') === 'onboarding';

  const [currentStep, setCurrentStep] = useState<SetupStep>('loading');
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('Starting...');
  const [brandDna, setBrandDna] = useState<BrandDNA | null>(null);
  const [website, setWebsite] = useState<string>('');
  const [extractionAttempted, setExtractionAttempted] = useState(false);
  const [contentGuidelinesSuggestions, setContentGuidelinesSuggestions] = useState<Partial<ContentGuidelinesStepData> | null>(null);
  const [contentGuidelinesData, setContentGuidelinesData] = useState<ContentGuidelinesStepData>({
    toneOfVoice: [],
    doNotMention: '',
    targetAudience: [],
  });
  
  // Ref to prevent duplicate extraction calls (React Strict Mode runs effects twice)
  const extractionInProgress = useRef(false);


  // Load existing brand data from Brand DNA
  useEffect(() => {
    if (!user || !workspaceId) return;

    const loadBrandData = async () => {
      let websiteFromDb = '';
      
      try {
        setMessage('Loading brand information...');
        setProgress(30);

        // Get brand DNA with extracted data
        const brandDnaRef = doc(db, 'brand_dna', workspaceId);
        const brandDnaSnap = await getDoc(brandDnaRef);
        
        if (!brandDnaSnap.exists()) {
          toast.error('Workspace not found');
          router.push('/home');
          return;
        }

        const brandData = brandDnaSnap.data();
        websiteFromDb = brandData?.brandIdentity?.website?.trim() || '';

        if (!websiteFromDb) {
          toast.error('No website configured for this workspace');
          router.push(`/workspace/${workspaceId}/dashboard`);
          return;
        }

        setWebsite(websiteFromDb);
        setProgress(50);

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
            contentGuidelines: {}
          };
          
          console.log('[Brand Setup] Loaded brand DNA:', {
            hasLogo: !!existingBranding?.logo,
            logoUrl: existingBranding?.logo,
            brandName: existingBrandName,
            hasColors: !!existingBranding?.colors,
            colors: existingBranding?.colors,
            hasTypography: !!existingBranding?.typography,
            typography: existingBranding?.typography,
          });
          
          setBrandDna(loadedBrandDna);
          
          setProgress(100);
          setCurrentStep('brand-review');
        } else {
          // No brand data yet - trigger extraction client-side as fallback
          // Prevent duplicate extraction calls (React Strict Mode runs effects twice)
          if (extractionInProgress.current || extractionAttempted) {
            console.log('[Brand Setup] Extraction already in progress or attempted, skipping duplicate call');
            return;
          }
          
          extractionInProgress.current = true;
          setExtractionAttempted(true);
          console.log('[Brand Setup] No brand data found - triggering extraction');
          setMessage('Extracting brand data...');
          setProgress(50);
          
          // Trigger brand setup initialization
          const token = await user.getIdToken();
        
          try {
            const response = await fetch(`/api/workspace/${workspaceId}/brand-setup/initialize`, {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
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
              
              // Store content guidelines suggestions if available
              if (result.data.contentGuidelinesSuggestions) {
                const suggestions = result.data.contentGuidelinesSuggestions;
                setContentGuidelinesSuggestions({
                  toneOfVoice: Array.isArray(suggestions.toneOfVoice) ? suggestions.toneOfVoice : [],
                  targetAudience: Array.isArray(suggestions.targetAudience) ? suggestions.targetAudience : [],
                  doNotMention: suggestions.doNotMention || '',
                });
              }
              
              // AI selection happens in background during setup-from-onboarding
              
              setProgress(100);
              setCurrentStep('brand-review');
            }
          } catch (error) {
            console.error('[Brand Setup] Extraction error:', error);
            toast.error('Failed to extract brand data. You can add it manually.');
            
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
            setCurrentStep('brand-review');
          } finally {
            extractionInProgress.current = false;
          }
        }

      } catch (error) {
        console.error('[Brand Setup] Error loading data:', error);
        toast.error('Failed to load brand data.');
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
        setCurrentStep('brand-review');
      }
    };

    loadBrandData();
    
    return () => {
      // Reset extraction flag on cleanup
      extractionInProgress.current = false;
    };
  }, [user, workspaceId, router, website, extractionAttempted]);

  // Removed: mapWebsite function (no longer needed - AI handles page selection in background)


  const handleBrandReviewSave = async () => {
    if (!workspaceId || !user || !brandDna) {
      console.error('[Brand Setup] Missing workspace ID, user, or brand data');
      setCurrentStep('content-guidelines');
      return;
    }

    // Validate required fields
    if (!brandDna.brandIdentity?.brandName || brandDna.brandIdentity.brandName.trim() === '') {
      toast.error('Please enter your brand name');
      return;
    }

    try {
      console.log('[Brand Setup] Saving reviewed brand data...');

      // Update workspace name
      const workspaceName = brandDna.brandIdentity.brandName || 'My Workspace';

      await DatabaseService.updateWorkspace(workspaceId, {
        name: workspaceName,
        ...(brandDna.brandIdentity?.branding?.logo ? { logoUrl: brandDna.brandIdentity.branding.logo } : {}),
      });

      // Save brand DNA
      const brandDnaRef = doc(db, 'brand_dna', workspaceId);
      await setDoc(brandDnaRef, brandDna as unknown as Record<string, unknown>, { merge: true });

      console.log('[Brand Setup] Brand DNA saved successfully');
      await refreshData();

      // Move to first content guidelines step
      setCurrentStep('content-tone');
    } catch (error) {
      console.error('[Brand Setup] Error saving brand data:', error);
      toast.warning('Brand information may not have saved completely.');
      // Continue to content guidelines anyway
      setCurrentStep('content-guidelines');
    }
  };


  // Initialize content guidelines data from brand DNA or suggestions
  React.useEffect(() => {
    if (brandDna?.contentGuidelines) {
      const parseValues = (value: string | string[] | undefined): string[] => {
        if (!value) return []
        if (Array.isArray(value)) return value
        return value.split(',').map(v => v.trim()).filter(v => v)
      }
      
      setContentGuidelinesData({
        toneOfVoice: parseValues(brandDna.contentGuidelines.toneOfVoice),
        doNotMention: brandDna.contentGuidelines.doNotMention || '',
        targetAudience: parseValues(brandDna.contentGuidelines.targetAudience),
      });
    } else if (contentGuidelinesSuggestions) {
      // Use suggestions if brand DNA doesn't have content guidelines yet
      setContentGuidelinesData({
        toneOfVoice: contentGuidelinesSuggestions.toneOfVoice || [],
        doNotMention: contentGuidelinesSuggestions.doNotMention || '',
        targetAudience: contentGuidelinesSuggestions.targetAudience || [],
      });
    }
  }, [brandDna, contentGuidelinesSuggestions]);

  const handleContentGuidelinesStepChange = (updates: Partial<ContentGuidelinesStepData>) => {
    setContentGuidelinesData(prev => ({ ...prev, ...updates }));
  };

  const handleContentGuidelinesStepNext = () => {
    if (currentStep === 'content-tone') {
      setCurrentStep('content-audience');
    } else if (currentStep === 'content-audience') {
      setCurrentStep('content-guidelines');
    }
  };

  const handleContentGuidelinesStepBack = () => {
    if (currentStep === 'content-guidelines') {
      setCurrentStep('content-audience');
    } else if (currentStep === 'content-audience') {
      setCurrentStep('content-tone');
    } else if (currentStep === 'content-tone') {
      setCurrentStep('brand-review');
    }
  };

  const handleContentGuidelinesSave = async () => {
    if (!workspaceId || !user || !brandDna) {
      console.error('[Brand Setup] Missing workspace ID, user, or brand data');
      handleComplete();
      return;
    }

    try {
      console.log('[Brand Setup] Saving content guidelines...');

      // Build content guidelines from step data
      const contentGuidelines: Partial<BrandDNA['contentGuidelines']> = {};
      
      if (contentGuidelinesData.toneOfVoice && contentGuidelinesData.toneOfVoice.length > 0) {
        contentGuidelines.toneOfVoice = contentGuidelinesData.toneOfVoice;
      }
      
      if (contentGuidelinesData.targetAudience && contentGuidelinesData.targetAudience.length > 0) {
        contentGuidelines.targetAudience = contentGuidelinesData.targetAudience;
      }
      
      if (contentGuidelinesData.doNotMention && contentGuidelinesData.doNotMention.trim()) {
        contentGuidelines.doNotMention = contentGuidelinesData.doNotMention.trim();
      }

      // Save brand DNA with content guidelines
      const cleanedBrandDna = {
        ...brandDna,
        contentGuidelines: Object.fromEntries(
          Object.entries(contentGuidelines).filter(([, value]) => value !== undefined)
        )
      }
      
      const brandDnaRef = doc(db, 'brand_dna', workspaceId);
      await setDoc(brandDnaRef, cleanedBrandDna as unknown as Record<string, unknown>, { merge: true });

      console.log('[Brand Setup] Content guidelines saved successfully');

      // Trigger datastore creation in the background (fire-and-forget)
      // Don't wait for it - let it complete asynchronously
      const token = await user.getIdToken();
      
      fetch(`/api/workspace/${workspaceId}/search/setup-from-onboarding`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      })
        .then(async (response) => {
          if (response.ok) {
            console.log('[Brand Setup] ✅ Knowledge base creation completed in background');
          } else {
            console.warn('[Brand Setup] ⚠️ Background knowledge base creation failed');
          }
        })
        .catch((error) => {
          console.error('[Brand Setup] Error during background datastore creation:', error);
        });

      console.log('[Brand Setup] Datastore creation triggered in background');
      
      // Show success message and complete immediately
      toast.success('Brand setup complete! Your knowledge base is being created in the background.');
      
      // Complete setup - redirect to dashboard
      // The datastore will be ready in a few seconds
      handleComplete();
    } catch (error) {
      console.error('[Brand Setup] Error saving content guidelines:', error);
      toast.error('Failed to save content guidelines. Please try again.');
    }
  };

  // Removed: All page selection handlers (no longer needed - AI handles this automatically in background)

  // Removed: Check datastore useEffect (page-selection step no longer exists)

  const handleComplete = () => {
    setCurrentStep('complete');
    
    // Redirect based on where we came from
    if (fromOnboarding) {
      // If from onboarding, redirect to dashboard
      router.push(`/workspace/${workspaceId}/dashboard`);
    } else {
      // If from create workspace, redirect to dashboard
      router.push(`/workspace/${workspaceId}/dashboard`);
    }
  };

  // Define steps for sidebar
  const setupSteps = [
    { number: 1, title: 'Review Your Brand', step: 'brand-review' as SetupStep },
    { number: 2, title: 'Tone of Voice', step: 'content-tone' as SetupStep },
    { number: 3, title: 'Target Audience', step: 'content-audience' as SetupStep },
    { number: 4, title: 'Content Guidelines', step: 'content-guidelines' as SetupStep },
  ];

  const getCurrentStepNumber = () => {
    switch (currentStep) {
      case 'brand-review': return 1;
      case 'content-tone': return 2;
      case 'content-audience': return 3;
      case 'content-guidelines': return 4;
      case 'complete': return 4;
      default: return 0;
    }
  };

  if (!user) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#222222] overflow-y-auto">
      {/* Loading Step */}
      {currentStep === 'loading' && (
        <div className="min-h-screen flex items-center justify-center bg-[#222222]">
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
              Setting Up Your Workspace
            </h2>
            
            {/* Status Message */}
            <p className="text-palette-orange/80 text-center mb-8 min-h-[24px]">
              {message}
            </p>

            {/* Progress Bar */}
            <div className="w-full mb-8">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-white/60">Progress</span>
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
                  {progress >= 10 ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <div className="w-3 h-3 border-2 border-white/40 border-t-transparent rounded-full animate-spin" />
                  )}
                </div>
                <span className="text-sm text-white/90 font-medium">
                  Loading workspace information
                </span>
              </div>

              <div className={`flex items-center gap-3 p-3 rounded-lg ${progress >= 100 ? 'bg-green-500/10 border border-green-500/30' : progress >= 50 ? 'bg-palette-orange/10 border border-palette-orange/30' : 'bg-white/5 border border-white/10'}`}>
                <div className={`flex items-center justify-center w-6 h-6 rounded-full ${progress >= 100 ? 'bg-green-500/20 text-green-500' : progress >= 50 ? 'bg-palette-orange/20 text-palette-orange' : 'bg-white/10 text-white/40'}`}>
                  {progress >= 100 ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : progress >= 50 ? (
                    <div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                </div>
                <span className="text-sm text-white/90 font-medium">
                  Extracting brand data
                </span>
              </div>
            </div>

            {/* Hint */}
            <p className="text-white/40 text-xs text-center mt-8">
              This usually takes 30-40 seconds
            </p>
          </div>
        </div>
      )}

      {/* Removed: Datastore Creation Loading Step - now happens in background */}

      {/* Brand Review Step */}
      {currentStep === 'brand-review' && brandDna && (
        <div className="min-h-screen flex flex-col md:flex-row bg-[#222222]">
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
                <h1 className="text-3xl font-bold mb-2">Brand Setup</h1>
                <p className="text-white/70 text-sm">
                  Let&apos;s configure your brand identity and knowledge base
                </p>
              </div>

              {/* Setup Progress */}
              <div className="mb-6">
                <h3 className="text-sm font-semibold mb-4 text-white/90">Setup Progress</h3>
                <div className="space-y-3">
                  {setupSteps.map((step) => {
                    const isCurrent = currentStep === step.step;
                    const isCompleted = getCurrentStepNumber() > step.number;
                    const canNavigate = isCompleted || isCurrent;
                    
                    // Allow navigation to content steps if brand review is completed
                    const isContentStep = step.step === 'content-tone' || step.step === 'content-audience' || step.step === 'content-guidelines';
                    const canNavigateToContent = isContentStep && (getCurrentStepNumber() >= 2 || currentStep === 'brand-review');
                    
                    return (
                      <button
                        key={step.number}
                        onClick={() => {
                          if (canNavigate || canNavigateToContent) {
                            setCurrentStep(step.step);
                          }
                        }}
                        disabled={!canNavigate && !canNavigateToContent}
                        className={`w-full flex items-center gap-3 transition-all rounded-lg p-2 -mx-2 ${
                          isCurrent 
                            ? 'bg-white/10' 
                            : (canNavigate || canNavigateToContent)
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
                <h1 className="text-lg font-bold">Brand Setup</h1>
                <p className="text-xs text-white/70">
                  Step {getCurrentStepNumber()} of {setupSteps.length}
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
          <div className="flex-1 flex flex-col min-h-screen bg-[#222222]">
            <div className="flex-1 px-4 sm:px-6 md:px-12 pt-6 md:pt-12 overflow-y-auto">
              <div className="max-w-3xl mx-auto pb-8">
                <div className="mb-8 text-center">
                  <h2 className="text-3xl font-bold text-white mb-2">
                    Review Your Brand
                  </h2>
                  <p className="text-gray-400">
                    {brandDna.brandIdentity?.branding?.logo || brandDna.brandIdentity?.branding?.colors || brandDna.brandIdentity?.brandName
                      ? "We've extracted information from your website. Review and edit as needed."
                      : "We couldn't extract all details automatically. Please fill in your brand information below."}
                  </p>
                </div>
                
                <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl overflow-hidden border border-gray-200 dark:border-gray-700 p-8">
                  <BrandIdentityStep
                    brandDna={brandDna}
                    onDataChange={setBrandDna}
                    workspaceId={workspaceId}
                    disableAutosave={true}
                          />
                        </div>
                            </div>

                          </div>

            {/* Footer Navigation - Sticky at bottom */}
            <div className="mt-auto border-t border-palette-cream/10 bg-[#222222] px-4 sm:px-6 md:px-12 py-4 md:py-6">
              <div className="max-w-3xl mx-auto flex justify-end">
                <Button
                  onClick={handleBrandReviewSave}
                  className="bg-palette-orange text-white hover:bg-palette-orange/90 gap-2"
                >
                  Continue to Content Guidelines
                  <ChevronRight className="w-4 h-4" />
                </Button>
                        </div>
                    </div>
                  </div>
        </div>
      )}

      {/* Content Guidelines Steps */}
      {(currentStep === 'content-tone' || currentStep === 'content-audience' || currentStep === 'content-guidelines') && brandDna && (
        <div className="min-h-screen flex flex-col md:flex-row bg-[#222222]">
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
                <h1 className="text-3xl font-bold mb-2">Brand Setup</h1>
                <p className="text-white/70 text-sm">
                  Let&apos;s configure your brand identity and knowledge base
                </p>
                    </div>

              {/* Setup Progress */}
              <div className="mb-6">
                <h3 className="text-sm font-semibold mb-4 text-white/90">Setup Progress</h3>
                      <div className="space-y-3">
                  {setupSteps.map((step) => {
                    const isCurrent = currentStep === step.step;
                    const isCompleted = getCurrentStepNumber() > step.number;
                    
                    return (
                      <div 
                        key={step.number}
                        className={`flex items-center gap-3 transition-all rounded-lg p-2 -mx-2 ${
                          isCurrent ? 'bg-white/10' : ''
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
                        <div className="flex-1">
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
                            </div>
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
                <h1 className="text-lg font-bold">Brand Setup</h1>
                <p className="text-xs text-white/70">
                  Step {getCurrentStepNumber()} of {setupSteps.length}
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
          <div className="flex-1 flex flex-col min-h-screen bg-[#222222]">
            <div className="flex-1 px-4 sm:px-6 md:px-12 pt-6 md:pt-12 overflow-y-auto">
              <div className="max-w-4xl mx-auto pb-8">
                <div className="mb-12 text-center">
                  <h2 className="text-4xl font-bold text-white mb-4">
                    {currentStep === 'content-tone' && 'Tone of Voice'}
                    {currentStep === 'content-audience' && 'Target Audience'}
                    {currentStep === 'content-guidelines' && 'Content Guidelines'}
                  </h2>
                  <p className="text-lg text-gray-300">
                    {currentStep === 'content-tone' && 'How should your brand sound? Select the tone that best represents your communication style.'}
                    {currentStep === 'content-audience' && 'Who are you creating content for? Define your target audience.'}
                    {currentStep === 'content-guidelines' && 'Are there any topics or themes you want to avoid in your content?'}
                  </p>
                </div>
                
                {/* Full Screen Content - No Card */}
                <div className="w-full">
                  {currentStep === 'content-tone' && (
                    <ToneOfVoiceStep
                      data={contentGuidelinesData}
                      suggestions={contentGuidelinesSuggestions || undefined}
                      onChange={handleContentGuidelinesStepChange}
                      onNext={handleContentGuidelinesStepNext}
                      onBack={handleContentGuidelinesStepBack}
                      isFirst={true}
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
                      isLast={true}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Footer Navigation - Sticky at bottom */}
            <div className="mt-auto border-t border-palette-cream/10 bg-[#222222] px-4 sm:px-6 md:px-12 py-4 md:py-6">
              <div className="max-w-3xl mx-auto flex justify-between">
                <Button
                  variant="ghost"
                  onClick={handleContentGuidelinesStepBack}
                  className="text-palette-cream/70 hover:text-palette-cream hover:bg-palette-cream/10"
                >
                  Back
                </Button>
                
                {currentStep === 'content-guidelines' ? (
                  <Button
                    onClick={handleContentGuidelinesSave}
                    className="bg-palette-orange text-white hover:bg-palette-orange/90 gap-2"
                  >
                    Finish Brand Setup
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                ) : (
                  <Button
                    onClick={handleContentGuidelinesStepNext}
                    disabled={
                      (currentStep === 'content-tone' && contentGuidelinesData.toneOfVoice.length === 0) ||
                      (currentStep === 'content-audience' && contentGuidelinesData.targetAudience.length === 0)
                    }
                    className="bg-palette-orange text-white hover:bg-palette-orange/90 gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Next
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

