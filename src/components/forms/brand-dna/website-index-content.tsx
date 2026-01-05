'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Loader2, Globe, ExternalLink, Info } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { PageSelector, type PageStatus } from '@/components/website/page-selector';
import { URLCheck } from './url-check';
import type { SearchConfig, BrandDNA } from '@/types/database';
import { doc, setDoc, getDoc, Timestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';

interface WebsiteIndexContentProps {
  workspaceId: string;
}

export function WebsiteIndexContent({ workspaceId }: WebsiteIndexContentProps) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [searchConfig, setSearchConfig] = useState<SearchConfig | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [allPages, setAllPages] = useState<Array<{url: string; title?: string; description?: string}>>([]);
  const [selectedPages, setSelectedPages] = useState<string[]>([]);
  const [originalSelectedPages, setOriginalSelectedPages] = useState<string[]>([]);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSavingPages, setIsSavingPages] = useState(false);
  const [isDiscoveringPages, setIsDiscoveringPages] = useState(false);
  const [indexedPagesCount, setIndexedPagesCount] = useState<number>(0);
  const [pageStatuses, setPageStatuses] = useState<Record<string, PageStatus>>({});
  const [isRefreshingStatuses, setIsRefreshingStatuses] = useState(false);
  const [lastMappedAt, setLastMappedAt] = useState<Date | null>(null);
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Load search config and brand DNA (including selected + discoverable pages)
  useEffect(() => {
    const loadData = async () => {
      if (!user || !workspaceId) {
        return;
      }

      try {
        setLoading(true);
        const token = await user.getIdToken();
        
        
        // Load search config
        const response = await fetch(`/api/workspace/${workspaceId}/search/status`, {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        });

        if (response.ok) {
          const data = await response.json();
          setSearchConfig(data.searchConfig);
          setIndexedPagesCount(data.indexedPagesCount || 0);
          
          // Check if response contains an error even though status is 200
          if (data.error) {
            setStatusError(data.error);
          } else {
            setStatusError(null); // Clear any previous errors
          }
          
        } else {
          const errorData = await response.json().catch(() => ({ error: 'Failed to load status' }));
          setStatusError(errorData.error || `Status load failed with code ${response.status}`);
        }

        // Load url_maps to get selected pages AND discoverable pages
        const urlMapsResponse = await fetch(`/api/workspace/${workspaceId}/url-maps`);
        let pages: string[] = [];
        let discoverable: Array<{url: string; title?: string; description?: string}> = [];
        let lastMapped: Date | null = null;
        let website: string | undefined;
        let statuses: Record<string, PageStatus> = {};
        
        if (urlMapsResponse.ok) {
          const urlMapsData = await urlMapsResponse.json();
          pages = urlMapsData.selectedPages || [];
          discoverable = urlMapsData.discoverablePages || [];
          statuses = urlMapsData.pageStatuses || {};
          lastMapped = urlMapsData.lastMappedAt 
            ? new Date(urlMapsData.lastMappedAt) 
            : null;
          website = urlMapsData.website;
          
          console.log('[URL Maps] Loaded data', {
            selectedPagesCount: pages.length,
            discoverableCount: discoverable.length,
            pageStatusesCount: Object.keys(statuses).length,
            website
          });
        } else {
          // If url_maps doesn't exist yet, check brand_dna for legacy data
          const brandResponse = await fetch(`/api/workspace/${workspaceId}/brand-dna`);
          if (brandResponse.ok) {
            const brandData = await brandResponse.json();
            pages = brandData.brandIdentity?.selectedPages || [];
            discoverable = brandData.brandIdentity?.discoverablePages || [];
            statuses = brandData.brandIdentity?.pageStatuses || {};
            lastMapped = brandData.brandIdentity?.lastMappedAt 
              ? new Date(brandData.brandIdentity.lastMappedAt) 
              : null;
            website = brandData.brandIdentity?.website;
            
            console.log('[URL Maps] No url_maps found, loaded from brand_dna (legacy)', {
              selectedPagesCount: pages.length,
              discoverableCount: discoverable.length,
              pageStatusesCount: Object.keys(statuses).length
            });
          }
        }
        
        setSelectedPages(pages);
        setOriginalSelectedPages(pages); // Store original for comparison
        setLastMappedAt(lastMapped);
        setPageStatuses(statuses);

        // Use stored discoverable pages if available, otherwise fallback to selected pages
        if (discoverable.length > 0) {
          setAllPages(discoverable);
        } else if (pages.length > 0) {
          // Fallback: Use selected pages as the available pages list
          const fallbackPages = pages.map((url: string) => ({ url }));
          setAllPages(fallbackPages);
        }
      } catch (error) {
        console.error('Error loading website index data:', error);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [user, workspaceId]);

  // Auto-refresh when in "Creating" state
  useEffect(() => {
    if (!searchConfig && selectedPages.length > 0 && user && workspaceId) {
      console.log('[Website Index] In Creating state, setting up auto-refresh...');
      const intervalId = setInterval(async () => {
        try {
          const token = await user.getIdToken();
          const response = await fetch(`/api/workspace/${workspaceId}/search/status`, {
            headers: {
              'Authorization': `Bearer ${token}`,
            },
          });

          if (response.ok) {
            const data = await response.json();
            if (data.searchConfig) {
              console.log('[Website Index] Datastore created! Updating UI...');
              setSearchConfig(data.searchConfig);
              setIndexedPagesCount(data.indexedPagesCount || 0);
              clearInterval(intervalId); // Stop polling once we have a config
            }
          }
        } catch (error) {
          console.error('[Website Index] Error polling status:', error);
        }
      }, 5000); // Poll every 5 seconds

      return () => clearInterval(intervalId);
    }
  }, [searchConfig, selectedPages, user, workspaceId]);

  // Warn user before navigating away with unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = ''; // Chrome requires returnValue to be set
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const handleDiscoverPages = async () => {
    if (!user || isDiscoveringPages) return;

    try {
      setIsDiscoveringPages(true);
      const token = await user.getIdToken();
      
      
      // Get website from brand DNA
      const brandResponse = await fetch(`/api/workspace/${workspaceId}/brand-dna`);
      if (!brandResponse.ok) {
        throw new Error('Failed to load brand DNA');
      }
      
      const brandData = await brandResponse.json();
      const website = brandData.brandIdentity?.website;
      
      if (!website) {
        toast.error('No website configured in Brand DNA');
        return;
      }
      

      const mapResponse = await fetch(`/api/workspace/${workspaceId}/map-website`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ website }),
      });

      if (!mapResponse.ok) {
        throw new Error('Failed to discover pages');
      }

      const mapData = await mapResponse.json();
      const discoveredPages = mapData.links || [];
      
      // #region agent log
      console.log('[DEBUG REFRESH] Discovered pages from API (API already saved to DB)', {count: discoveredPages.length, first3: discoveredPages.slice(0, 3)});
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:220',message:'Discovered and saved by API',data:{count:discoveredPages.length,first3:discoveredPages.slice(0,3)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'REFRESH',runId:'manual-refresh3'})}).catch((e)=>{console.error('[DEBUG] Log fetch failed:',e);});
      // #endregion
      
      // The map-website API has already saved the discovered pages to Firestore
      // using the Admin SDK. We just need to update the local UI state.
      const now = new Date();
      
      setAllPages(discoveredPages);
      setLastMappedAt(now);
      // Don't change selected pages - keep user's current selection
      setHasUnsavedChanges(false); // Clear unsaved changes flag
      
      // #region agent log
      console.log('[DEBUG REFRESH] UI state updated', {allPagesCount: discoveredPages.length});
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:235',message:'UI state updated',data:{allPagesCount:discoveredPages.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'REFRESH',runId:'manual-refresh3'})}).catch((e)=>{console.error('[DEBUG] Log fetch failed:',e);});
      // #endregion
      
      toast.success(`Discovered ${discoveredPages.length} pages`);
    } catch (error) {
      console.error('Error discovering pages:', error);
      toast.error('Failed to discover pages');
    } finally {
      setIsDiscoveringPages(false);
    }
  };

  const saveSelectedPages = async (pages: string[]) => {
    if (!user) {
      return;
    }

    try {
      setIsSavingPages(true);
      
      // Save to url_maps collection (separate from brand_dna)
      const urlMapsRef = doc(db, 'url_maps', workspaceId);
      
      const updateData = {
        selectedPages: pages,
        updatedAt: Timestamp.now().toDate(),
      };
      
      await setDoc(urlMapsRef, updateData, { merge: true });
      
      // If datastore exists, sync the changes to update target sites
      if (searchConfig?.dataStoreId) {
        try {
          const token = await user.getIdToken();
          const syncResponse = await fetch(`/api/workspace/${workspaceId}/datastore/sync-pages`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              selectedPages: pages,
            }),
          });

          if (syncResponse.ok) {
            const syncData = await syncResponse.json();
            setPageStatuses(syncData.pageStatuses || {});
            toast.success('Selected pages saved and synced with datastore');
          } else {
            // Don't fail the whole operation if sync fails
            console.warn('[Website Index] Failed to sync with datastore:', await syncResponse.text());
            toast.success('Selected pages saved (datastore sync pending)');
          }
        } catch (syncError) {
          // Don't fail the whole operation if sync fails
          console.error('[Website Index] Error syncing with datastore:', syncError);
          toast.success('Selected pages saved (datastore sync pending)');
        }
      } else {
        toast.success('Selected pages saved');
      }
      
      // Update original selected pages and clear unsaved changes flag
      setOriginalSelectedPages(pages);
      setHasUnsavedChanges(false);
    } catch (error) {
      console.error('Error saving pages:', error);
      toast.error('Failed to save selected pages');
    } finally {
      setIsSavingPages(false);
    }
  };

  const handleTogglePage = (url: string) => {
    setSelectedPages(prev => {
      const newPages = prev.includes(url)
        ? prev.filter(p => p !== url)
        : prev.length < 20
        ? [...prev, url]
        : prev;
      
      // Mark as having unsaved changes
      setHasUnsavedChanges(true);
      
      return newPages;
    });
  };

  const handleSelectAll = () => {
    // Select first 20 pages only (Vertex AI datastore limit)
    const allUrls = allPages.slice(0, 20).map(p => p.url);
    setSelectedPages(allUrls);
    setHasUnsavedChanges(true); // Mark as having unsaved changes
  };

  const handleDeselectAll = () => {
    
    setSelectedPages([]);
    setHasUnsavedChanges(true); // Mark as having unsaved changes
  };

  const handleManualSave = () => {
    // #region agent log
    console.log('[DEBUG] handleManualSave ENTRY', {selectedPagesCount: selectedPages.length, hasUnsavedChanges, originalCount: originalSelectedPages.length});
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:370',message:'handleManualSave ENTRY',data:{selectedPagesCount:selectedPages.length,selectedPages:selectedPages.slice(0,5),hasUnsavedChanges,originalCount:originalSelectedPages.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1',runId:'persist-debug3'})}).catch((e)=>{console.error('[DEBUG] Log fetch failed:',e);});
    // #endregion
    
    // Clear debounce timeout and save immediately
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    saveSelectedPages(selectedPages);
  };

  // Fetch page statuses from the API - gets REAL status from Vertex AI datastore
  const fetchPageStatuses = async (showToast = false) => {
    if (!user || !workspaceId || !searchConfig?.dataStoreId) return;

    try {
      if (showToast) {
        setIsRefreshingStatuses(true);
      }

      const token = await user.getIdToken();
      const response = await fetch(`/api/workspace/${workspaceId}/datastore/page-statuses`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const data = await response.json();
        setPageStatuses(data.pageStatuses || {});
        console.log('[Website Index] Loaded real page statuses from Vertex AI:', data.summary);
        
        if (showToast) {
          toast.success(`Status updated: ${data.summary.indexed} indexed, ${data.summary.not_indexed} not indexed`);
        }
      }
    } catch (error) {
      console.error('[Website Index] Error fetching page statuses:', error);
      if (showToast) {
        toast.error('Failed to refresh page statuses');
      }
    } finally {
      if (showToast) {
        setIsRefreshingStatuses(false);
      }
    }
  };

  // Handler for manual status refresh
  const handleRefreshStatuses = () => {
    fetchPageStatuses(true);
  };

  // Fetch page statuses when searchConfig is available
  useEffect(() => {
    if (searchConfig?.dataStoreId) {
      fetchPageStatuses();
    }
  }, [searchConfig?.dataStoreId]); // eslint-disable-line react-hooks/exhaustive-deps

  const getStatusInfo = () => {
    const statusConfig: Record<string, { label: string; dotColor: string }> = {
      creating: {
        label: 'Creating',
        dotColor: 'bg-blue-500',
      },
      verification_pending: {
        label: 'Verification Pending',
        dotColor: 'bg-yellow-500',
      },
      indexing: {
        label: 'Indexing',
        dotColor: 'bg-blue-500',
      },
      active: {
        label: 'Active',
        dotColor: 'bg-green-500',
      },
      error: {
        label: 'Error',
        dotColor: 'bg-red-500',
      },
    };

    // If no searchConfig but we have selected pages, we're in "creating" state
    if (!searchConfig && selectedPages.length > 0) {
      return statusConfig.creating;
    }

    if (!searchConfig) return null;

    return statusConfig[searchConfig.status] || statusConfig.verification_pending;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-6 h-6 animate-spin text-palette-navy" />
      </div>
    );
  }

  // Creating state - datastore is being created in background
  if (!searchConfig && selectedPages.length > 0) {
    return (
      <Card className="p-6 bg-white border-gray-200">
        <div className="space-y-6">
          {/* Header */}
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-50 rounded-lg">
              <Globe className="w-5 h-5 text-blue-600" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-gray-900">Website Index</h3>
              <p className="text-sm text-gray-600">
                Your website pages indexed for AI-powered content
              </p>
            </div>
          </div>

          {/* Creating Status Info */}
          <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
            <div className="flex items-start gap-2">
              <Loader2 className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5 animate-spin" />
              <div>
                <h4 className="font-medium text-blue-900 mb-1">Creating Index</h4>
                <p className="text-sm text-blue-800">
                  Your knowledge base is being set up with {selectedPages.length} selected pages.
                  This usually takes 30-60 seconds. The page will automatically update when ready.
                </p>
              </div>
            </div>
          </div>

          {/* Index Details */}
          <div className="grid grid-cols-2 gap-4">
            <div className="p-4 bg-gray-50 rounded-lg">
              <p className="text-sm font-medium text-gray-900 mb-2">Status</p>
              <div className="flex items-center gap-2">
                <div className={`w-2 h-2 rounded-full ${getStatusInfo()?.dotColor || 'bg-blue-500'}`} />
                <p className="text-sm text-gray-600">{getStatusInfo()?.label || 'Creating'}</p>
              </div>
            </div>

            <div className="p-4 bg-gray-50 rounded-lg">
              <p className="text-sm font-medium text-gray-900 mb-2">Selected Pages</p>
              <p className="text-sm text-gray-600">{selectedPages.length} pages</p>
            </div>
          </div>
        </div>
      </Card>
    );
  }

  // Not configured state
  if (!searchConfig) {
    return (
      <Card className="p-6 bg-white border-gray-200">
        <div className="flex items-start gap-3 mb-4">
          <div className="p-2 bg-blue-50 rounded-lg">
            <Globe className="w-5 h-5 text-blue-600" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-gray-900">Website Index</h3>
            <p className="text-sm text-gray-600">
              Your website pages are not yet indexed
            </p>
          </div>
        </div>

        <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
          <h4 className="font-medium text-blue-900 mb-2">What you&apos;ll get:</h4>
          <ul className="text-sm text-blue-800 space-y-1">
            <li>• Generate on-brand content grounded in your website</li>
            <li>• Reduce AI hallucinations with verified brand content</li>
            <li>• Get citations showing which pages influenced generated content</li>
            <li>• Ensure brand voice consistency across all AI-generated content</li>
          </ul>
        </div>
      </Card>
    );
  }

  // Configured state
  return (
    <div className="space-y-6">
      {/* Scorecards - Key Metrics */}
      <div className="grid grid-cols-2 gap-4">
        <Card className="p-4 bg-white border-gray-200">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-gray-900 mb-1">Domain</p>
              <p className="text-lg font-semibold text-gray-900">{searchConfig.domain}</p>
            </div>
            <a
              href={`https://${searchConfig.domain}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-palette-navy hover:text-palette-navy/80"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        </Card>

        <Card className="p-4 bg-white border-gray-200">
          <div className="flex items-center justify-between mb-1">
            <p className="text-sm font-medium text-gray-900">Status</p>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button className="text-gray-400 hover:text-gray-600 transition-colors">
                    <Info className="w-4 h-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs bg-white border border-gray-200 text-gray-700 shadow-md">
                  <p className="text-xs">
                    {searchConfig.status === 'creating' && (
                      <>Your knowledge base is being set up. This usually takes 30-60 seconds. The page will automatically update when ready.</>
                    )}
                    {searchConfig.status === 'verification_pending' && (
                      <>Google will send a verification email to the owner of <strong>{searchConfig.domain}</strong>. <strong>Important: Website indexing cannot begin until you verify domain ownership.</strong> Please check your email and follow the instructions to verify.</>
                    )}
                    {searchConfig.status === 'indexing' && (
                      <>Your domain is verified and pages are being indexed. This process usually takes 1-2 days. You&apos;ll be notified when the index is ready for AI-powered content generation.</>
                    )}
                    {searchConfig.status === 'active' && (
                      <>Your website content is fully indexed and ready to use for AI-powered content generation.</>
                    )}
                    {searchConfig.status === 'error' && (
                      <>An error occurred during the indexing process. Please check the configuration or contact support.</>
                    )}
                    {!['creating', 'verification_pending', 'indexing', 'active', 'error'].includes(searchConfig.status) && (
                      <>Current status: {getStatusInfo()?.label || 'Unknown'}</>
                    )}
                  </p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${getStatusInfo()?.dotColor || 'bg-gray-400'}`} />
            <p className="text-lg font-semibold text-gray-900">{getStatusInfo()?.label || 'Unknown'}</p>
          </div>
        </Card>

        <Card className="p-4 bg-white border-gray-200">
          <div className="flex items-center justify-between mb-1">
            <p className="text-sm font-medium text-gray-900">Indexed Pages</p>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button className="text-gray-400 hover:text-gray-600 transition-colors">
                    <Info className="w-4 h-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs bg-white border border-gray-200 text-gray-700 shadow-md">
                  <p className="text-xs">
                    Number of documents actually indexed in the datastore. This may differ from selected pages if indexing is in progress or if some pages failed to index.
                  </p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <p className="text-lg font-semibold text-gray-900">
            {indexedPagesCount}
          </p>
        </Card>

        {selectedPages.length > 0 && (
          <Card className="p-4 bg-white border-gray-200">
            <div className="flex items-center justify-between mb-1">
              <p className="text-sm font-medium text-gray-900">Pages Selected for Indexing</p>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button className="text-gray-400 hover:text-gray-600 transition-colors">
                      <Info className="w-4 h-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs bg-white border border-gray-200 text-gray-700 shadow-md">
                    <p className="text-xs">
                      Total number of pages selected for indexing from your website. These pages will be indexed in the datastore.
                    </p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
            <p className="text-lg font-semibold text-gray-900">
              {selectedPages.length}
            </p>
          </Card>
        )}

        {searchConfig.createdAt && (
          <Card className="p-4 bg-white border-gray-200">
            <p className="text-sm font-medium text-gray-900 mb-1">Created</p>
            <p className="text-lg font-semibold text-gray-900">
              {(() => {
                try {
                  const dateObj = new Date(searchConfig.createdAt);
                  return !isNaN(dateObj.getTime()) 
                    ? dateObj.toLocaleDateString()
                    : 'N/A';
                } catch {
                  return 'N/A';
                }
              })()}
            </p>
          </Card>
        )}
      </div>

      {/* URL Check - Check indexing status of specific URLs */}
      <URLCheck
        workspaceId={workspaceId}
        dataStoreId={searchConfig?.dataStoreId || null}
        domain={searchConfig?.domain || ''}
      />

      {/* Website Pages Card */}
      {(() => {
        return null;
      })()}
      {allPages.length > 0 ? (
        <div className="space-y-2">
          {/* Last Updated Indicator */}
          {lastMappedAt && (
            <div className="flex items-center justify-between px-4 py-2 bg-gray-50 rounded-lg border border-gray-200">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-gray-500" />
                <p className="text-sm text-gray-600">
                  Pages last discovered: {' '}
                  <span className="font-medium text-gray-900">
                    {(() => {
                      const daysAgo = Math.floor((Date.now() - lastMappedAt.getTime()) / (1000 * 60 * 60 * 24));
                      if (daysAgo === 0) return 'Today';
                      if (daysAgo === 1) return 'Yesterday';
                      if (daysAgo < 7) return `${daysAgo} days ago`;
                      return lastMappedAt.toLocaleDateString();
                    })()}
                  </span>
                </p>
              </div>
              <p className="text-xs text-gray-500">
                Click "Refresh Pages" to update
              </p>
            </div>
          )}
          
          <div className="h-[500px]">
            <PageSelector
              pages={allPages}
              selectedPages={new Set(selectedPages)}
              onTogglePage={handleTogglePage}
              onSelectAll={handleSelectAll}
              onDeselectAll={handleDeselectAll}
              maxPages={20}
              variant="brand-dna"
              isLoading={false}
              showActions={true}
              onRefresh={handleDiscoverPages}
              isRefreshing={isDiscoveringPages}
              onSave={handleManualSave}
              isSaving={isSavingPages}
              hasUnsavedChanges={hasUnsavedChanges}
              workspaceId={workspaceId}
              pageStatuses={pageStatuses}
              showStatuses={true}
              onRefreshStatuses={handleRefreshStatuses}
              isRefreshingStatuses={isRefreshingStatuses}
            />
          </div>
        </div>
      ) : selectedPages.length > 0 ? (
        <div className="space-y-4">
          <div className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
            <div className="flex items-start justify-between">
              <p className="text-sm text-yellow-800">
                No pages discovered yet. Click &quot;Discover Pages&quot; to find all available pages from your website.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDiscoverPages}
                disabled={isDiscoveringPages}
                className="ml-3 flex-shrink-0"
              >
                {isDiscoveringPages ? (
                  <>
                    <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                    Discovering...
                  </>
                ) : (
                  'Discover Pages'
                )}
              </Button>
            </div>
          </div>
          
          {/* Last Updated Indicator */}
          {lastMappedAt && (
            <div className="flex items-center justify-between px-4 py-2 bg-gray-50 rounded-lg border border-gray-200">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-gray-500" />
                <p className="text-sm text-gray-600">
                  Pages last discovered: {' '}
                  <span className="font-medium text-gray-900">
                    {(() => {
                      const daysAgo = Math.floor((Date.now() - lastMappedAt.getTime()) / (1000 * 60 * 60 * 24));
                      if (daysAgo === 0) return 'Today';
                      if (daysAgo === 1) return 'Yesterday';
                      if (daysAgo < 7) return `${daysAgo} days ago`;
                      return lastMappedAt.toLocaleDateString();
                    })()}
                  </span>
                </p>
              </div>
              <p className="text-xs text-gray-500">
                Click "Refresh Pages" to update
              </p>
            </div>
          )}
          
          <div className="h-[500px]">
            <PageSelector
              pages={selectedPages.map(url => ({ url }))}
              selectedPages={new Set(selectedPages)}
              onTogglePage={handleTogglePage}
              onSelectAll={handleSelectAll}
              onDeselectAll={handleDeselectAll}
              maxPages={20}
              variant="brand-dna"
              isLoading={false}
              showActions={true}
              onRefresh={handleDiscoverPages}
              isRefreshing={isDiscoveringPages}
              onSave={handleManualSave}
              isSaving={isSavingPages}
              hasUnsavedChanges={hasUnsavedChanges}
              workspaceId={workspaceId}
              pageStatuses={pageStatuses}
              showStatuses={true}
              onRefreshStatuses={handleRefreshStatuses}
              isRefreshingStatuses={isRefreshingStatuses}
            />
          </div>
        </div>
      ) : (
        <Card className="p-6 bg-white border-0">
          <div className="space-y-4">
            <h4 className="text-lg font-semibold text-gray-900">Website Pages</h4>
            <div className="p-4 bg-gray-50 border border-gray-200 rounded-lg text-center">
              <p className="text-sm text-gray-600 mb-3">
                No pages configured yet. Discover pages from your website to get started.
              </p>
              <Button
                onClick={handleDiscoverPages}
                disabled={isDiscoveringPages}
              >
                {isDiscoveringPages ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Discovering Pages...
                  </>
                ) : (
                  'Discover Pages'
                )}
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

