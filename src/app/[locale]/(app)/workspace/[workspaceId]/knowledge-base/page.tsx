'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { Button } from '@/components/ui/button';
import { PageSelector } from '@/components/website/page-selector';
import { toast } from 'sonner';
import { doc, getDoc, setDoc, Timestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { BrandDNA } from '@/types/database';
import { Loader2, Save, RefreshCw, Info, Brain } from 'lucide-react';
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert';

export default function KnowledgeBasePage() {
  const { user } = useAuth();
  const { currentWorkspace } = useWorkspace();
  const workspace = currentWorkspace; // Alias for consistency with rest of code
  const [websitePages, setWebsitePages] = useState<Array<{url: string; title?: string; description?: string}>>([]);
  const [selectedPages, setSelectedPages] = useState<Set<string>>(new Set());
  const [isLoadingPages, setIsLoadingPages] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [pagesError, setPagesError] = useState<string | null>(null);
  const [hasChanges, setHasChanges] = useState(false);
  const [website, setWebsite] = useState<string>('');
  const [aiSelectionReason, setAiSelectionReason] = useState<string>('');

  const handleMapWebsite = useCallback(async () => {
    if (!website || !workspace?.id || !user) {
      toast.error('Please set a website in Brand DNA first');
      return;
    }

    setIsLoadingPages(true);
    setPagesError(null);

    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/workspace/${workspace.id}/intelligent-map-website`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ website }),
      });

      if (!response.ok) {
        throw new Error('Failed to map website');
      }

      const data = await response.json();
      console.log('[Knowledge Base] Mapped pages:', data.allLinks?.length || 0);
      console.log('[Knowledge Base] AI recommended:', data.recommendedUrls?.length || 0);

      setWebsitePages(data.allLinks || []);
      
      // Pre-select AI-recommended pages if we don't have any selected yet
      if (data.recommendedUrls && data.recommendedUrls.length > 0 && selectedPages.size === 0) {
        const recommendedSet = new Set<string>(data.recommendedUrls.slice(0, 20) as string[]);
        setSelectedPages(recommendedSet);
        setAiSelectionReason(data.reason || '');
        setHasChanges(true);
        toast.success(`AI selected ${recommendedSet.size} relevant pages for your knowledge base`);
      } else if (selectedPages.size === 0 && data.allLinks.length > 0) {
        // Fallback: select homepage
        const homepageUrl = data.allLinks[0].url;
        setSelectedPages(new Set([homepageUrl]));
        setHasChanges(true);
      }
    } catch (error) {
      console.error('[Knowledge Base] Error mapping website:', error);
      setPagesError('Failed to discover pages. Please try again.');
      toast.error('Failed to load pages from website');
    } finally {
      setIsLoadingPages(false);
    }
  }, [website, workspace?.id, user, selectedPages.size]);

  // Load initial data
  useEffect(() => {
    if (!workspace?.id || !user) return;

    const loadBrandDNA = async () => {
      try {
        const brandDnaRef = doc(db, 'brand_dna', workspace.id);
        const brandDnaDoc = await getDoc(brandDnaRef);
        
        if (brandDnaDoc.exists()) {
          const brandDna = brandDnaDoc.data() as BrandDNA;
          const brandDnaData = brandDnaDoc.data();
          const savedWebsite = brandDna.brandIdentity?.website || '';
          const savedPages = brandDna.brandIdentity?.selectedPages || [];
          // pageSelectionReason is not in the BrandIdentity type but may be stored
          const brandIdentityData = brandDnaData?.brandIdentity as BrandDNA['brandIdentity'] & { pageSelectionReason?: string };
          const reason = brandIdentityData?.pageSelectionReason || '';
          
          setWebsite(savedWebsite);
          setSelectedPages(new Set(savedPages));
          setAiSelectionReason(reason);
          
          // If we have a website but no pages loaded, trigger mapping
          if (savedWebsite && savedPages.length === 0) {
            handleMapWebsite();
          }
        }
      } catch (error) {
        console.error('Error loading brand DNA:', error);
        toast.error('Failed to load knowledge base data');
      }
    };

    loadBrandDNA();
  }, [workspace?.id, user, handleMapWebsite]);

  const handleTogglePage = (url: string) => {
    setSelectedPages(prev => {
      const newSet = new Set(prev);
      if (newSet.has(url)) {
        newSet.delete(url);
      } else {
        // Limit based on subscription (you can add logic here)
        if (newSet.size >= 20) {
          toast.error('Maximum 20 pages can be indexed');
          return prev;
        }
        newSet.add(url);
      }
      setHasChanges(true);
      return newSet;
    });
  };

  const handleSelectAll = () => {
    const pagesToSelect = websitePages.slice(0, 20).map(p => p.url);
    setSelectedPages(new Set(pagesToSelect));
    setHasChanges(true);
  };

  const handleDeselectAll = () => {
    setSelectedPages(new Set());
    setHasChanges(true);
  };

  const handleSave = async () => {
    if (!workspace?.id || !user || selectedPages.size === 0) {
      toast.error('Please select at least one page to index');
      return;
    }

    setIsSaving(true);

    try {
      const token = await user.getIdToken();
      
      // Save selected pages to Brand DNA
      const brandDnaRef = doc(db, 'brand_dna', workspace.id);
      // pageSelectionReason is not in the BrandIdentity type but we store it for reference
      await setDoc(brandDnaRef, {
        workspaceId: workspace.id,
        updatedAt: Timestamp.now().toDate(),
        brandIdentity: {
          selectedPages: Array.from(selectedPages),
          pageSelectionReason: aiSelectionReason,
        } as BrandDNA['brandIdentity'] & { pageSelectionReason?: string }
      }, { merge: true });

      // Trigger re-indexing
      const setupResponse = await fetch(`/api/workspace/${workspace.id}/search/setup-from-onboarding`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      if (setupResponse.ok) {
        toast.success('Knowledge base updated successfully');
        setHasChanges(false);
      } else {
        const error = await setupResponse.json();
        throw new Error(error.error || 'Failed to update knowledge base');
      }
    } catch (error) {
      console.error('[Knowledge Base] Error saving:', error);
      toast.error('Failed to save changes');
    } finally {
      setIsSaving(false);
    }
  };

  if (!website) {
    return (
      <div className="p-6 md:p-8">
        <div className="max-w-4xl">
          <h1 className="text-3xl font-bold text-palette-cream mb-4">Knowledge Base</h1>
          
          <Alert className="bg-yellow-500/10 border-yellow-500/20">
            <Info className="h-4 w-4 text-yellow-500" />
            <AlertTitle className="text-yellow-500">No Website Configured</AlertTitle>
            <AlertDescription className="text-palette-cream/70">
              Please add your website URL in Brand DNA settings first, then return here to manage your indexed pages.
            </AlertDescription>
          </Alert>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 flex flex-col h-full">
      <div className="max-w-7xl w-full mx-auto flex flex-col h-full">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-3xl font-bold text-palette-cream mb-2">Knowledge Base</h1>
          <p className="text-palette-cream/70">
            Manage which pages from your website are indexed for AI-powered content generation
          </p>
        </div>

        {/* AI Selection Info */}
        {aiSelectionReason && (
          <Alert className="mb-6 bg-palette-navy/30 border-palette-cream/10">
            <Brain className="h-4 w-4 text-palette-orange" />
            <AlertTitle className="text-palette-cream">AI Selection</AlertTitle>
            <AlertDescription className="text-palette-cream/70">
              {aiSelectionReason}
            </AlertDescription>
          </Alert>
        )}

        {/* Actions */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <Button
              onClick={handleMapWebsite}
              disabled={isLoadingPages}
              variant="outline"
              className="border-palette-cream/20 hover:bg-palette-cream/5"
            >
              {isLoadingPages ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Discovering pages...
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Refresh Pages
                </>
              )}
            </Button>
          </div>

          <Button
            onClick={handleSave}
            disabled={!hasChanges || isSaving || selectedPages.size === 0}
            className="bg-palette-orange hover:bg-palette-orange/90"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save className="w-4 h-4 mr-2" />
                Save Changes
              </>
            )}
          </Button>
        </div>

        {/* Page Selector */}
        <div className="flex-1 overflow-hidden">
          <PageSelector
            pages={websitePages}
            selectedPages={selectedPages}
            onTogglePage={handleTogglePage}
            onSelectAll={handleSelectAll}
            onDeselectAll={handleDeselectAll}
            maxPages={20}
            variant="brand-dna"
            isLoading={isLoadingPages}
            error={pagesError}
            onRetry={handleMapWebsite}
          />
        </div>

        {/* Stats */}
        {websitePages.length > 0 && (
          <div className="mt-6 p-4 bg-palette-navy/30 rounded-lg border border-palette-cream/10">
            <div className="flex items-center justify-between text-sm">
              <span className="text-palette-cream/70">
                {selectedPages.size} of {websitePages.length} pages selected
              </span>
              {hasChanges && (
                <span className="text-yellow-500">
                  • Unsaved changes
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

