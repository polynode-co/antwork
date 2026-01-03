'use client'

import { useAuth } from '@/components/auth/auth-context';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { useEffect, useState, useCallback, useRef } from 'react';
import { db } from '@/lib/firebase';
import { doc, setDoc, getDoc, Timestamp } from 'firebase/firestore';
import type { BrandDNA, BrandIdentity } from '@/types/database';
import { PageSelector } from '@/components/website/page-selector';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Globe, Sparkles, ChevronRight, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { DatabaseService } from '@/services/database-service';
import { useWorkspace } from '@/contexts/workspace-context';
import Image from 'next/image';

// Simple extracted brand data type
interface ExtractedBrandData {
  branding?: {
    logo?: string;
    colors?: {
      primary?: string;
      accent?: string;
      background?: string;
      textPrimary?: string;
    };
    typography?: {
      fontFamilies?: {
        primary?: string;
        heading?: string;
      };
    };
  };
  brandData?: {
    brandName?: string;
    tagline?: string;
    industry?: string;
    mission?: string;
  };
}

type SetupStep = 'loading' | 'brand-review' | 'page-selection' | 'datastore-creation' | 'complete';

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
  const [extractedBrandData, setExtractedBrandData] = useState<ExtractedBrandData | null>(null);
  const [websitePages, setWebsitePages] = useState<Array<{url: string; title?: string; description?: string}>>([]);
  const [selectedPages, setSelectedPages] = useState<Set<string>>(new Set());
  const [isLoadingPages, setIsLoadingPages] = useState(false);
  const [website, setWebsite] = useState<string>('');
  
  // Editable brand data state
  const [editedBrandName, setEditedBrandName] = useState('');
  
  // Ref to prevent duplicate extraction calls (React Strict Mode runs effects twice)
  const extractionInProgress = useRef(false);

  // Normalize website URL (remove https:// prefix)
  const normalizeWebsiteUrl = (url: string): string => {
    if (!url || url.trim() === '') return '';
    return url.trim().replace(/^https?:\/\//, '');
  };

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
          
          const extractedData: ExtractedBrandData = {
            branding: existingBranding,
            brandData: {
              brandName: existingBrandName,
            },
          };
          
          console.log('[Brand Setup] Extracted data from Brand DNA:', {
            hasLogo: !!existingBranding?.logo,
            logoUrl: existingBranding?.logo,
            brandName: existingBrandName,
            hasColors: !!existingBranding?.colors,
            colors: existingBranding?.colors,
            hasTypography: !!existingBranding?.typography,
            typography: existingBranding?.typography,
          });
          
          setExtractedBrandData(extractedData);
          // Use extracted brand name or derive from domain
          const brandNameToUse = existingBrandName || getBrandNameFromDomain(websiteFromDb);
          setEditedBrandName(brandNameToUse);
          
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
              setExtractedBrandData(result.data);
              // Use extracted brand name or derive from domain
              const brandNameToUse = result.data.brandData?.brandName || getBrandNameFromDomain(websiteFromDb);
              setEditedBrandName(brandNameToUse);
              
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
            setEditedBrandName(getBrandNameFromDomain(websiteFromDb));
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
          setEditedBrandName(getBrandNameFromDomain(website));
        }
        setCurrentStep('brand-review');
      }
    };

    loadBrandData();
    
    return () => {
      // Reset extraction flag on cleanup
      extractionInProgress.current = false;
    };
  }, [user, workspaceId, router]);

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
    if (!workspaceId || !user || !extractedBrandData) {
      console.error('[Brand Setup] Missing workspace ID, user, or brand data');
      setCurrentStep('page-selection');
      return;
    }

    // Validate required fields
    if (!editedBrandName || editedBrandName.trim() === '') {
      toast.error('Please enter your brand name');
      return;
    }

    try {
      console.log('[Brand Setup] Saving reviewed brand data...');

      const brandDnaData: Partial<BrandDNA> = {
        workspaceId,
        updatedAt: Timestamp.now().toDate(),
      };

      const brandIdentity: Partial<BrandIdentity> = {};

      if (website) {
        brandIdentity.website = normalizeWebsiteUrl(website);
      }

      if (extractedBrandData.branding) {
        // Convert extracted branding data to match BrandingInfo interface
        const branding: any = {
          logo: extractedBrandData.branding.logo,
          colors: extractedBrandData.branding.colors,
        };
        
        // Convert typography format if it exists
        if (extractedBrandData.branding.typography) {
          const typo = extractedBrandData.branding.typography as any;
          if (typo.primaryFont || typo.headingFont) {
            // Old format: {primaryFont, headingFont}
            branding.typography = {
              fontFamilies: {
                primary: typo.primaryFont,
                heading: typo.headingFont,
              }
            };
          } else if (typo.fontFamilies) {
            // New format: {fontFamilies: {primary, heading}}
            branding.typography = typo;
          }
        }
        
        brandIdentity.branding = branding;
      }

      // Use edited values
      if (editedBrandName) brandIdentity.brandName = editedBrandName;

      if (Object.keys(brandIdentity).length > 0) {
        brandDnaData.brandIdentity = brandIdentity;
      }

      // Update workspace name
      const workspaceName = editedBrandName || 'My Workspace';

      await DatabaseService.updateWorkspace(workspaceId, {
        name: workspaceName,
        ...(extractedBrandData.branding?.logo ? { logoUrl: extractedBrandData.branding.logo } : {}),
      });

      // Save brand DNA
      const brandDnaRef = doc(db, 'brand_dna', workspaceId);
      await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true });

      console.log('[Brand Setup] Brand DNA saved successfully');
      await refreshData();

      // Load mapped pages from local storage
      const storedPages = localStorage.getItem(`brand-setup-pages-${workspaceId}`);
      if (storedPages) {
        try {
          const pages = JSON.parse(storedPages);
          if (Array.isArray(pages) && pages.length > 0) {
            console.log('[Brand Setup] Loaded', pages.length, 'pages from local storage');
            setWebsitePages(pages);
            setCurrentStep('page-selection');
            toast.success('Brand data saved! Now select pages for your knowledge base.');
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
      toast.success('Brand data saved! Now select pages for your knowledge base.');
    } catch (error) {
      console.error('[Brand Setup] Error saving brand data:', error);
      toast.warning('Brand information may not have saved completely.');
      // Continue to page selection anyway
      setCurrentStep('page-selection');
    }
  };

  const handlePageSelectionComplete = async () => {
    if (!workspaceId || !user) {
      console.error('[Brand Setup] Missing workspace ID or user');
      handleComplete();
      return;
    }

    try {
      // Save selected pages to Brand DNA if any are selected
      if (selectedPages.size > 0) {
        console.log('[Brand Setup] Saving selected pages to Brand DNA:', selectedPages.size);
        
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
          toast.success('Knowledge base created successfully!');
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
      
      toast.success(`AI selected ${selectedUrls.length} relevant pages for you. Review and adjust as needed.`, {
          duration: 5000,
        });
    } catch (error) {
      console.error('[Brand Setup] Error with AI selection:', error);
      toast.error('Failed to select pages. You can select manually.');
    } finally {
      setIsLoadingPages(false);
    }
  };

  const handleTogglePage = useCallback((url: string) => {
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
      return newSet;
    });
  }, []);

  const handleSelectAll = useCallback(() => {
    const pagesToSelect = websitePages.slice(0, 20).map(p => p.url);
    setSelectedPages(new Set(pagesToSelect));
  }, [websitePages]);

  const handleDeselectAll = useCallback(() => {
    setSelectedPages(new Set());
  }, []);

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
    { number: 2, title: 'Select Pages', step: 'page-selection' as SetupStep },
    { number: 3, title: 'Build Knowledge Base', step: 'datastore-creation' as SetupStep },
  ];

  const getCurrentStepNumber = () => {
    switch (currentStep) {
      case 'brand-review': return 1;
      case 'page-selection': return 2;
      case 'datastore-creation': return 3;
      case 'complete': return 3;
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
      {currentStep === 'brand-review' && extractedBrandData && (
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
                  Let's configure your brand identity and knowledge base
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
                    Review Your Brand
                  </h2>
                  <p className="text-gray-400">
                    {extractedBrandData.branding?.logo || extractedBrandData.branding?.colors || extractedBrandData.brandData?.brandName
                      ? "We've extracted information from your website. Review and edit as needed."
                      : "We couldn't extract all details automatically. Please fill in your brand information below."}
                  </p>
                </div>
                
                <div className="bg-white rounded-2xl shadow-2xl overflow-hidden border border-gray-200">
                  {/* Logo Preview - Hero Section */}
                  <div className="bg-gradient-to-br from-gray-50 to-gray-100 border-b border-gray-200 py-12 px-8">
                    <div className="flex flex-col items-center">
                      {extractedBrandData.branding?.logo ? (
                        <div className="relative w-40 h-40 rounded-2xl overflow-hidden bg-white shadow-lg p-6 mb-4">
                          <Image
                            src={extractedBrandData.branding.logo}
                            alt="Brand logo"
                            fill
                            className="object-contain"
                          />
                        </div>
                      ) : (
                        <div className="w-40 h-40 rounded-2xl bg-white shadow-lg flex items-center justify-center mb-4 border-2 border-dashed border-gray-300">
                          <div className="text-center">
                            <div className="w-16 h-16 mx-auto mb-3 rounded-full bg-gradient-to-br from-palette-orange to-palette-gold flex items-center justify-center">
                              <Sparkles className="w-8 h-8 text-white" />
                            </div>
                            <p className="text-xs text-gray-500 font-medium">Logo</p>
                          </div>
                        </div>
                      )}
                      <p className="text-sm font-medium text-gray-600">
                        {extractedBrandData.branding?.logo ? 'Your Brand Logo' : 'No logo extracted'}
                      </p>
                    </div>
                  </div>

                  {/* Form Content */}
                  <div className="p-8 space-y-6">

                    {/* Brand Name */}
                    <div className="space-y-3">
                      <Label htmlFor="brandName" className="text-base font-semibold text-gray-800">
                        Brand Name <span className="text-palette-orange">*</span>
                      </Label>
                      <Input
                        id="brandName"
                        value={editedBrandName}
                        onChange={(e) => setEditedBrandName(e.target.value)}
                        placeholder="e.g., Acme Corp"
                        className="bg-white border-2 border-gray-200 text-gray-900 placeholder:text-gray-400 h-12 text-base focus:border-palette-orange focus:ring-palette-orange"
                        required
                      />
                      {!editedBrandName && (
                        <p className="text-xs text-gray-500 italic">Please enter your company or brand name</p>
                      )}
                    </div>

                    {/* Website Info */}
                    {website && (
                      <div className="space-y-3">
                        <Label className="text-base font-semibold text-gray-800">Website</Label>
                        <div className="flex items-center gap-3 text-sm text-gray-700 bg-gradient-to-r from-gray-50 to-gray-100 border-2 border-gray-200 px-4 py-3 rounded-xl">
                          <Globe className="w-5 h-5 text-palette-orange" />
                          <span className="font-medium">{website}</span>
                        </div>
                      </div>
                    )}

                    {/* Colors - Editable */}
                    {extractedBrandData.branding?.colors && (
                      <div className="space-y-4 pt-6 border-t-2 border-gray-100">
                        <Label className="text-base font-semibold text-gray-800">Brand Colors</Label>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                          {/* Primary Color */}
                          {extractedBrandData.branding.colors.primary && (
                            <div className="space-y-3">
                              <label className="text-sm font-medium text-gray-700">Primary</label>
                              <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl border-2 border-gray-200">
                                <input
                                  type="color"
                                  value={extractedBrandData.branding.colors.primary}
                                  onChange={(e) => {
                                    const newData = { ...extractedBrandData };
                                    if (newData.branding?.colors) {
                                      newData.branding.colors.primary = e.target.value;
                                      setExtractedBrandData(newData);
                                    }
                                  }}
                                  className="w-14 h-14 rounded-lg border-2 border-white shadow-md cursor-pointer"
                                />
                                <Input
                                  value={extractedBrandData.branding.colors.primary}
                                  onChange={(e) => {
                                    const newData = { ...extractedBrandData };
                                    if (newData.branding?.colors) {
                                      newData.branding.colors.primary = e.target.value;
                                      setExtractedBrandData(newData);
                                    }
                                  }}
                                  className="flex-1 text-sm font-mono bg-white border-gray-200 text-gray-900 uppercase"
                                />
                              </div>
                            </div>
                          )}
                          
                          {/* Accent Color */}
                          {extractedBrandData.branding.colors.accent && (
                            <div className="space-y-3">
                              <label className="text-sm font-medium text-gray-700">Accent</label>
                              <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl border-2 border-gray-200">
                                <input
                                  type="color"
                                  value={extractedBrandData.branding.colors.accent}
                                  onChange={(e) => {
                                    const newData = { ...extractedBrandData };
                                    if (newData.branding?.colors) {
                                      newData.branding.colors.accent = e.target.value;
                                      setExtractedBrandData(newData);
                                    }
                                  }}
                                  className="w-14 h-14 rounded-lg border-2 border-white shadow-md cursor-pointer"
                                />
                                <Input
                                  value={extractedBrandData.branding.colors.accent}
                                  onChange={(e) => {
                                    const newData = { ...extractedBrandData };
                                    if (newData.branding?.colors) {
                                      newData.branding.colors.accent = e.target.value;
                                      setExtractedBrandData(newData);
                                    }
                                  }}
                                  className="flex-1 text-sm font-mono bg-white border-gray-200 text-gray-900 uppercase"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
              
                    {/* Typography */}
                    {extractedBrandData.branding?.typography?.fontFamilies && (
                      <div className="space-y-4 pt-6 border-t-2 border-gray-100">
                        <Label className="text-base font-semibold text-gray-800">Typography</Label>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                          {extractedBrandData.branding.typography.fontFamilies.primary && (
                            <div className="space-y-3">
                              <label className="text-sm font-medium text-gray-700">Primary Font</label>
                              <Input
                                value={extractedBrandData.branding.typography.fontFamilies.primary}
                                onChange={(e) => {
                                  const newData = { ...extractedBrandData };
                                  if (newData.branding?.typography?.fontFamilies) {
                                    newData.branding.typography.fontFamilies.primary = e.target.value;
                                    setExtractedBrandData(newData);
                                  }
                                }}
                                className="text-base bg-white border-2 border-gray-200 text-gray-900 h-12 focus:border-palette-orange focus:ring-palette-orange"
                              />
                            </div>
                          )}
                          {extractedBrandData.branding.typography.fontFamilies.heading && (
                            <div className="space-y-3">
                              <label className="text-sm font-medium text-gray-700">Heading Font</label>
                              <Input
                                value={extractedBrandData.branding.typography.fontFamilies.heading}
                                onChange={(e) => {
                                  const newData = { ...extractedBrandData };
                                  if (newData.branding?.typography?.fontFamilies) {
                                    newData.branding.typography.fontFamilies.heading = e.target.value;
                                    setExtractedBrandData(newData);
                                  }
                                }}
                                className="text-base bg-white border-2 border-gray-200 text-gray-900 h-12 focus:border-palette-orange focus:ring-palette-orange"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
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
                  Let's configure your brand identity and knowledge base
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
                      <p className="text-gray-600">Loading pages from your website...</p>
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
                />
              ) : (
                <div className="text-center py-12">
                      <Globe className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                      <p className="text-gray-600">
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
                <div className="text-sm text-palette-cream/70">
                  {selectedPages.size} of {Math.min(websitePages.length, 20)} pages selected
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

