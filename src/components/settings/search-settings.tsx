'use client';

import React, { useState, useEffect } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Loader2, Search, CheckCircle2, AlertCircle, Clock, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import type { SearchConfig } from '@/types/database';

interface SearchSettingsProps {
  workspaceId: string;
  initialDomain?: string;
}

export function SearchSettings({ workspaceId, initialDomain }: SearchSettingsProps) {
  const { user } = useAuth();
  const [searchConfig, setSearchConfig] = useState<SearchConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [domain, setDomain] = useState(initialDomain || '');
  const [isEnabling, setIsEnabling] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Load current configuration
  useEffect(() => {
    loadSearchConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);

  // Poll for status updates if verification pending
  useEffect(() => {
    if (searchConfig?.status === 'verification_pending') {
      const interval = setInterval(() => {
        checkStatus();
      }, 30000); // Check every 30 seconds
      return () => clearInterval(interval);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchConfig?.status]);

  const loadSearchConfig = async () => {
    if (!user) return;

    try {
      setLoading(true);
      const token = await user.getIdToken();
      const response = await fetch(`/api/workspace/${workspaceId}/search/status`, {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const data = await response.json();
        setSearchConfig(data.searchConfig);
        if (data.searchConfig?.domain) {
          setDomain(data.searchConfig.domain);
        }
      }
    } catch (error) {
      console.error('Error loading search config:', error);
    } finally {
      setLoading(false);
    }
  };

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
          toast.success('Domain verified! Site search is now active.');
        }
      }
    } catch (error) {
      console.error('Error checking status:', error);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleEnableSearch = async () => {
    if (!user || !domain) {
      toast.error('Please enter a domain');
      return;
    }

    try {
      setIsEnabling(true);
      const token = await user.getIdToken();
      const response = await fetch(`/api/workspace/${workspaceId}/search/setup`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ domain }),
      });

      const data = await response.json();

      if (response.ok) {
        setSearchConfig(data.searchConfig);
        toast.success(data.message || 'Search setup initiated successfully!');
      } else {
        toast.error(data.error || 'Failed to enable search');
      }
    } catch (error) {
      console.error('Error enabling search:', error);
      toast.error('Failed to enable search');
    } finally {
      setIsEnabling(false);
    }
  };

  const getStatusBadge = () => {
    if (!searchConfig) return null;

    switch (searchConfig.status) {
      case 'active':
        return (
          <Badge variant="default" className="bg-green-500 hover:bg-green-600">
            <CheckCircle2 className="w-3 h-3 mr-1" />
            Active
          </Badge>
        );
      case 'verification_pending':
        return (
          <Badge variant="default" className="bg-yellow-500 hover:bg-yellow-600">
            <Clock className="w-3 h-3 mr-1" />
            Verification Pending
          </Badge>
        );
      case 'provisioning':
        return (
          <Badge variant="default" className="bg-blue-500 hover:bg-blue-600">
            <Loader2 className="w-3 h-3 mr-1 animate-spin" />
            Provisioning
          </Badge>
        );
      case 'failed':
        return (
          <Badge variant="destructive">
            <AlertCircle className="w-3 h-3 mr-1" />
            Failed
          </Badge>
        );
      default:
        return null;
    }
  };

  if (loading) {
    return (
      <Card className="p-6 bg-white border-gray-200">
        <div className="flex items-center justify-center py-8">
          <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-6 bg-white border-gray-200">
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-50 rounded-lg">
              <Search className="w-5 h-5 text-blue-600" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-gray-900">Site Search & RAG</h3>
              <p className="text-sm text-gray-600">
                Enable AI-powered search and grounded content generation from your website
              </p>
            </div>
          </div>
          {searchConfig && getStatusBadge()}
        </div>

        {/* Not Configured State */}
        {!searchConfig && (
          <div className="space-y-4">
            <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
              <h4 className="font-medium text-blue-900 mb-2">What you&apos;ll get:</h4>
              <ul className="text-sm text-blue-800 space-y-1">
                <li>• Generate on-brand content grounded in your website</li>
                <li>• Reduce AI hallucinations with verified brand content</li>
                <li>• Get citations showing which pages influenced generated content</li>
                <li>• Ensure brand voice consistency across all AI-generated content</li>
              </ul>
            </div>

            <div className="space-y-2">
              <Label htmlFor="domain">Website Domain</Label>
              <Input
                id="domain"
                type="text"
                placeholder="example.com"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                disabled={isEnabling}
              />
              <p className="text-xs text-gray-500">
                Enter your website domain (without https://)
              </p>
            </div>

            <Button
              onClick={handleEnableSearch}
              disabled={isEnabling || !domain}
              className="w-full"
            >
              {isEnabling ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Enabling...
                </>
              ) : (
                <>
                  <Search className="w-4 h-4 mr-2" />
                  Enable Site Search
                </>
              )}
            </Button>
          </div>
        )}

        {/* Verification Pending State */}
        {searchConfig?.status === 'verification_pending' && (
          <div className="space-y-4">
            <div className="p-4 bg-yellow-50 border-l-4 border-yellow-400 rounded-lg">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-yellow-600 flex-shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-semibold text-yellow-900 mb-2">Domain Verification Required</h4>
                  <p className="text-sm text-yellow-800 mb-3">
                    <strong>Important:</strong> Your website indexing cannot start until you verify ownership of{' '}
                    <strong>{searchConfig.domain}</strong>. Google has sent a verification email to the domain owner.
                    Please check your email and follow the instructions to verify domain ownership.
                  </p>
                  <p className="text-xs text-yellow-700 mb-2">
                    <strong>Verification methods:</strong> HTML file upload, DNS record, Google Analytics, or Google Tag Manager
                  </p>
                  <p className="text-xs text-yellow-700">
                    <strong>After verification:</strong> It takes 24-48 hours for Google to index your pages.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-lg">
              <div>
                <p className="text-sm font-medium text-gray-900">Domain: {searchConfig.domain}</p>
                <p className="text-xs text-gray-500">Status: Waiting for verification</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={checkStatus}
                disabled={isRefreshing}
              >
                {isRefreshing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <RefreshCw className="w-4 h-4 mr-2" />
                    Refresh Status
                  </>
                )}
              </Button>
            </div>
          </div>
        )}

        {/* Active State */}
        {searchConfig?.status === 'active' && (
          <div className="space-y-4">
            <div className="p-4 bg-green-50 border border-green-200 rounded-lg">
              <h4 className="font-medium text-green-900 mb-2">✓ Site Search Active</h4>
              <p className="text-sm text-green-800">
                Your website is indexed and ready for AI-powered content generation.
                All campaign content will now be grounded in your verified brand content.
              </p>
            </div>

            <div className="p-4 bg-gray-50 rounded-lg space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">Domain:</span>
                <span className="font-medium text-gray-900">{searchConfig.domain}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">Data Store ID:</span>
                <span className="font-mono text-xs text-gray-700">{searchConfig.dataStoreId}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">Enabled:</span>
                <span className="text-gray-900">
                  {new Date(searchConfig.createdAt).toLocaleDateString()}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Failed State */}
        {searchConfig?.status === 'failed' && (
          <div className="space-y-4">
            <div className="p-4 bg-red-50 border border-red-200 rounded-lg">
              <h4 className="font-medium text-red-900 mb-2">Setup Failed</h4>
              <p className="text-sm text-red-800">
                {searchConfig.error || 'An error occurred during setup. Please try again.'}
              </p>
            </div>

            <Button
              variant="outline"
              onClick={() => setSearchConfig(null)}
              className="w-full"
            >
              Try Again
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

