'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Loader2,
  Globe,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Plus,
  Filter,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface TargetSite {
  uriPattern: string;
  type: 'INCLUDE' | 'EXCLUDE';
  exactMatch: boolean;
  generatedUriPattern?: string;
  siteVerificationState?: 'VERIFIED' | 'UNVERIFIED' | 'EXEMPTED' | 'SITE_VERIFICATION_STATE_UNSPECIFIED';
  indexingStatus?: 'SUCCEEDED' | 'PENDING' | 'FAILED' | 'DELETING' | 'CANCELLABLE' | 'CANCELLED';
  updateTime?: string;
}

interface SitemapEntry {
  uri: string;
}

interface VertexDatastoreManagerProps {
  workspaceId: string;
  dataStoreId: string | null;
  domain: string;
}

export function VertexDatastoreManager({
  workspaceId,
  dataStoreId,
  domain,
}: VertexDatastoreManagerProps) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [targetSites, setTargetSites] = useState<TargetSite[]>([]);
  const [sitemaps, setSitemaps] = useState<SitemapEntry[]>([]);
  const [addingSite, setAddingSite] = useState(false);
  const [addingSitemap, setAddingSitemap] = useState(false);
  const [deletingItem, setDeletingItem] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');
  const [documentCount, setDocumentCount] = useState<number | null>(null);
  const [datastoreSize, setDatastoreSize] = useState<string | null>(null);

  // Dialog states
  const [showAddSiteDialog, setShowAddSiteDialog] = useState(false);
  const [showAddSitemapDialog, setShowAddSitemapDialog] = useState(false);
  const [newSitePattern, setNewSitePattern] = useState('');
  const [newSiteType, setNewSiteType] = useState<'INCLUDE' | 'EXCLUDE'>('INCLUDE');
  const [newSitemapUrl, setNewSitemapUrl] = useState('');

  const loadDatastoreConfig = useCallback(async () => {
    if (!user || !workspaceId || !dataStoreId) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const token = await user.getIdToken();

      // Fetch target sites from GCP
      const sitesResponse = await fetch(
        `/api/workspace/${workspaceId}/vertex/target-sites`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (sitesResponse.ok) {
        const sitesData = await sitesResponse.json();
        setTargetSites(sitesData.targetSites || []);
      } else {
        console.error('Failed to load target sites');
      }

      // Fetch sitemaps (if supported by your backend)
      // Note: GCP Discovery Engine API may not expose sitemaps separately
      // You might need to identify sitemaps from target sites or use a different approach
      const sitemapsResponse = await fetch(
        `/api/workspace/${workspaceId}/vertex/sitemaps`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (sitemapsResponse.ok) {
        const sitemapsData = await sitemapsResponse.json();
        setSitemaps(sitemapsData.sitemaps || []);
      }

      // Fetch datastore statistics
      const statsResponse = await fetch(
        `/api/workspace/${workspaceId}/vertex/stats`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (statsResponse.ok) {
        const statsData = await statsResponse.json();
        setDocumentCount(statsData.documentCount);
        setDatastoreSize(statsData.datastoreSize);
      } else {
        console.error('Failed to load datastore stats');
      }
    } catch (error) {
      console.error('Error loading datastore config:', error);
      toast.error('Failed to load datastore configuration');
    } finally {
      setLoading(false);
    }
  }, [user, workspaceId, dataStoreId]);

  useEffect(() => {
    loadDatastoreConfig();
  }, [loadDatastoreConfig]);

  const handleAddSite = async () => {
    if (!user || !newSitePattern.trim() || !dataStoreId) return;

    try {
      setAddingSite(true);
      const token = await user.getIdToken();

      const response = await fetch(
        `/api/workspace/${workspaceId}/vertex/target-sites`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            uriPattern: newSitePattern,
            type: newSiteType,
          }),
        }
      );

      if (response.ok) {
        toast.success('Site pattern added successfully');
        setShowAddSiteDialog(false);
        setNewSitePattern('');
        setNewSiteType('INCLUDE');
        await loadDatastoreConfig();
      } else {
        const error = await response.json();
        toast.error(error.error || 'Failed to add site pattern');
      }
    } catch (error) {
      console.error('Error adding site:', error);
      toast.error('Failed to add site pattern');
    } finally {
      setAddingSite(false);
    }
  };

  const handleDeleteSite = async (uriPattern: string) => {
    if (!user || !dataStoreId) return;

    try {
      setDeletingItem(uriPattern);
      const token = await user.getIdToken();

      const response = await fetch(
        `/api/workspace/${workspaceId}/vertex/target-sites`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ uriPattern }),
        }
      );

      if (response.ok) {
        toast.success('Site pattern deleted successfully');
        await loadDatastoreConfig();
      } else {
        const error = await response.json();
        toast.error(error.error || 'Failed to delete site pattern');
      }
    } catch (error) {
      console.error('Error deleting site:', error);
      toast.error('Failed to delete site pattern');
    } finally {
      setDeletingItem(null);
    }
  };

  const handleAddSitemap = async () => {
    if (!user || !newSitemapUrl.trim() || !dataStoreId) return;

    try {
      setAddingSitemap(true);
      const token = await user.getIdToken();

      const response = await fetch(
        `/api/workspace/${workspaceId}/vertex/sitemaps`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ uri: newSitemapUrl }),
        }
      );

      if (response.ok) {
        toast.success('Sitemap added successfully');
        setShowAddSitemapDialog(false);
        setNewSitemapUrl('');
        await loadDatastoreConfig();
      } else {
        const error = await response.json();
        toast.error(error.error || 'Failed to add sitemap');
      }
    } catch (error) {
      console.error('Error adding sitemap:', error);
      toast.error('Failed to add sitemap');
    } finally {
      setAddingSitemap(false);
    }
  };

  const handleDeleteSitemap = async (uri: string) => {
    if (!user || !dataStoreId) return;

    try {
      setDeletingItem(uri);
      const token = await user.getIdToken();

      const response = await fetch(
        `/api/workspace/${workspaceId}/vertex/sitemaps`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ uri }),
        }
      );

      if (response.ok) {
        toast.success('Sitemap deleted successfully');
        await loadDatastoreConfig();
      } else {
        const error = await response.json();
        toast.error(error.error || 'Failed to delete sitemap');
      }
    } catch (error) {
      console.error('Error deleting sitemap:', error);
      toast.error('Failed to delete sitemap');
    } finally {
      setDeletingItem(null);
    }
  };

  const getStatusBadge = (site: TargetSite) => {
    const isVerified =
      site.siteVerificationState === 'VERIFIED' ||
      site.siteVerificationState === 'EXEMPTED';
    
    return isVerified ? (
      <div className="flex items-center gap-1.5 text-green-700">
        <CheckCircle2 className="w-4 h-4" />
        <span className="text-sm">Domain verified</span>
      </div>
    ) : (
      <div className="flex items-center gap-1.5 text-yellow-700">
        <AlertCircle className="w-4 h-4" />
        <span className="text-sm">Verification pending</span>
      </div>
    );
  };

  const formatDate = (dateString?: string) => {
    if (!dateString) return 'N/A';
    try {
      const date = new Date(dateString);
      return date.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return 'N/A';
    }
  };

  const filteredSites = targetSites.filter((site) =>
    site.uriPattern.toLowerCase().includes(filterText.toLowerCase())
  );

  const filteredSitemaps = sitemaps.filter((sitemap) =>
    sitemap.uri.toLowerCase().includes(filterText.toLowerCase())
  );

  if (!dataStoreId) {
    return (
      <Card className="p-6 bg-white border-gray-200">
        <div className="flex items-start gap-3">
          <div className="p-2 bg-gray-50 rounded-lg">
            <Globe className="w-5 h-5 text-gray-400" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">
              Website Configuration
            </h3>
            <p className="text-sm text-gray-600">
              No datastore configured. Create a website index to manage your
              site configuration.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-6 h-6 animate-spin text-palette-navy" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Datastore Statistics */}
      <Card className="bg-white border-gray-200">
        <div className="p-6">
          <h3 className="text-lg font-semibold text-gray-900 mb-4">Datastore Information</h3>
          <div className="grid grid-cols-2 gap-4">
            <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
              <p className="text-sm font-medium text-gray-900 mb-1">Number of datastore documents</p>
              <p className="text-2xl font-semibold text-gray-900">
                {documentCount !== null ? documentCount.toLocaleString() : '-'}
              </p>
            </div>
            <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
              <p className="text-sm font-medium text-gray-900 mb-1">Datastore size</p>
              <p className="text-2xl font-semibold text-gray-900">
                {datastoreSize || '-'}
              </p>
              {!datastoreSize && documentCount !== null && (
                <p className="text-xs text-gray-500 mt-1">
                  Size information not available via API
                </p>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Sites Section */}
      <Card className="bg-white border-gray-200">
        <div className="p-6 border-b border-gray-200">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-lg font-semibold text-gray-900">Sites</h3>
              <p className="text-sm text-gray-600 mt-1">
                Manage URL patterns for your website index
              </p>
            </div>
            <Button
              onClick={() => setShowAddSiteDialog(true)}
              className="bg-palette-navy hover:bg-palette-navy/90 text-white"
              size="sm"
            >
              <Plus className="w-4 h-4 mr-2" />
              Specify websites
            </Button>
          </div>

          {/* Sites Table Header */}
          <div className="grid grid-cols-12 gap-4 px-4 py-2 bg-gray-50 border-y border-gray-200 text-sm font-medium text-gray-700">
            <div className="col-span-4">URL pattern</div>
            <div className="col-span-3">Included or excluded</div>
            <div className="col-span-3">Status</div>
            <div className="col-span-2">Last pattern edit</div>
          </div>

          {/* Sites List */}
          <div className="divide-y divide-gray-200">
            {filteredSites.length === 0 ? (
              <div className="px-4 py-8 text-center text-gray-500">
                No URL patterns configured
              </div>
            ) : (
              filteredSites.map((site) => (
                <div
                  key={site.uriPattern}
                  className="grid grid-cols-12 gap-4 px-4 py-3 items-center hover:bg-gray-50"
                >
                  <div className="col-span-4 text-sm text-gray-900 font-mono">
                    {site.uriPattern}
                  </div>
                  <div className="col-span-3">
                    <span
                      className={`inline-flex items-center gap-1 text-sm ${
                        site.type === 'INCLUDE'
                          ? 'text-green-700'
                          : 'text-red-700'
                      }`}
                    >
                      <Plus className="w-3 h-3" />
                      {site.type === 'INCLUDE' ? 'Included' : 'Excluded'}
                    </span>
                  </div>
                  <div className="col-span-3">{getStatusBadge(site)}</div>
                  <div className="col-span-1 text-sm text-gray-600">
                    {formatDate(site.updateTime)}
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDeleteSite(site.uriPattern)}
                      disabled={deletingItem === site.uriPattern}
                      className="text-gray-600 hover:text-red-600"
                    >
                      {deletingItem === site.uriPattern ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </Card>

      {/* Sitemap Section */}
      <Card className="bg-white border-gray-200">
        <div className="p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-lg font-semibold text-gray-900">Sitemap</h3>
              <p className="text-sm text-gray-600 mt-1">
                Add sitemap URLs to help discover your content
              </p>
            </div>
            <Button
              onClick={() => setShowAddSitemapDialog(true)}
              className="bg-palette-navy hover:bg-palette-navy/90 text-white"
              size="sm"
            >
              <Plus className="w-4 h-4 mr-2" />
              Add Sitemap
            </Button>
          </div>

          {/* Filter Input */}
          <div className="mb-4">
            <div className="relative">
              <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <Input
                placeholder="Enter property name or value"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                className="pl-9 bg-white border-gray-200"
              />
            </div>
          </div>

          {/* Sitemaps Table Header */}
          <div className="border-y border-gray-200 px-4 py-2 bg-gray-50">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-gray-700">URL</span>
            </div>
          </div>

          {/* Sitemaps List */}
          <div className="divide-y divide-gray-200">
            {filteredSitemaps.length === 0 ? (
              <div className="px-4 py-8 text-center text-gray-500">
                No sitemaps configured
              </div>
            ) : (
              filteredSitemaps.map((sitemap) => (
                <div
                  key={sitemap.uri}
                  className="flex items-center justify-between px-4 py-3 hover:bg-gray-50"
                >
                  <span className="text-sm text-gray-900 font-mono">
                    {sitemap.uri}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDeleteSitemap(sitemap.uri)}
                    disabled={deletingItem === sitemap.uri}
                    className="text-gray-600 hover:text-red-600"
                  >
                    {deletingItem === sitemap.uri ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>
      </Card>

      {/* Add Site Dialog */}
      <Dialog open={showAddSiteDialog} onOpenChange={setShowAddSiteDialog}>
        <DialogContent className="bg-white border-gray-200">
          <DialogHeader>
            <DialogTitle>Add URL Pattern</DialogTitle>
            <DialogDescription>
              Specify a URL pattern to include or exclude from your website index.
              Use * as a wildcard (e.g., example.com/blog/*).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="url-pattern">URL Pattern</Label>
              <Input
                id="url-pattern"
                placeholder={`${domain}/*`}
                value={newSitePattern}
                onChange={(e) => setNewSitePattern(e.target.value)}
                className="bg-white border-gray-200"
              />
              <p className="text-xs text-gray-500">
                Do not include http:// or https:// protocol
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="pattern-type">Type</Label>
              <select
                id="pattern-type"
                value={newSiteType}
                onChange={(e) =>
                  setNewSiteType(e.target.value as 'INCLUDE' | 'EXCLUDE')
                }
                className="w-full px-3 py-2 border border-gray-200 rounded-md bg-white"
              >
                <option value="INCLUDE">Include</option>
                <option value="EXCLUDE">Exclude</option>
              </select>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowAddSiteDialog(false)}
              className="border-gray-200"
            >
              Cancel
            </Button>
            <Button
              onClick={handleAddSite}
              disabled={!newSitePattern.trim() || addingSite}
              className="bg-palette-navy hover:bg-palette-navy/90 text-white"
            >
              {addingSite ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Adding...
                </>
              ) : (
                'Add Pattern'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Sitemap Dialog */}
      <Dialog open={showAddSitemapDialog} onOpenChange={setShowAddSitemapDialog}>
        <DialogContent className="bg-white border-gray-200">
          <DialogHeader>
            <DialogTitle>Add Sitemap</DialogTitle>
            <DialogDescription>
              Enter the full URL of your sitemap (e.g., https://example.com/sitemap.xml)
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="sitemap-url">Sitemap URL</Label>
              <Input
                id="sitemap-url"
                placeholder={`https://${domain}/sitemap.xml`}
                value={newSitemapUrl}
                onChange={(e) => setNewSitemapUrl(e.target.value)}
                className="bg-white border-gray-200"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowAddSitemapDialog(false)}
              className="border-gray-200"
            >
              Cancel
            </Button>
            <Button
              onClick={handleAddSitemap}
              disabled={!newSitemapUrl.trim() || addingSitemap}
              className="bg-palette-navy hover:bg-palette-navy/90 text-white"
            >
              {addingSitemap ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Adding...
                </>
              ) : (
                'Add Sitemap'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

