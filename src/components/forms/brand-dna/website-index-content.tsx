'use client';

import React, { useState, useEffect } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, Globe, CheckCircle2, AlertCircle, Clock, RefreshCw, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { PageSelector } from '@/components/website/page-selector';
import type { SearchConfig } from '@/types/database';

interface WebsiteIndexContentProps {
  workspaceId: string;
}

export function WebsiteIndexContent({ workspaceId }: WebsiteIndexContentProps) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [searchConfig, setSearchConfig] = useState<SearchConfig | null>(null);
  const [selectedPages, setSelectedPages] = useState<string[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  // Load search config and selected pages
  useEffect(() => {
    const loadData = async () => {
      if (!user || !workspaceId) return;

      try {
        setLoading(true);
        
        // Load search config
        const token = await user.getIdToken();
        const response = await fetch(`/api/workspace/${workspaceId}/search/status`, {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        });

        if (response.ok) {
          const data = await response.json();
          setSearchConfig(data.searchConfig);
        }

        // Load selected pages from brand DNA
        const brandResponse = await fetch(`/api/workspace/${workspaceId}/brand-dna`);
        if (brandResponse.ok) {
          const brandData = await brandResponse.json();
          setSelectedPages(brandData.brandIdentity?.selectedPages || []);
        }
      } catch (error) {
        console.error('Error loading website index data:', error);
      } finally {
        setLoading(false);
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
        
        // Show toast if status changed to active
        if (data.searchConfig?.status === 'active' && searchConfig?.status === 'verification_pending') {
          toast.success('Domain verified! Site index is now active.');
        }
      }
    } catch (error) {
      console.error('Error checking status:', error);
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
        {selectedPages.length > 0 && (
          <div className="border-t border-gray-200 pt-4">
            <h4 className="text-sm font-semibold text-gray-900 mb-3">Selected Pages</h4>
            <div className="h-[500px]">
              <PageSelector
                pages={selectedPages.map(url => ({ url }))}
                selectedPages={new Set(selectedPages)}
                onTogglePage={() => {}}
                onSelectAll={() => {}}
                onDeselectAll={() => {}}
                maxPages={20}
                variant="brand-dna"
                isLoading={false}
              />
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

