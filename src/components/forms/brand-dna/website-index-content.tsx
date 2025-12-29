'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, Globe, CheckCircle2, AlertCircle, Clock, RefreshCw, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { PageSelector } from '@/components/website/page-selector';
import type { SearchConfig, BrandDNA } from '@/types/database';
import { doc, setDoc, Timestamp } from 'firebase/firestore';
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
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSavingPages, setIsSavingPages] = useState(false);
  const [isDiscoveringPages, setIsDiscoveringPages] = useState(false);
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Load search config and brand DNA (including selected + discoverable pages)
  useEffect(() => {
    const loadData = async () => {
      if (!user || !workspaceId) {
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:27',message:'loadData skipped - no user or workspaceId',data:{hasUser:!!user,workspaceId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'O1',runId:'fix9'})}).catch(()=>{});
        // #endregion
        return;
      }

      try {
        setLoading(true);
        const token = await user.getIdToken();
        
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:35',message:'Starting loadData',data:{workspaceId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'O1',runId:'fix9'})}).catch(()=>{});
        // #endregion
        
        // Load search config
        const response = await fetch(`/api/workspace/${workspaceId}/search/status`, {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        });

        if (response.ok) {
          const data = await response.json();
          setSearchConfig(data.searchConfig);
          
          // Check if response contains an error even though status is 200
          if (data.error) {
            setStatusError(data.error);
          } else {
            setStatusError(null); // Clear any previous errors
          }
          
          // #region agent log
          fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:47',message:'Search config loaded',data:{hasConfig:!!data.searchConfig,hasError:!!data.error},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'O1',runId:'fix9'})}).catch(()=>{});
          // #endregion
        } else {
          const errorData = await response.json().catch(() => ({ error: 'Failed to load status' }));
          setStatusError(errorData.error || `Status load failed with code ${response.status}`);
        }

        // Load brand DNA to get selected pages AND discoverable pages
        const brandResponse = await fetch(`/api/workspace/${workspaceId}/brand-dna`);
        if (brandResponse.ok) {
          const brandData = await brandResponse.json();
          const pages = brandData.brandIdentity?.selectedPages || [];
          const discoverable = brandData.brandIdentity?.discoverablePages || [];
          
          setSelectedPages(pages);
          
          // #region agent log
          fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:58',message:'Brand DNA API response',data:{selectedPagesCount:pages.length,selectedPagesUrls:pages,discoverablePagesCount:discoverable.length,website:brandData.brandIdentity?.website},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'Q1',runId:'fix11'})}).catch(()=>{});
          // #endregion

          // Use stored discoverable pages if available, otherwise fallback to selected pages
          if (discoverable.length > 0) {
            setAllPages(discoverable);
            // #region agent log
            fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:67',message:'Using stored discoverable pages',data:{count:discoverable.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'O2',runId:'fix9'})}).catch(()=>{});
            // #endregion
          } else if (pages.length > 0) {
            // Fallback: Use selected pages as the available pages list
            setAllPages(pages.map(url => ({ url })));
            // #region agent log
            fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:73',message:'No discoverable pages - using selected as fallback',data:{count:pages.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'O2',runId:'fix9'})}).catch(()=>{});
            // #endregion
          }
        }
      } catch (error) {
        console.error('Error loading website index data:', error);
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:79',message:'Error in loadData',data:{error:String(error)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'O1',runId:'fix9'})}).catch(()=>{});
        // #endregion
      } finally {
        setLoading(false);
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:85',message:'loadData complete',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'O1',runId:'fix9'})}).catch(()=>{});
        // #endregion
      }
    };

    loadData();
  }, [user, workspaceId]);

  const checkStatus = async () => {
    if (!user || isRefreshing) return;

    try {
      setIsRefreshing(true);
      const token = await user.getIdToken();
      const response = await fetch(`/api/workspace/${workspaceId}/search/status`, {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const data = await response.json();
        setSearchConfig(data.searchConfig);
        
        // Check if response contains an error even though status is 200
        if (data.error) {
          setStatusError(data.error);
          toast.error(`Status check error: ${data.error}`);
        } else {
          setStatusError(null); // Clear any previous errors
          
          // Show toast if status changed to active
          if (data.searchConfig?.status === 'active' && searchConfig?.status === 'verification_pending') {
            toast.success('Domain verified! Site index is now active.');
          }
        }
      } else {
        const errorData = await response.json().catch(() => ({ error: 'Failed to check status' }));
        setStatusError(errorData.error || `Status check failed with code ${response.status}`);
      }
    } catch (error) {
      console.error('Error checking status:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
      setStatusError(errorMessage);
      toast.error(`Failed to check status: ${errorMessage}`);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleResync = async () => {
    if (!user || isSyncing) return;

    try {
      setIsSyncing(true);
      const token = await user.getIdToken();
      
      const response = await fetch(`/api/workspace/${workspaceId}/search/setup-from-onboarding`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      if (response.ok) {
        const data = await response.json();
        setSearchConfig(data.searchConfig);
        toast.success('Website index re-synced successfully');
      } else {
        throw new Error('Failed to re-sync website index');
      }
    } catch (error) {
      console.error('Error re-syncing:', error);
      toast.error('Failed to re-sync website index');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDiscoverPages = async () => {
    if (!user || isDiscoveringPages) return;

    try {
      setIsDiscoveringPages(true);
      const token = await user.getIdToken();
      
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:165',message:'handleDiscoverPages called',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'O3',runId:'fix9'})}).catch(()=>{});
      // #endregion
      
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
      
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:183',message:'Calling map-website API on demand',data:{website},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'O3',runId:'fix9'})}).catch(()=>{});
      // #endregion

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
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:203',message:'Pages discovered successfully',data:{count:discoveredPages.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'O3',runId:'fix9'})}).catch(()=>{});
      // #endregion

      // Save discovered pages to brand DNA
      const brandDnaData: Partial<BrandDNA> = {
        workspaceId: workspaceId,
        updatedAt: Timestamp.now().toDate(),
        brandIdentity: {
          discoverablePages: discoveredPages,
        },
      };
      
      const brandDnaRef = doc(db, 'brand_dna', workspaceId);
      await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true });
      
      // Update UI state
      setAllPages(discoveredPages);
      
      toast.success(`Discovered ${discoveredPages.length} pages`);
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:224',message:'Discoverable pages saved to brand DNA',data:{count:discoveredPages.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'O3',runId:'fix9'})}).catch(()=>{});
      // #endregion
    } catch (error) {
      console.error('Error discovering pages:', error);
      toast.error('Failed to discover pages');
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:231',message:'Error discovering pages',data:{error:String(error)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'O3',runId:'fix9'})}).catch(()=>{});
      // #endregion
    } finally {
      setIsDiscoveringPages(false);
    }
  };

  const saveSelectedPages = async (pages: string[]) => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:191',message:'saveSelectedPages called',data:{pagesCount:pages.length,allPagesCount:allPages.length,hasUser:!!user,workspaceId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'P1',runId:'fix10'})}).catch(()=>{});
    // #endregion
    
    if (!user) return;

    try {
      setIsSavingPages(true);
      
      // Save both selectedPages AND discoverablePages to preserve unselected items
      const brandDnaData: Partial<BrandDNA> = {
        workspaceId: workspaceId,
        updatedAt: Timestamp.now().toDate(),
        brandIdentity: {
          selectedPages: pages,
          // Preserve the full list of discoverable pages so unselected pages remain visible
          discoverablePages: allPages,
        },
      };
      
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:208',message:'Saving to Firestore',data:{selectedCount:pages.length,discoverableCount:allPages.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'P1',runId:'fix10'})}).catch(()=>{});
      // #endregion
      
      const brandDnaRef = doc(db, 'brand_dna', workspaceId);
      await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true });
      
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:215',message:'Save successful',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'P1',runId:'fix10'})}).catch(()=>{});
      // #endregion
      
      toast.success('Selected pages saved');
    } catch (error) {
      console.error('Error saving pages:', error);
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:222',message:'Save exception caught',data:{error:String(error)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'P1',runId:'fix10'})}).catch(()=>{});
      // #endregion
      toast.error('Failed to save selected pages');
    } finally {
      setIsSavingPages(false);
    }
  };

  const debouncedSave = useCallback((pages: string[]) => {
    // Clear existing timeout
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    
    // Set new timeout
    saveTimeoutRef.current = setTimeout(() => {
      saveSelectedPages(pages);
    }, 2000); // Save after 2 seconds of inactivity
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Intentionally empty - we want a stable reference

  const handleTogglePage = (url: string) => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:234',message:'handleTogglePage called',data:{url},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'N4',runId:'fix7'})}).catch(()=>{});
    // #endregion
    
    setSelectedPages(prev => {
      const newPages = prev.includes(url)
        ? prev.filter(p => p !== url)
        : prev.length < 20
        ? [...prev, url]
        : prev;
      
      // REMOVED: Auto-save - user wants manual save only
      // debouncedSave(newPages);
      
      return newPages;
    });
  };

  const handleSelectAll = () => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:249',message:'handleSelectAll called',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'N4',runId:'fix7'})}).catch(()=>{});
    // #endregion
    
    const allUrls = allPages.slice(0, 20).map(p => p.url);
    setSelectedPages(allUrls);
    // REMOVED: Auto-save - user wants manual save only
    // debouncedSave(allUrls);
  };

  const handleDeselectAll = () => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:256',message:'handleDeselectAll called',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'N4',runId:'fix7'})}).catch(()=>{});
    // #endregion
    
    setSelectedPages([]);
    // REMOVED: Auto-save - user wants manual save only
    // debouncedSave([]);
  };

  const handleManualSave = () => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:260',message:'handleManualSave called',data:{selectedPagesCount:selectedPages.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'N4',runId:'fix7'})}).catch(()=>{});
    // #endregion
    
    // Clear debounce timeout and save immediately
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    saveSelectedPages(selectedPages);
  };

  const getStatusBadge = () => {
    if (!searchConfig) return null;

    const statusConfig: Record<string, { icon: React.ReactNode; label: string; className: string }> = {
      verification_pending: {
        icon: <Clock className="w-3 h-3" />,
        label: 'Verification Pending',
        className: 'bg-yellow-50 text-yellow-700 border-yellow-200',
      },
      active: {
        icon: <CheckCircle2 className="w-3 h-3" />,
        label: 'Active',
        className: 'bg-green-50 text-green-700 border-green-200',
      },
      error: {
        icon: <AlertCircle className="w-3 h-3" />,
        label: 'Error',
        className: 'bg-red-50 text-red-700 border-red-200',
      },
    };

    const config = statusConfig[searchConfig.status] || statusConfig.verification_pending;

    return (
      <Badge className={`flex items-center gap-1.5 border ${config.className}`} variant="outline">
        {config.icon}
        {config.label}
      </Badge>
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-6 h-6 animate-spin text-palette-navy" />
      </div>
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

        {selectedPages.length > 0 && (
          <div className="mt-4">
            <p className="text-sm text-gray-600 mb-2">
              You have {selectedPages.length} pages selected from onboarding
            </p>
            <Button
              onClick={handleResync}
              disabled={isSyncing}
              className="w-full bg-palette-navy hover:bg-palette-navy/90"
            >
              {isSyncing ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Creating Index...
                </>
              ) : (
                <>
                  <Globe className="w-4 h-4 mr-2" />
                  Create Website Index
                </>
              )}
            </Button>
          </div>
        )}
      </Card>
    );
  }

  // Configured state
  return (
    <Card className="p-6 bg-white border-gray-200">
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between">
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
          {getStatusBadge()}
        </div>

        {/* Status Info */}
        {searchConfig.status === 'verification_pending' && (
          <div className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
            <h4 className="font-medium text-yellow-900 mb-2">Domain Verification Required</h4>
            <p className="text-sm text-yellow-800 mb-3">
              Google will send a verification email to the owner of <strong>{searchConfig.domain}</strong>.
              Please check your email and follow the instructions to verify domain ownership.
            </p>
          </div>
        )}

        {/* Error Info */}
        {statusError && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-lg">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
              <div>
                <h4 className="font-medium text-red-900 mb-1">Status Check Error</h4>
                <p className="text-sm text-red-800">
                  {statusError}
                </p>
                <p className="text-sm text-red-700 mt-2">
                  This may indicate that the datastore hasn't been created yet or there's a configuration issue.
                  Try clicking "Re-sync Pages" to recreate the index.
                </p>
              </div>
            </div>
          </div>
        )}

        {searchConfig.status === 'active' && (
          <div className="p-4 bg-green-50 border border-green-200 rounded-lg">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
              <div>
                <h4 className="font-medium text-green-900 mb-1">Index Active</h4>
                <p className="text-sm text-green-800">
                  Your website content is indexed and ready to use for AI-powered content generation.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Index Details */}
        <div className="space-y-3">
          <div className="flex items-center justify-between p-4 bg-gray-50 rounded-lg">
            <div>
              <p className="text-sm font-medium text-gray-900">Domain</p>
              <p className="text-sm text-gray-600">{searchConfig.domain}</p>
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

          {selectedPages.length > 0 && (
            <div className="p-4 bg-gray-50 rounded-lg">
              <p className="text-sm font-medium text-gray-900 mb-2">Indexed Pages</p>
              <p className="text-sm text-gray-600">{selectedPages.length} pages</p>
            </div>
          )}

          {searchConfig.createdAt && (
            <div className="p-4 bg-gray-50 rounded-lg">
              <p className="text-sm font-medium text-gray-900 mb-1">Created</p>
              <p className="text-sm text-gray-600">
                {new Date(searchConfig.createdAt).toLocaleDateString()}
              </p>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex gap-3">
          {searchConfig.status === 'verification_pending' && (
            <Button
              variant="outline"
              onClick={checkStatus}
              disabled={isRefreshing}
              className="flex-1"
            >
              {isRefreshing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Check Status
                </>
              )}
            </Button>
          )}
          
          <Button
            onClick={handleResync}
            disabled={isSyncing}
            className="flex-1 bg-palette-navy hover:bg-palette-navy/90"
          >
            {isSyncing ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Re-syncing...
              </>
            ) : (
              <>
                <RefreshCw className="w-4 h-4 mr-2" />
                Re-sync Pages
              </>
            )}
          </Button>
        </div>

        {/* Page Selector */}
        {(() => {
          // #region agent log
          fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'website-index-content.tsx:365',message:'Rendering page selector section',data:{allPagesLength:allPages.length,selectedPagesLength:selectedPages.length,willRender:allPages.length>0},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'G',runId:'fix6'})}).catch(()=>{});
          // #endregion
          return null;
        })()}
        {allPages.length > 0 ? (
          <div className="border-t border-gray-200 pt-4">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-semibold text-gray-900">
                Website Pages
                {isSavingPages && <span className="text-xs text-gray-500 ml-2">(saving...)</span>}
              </h4>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDiscoverPages}
                  disabled={isDiscoveringPages}
                >
                  {isDiscoveringPages ? (
                    <>
                      <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                      Discovering...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-3 h-3 mr-1" />
                      Refresh Pages
                    </>
                  )}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleManualSave}
                  disabled={isSavingPages}
                >
                  {isSavingPages ? 'Saving...' : 'Save Changes'}
                </Button>
              </div>
            </div>
            <p className="text-xs text-gray-600 mb-3">
              Select the pages you want to include, then click "Save Changes"
            </p>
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
              />
            </div>
          </div>
        ) : selectedPages.length > 0 ? (
          <div className="border-t border-gray-200 pt-4">
            <div className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg mb-4">
              <div className="flex items-start justify-between">
                <p className="text-sm text-yellow-800">
                  No pages discovered yet. Click "Discover Pages" to find all available pages from your website.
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
            <div className="h-[500px] mt-4">
              <PageSelector
                pages={selectedPages.map(url => ({ url }))}
                selectedPages={new Set(selectedPages)}
                onTogglePage={handleTogglePage}
                onSelectAll={handleSelectAll}
                onDeselectAll={handleDeselectAll}
                maxPages={20}
                variant="brand-dna"
                isLoading={false}
              />
            </div>
          </div>
        ) : (
          <div className="border-t border-gray-200 pt-4">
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
        )}
      </div>
    </Card>
  );
}

