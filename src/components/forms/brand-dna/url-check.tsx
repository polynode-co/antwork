'use client';

import React, { useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Loader2, Search, ArrowLeft, RefreshCw, HelpCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

interface URLCheckResult {
  url: string;
  status: 'indexed' | 'not_in_index' | 'error';
  lastRefreshed?: string;
  indexingStatus?: string;
}

interface URLCheckProps {
  workspaceId: string;
  dataStoreId: string | null;
  domain: string;
}

export function URLCheck({ workspaceId, dataStoreId, domain }: URLCheckProps) {
  const { user } = useAuth();
  const [urls, setUrls] = useState('');
  const [checking, setChecking] = useState(false);
  const [results, setResults] = useState<URLCheckResult[]>([]);
  const [selectedUrls, setSelectedUrls] = useState<Set<string>>(new Set());
  const [recrawling, setRecrawling] = useState(false);
  const [showResults, setShowResults] = useState(false);

  const handleCheck = async () => {
    if (!user || !dataStoreId || !urls.trim()) {
      toast.error('Please enter at least one URL');
      return;
    }

    try {
      setChecking(true);
      const urlList = urls
        .split('\n')
        .map((url) => url.trim())
        .filter((url) => url.length > 0);

      if (urlList.length === 0) {
        toast.error('Please enter at least one URL');
        return;
      }

      const token = await user.getIdToken();
      const response = await fetch(`/api/workspace/${workspaceId}/vertex/check-urls`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ urls: urlList }),
      });

      if (response.ok) {
        const data = await response.json();
        setResults(data.results || []);
        setShowResults(true);
        setSelectedUrls(new Set()); // Reset selection
      } else {
        const error = await response.json();
        toast.error(error.error || 'Failed to check URLs');
      }
    } catch (error) {
      console.error('Error checking URLs:', error);
      toast.error('Failed to check URLs');
    } finally {
      setChecking(false);
    }
  };

  const handleRecrawl = async () => {
    if (selectedUrls.size === 0) {
      toast.error('Please select at least one URL to re-crawl');
      return;
    }

    if (!user || !dataStoreId) return;

    try {
      setRecrawling(true);
      const token = await user.getIdToken();
      const response = await fetch(`/api/workspace/${workspaceId}/vertex/recrawl-urls`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ urls: Array.from(selectedUrls) }),
      });

      if (response.ok) {
        toast.success(`Re-crawl initiated for ${selectedUrls.size} URL(s)`);
        // Re-check URLs to get updated status
        await handleCheck();
      } else {
        const error = await response.json();
        toast.error(error.error || 'Failed to initiate re-crawl');
      }
    } catch (error) {
      console.error('Error re-crawling URLs:', error);
      toast.error('Failed to initiate re-crawl');
    } finally {
      setRecrawling(false);
    }
  };

  const toggleUrlSelection = (url: string) => {
    setSelectedUrls((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(url)) {
        newSet.delete(url);
      } else {
        newSet.add(url);
      }
      return newSet;
    });
  };

  const toggleSelectAll = () => {
    if (selectedUrls.size === results.length) {
      setSelectedUrls(new Set());
    } else {
      setSelectedUrls(new Set(results.map((r) => r.url)));
    }
  };

  if (!dataStoreId) {
    return (
      <Card className="p-6 bg-white border-gray-200">
        <div className="flex items-start gap-3">
          <div className="p-2 bg-gray-50 rounded-lg">
            <Search className="w-5 h-5 text-gray-400" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">URL Check</h3>
            <p className="text-sm text-gray-600">
              No datastore configured. Create a website index to check URL indexing status.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  if (showResults) {
    return (
      <Card className="bg-white border-gray-200">
        <div className="p-6 border-b border-gray-200">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowResults(false)}
                className="text-gray-600 hover:text-gray-900"
              >
                <ArrowLeft className="w-4 h-4 mr-2" />
                Back
              </Button>
              <h3 className="text-lg font-semibold text-gray-900">Results</h3>
            </div>
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="ghost" size="sm" className="text-palette-navy">
                  <HelpCircle className="w-4 h-4 mr-2" />
                  Learn
                </Button>
              </DialogTrigger>
              <DialogContent className="bg-white border-gray-200">
                <DialogHeader>
                  <DialogTitle>About URL Check</DialogTitle>
                  <DialogDescription className="space-y-2 text-gray-700">
                    <p>
                      This feature checks if URLs are indexed in your Vertex AI datastore.
                    </p>
                    <p className="font-medium mt-4">Status meanings:</p>
                    <ul className="list-disc list-inside space-y-1 ml-2">
                      <li>
                        <strong>Indexed:</strong> URL is in the index and searchable
                      </li>
                      <li>
                        <strong>Not in index:</strong> URL is not currently indexed
                      </li>
                    </ul>
                    <p className="font-medium mt-4">Re-crawl:</p>
                    <p>
                      Select URLs and click &quot;Re-crawl urls&quot; to trigger re-indexing. This is
                      useful for updating content or adding new URLs to the index.
                    </p>
                  </DialogDescription>
                </DialogHeader>
              </DialogContent>
            </Dialog>
          </div>

          {/* Filter and actions bar */}
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={toggleSelectAll}
                className="border-gray-200"
              >
                {selectedUrls.size === results.length ? 'Deselect all' : 'Select all rows'}
              </Button>
              <input
                type="text"
                placeholder="Enter property name or value"
                className="px-3 py-1.5 text-sm border border-gray-200 rounded-md bg-white"
              />
            </div>
            <Button variant="ghost" size="sm">
              <HelpCircle className="w-4 h-4" />
            </Button>
          </div>

          {/* Results table */}
          <div className="border border-gray-200 rounded-lg overflow-hidden">
            {/* Table header */}
            <div className="grid grid-cols-12 gap-4 px-4 py-2 bg-gray-50 border-b border-gray-200 text-sm font-medium text-gray-700">
              <div className="col-span-6">URL</div>
              <div className="col-span-4">Status</div>
              <div className="col-span-2">Last refreshed</div>
            </div>

            {/* Table rows */}
            <div className="divide-y divide-gray-200">
              {results.map((result) => (
                <div
                  key={result.url}
                  className="grid grid-cols-12 gap-4 px-4 py-3 items-center hover:bg-gray-50"
                >
                  <div className="col-span-6 flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={selectedUrls.has(result.url)}
                      onChange={() => toggleUrlSelection(result.url)}
                      className="w-4 h-4 text-palette-navy border-gray-300 rounded focus:ring-palette-navy"
                    />
                    <span className="text-sm text-gray-900">{result.url}</span>
                  </div>
                  <div className="col-span-4">
                    <span
                      className={`text-sm ${
                        result.status === 'indexed'
                          ? 'text-green-700'
                          : result.status === 'not_in_index'
                          ? 'text-gray-600'
                          : 'text-red-600'
                      }`}
                    >
                      {result.status === 'indexed'
                        ? 'Indexed'
                        : result.status === 'not_in_index'
                        ? 'Not in index'
                        : 'Error'}
                    </span>
                  </div>
                  <div className="col-span-2 text-sm text-gray-600">
                    {result.lastRefreshed || '-'}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Actions */}
          <div className="mt-4">
            <Button
              onClick={handleRecrawl}
              disabled={selectedUrls.size === 0 || recrawling}
              className="bg-palette-navy hover:bg-palette-navy/90 text-white"
            >
              {recrawling ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Re-crawling...
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Re-crawl urls
                </>
              )}
            </Button>
            {selectedUrls.size > 0 && (
              <span className="ml-3 text-sm text-gray-600">
                {selectedUrls.size} URL(s) selected
              </span>
            )}
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-6 bg-white border-gray-200">
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center gap-3">
          <div className="p-2 bg-blue-50 rounded-lg">
            <Search className="w-5 h-5 text-blue-600" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-gray-900">URL Check</h3>
            <p className="text-sm text-gray-600">
              Check if URLs are indexed in your datastore
            </p>
          </div>
        </div>

        {/* Form */}
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="urls" className="text-sm font-medium text-gray-900">
              URLs <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="urls"
              placeholder={`Enter one URL per line, e.g.:\n${domain}\n${domain}/about\n${domain}/pricing`}
              value={urls}
              onChange={(e) => setUrls(e.target.value)}
              rows={6}
              className="bg-white border-gray-200 font-mono text-sm"
            />
            <p className="text-xs text-gray-500">
              Enter one URL per line. You can check multiple URLs at once.
            </p>
          </div>

          <Button
            onClick={handleCheck}
            disabled={checking || !urls.trim()}
            className="bg-palette-navy hover:bg-palette-navy/90 text-white"
          >
            {checking ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Searching...
              </>
            ) : (
              <>
                <Search className="w-4 h-4 mr-2" />
                Search
              </>
            )}
          </Button>
        </div>
      </div>
    </Card>
  );
}

