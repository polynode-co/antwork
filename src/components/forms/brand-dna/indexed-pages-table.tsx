'use client';

import React, { useState, useEffect } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Loader2, CheckCircle2, Clock, XCircle, ExternalLink } from 'lucide-react';
import { useAuth } from '@/components/auth/auth-context';
import type { SearchConfig } from '@/types/database';

interface PageStatus {
  url: string;
  title?: string;
  status: 'indexed' | 'pending' | 'not_selected';
  indexedAt?: Date;
}

interface IndexedPage {
  uri: string;
  title?: string;
  indexedAt?: Date;
}

interface IndexedPagesTableProps {
  workspaceId: string;
  searchConfig: SearchConfig | null;
}

export function IndexedPagesTable({ workspaceId, searchConfig }: IndexedPagesTableProps) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [pages, setPages] = useState<PageStatus[]>([]);

  useEffect(() => {
    const loadPageStatuses = async () => {
      if (!user || !searchConfig?.dataStoreId) {
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const token = await user.getIdToken();

        // Fetch indexed pages from the API
        const response = await fetch(`/api/workspace/${workspaceId}/indexed-pages`, {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        });

        if (response.ok) {
          const data = await response.json();
          const indexedPages = data.pages || [];
          
          // Get selected pages from brand DNA
          const brandResponse = await fetch(`/api/workspace/${workspaceId}/brand-dna`);
          const brandData = await brandResponse.json();
          const selectedPages = brandData.brandIdentity?.selectedPages || [];

          // Create a map of indexed URLs for quick lookup
          const indexedUrlMap = new Map<string, IndexedPage>(
            indexedPages.map((page: IndexedPage) => [page.uri, page])
          );

          // Combine selected pages with indexed status
          const pageStatuses: PageStatus[] = selectedPages.map((url: string) => {
            const indexedPage = indexedUrlMap.get(url);
            return {
              url,
              title: indexedPage?.title || '',
              status: indexedPage ? 'indexed' : 'pending',
              indexedAt: indexedPage?.indexedAt,
            };
          });

          setPages(pageStatuses);
        }
      } catch (error) {
        console.error('Error loading page statuses:', error);
      } finally {
        setLoading(false);
      }
    };

    loadPageStatuses();
  }, [user, workspaceId, searchConfig]);

  const getStatusBadge = (status: PageStatus['status']) => {
    switch (status) {
      case 'indexed':
        return (
          <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">
            <CheckCircle2 className="w-3 h-3 mr-1" />
            Indexed
          </Badge>
        );
      case 'pending':
        return (
          <Badge variant="outline" className="bg-yellow-50 text-yellow-700 border-yellow-200">
            <Clock className="w-3 h-3 mr-1" />
            Pending
          </Badge>
        );
      case 'not_selected':
        return (
          <Badge variant="outline" className="bg-gray-50 text-gray-600 border-gray-200">
            <XCircle className="w-3 h-3 mr-1" />
            Not Selected
          </Badge>
        );
    }
  };

  if (loading) {
    return (
      <Card className="border-gray-200 bg-white shadow-sm">
        <CardContent className="p-6">
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-6 h-6 animate-spin text-palette-navy" />
          </div>
        </CardContent>
      </Card>
    );
  }

  if (pages.length === 0) {
    return (
      <Card className="border-gray-200 bg-white shadow-sm">
        <CardContent className="p-6">
          <div className="text-center py-8">
            <p className="text-sm text-gray-600">No pages selected for indexing</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-gray-200 bg-white shadow-sm overflow-hidden">
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
              <TableHead className="px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">
                URL
              </TableHead>
              <TableHead className="w-[150px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">
                Title
              </TableHead>
              <TableHead className="w-[120px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">
                Status
              </TableHead>
              <TableHead className="w-[60px] px-5 py-3"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pages.map((page, index) => (
              <TableRow 
                key={page.url}
                className={`border-b border-gray-100 hover:bg-gray-50/50 transition-colors ${
                  index % 2 === 0 ? 'bg-white' : 'bg-gray-50/30'
                }`}
              >
                <TableCell className="px-5 py-4">
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">
                        {page.url}
                      </p>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="px-5 py-4">
                  <p className="text-sm text-gray-600 truncate">
                    {page.title || '-'}
                  </p>
                </TableCell>
                <TableCell className="px-5 py-4">
                  {getStatusBadge(page.status)}
                </TableCell>
                <TableCell className="px-5 py-4">
                  <a
                    href={page.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-palette-navy hover:text-palette-navy/80 transition-colors"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

