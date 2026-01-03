'use client'

import { useAuth } from '@/components/auth/auth-context';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { useEffect, useState, useCallback, useRef } from 'react';
import { db } from '@/lib/firebase';
import { doc, setDoc, getDoc, Timestamp } from 'firebase/firestore';
import type { BrandDNA, PageStatus } from '@/types/database';
import { PageSelector } from '@/components/website/page-selector';
import { Button } from '@/components/ui/button';
import { Globe, Sparkles, ChevronRight, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { DatabaseService } from '@/services/database-service';
import { useWorkspace } from '@/contexts/workspace-context';
import Image from 'next/image';
import { BrandIdentityStep } from '@/components/forms/brand-dna/brand-identity-step';
import { ContentGuidelinesForm, type ContentGuidelinesFormData } from '@/components/forms/brand-dna/content-guidelines-form';

// No longer need ExtractedBrandData - using BrandDNA interface from database types

type SetupStep = 'loading' | 'brand-review' | 'content-guidelines' | 'page-selection' | 'datastore-creation' | 'complete';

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
  const [websitePages, setWebsitePages] = useState<Array<{url: string; title?: string; description?: string}>>([]);
  const [selectedPages, setSelectedPages] = useState<Set<string>>(new Set());
  const [isLoadingPages, setIsLoadingPages] = useState(false);
  const [website, setWebsite] = useState<string>('');
  const [pageStatuses, setPageStatuses] = useState<Record<string, PageStatus>>({});
  const [hasDatastore, setHasDatastore] = useState(false);
  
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
          
          // Load mapped pages from local storage
          const storedPages = localStorage.getItem(`brand-setup-pages-${workspaceId}`);
          if (storedPages) {
            try {
              const pages = JSON.parse(storedPages);
              if (Array.isArray(pages)) {
                console.log('[Brand Setup] Loaded', pages.length, 'pages from local storage');
                setWebsitePages(pages);
              }
            } catch (err) {
              console.error('[Brand Setup] Error parsing stored pages:', err);
            }
          }
          
          setProgress(100);
          setCurrentStep('brand-review');
        } else {
          // No brand data yet - trigger extraction client-side as fallback
          // Prevent duplicate extraction calls (React Strict Mode runs effects twice)
          if (extractionInProgress.current) {
            console.log('[Brand Setup] Extraction already in progress, skipping duplicate call');
            return;
          }
          
          extractionInProgress.current = true;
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
              mappedPagesCount: result.mappedPages?.length,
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
              
              // Store mapped pages in local storage
              if (result.mappedPages && Array.isArray(result.mappedPages)) {
                console.log('[Brand Setup] Storing', result.mappedPages.length, 'pages in local storage');
                localStorage.setItem(`brand-setup-pages-${workspaceId}`, JSON.stringify(result.mappedPages));
                setWebsitePages(result.mappedPages);
              }
              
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
  }, [user, workspaceId, router, website]);

  const mapWebsite = async (websiteUrl: string, token: string) => {
    try {
      console.log('[Brand Setup] Mapping website:', websiteUrl);
      const response = await fetch(`/api/workspace/${workspaceId}/intelligent-map-website`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          website: websiteUrl,
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to map website');
      }

      const data = await response.json();
      console.log('[Brand Setup] Mapped pages:', data.allLinks?.length || 0);
      console.log('[Brand Setup] AI recommended pages:', data.recommendedUrls?.length || 0);

      const mappedPages = data.allLinks || [];
      setWebsitePages(mappedPages);
      
      // Save mapped pages to localStorage for step 2
      if (mappedPages.length > 0) {
        localStorage.setItem(`brand-setup-pages-${workspaceId}`, JSON.stringify(mappedPages));
        console.log('[Brand Setup] Saved', mappedPages.length, 'pages to localStorage');
      }
      
      // Pre-select AI-recommended pages (max 20)
      if (data.recommendedUrls && Array.isArray(data.recommendedUrls)) {
        const recommendedSet = new Set<string>(data.recommendedUrls.slice(0, 20) as string[]);
        setSelectedPages(recommendedSet);
        console.log('[Brand Setup] Auto-selected', recommendedSet.size, 'AI-recommended pages');
      }
    } catch (error) {
      console.error('[Brand Setup] Error mapping website:', error);
      // Continue even if mapping fails
    }
  };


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

      // Move to content guidelines
      setCurrentStep('content-guidelines');
    } catch (error) {
      console.error('[Brand Setup] Error saving brand data:', error);
      toast.warning('Brand information may not have saved completely.');
      // Continue to content guidelines anyway
      setCurrentStep('content-guidelines');
    }
  };

  // Parse content guidelines data
  const parseValues = (value: string | string[] | undefined): string[] => {
    if (!value) return []
    if (Array.isArray(value)) return value
    return value.split(',').map(v => v.trim()).filter(v => v)
  };

  const getContentGuidelinesFormData = (): ContentGuidelinesFormData => {
    return {
      contentPurpose: Array.isArray(brandDna?.contentGuidelines?.contentPurpose) ? brandDna.contentGuidelines.contentPurpose : [],
      toneOfVoice: parseValues(brandDna?.contentGuidelines?.toneOfVoice),
      postStructure: Array.isArray(brandDna?.contentGuidelines?.postStructure) ? brandDna.contentGuidelines.postStructure : [],
      contentLength: brandDna?.contentGuidelines?.length || '',
      postingFrequency: brandDna?.contentGuidelines?.postingFrequency || '',
      contentThemes: parseValues(brandDna?.contentGuidelines?.contentThemes),
      contentFormats: brandDna?.contentGuidelines?.formats || [],
      doNotMention: brandDna?.contentGuidelines?.doNotMention || '',
      includeHashtags: brandDna?.contentGuidelines?.includeHashtags || '',
    }
  };

  const handleContentGuidelinesChange = (data: ContentGuidelinesFormData) => {
    if (!brandDna) return;
    
    const updatedBrandDna: BrandDNA = {
      ...brandDna,
      contentGuidelines: {
        contentPurpose: data.contentPurpose,
        toneOfVoice: data.toneOfVoice,
        postStructure: data.postStructure,
        length: data.contentLength,
        postingFrequency: data.postingFrequency,
        contentThemes: data.contentThemes.length > 0 ? data.contentThemes.join(', ') : undefined,
        formats: data.contentFormats,
        doNotMention: data.doNotMention,
        includeHashtags: data.includeHashtags,
      }
    };
    setBrandDna(updatedBrandDna);
  };

  const handleContentGuidelinesSave = async () => {
    if (!workspaceId || !user || !brandDna) {
      console.error('[Brand Setup] Missing workspace ID, user, or brand data');
      setCurrentStep('page-selection');
      return;
    }

    try {
      console.log('[Brand Setup] Saving content guidelines...');

      // Save brand DNA with content guidelines
      const brandDnaRef = doc(db, 'brand_dna', workspaceId);
      await setDoc(brandDnaRef, brandDna as unknown as Record<string, unknown>, { merge: true });

      console.log('[Brand Setup] Content guidelines saved successfully');

      // Load mapped pages from local storage
      const storedPages = localStorage.getItem(`brand-setup-pages-${workspaceId}`);
      if (storedPages) {
        try {
          const pages = JSON.parse(storedPages);
          if (Array.isArray(pages) && pages.length > 0) {
            console.log('[Brand Setup] Loaded', pages.length, 'pages from local storage');
            setWebsitePages(pages);
            setCurrentStep('page-selection');
            return;
          }
        } catch (err) {
          console.error('[Brand Setup] Error parsing stored pages:', err);
        }
      }

      // If no pages in localStorage, map the website
      if (website) {
        console.log('[Brand Setup] No pages in localStorage, mapping website...');
        setIsLoadingPages(true);
        toast.info('Loading pages from your website...');
        
        try {
          const token = await user.getIdToken();
          await mapWebsite(website, token);
          console.log('[Brand Setup] Website mapped successfully');
        } catch (error) {
          console.error('[Brand Setup] Error mapping website:', error);
          toast.warning('Could not load all pages from your website. You can add them later.');
        } finally {
          setIsLoadingPages(false);
        }
      }

      // Move to page selection
      setCurrentStep('page-selection');
    } catch (error) {
      console.error('[Brand Setup] Error saving content guidelines:', error);
      toast.warning('Content guidelines may not have saved completely.');
      // Continue to page selection anyway
      setCurrentStep('page-selection');
    }
  };

  const handlePageSelectionComplete = async () => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'brand-setup/page.tsx:446',message:'BRAND-SETUP handlePageSelectionComplete ENTRY',data:{workspaceId,hasUser:!!user,selectedPagesSize:selectedPages.size,selectedPagesArray:Array.from(selectedPages).slice(0,5)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H5',runId:'persist-debug2'})}).catch(()=>{});
    // #endregion
    if (!workspaceId || !user) {
      console.error('[Brand Setup] Missing workspace ID or user');
      handleComplete();
      return;
    }

    try {
      // Save selected pages to Brand DNA if any are selected
      if (selectedPages.size > 0) {
        console.log('[Brand Setup] Saving selected pages to Brand DNA:', selectedPages.size);
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'brand-setup/page.tsx:460',message:'BRAND-SETUP about to save pages',data:{count:selectedPages.size},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H5',runId:'persist-debug2'})}).catch(()=>{});
        // #endregion
        
        // Show loading screen for datastore creation
        setCurrentStep('datastore-creation');
        setProgress(0);
        setMessage('Saving selected pages...');
        
        const brandDnaRef = doc(db, 'brand_dna', workspaceId);
        await setDoc(
          brandDnaRef,
          {
            brandIdentity: {
              selectedPages: Array.from(selectedPages),
            },
            updatedAt: Timestamp.now(),
          },
          { merge: true }
        );
        
        console.log('[Brand Setup] Selected pages saved to Brand DNA');
        setProgress(30);
        setMessage('Creating knowledge base...');
        
        // NOW trigger datastore creation with user-selected pages
        const token = await user.getIdToken();
        
        setProgress(50);
        setMessage('Processing selected pages...');
        
        const setupResponse = await fetch(`/api/workspace/${workspaceId}/search/setup-from-onboarding`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        });
        
        setProgress(80);
        
        if (setupResponse.ok) {
          const result = await setupResponse.json();
          console.log('[Brand Setup] ✅ Knowledge base setup completed:', result);
          setProgress(100);
          setMessage('Knowledge base created successfully!');
          await new Promise(resolve => setTimeout(resolve, 1000)); // Brief pause to show success
        } else {
          console.warn('[Brand Setup] ⚠️ Knowledge base setup failed');
          setProgress(100);
          setMessage('Setup complete with warnings');
          toast.warning('Knowledge base setup encountered an issue. You can retry from workspace settings.');
        }
      }

      // Complete setup
      handleComplete();
    } catch (error) {
      console.error('[Brand Setup] Error completing page selection:', error);
      toast.error('Failed to setup knowledge base. You can retry from workspace settings.');
      // Complete anyway
      handleComplete();
    }
  };

  const handleAISelectPages = async () => {
    if (websitePages.length === 0) {
      toast.error('No pages available. Please try refreshing the page.');
      return;
    }

    try {
      setIsLoadingPages(true);
      console.log('[Brand Setup] AI selecting from', websitePages.length, 'available pages');
      
      // Use simple heuristic to select best pages (homepage + key pages)
      const pageUrls = websitePages.map(p => p.url);
      
      // Prioritize: homepage, about, products, services, blog, contact
      const priorityKeywords = ['about', 'product', 'service', 'pricing', 'feature', 'solution', 'how-it-works', 'blog', 'case-stud', 'testimonial'];
      
      const scoredPages = pageUrls.map(url => {
        const urlLower = url.toLowerCase();
        let score = 0;
        
        // Homepage gets highest priority
        if (urlLower === website || urlLower === `https://${website}` || urlLower === `https://${website}/`) {
          score += 100;
        }
        
        // Check for priority keywords
        priorityKeywords.forEach(keyword => {
          if (urlLower.includes(keyword)) {
            score += 10;
          }
        });
        
        // Prefer shorter URLs (typically more important pages)
        const pathLength = new URL(url).pathname.split('/').filter(p => p).length;
        score += Math.max(0, 5 - pathLength);
        
        return { url, score };
      });
      
      // Sort by score and take top 20
      const selectedUrls = scoredPages
        .sort((a, b) => b.score - a.score)
        .slice(0, 20)
        .map(p => p.url);
      
      setSelectedPages(new Set(selectedUrls));
    } catch (error) {
      console.error('[Brand Setup] Error with AI selection:', error);
      toast.error('Failed to select pages. You can select manually.');
    } finally {
      setIsLoadingPages(false);
    }
  };

  const handleTogglePage = useCallback((url: string) => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'brand-setup/page.tsx:573',message:'BRAND-SETUP handleTogglePage',data:{url,currentSize:selectedPages.size},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H5',runId:'persist-debug2'})}).catch(()=>{});
    // #endregion
    setSelectedPages((prev: Set<string>) => {
      const newSet = new Set(prev);
      if (newSet.has(url)) {
        newSet.delete(url);
      } else {
        // Limit to 20 pages
        if (newSet.size >= 20) {
          toast.error('Maximum 20 pages can be selected');
          return prev;
        }
        newSet.add(url);
      }
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'brand-setup/page.tsx:587',message:'BRAND-SETUP page toggled',data:{newSize:newSet.size,wasAdded:newSet.has(url)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H5',runId:'persist-debug2'})}).catch(()=>{});
      // #endregion
      return newSet;
    });
  }, [selectedPages.size]);

  const handleSelectAll = useCallback(() => {
    const pagesToSelect = websitePages.slice(0, 20).map(p => p.url);
    setSelectedPages(new Set(pagesToSelect));
  }, [websitePages]);

  const handleDeselectAll = useCallback(() => {
    setSelectedPages(new Set());
  }, []);

  // Fetch page statuses from the API
  const fetchPageStatuses = useCallback(async () => {
    if (!user || !workspaceId) return;

    try {
      const token = await user.getIdToken();
      // Use the new page-statuses endpoint that checks REAL indexing status from Vertex AI
      const response = await fetch(`/api/workspace/${workspaceId}/datastore/page-statuses`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const data = await response.json();
        console.log('[Brand Setup] Fetched real page statuses from Vertex AI:', data.summary);
        setPageStatuses(data.pageStatuses || {});
      } else {
        console.warn('[Brand Setup] Failed to fetch page statuses:', response.status);
        // If datastore doesn't exist yet, that's okay - statuses will show as not_indexed
      }
    } catch (error) {
      console.error('[Brand Setup] Error fetching page statuses:', error);
      // Don't show error to user - just log it
    }
  }, [user, workspaceId]);

  // Check if datastore exists and fetch page statuses when entering page selection step
  useEffect(() => {
    const checkDatastore = async () => {
      if (currentStep === 'page-selection' && user && workspaceId) {
        try {
          // Check if workspace has a datastore configured
          const workspaceDoc = await getDoc(doc(db, 'workspaces', workspaceId));
          const workspace = workspaceDoc.data();
          const datastoreExists = !!(workspace?.searchConfig?.dataStoreId);
          setHasDatastore(datastoreExists);
          
          // Only fetch statuses if datastore exists
          if (datastoreExists) {
            await fetchPageStatuses();
          }
        } catch (error) {
          console.error('[Brand Setup] Error checking datastore:', error);
        }
      }
    };
    
    checkDatastore();
  }, [currentStep, user, workspaceId, fetchPageStatuses]);

  const handleComplete = () => {
    setCurrentStep('complete');
    
    // Clear local storage
    localStorage.removeItem(`brand-setup-pages-${workspaceId}`);
    console.log('[Brand Setup] Cleared local storage');
    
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
    { number: 2, title: 'Content Guidelines', step: 'content-guidelines' as SetupStep },
    { number: 3, title: 'Select Pages', step: 'page-selection' as SetupStep },
    { number: 4, title: 'Build Knowledge Base', step: 'datastore-creation' as SetupStep },
  ];

  const getCurrentStepNumber = () => {
    switch (currentStep) {
      case 'brand-review': return 1;
      case 'content-guidelines': return 2;
      case 'page-selection': return 3;
      case 'datastore-creation': return 4;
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

      {/* Datastore Creation Loading Step */}
      {currentStep === 'datastore-creation' && (
        <div className="min-h-screen flex items-center justify-center bg-[#222222]">
          <div className="flex flex-col items-center max-w-md w-full px-6">
            {/* Animated Icon */}
            <div className="mb-8 relative">
              <div className="absolute inset-0 animate-ping opacity-20">
                <Sparkles className="w-16 h-16 text-palette-orange" />
              </div>
              <Sparkles className="w-16 h-16 text-palette-orange animate-pulse" />
            </div>

            {/* Heading */}
            <h2 className="text-3xl font-bold text-white mb-2 text-center">
              Creating Your Knowledge Base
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
              <div className={`flex items-center gap-3 p-3 rounded-lg ${progress >= 30 ? 'bg-green-500/10 border border-green-500/30' : 'bg-white/5 border border-white/10'}`}>
                <div className={`flex items-center justify-center w-6 h-6 rounded-full ${progress >= 30 ? 'bg-green-500/20 text-green-500' : 'bg-white/10 text-white/40'}`}>
                  {progress >= 30 ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <div className="w-3 h-3 border-2 border-white/40 border-t-transparent rounded-full animate-spin" />
                  )}
                </div>
                <span className="text-sm text-white/90 font-medium">
                  Saving selected pages
                </span>
              </div>

              <div className={`flex items-center gap-3 p-3 rounded-lg ${progress >= 80 ? 'bg-green-500/10 border border-green-500/30' : progress >= 50 ? 'bg-palette-orange/10 border border-palette-orange/30' : 'bg-white/5 border border-white/10'}`}>
                <div className={`flex items-center justify-center w-6 h-6 rounded-full ${progress >= 80 ? 'bg-green-500/20 text-green-500' : progress >= 50 ? 'bg-palette-orange/20 text-palette-orange' : 'bg-white/10 text-white/40'}`}>
                  {progress >= 80 ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : progress >= 50 ? (
                    <div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                </div>
                <span className="text-sm text-white/90 font-medium">
                  Building knowledge base
                </span>
              </div>

              <div className={`flex items-center gap-3 p-3 rounded-lg ${progress >= 100 ? 'bg-green-500/10 border border-green-500/30' : 'bg-white/5 border border-white/10'}`}>
                <div className={`flex items-center justify-center w-6 h-6 rounded-full ${progress >= 100 ? 'bg-green-500/20 text-green-500' : 'bg-white/10 text-white/40'}`}>
                  {progress >= 100 ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                </div>
                <span className="text-sm text-white/90 font-medium">
                  Finalizing setup
                </span>
              </div>
            </div>

            {/* Hint */}
            <p className="text-white/40 text-xs text-center mt-8">
              This may take up to a minute
            </p>
          </div>
        </div>
      )}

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
                
                <div className="bg-white rounded-2xl shadow-2xl overflow-hidden border border-gray-200 p-8">
                  <BrandIdentityStep
                    brandDna={brandDna}
                    onDataChange={setBrandDna}
                    workspaceId={workspaceId}
                    disableAutosave={true}
                    hideTagline={true}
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

      {/* Content Guidelines Step */}
      {currentStep === 'content-guidelines' && brandDna && (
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

          {/* Right Content Area */}
          <div className="flex-1 flex flex-col min-h-screen bg-[#222222]">
            <div className="flex-1 px-4 sm:px-6 md:px-12 pt-6 md:pt-12 overflow-y-auto">
              <div className="max-w-3xl mx-auto pb-8">
                <div className="mb-8 text-center">
                  <h2 className="text-3xl font-bold text-white mb-2">
                    Content Guidelines
                  </h2>
                  <p className="text-gray-400">
                    Define how your brand communicates and what content you want to create.
                  </p>
                  </div>
                
                <div className="bg-white rounded-2xl shadow-2xl overflow-hidden border border-gray-200 p-8">
                  <ContentGuidelinesForm
                    data={getContentGuidelinesFormData()}
                    onChange={handleContentGuidelinesChange}
                    showFullForm={true}
                    showCampaignFields={false}
                  />
                </div>
              </div>

            </div>

            {/* Footer Navigation - Sticky at bottom */}
            <div className="mt-auto border-t border-palette-cream/10 bg-[#222222] px-4 sm:px-6 md:px-12 py-4 md:py-6">
              <div className="max-w-3xl mx-auto flex justify-between">
                <Button
                  variant="ghost"
                  onClick={() => setCurrentStep('brand-review')}
                  className="text-palette-cream/70 hover:text-palette-cream hover:bg-palette-cream/10"
                >
                  Back
                </Button>
                
                <Button
                  onClick={handleContentGuidelinesSave}
                  className="bg-palette-orange text-white hover:bg-palette-orange/90 gap-2"
                >
                  Continue to Page Selection
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Page Selection Step */}
      {currentStep === 'page-selection' && (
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
              <div className="max-w-6xl mx-auto pb-8">
                <div className="mb-8">
                  <h2 className="text-3xl font-bold text-white mb-2">
                    Select Knowledge Base Pages
                  </h2>
                  <p className="text-gray-400">
                    {isLoadingPages 
                      ? 'Loading pages from your website...'
                      : `Choose which pages to include in your AI knowledge base. We've found ${websitePages.length} pages on your website.`
                    }
                  </p>
                </div>

                <div className="bg-[#222222]">
              {isLoadingPages ? (
                <div className="flex flex-col items-center justify-center py-12">
                  <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-palette-orange mb-4"></div>
                      <p className="text-palette-cream/70">Loading pages from your website...</p>
                </div>
              ) : websitePages.length > 0 ? (
                <PageSelector
                  pages={websitePages}
                  selectedPages={selectedPages}
                  onTogglePage={handleTogglePage}
                  onSelectAll={handleSelectAll}
                  onDeselectAll={handleDeselectAll}
                  maxPages={20}
                  variant="onboarding"
                  onAISelect={handleAISelectPages}
                  workspaceId={workspaceId}
                  pageStatuses={pageStatuses}
                  showStatuses={hasDatastore}
                />
              ) : (
                <div className="text-center py-12">
                      <Globe className="w-12 h-12 text-palette-cream/40 mx-auto mb-4" />
                      <p className="text-palette-cream/70">
                    No pages found. You can add pages later from your workspace settings.
                  </p>
                </div>
              )}
                </div>
              </div>
            </div>

            {/* Footer Navigation - Sticky at bottom */}
            <div className="mt-auto border-t border-palette-cream/10 bg-[#222222] px-4 sm:px-6 md:px-12 py-4 md:py-6">
              <div className="max-w-6xl mx-auto flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <Button
                    variant="ghost"
                    onClick={() => setCurrentStep('content-guidelines')}
                    className="text-palette-cream/70 hover:text-palette-cream hover:bg-palette-cream/10"
                    disabled={isLoadingPages}
                  >
                    Back
                  </Button>
                <div className="text-sm text-palette-cream/70">
                  {selectedPages.size} of {Math.min(websitePages.length, 20)} pages selected
                  </div>
                </div>
                
                <div className="flex gap-3">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSelectedPages(new Set());
                      handlePageSelectionComplete();
                    }}
                    className="text-palette-cream/70 hover:text-palette-cream hover:bg-palette-cream/10"
                    disabled={isLoadingPages}
                  >
                    Skip for Now
                  </Button>
                  
                  <Button
                    onClick={handlePageSelectionComplete}
                    className="bg-palette-orange text-white hover:bg-palette-orange/90 gap-2"
                    disabled={isLoadingPages}
                  >
                    Continue to Workspace
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

