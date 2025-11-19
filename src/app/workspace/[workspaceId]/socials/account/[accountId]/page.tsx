'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useWorkspace } from '@/contexts/workspace-context';
import { useAuth } from '@/components/auth/auth-context';
import { 
  ArrowLeft, 
  Calendar, 
  Clock, 
  CheckCircle2, 
  AlertCircle, 
  FileText, 
  User, 
  Globe, 
  ChevronDown, 
  ChevronUp,
  Edit,
  Trash2,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  X,
  Eye,
  ExternalLink,
  Play
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { EmptyState } from '@/components/ui/empty-state';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import type { SocialAccount, ScheduledPost, PlatformError } from '@/types/database';
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog';
import { MobilePreviewDialog } from '@/components/posts/mobile-preview-dialog';
import { DeletePostConfirmationDialog } from '@/components/posts/delete-post-confirmation-dialog';
import { POST_STATUS_COLORS } from '@/lib/status-constants';
import { cn } from '@/lib/utils';
import Image from 'next/image';

interface AccountStats {
  total: number;
  published: number;
  scheduled: number;
  draft: number;
  failed: number;
  successful: number;
}

// Helper function to detect if a media URL is a video
const isVideoUrl = (url: string): boolean => {
  const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
  const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
  
  const videoExtensions = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i
  return videoExtensions.test(path) || videoExtensions.test(url)
}

// Helper function to get platform status
const getPlatformStatus = (post: ScheduledPost, platform: string): 'success' | 'failed' | 'scheduled' | 'draft' => {
  const status = post.platformStatus?.[platform as keyof typeof post.platformStatus]
  
  if (post.status === 'draft') return 'draft'
  
  if (post.status === 'scheduled' && post.scheduledFor > new Date()) {
    if (!status) return 'scheduled'
  }
  
  if (status === 'success') return 'success'
  if (status === 'failed') return 'failed'
  
  if (typeof status === 'object' && status !== null && 'status' in status) {
    if (status.status === 'success') return 'success'
    if (status.status === 'failed') return 'failed'
  }
  
  if (post.status === 'published' || (post.status === 'scheduled' && post.scheduledFor <= new Date())) {
    return 'success'
  }
  
  return 'scheduled'
}

export default function SocialAccountPage() {
  const params = useParams();
  const router = useRouter();
  const { currentWorkspace, campaigns } = useWorkspace();
  const { user } = useAuth();
  
  const workspaceId = params.workspaceId as string;
  const accountId = params.accountId as string;

  const [account, setAccount] = useState<SocialAccount | null>(null);
  const [posts, setPosts] = useState<ScheduledPost[]>([]);
  const [stats, setStats] = useState<AccountStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPost, setSelectedPost] = useState<ScheduledPost | null>(null);
  const [mobilePreviewPost, setMobilePreviewPost] = useState<ScheduledPost | null>(null);
  const [postToDelete, setPostToDelete] = useState<ScheduledPost | null>(null);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<{
    scheduled: boolean;
    published: boolean;
    draft: boolean;
    failed: boolean;
  }>({
    scheduled: false,
    published: false,
    draft: false,
    failed: false
  });
  const [sortBy, setSortBy] = useState<'date' | 'status'>('date');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [currentPage, setCurrentPage] = useState<Record<string, number>>({
    scheduled: 1,
    published: 1,
    draft: 1,
    failed: 1
  });
  const [rowsPerPage, setRowsPerPage] = useState(25);

  const toggleGroup = (group: 'scheduled' | 'published' | 'draft' | 'failed') => {
    setCollapsedGroups(prev => ({
      ...prev,
      [group]: !prev[group]
    }));
  };

  useEffect(() => {
    if (!user?.uid || !currentWorkspace?.id || !accountId) return;

    const fetchAccountDetails = async () => {
      try {
        setLoading(true);
        const response = await fetch(
          `/api/socials/${accountId}?workspaceId=${workspaceId}&userId=${user.uid}`
        );

        if (!response.ok) {
          if (response.status === 404) {
            toast.error('Social account not found');
            router.push(`/workspace/${workspaceId}/socials`);
            return;
          }
          throw new Error('Failed to fetch account details');
        }

        const data = await response.json();
        
        // Convert date strings to Date objects
        const accountData = {
          ...data.account,
          connectedAt: data.account.connectedAt 
            ? (data.account.connectedAt instanceof Date 
                ? data.account.connectedAt 
                : new Date(data.account.connectedAt))
            : null,
          lastSyncAt: data.account.lastSyncAt 
            ? (data.account.lastSyncAt instanceof Date 
                ? data.account.lastSyncAt 
                : new Date(data.account.lastSyncAt))
            : null,
          expiresAt: data.account.expiresAt 
            ? (data.account.expiresAt instanceof Date 
                ? data.account.expiresAt 
                : new Date(data.account.expiresAt))
            : null,
        };
        
        // Convert post dates to Date objects
        const postsData = data.posts.map((post: Record<string, unknown>) => ({
          ...post,
          scheduledFor: post.scheduledFor 
            ? (post.scheduledFor instanceof Date 
                ? post.scheduledFor 
                : new Date(post.scheduledFor as string))
            : new Date(),
          createdAt: post.createdAt 
            ? (post.createdAt instanceof Date 
                ? post.createdAt 
                : new Date(post.createdAt as string))
            : new Date(),
          updatedAt: post.updatedAt 
            ? (post.updatedAt instanceof Date 
                ? post.updatedAt 
                : new Date(post.updatedAt as string))
            : new Date(),
          publishedAt: post.publishedAt 
            ? (post.publishedAt instanceof Date 
                ? post.publishedAt 
                : new Date(post.publishedAt as string))
            : null,
        })) as ScheduledPost[];
        
        setAccount(accountData);
        setPosts(postsData);
        setStats(data.stats);
      } catch (error) {
        console.error('Error fetching account details:', error);
        toast.error('Failed to load account details');
      } finally {
        setLoading(false);
      }
    };

    fetchAccountDetails();
  }, [user?.uid, currentWorkspace?.id, accountId, workspaceId, router]);

  const getPlatformIcon = (platform: string) => {
    switch (platform) {
      case 'linkedin':
        return { icon: 'in', color: 'bg-[#0A66C2]', isImage: false };
      case 'x':
        return { icon: '𝕏', color: 'bg-black', isImage: false };
      case 'facebook':
        return { icon: 'f', color: 'bg-[#1877F2]', isImage: false };
      case 'threads':
        return { icon: '/threads-logo.webp', color: 'bg-black', isImage: true };
      case 'youtube':
        return { icon: '/youtube-logo.svg', color: 'bg-[#FF0000]', isImage: true };
      case 'instagram':
        return { icon: '/instagram-logo.png', color: 'bg-gradient-to-r from-[#E4405F] to-[#FCAF45]', isImage: true };
      case 'reddit':
        return { icon: '/reddit-logo.svg', color: 'bg-[#FF4500]', isImage: true };
      case 'tiktok':
        return { icon: '/tiktok-logo.svg', color: 'bg-black', isImage: true };
      case 'pinterest':
        return { icon: '/pinterest-logo.svg', color: 'bg-white', isImage: true };
      default:
        return { icon: '?', color: 'bg-gray-500', isImage: false };
    }
  };


  const handlePreviewClick = (post: ScheduledPost, e: React.MouseEvent) => {
    e.stopPropagation();
    setMobilePreviewPost(post);
  };

  const handleViewPost = (post: ScheduledPost, e: React.MouseEvent) => {
    e.stopPropagation();
    router.push(`/workspace/${workspaceId}/posts/${post.id}`);
  };

  const handleLiveUrlClick = (post: ScheduledPost, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!account) return;
    const platformStatus = post.platformStatus?.[account.platform as keyof typeof post.platformStatus];
    if (typeof platformStatus === 'object' && platformStatus !== null && 'status' in platformStatus && platformStatus.status === 'success') {
      const successStatus = platformStatus as { publishedUrl?: string };
      if (successStatus.publishedUrl) {
        window.open(successStatus.publishedUrl, '_blank');
      }
    }
  };

  const getPublishedUrl = (post: ScheduledPost): string | null => {
    if (!account) return null;
    const platformStatus = post.platformStatus?.[account.platform as keyof typeof post.platformStatus];
    if (typeof platformStatus === 'object' && platformStatus !== null && 'status' in platformStatus && platformStatus.status === 'success') {
      const successStatus = platformStatus as { publishedUrl?: string };
      return successStatus.publishedUrl || null;
    }
    return null;
  };

  const handleEditPost = (post: ScheduledPost) => {
    setSelectedPost(post);
  };

  const handleHeaderClick = (column: 'date' | 'status') => {
    if (sortBy === column) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(column);
      setSortOrder('asc');
    }
  };

  const getSortIcon = (column: 'date' | 'status') => {
    if (sortBy !== column) {
      return <ArrowUpDown className="h-4 w-4 text-gray-400" />;
    }
    return sortOrder === 'asc' 
      ? <ArrowUp className="h-4 w-4 text-palette-navy" />
      : <ArrowDown className="h-4 w-4 text-palette-navy" />;
  };

  const getStatusIcon = (post: ScheduledPost) => {
    if (!account) return <div className="h-8 w-8" />;
    
    const platformStatus = getPlatformStatus(post, account.platform);
    
    if (platformStatus === 'success') {
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-green-100 group-hover:bg-green-200 transition-colors">
          <CheckCircle2 className="h-5 w-5 text-green-600" />
        </div>
      );
    }
    
    if (platformStatus === 'failed') {
      const platformStatusObj = post.platformStatus?.[account.platform as keyof typeof post.platformStatus];
      let errorMessage = 'Failed to publish';
      let actionableAdvice = '';
      
      if (typeof platformStatusObj === 'object' && platformStatusObj !== null && 'status' in platformStatusObj && platformStatusObj.status === 'failed') {
        const errorDetails = platformStatusObj as PlatformError;
        errorMessage = errorDetails.errorMessage || 'Failed to publish';
        actionableAdvice = errorDetails.actionableAdvice || '';
      }
      
      const tooltipContent = actionableAdvice 
        ? `${errorMessage}\n\n${actionableAdvice}`
        : errorMessage;
      
      return (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center justify-center w-8 h-8 rounded-full bg-red-100 group-hover:bg-red-200 transition-colors cursor-help">
                <X className="h-5 w-5 text-red-600" />
              </div>
            </TooltipTrigger>
            <TooltipContent 
              side="right" 
              className="max-w-xs bg-gray-900 text-white border-gray-700"
            >
              <div className="whitespace-pre-line text-xs">
                {tooltipContent}
              </div>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      );
    }
    
    if (platformStatus === 'draft') {
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-gray-100 group-hover:bg-gray-200 transition-colors">
          <FileText className="h-5 w-5 text-gray-600" />
        </div>
      );
    }
    
    if (platformStatus === 'scheduled') {
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-blue-100 group-hover:bg-blue-200 transition-colors">
          <Clock className="h-5 w-5 text-blue-600" />
        </div>
      );
    }
    
    return <div className="h-8 w-8" />;
  };

  const getDateDisplay = (post: ScheduledPost) => {
    if (post.status === 'draft') {
      return `Last edited ${post.updatedAt.toLocaleDateString('en-US', { 
        month: 'short', 
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })}`;
    }
    
    return `${post.scheduledFor.toLocaleDateString('en-US', { 
      month: 'short', 
      day: 'numeric',
      year: 'numeric'
    })} at ${post.scheduledFor.toLocaleTimeString('en-US', { 
      hour: '2-digit', 
      minute: '2-digit' 
    })}`;
  };

  const handleDeletePost = (post: ScheduledPost) => {
    setPostToDelete(post);
    setShowDeleteConfirmation(true);
  };

  const handleDeleteConfirm = async () => {
    if (!postToDelete || !user?.uid) return;

    setIsDeleting(true);
    try {
      const response = await fetch('/api/posts/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId: postToDelete.id, userId: user.uid })
      });
      
      if (response.ok) {
        // Refresh posts
        const refreshResponse = await fetch(
          `/api/socials/${accountId}?workspaceId=${workspaceId}&userId=${user.uid}`
        );
        if (refreshResponse.ok) {
          const data = await refreshResponse.json();
          const postsData = data.posts.map((post: Record<string, unknown>) => ({
            ...post,
            scheduledFor: post.scheduledFor 
              ? (post.scheduledFor instanceof Date 
                  ? post.scheduledFor 
                  : new Date(post.scheduledFor as string))
              : new Date(),
            createdAt: post.createdAt 
              ? (post.createdAt instanceof Date 
                  ? post.createdAt 
                  : new Date(post.createdAt as string))
              : new Date(),
            updatedAt: post.updatedAt 
              ? (post.updatedAt instanceof Date 
                  ? post.updatedAt 
                  : new Date(post.updatedAt as string))
              : new Date(),
            publishedAt: post.publishedAt 
              ? (post.publishedAt instanceof Date 
                  ? post.publishedAt 
                  : new Date(post.publishedAt as string))
              : null,
          })) as ScheduledPost[];
          setPosts(postsData);
          setStats(data.stats);
        }
        toast.success('Post deleted successfully');
        setSelectedPost(null);
      } else {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to delete post');
      }
    } catch (error) {
      console.error('Error deleting post:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to delete post');
    } finally {
      setIsDeleting(false);
      setShowDeleteConfirmation(false);
      setPostToDelete(null);
    }
  };

  const getAccountTypeDisplay = (type?: string) => {
    if (!type) return 'Personal';
    return type.charAt(0).toUpperCase() + type.slice(1);
  };

  // Group posts by status - MUST be called before any conditional returns
  const groupedPosts = useMemo(() => {
    const now = new Date();
    const groups: {
      scheduled: ScheduledPost[];
      published: ScheduledPost[];
      draft: ScheduledPost[];
      failed: ScheduledPost[];
    } = {
      scheduled: [],
      published: [],
      draft: [],
      failed: []
    };

    posts.forEach(post => {
      if (post.status === 'scheduled' && post.scheduledFor > now) {
        groups.scheduled.push(post);
      } else if (post.status === 'published' || (post.status === 'scheduled' && post.scheduledFor <= now)) {
        groups.published.push(post);
      } else if (post.status === 'draft') {
        groups.draft.push(post);
      } else if (post.status === 'failed') {
        groups.failed.push(post);
      }
    });

    // Sort each group based on sortBy and sortOrder
    const sortPosts = (group: ScheduledPost[]) => {
      return [...group].sort((a, b) => {
        let comparison = 0;
        
        if (sortBy === 'date') {
          if (a.status === 'draft') {
            comparison = a.updatedAt.getTime() - b.updatedAt.getTime();
          } else {
            comparison = a.scheduledFor.getTime() - b.scheduledFor.getTime();
          }
        } else if (sortBy === 'status') {
          if (!account) return 0;
          const statusA = getPlatformStatus(a, account.platform);
          const statusB = getPlatformStatus(b, account.platform);
          comparison = statusA.localeCompare(statusB);
        }
        
        return sortOrder === 'asc' ? comparison : -comparison;
      });
    };

    groups.scheduled = sortPosts(groups.scheduled);
    groups.published = sortPosts(groups.published);
    groups.draft = sortPosts(groups.draft);
    groups.failed = sortPosts(groups.failed);

    return groups;
  }, [posts, sortBy, sortOrder, account]);

  // Helper function to render table for a group
  const renderPostsTable = (groupPosts: ScheduledPost[], groupKey: 'scheduled' | 'published' | 'draft' | 'failed') => {
    if (groupPosts.length === 0) return null;

    const totalPages = Math.ceil(groupPosts.length / rowsPerPage);
    const page = currentPage[groupKey] || 1;
    const startIndex = (page - 1) * rowsPerPage;
    const endIndex = startIndex + rowsPerPage;
    const paginatedPosts = groupPosts.slice(startIndex, endIndex);

    const handlePageChange = (newPage: number) => {
      setCurrentPage(prev => ({ ...prev, [groupKey]: newPage }));
    };

    return (
      <div>
        <Card className="border-gray-200 bg-white shadow-sm overflow-hidden">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
                  <TableHead 
                    className="w-[60px] pl-2 pr-2 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                    onClick={() => handleHeaderClick('status')}
                  >
                    <div className="flex items-center justify-center gap-2">
                      <span>Status</span>
                      {getSortIcon('status')}
                    </div>
                  </TableHead>
                  <TableHead 
                    className="w-[180px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                    onClick={() => handleHeaderClick('date')}
                  >
                    <div className="flex items-center gap-2">
                      <span>Date</span>
                      {getSortIcon('date')}
                    </div>
                  </TableHead>
                  <TableHead className="w-[250px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">Content</TableHead>
                  <TableHead className="w-[120px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">Media</TableHead>
                  <TableHead className="w-[200px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  Array.from({ length: 5 }).map((_, idx) => (
                    <TableRow key={`skeleton-${idx}`} className="border-b border-gray-100">
                      <TableCell className="pl-2 pr-2 py-2.5">
                        <div className="flex items-center justify-center">
                          <Skeleton className="h-8 w-8 rounded-full" />
                        </div>
                      </TableCell>
                      <TableCell className="px-5 py-2.5">
                        <Skeleton className="h-4 w-32" />
                      </TableCell>
                      <TableCell className="px-5 py-2.5">
                        <Skeleton className="h-4 w-48" />
                      </TableCell>
                      <TableCell className="px-5 py-2.5">
                        <div className="flex items-center gap-2">
                          <Skeleton className="h-10 w-10 rounded" />
                        </div>
                      </TableCell>
                      <TableCell className="px-5 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <Skeleton className="h-8 w-8 rounded-md" />
                          <Skeleton className="h-8 w-8 rounded-md" />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  paginatedPosts.map((post) => {
                    return (
                      <TableRow 
                        key={post.id}
                        className="border-b border-gray-100 hover:bg-gradient-to-r hover:from-blue-50/30 hover:to-purple-50/20 transition-all duration-200 group"
                      >
                        <TableCell className="pl-2 pr-2 py-2.5">
                          <div className="flex items-center justify-center">
                            {getStatusIcon(post)}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm text-gray-700 font-medium">
                            {getDateDisplay(post)}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm text-gray-700 line-clamp-2 max-w-[250px]">
                            {post.content.text || (
                              <span className="text-gray-400 italic">No content</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          {post.content.mediaUrls && post.content.mediaUrls.length > 0 ? (
                            <div className="flex items-center gap-2">
                              <div className="flex -space-x-2">
                                {post.content.mediaUrls.slice(0, 3).map((url, idx) => {
                                  const isVideo = isVideoUrl(url);
                                  return (
                                    <div
                                      key={idx}
                                      className="w-10 h-10 rounded border-2 border-white bg-gray-100 overflow-hidden relative group"
                                    >
                                      {isVideo ? (
                                        <>
                                          <video
                                            src={url}
                                            className="w-full h-full object-cover"
                                            preload="metadata"
                                            muted
                                            playsInline
                                            onError={(e) => {
                                              const target = e.target as HTMLVideoElement;
                                              target.style.display = 'none';
                                            }}
                                          />
                                          <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition-colors">
                                            <div className="w-4 h-4 bg-white/90 rounded-full flex items-center justify-center">
                                              <Play className="h-2.5 w-2.5 text-gray-900 ml-0.5" fill="currentColor" />
                                            </div>
                                          </div>
                                        </>
                                      ) : (
                                        <Image
                                          src={url}
                                          alt={`Media ${idx + 1}`}
                                          width={40}
                                          height={40}
                                          className="w-full h-full object-cover"
                                          onError={(e) => {
                                            const target = e.target as HTMLImageElement;
                                            target.style.display = 'none';
                                          }}
                                        />
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                              {post.content.mediaUrls.length > 3 && (
                                <span className="text-xs text-gray-500 font-medium">
                                  +{post.content.mediaUrls.length - 3}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-sm text-gray-400">—</span>
                          )}
                        </TableCell>
                        <TableCell className="px-5 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-blue-50 hover:text-blue-600 rounded-md"
                              onClick={(e) => handlePreviewClick(post, e)}
                              title="Preview Post"
                            >
                              <Eye className="h-4 w-4" />
                            </Button>

                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-gray-100 hover:text-gray-700 rounded-md"
                              onClick={(e) => handleViewPost(post, e)}
                              title="View Full Post"
                            >
                              <FileText className="h-4 w-4" />
                            </Button>

                            {getPublishedUrl(post) && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-green-50 hover:text-green-600 rounded-md"
                                onClick={(e) => handleLiveUrlClick(post, e)}
                                title="View Live Post"
                              >
                                <ExternalLink className="h-4 w-4" />
                              </Button>
                            )}

                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-purple-50 hover:text-purple-600 rounded-md"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleEditPost(post);
                              }}
                              title="Edit Post"
                            >
                              <Edit className="h-4 w-4" />
                            </Button>

                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-50 hover:text-red-600 rounded-md"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeletePost(post);
                              }}
                              title="Delete Post"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Pagination */}
        {!loading && groupPosts.length > 0 && totalPages > 1 && (
          <div className="mt-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="text-sm text-gray-700 font-medium whitespace-nowrap">
                Showing <span className="text-palette-navy font-semibold">{startIndex + 1}</span> to <span className="text-palette-navy font-semibold">{Math.min(endIndex, groupPosts.length)}</span> of <span className="text-palette-navy font-semibold">{groupPosts.length}</span> {groupPosts.length === 1 ? 'post' : 'posts'}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-600 whitespace-nowrap">Rows per page:</span>
                <Select value={rowsPerPage.toString()} onValueChange={(value) => setRowsPerPage(Number(value))}>
                  <SelectTrigger className="w-20 h-8 text-sm border-gray-300 hover:border-gray-400 transition-colors">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="25">25</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                    <SelectItem value="100">100</SelectItem>
                    <SelectItem value="200">200</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex items-center">
              <Pagination>
                <PaginationContent>
                  <PaginationItem>
                    <PaginationPrevious
                      href="#"
                      onClick={(e) => {
                        e.preventDefault();
                        if (page > 1) handlePageChange(page - 1);
                      }}
                      className={page === 1 ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                    />
                  </PaginationItem>
                  
                  {(() => {
                    const pages: (number | 'ellipsis')[] = [];
                    pages.push(1);
                    
                    if (page > 3) {
                      pages.push('ellipsis');
                    }
                    
                    for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) {
                      if (i !== 1 && i !== totalPages) {
                        pages.push(i);
                      }
                    }
                    
                    if (page < totalPages - 2) {
                      pages.push('ellipsis');
                    }
                    
                    if (totalPages > 1) {
                      pages.push(totalPages);
                    }
                    
                    const uniquePages: (number | 'ellipsis')[] = [];
                    let lastWasEllipsis = false;
                    pages.forEach((p) => {
                      if (p === 'ellipsis') {
                        if (!lastWasEllipsis) {
                          uniquePages.push('ellipsis');
                          lastWasEllipsis = true;
                        }
                      } else {
                        if (!uniquePages.includes(p)) {
                          uniquePages.push(p);
                          lastWasEllipsis = false;
                        }
                      }
                    });
                    
                    return uniquePages.map((p, idx) => {
                      if (p === 'ellipsis') {
                        return (
                          <PaginationItem key={`ellipsis-${idx}`}>
                            <PaginationEllipsis />
                          </PaginationItem>
                        );
                      }
                      return (
                        <PaginationItem key={p}>
                          <PaginationLink
                            href="#"
                            onClick={(e) => {
                              e.preventDefault();
                              handlePageChange(p);
                            }}
                            isActive={page === p}
                            className={cn(
                              "cursor-pointer",
                              page === p 
                                ? "bg-palette-gold text-palette-navy border-0 shadow-sm hover:bg-palette-gold/90 font-semibold" 
                                : "hover:bg-gray-100"
                            )}
                          >
                            {p}
                          </PaginationLink>
                        </PaginationItem>
                      );
                    });
                  })()}
                  
                  <PaginationItem>
                    <PaginationNext
                      href="#"
                      onClick={(e) => {
                        e.preventDefault();
                        if (page < totalPages) handlePageChange(page + 1);
                      }}
                      className={page === totalPages ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                    />
                  </PaginationItem>
                </PaginationContent>
              </Pagination>
            </div>
          </div>
        )}
      </div>
    );
  };

  if (loading) {
    return <BrandedLoading />;
  }

  if (!account) {
    return (
      <div className="flex items-center justify-center h-screen w-full bg-palette-cream">
        <EmptyState
          icon={AlertCircle}
          title="Account not found"
          description="The social account you're looking for doesn't exist or has been removed."
          action={{
            label: 'Go back to socials',
            onClick: () => router.push(`/workspace/${workspaceId}/socials`),
            icon: ArrowLeft,
          }}
        />
      </div>
    );
  }

  const platformIcon = getPlatformIcon(account.platform);

  return (
    <div className="min-h-screen bg-palette-cream p-4 md:p-8">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-6">
          <Button
            variant="ghost"
            onClick={() => router.push(`/workspace/${workspaceId}/socials`)}
            className="mb-4"
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Social Accounts
          </Button>

          {/* Account Header Card */}
          <Card className="border-gray-300 bg-white mb-6">
            <CardContent className="p-6">
              <div className="flex flex-col md:flex-row items-start md:items-center gap-6">
                {/* Profile Picture */}
                <div className="relative">
                  <Avatar className="w-24 h-24 border-2 border-gray-200 shadow-md">
                    <AvatarImage src={account.profileImageUrl} alt={account.accountName} />
                    <AvatarFallback className="bg-gradient-to-br from-gray-400 to-gray-600 text-white font-bold text-2xl">
                      {account.accountName.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  {/* Platform Badge */}
                  <div
                    className={`absolute -bottom-1 -right-1 rounded-full flex items-center justify-center border-2 border-white shadow-md w-8 h-8 ${
                      platformIcon.isImage
                        ? (account.platform === 'youtube' || account.platform === 'reddit' || account.platform === 'pinterest')
                          ? 'bg-white p-1'
                          : `${platformIcon.color} p-1`
                        : `${platformIcon.color}`
                    }`}
                  >
                    {platformIcon.isImage ? (
                      <Image
                        src={platformIcon.icon}
                        alt={account.platform}
                        width={20}
                        height={20}
                        className={`object-contain w-full h-full ${account.platform === 'tiktok' ? 'brightness-0 invert' : ''}`}
                      />
                    ) : (
                      <span className="text-white font-bold text-xs">
                        {platformIcon.icon}
                      </span>
                    )}
                  </div>
                </div>

                {/* Account Info */}
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2 flex-wrap">
                    <h1 className="text-2xl md:text-3xl font-bold text-palette-navy">
                      {account.accountName}
                    </h1>
                    <Badge
                      variant={account.isActive ? 'default' : 'secondary'}
                      className={account.isActive ? 'bg-green-100 text-green-800' : ''}
                    >
                      {account.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                  {account.accountHandle && (
                    <p className="text-gray-600 text-lg mb-2">@{account.accountHandle}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-4 text-sm text-gray-500 mt-3">
                    <div className="flex items-center gap-1">
                      <Globe className="w-4 h-4" />
                      <span className="capitalize">{account.platform}</span>
                    </div>
                    {account.accountType && (
                      <div className="flex items-center gap-1">
                        <User className="w-4 h-4" />
                        <span>{getAccountTypeDisplay(account.accountType)}</span>
                      </div>
                    )}
                    {account.connectedAt && (
                      <div className="flex items-center gap-1">
                        <Calendar className="w-4 h-4" />
                        <span>
                          Connected {(account.connectedAt instanceof Date 
                            ? account.connectedAt 
                            : new Date(account.connectedAt)).toLocaleDateString('en-US', {
                                month: 'long',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                        </span>
                      </div>
                    )}
                    {account.lastSyncAt && (
                      <div className="flex items-center gap-1">
                        <Clock className="w-4 h-4" />
                        <span>
                          Last synced {(account.lastSyncAt instanceof Date
                            ? account.lastSyncAt
                            : new Date(account.lastSyncAt)).toLocaleDateString('en-US', {
                                month: 'short',
                                day: 'numeric',
                              })}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Statistics */}
          {stats && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
              <Card className="border-gray-300 bg-white">
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 ${POST_STATUS_COLORS.draft.bg} rounded-lg flex items-center justify-center`}>
                      <FileText className={`h-6 w-6 ${POST_STATUS_COLORS.draft.icon}`} />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-palette-navy">{stats.draft}</p>
                      <p className="text-sm text-gray-500">Drafts</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
              <Card className="border-gray-300 bg-white">
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 ${POST_STATUS_COLORS.scheduled.bg} rounded-lg flex items-center justify-center`}>
                      <Clock className={`h-6 w-6 ${POST_STATUS_COLORS.scheduled.icon}`} />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-palette-navy">{stats.scheduled}</p>
                      <p className="text-sm text-gray-500">Scheduled</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
              <Card className="border-gray-300 bg-white">
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 ${POST_STATUS_COLORS.published.bg} rounded-lg flex items-center justify-center`}>
                      <CheckCircle2 className={`h-6 w-6 ${POST_STATUS_COLORS.published.icon}`} />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-palette-navy">{stats.published}</p>
                      <p className="text-sm text-gray-500">Published</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
              <Card className="border-gray-300 bg-white">
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 ${POST_STATUS_COLORS.failed.bg} rounded-lg flex items-center justify-center`}>
                      <AlertCircle className={`h-6 w-6 ${POST_STATUS_COLORS.failed.icon}`} />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-palette-navy">{stats.failed}</p>
                      <p className="text-sm text-gray-500">Failed</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </div>

        {/* Posts Section */}
        {posts.length === 0 ? (
          <Card className="border-gray-300 bg-white">
            <CardContent className="p-8">
              <EmptyState
                icon={FileText}
                title="No posts yet"
                description="This account hasn't been used for any posts yet. Create a post to get started!"
                action={{
                  label: 'Create Post',
                  onClick: () => router.push(`/workspace/${workspaceId}/compose`),
                }}
                variant="minimal"
              />
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-8">
            {/* Scheduled Posts */}
            {groupedPosts.scheduled.length > 0 && (
              <div>
                <button
                  onClick={() => toggleGroup('scheduled')}
                  className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                >
                  <Clock className="h-5 w-5 text-blue-600" />
                  <h2 className="text-lg font-semibold text-palette-navy flex-1">
                    Scheduled ({groupedPosts.scheduled.length})
                  </h2>
                  {collapsedGroups.scheduled ? (
                    <ChevronDown className="h-5 w-5 text-palette-navy/60" />
                  ) : (
                    <ChevronUp className="h-5 w-5 text-palette-navy/60" />
                  )}
                </button>
                {!collapsedGroups.scheduled && renderPostsTable(groupedPosts.scheduled, 'scheduled')}
              </div>
            )}

            {/* Published Posts */}
            {groupedPosts.published.length > 0 && (
              <div>
                <button
                  onClick={() => toggleGroup('published')}
                  className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                >
                  <CheckCircle2 className="h-5 w-5 text-green-600" />
                  <h2 className="text-lg font-semibold text-palette-navy flex-1">
                    Published ({groupedPosts.published.length})
                  </h2>
                  {collapsedGroups.published ? (
                    <ChevronDown className="h-5 w-5 text-palette-navy/60" />
                  ) : (
                    <ChevronUp className="h-5 w-5 text-palette-navy/60" />
                  )}
                </button>
                {!collapsedGroups.published && renderPostsTable(groupedPosts.published, 'published')}
              </div>
            )}

            {/* Draft Posts */}
            {groupedPosts.draft.length > 0 && (
              <div>
                <button
                  onClick={() => toggleGroup('draft')}
                  className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                >
                  <FileText className="h-5 w-5 text-gray-600" />
                  <h2 className="text-lg font-semibold text-palette-navy flex-1">
                    Drafts ({groupedPosts.draft.length})
                  </h2>
                  {collapsedGroups.draft ? (
                    <ChevronDown className="h-5 w-5 text-palette-navy/60" />
                  ) : (
                    <ChevronUp className="h-5 w-5 text-palette-navy/60" />
                  )}
                </button>
                {!collapsedGroups.draft && renderPostsTable(groupedPosts.draft, 'draft')}
              </div>
            )}

            {/* Failed Posts */}
            {groupedPosts.failed.length > 0 && (
              <div>
                <button
                  onClick={() => toggleGroup('failed')}
                  className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                >
                  <AlertCircle className="h-5 w-5 text-red-600" />
                  <h2 className="text-lg font-semibold text-palette-navy flex-1">
                    Failed ({groupedPosts.failed.length})
                  </h2>
                  {collapsedGroups.failed ? (
                    <ChevronDown className="h-5 w-5 text-palette-navy/60" />
                  ) : (
                    <ChevronUp className="h-5 w-5 text-palette-navy/60" />
                  )}
                </button>
                {!collapsedGroups.failed && renderPostsTable(groupedPosts.failed, 'failed')}
              </div>
            )}
          </div>
        )}

      </div>

      {/* Mobile Preview Dialog */}
      {mobilePreviewPost && account && (
        <MobilePreviewDialog
          post={mobilePreviewPost}
          platform={account.platform}
          account={account}
          open={!!mobilePreviewPost}
          onOpenChange={(open) => {
            if (!open) {
              setMobilePreviewPost(null);
            }
          }}
        />
      )}

      {/* Post Preview Dialog */}
      {selectedPost && (
        <PostPreviewDialog
          post={selectedPost}
          campaign={campaigns.find(c => c.id === selectedPost.campaignId)}
          open={!!selectedPost}
          onOpenChange={(open) => !open && setSelectedPost(null)}
          onUpdate={async () => {
            // Refresh posts after update
            if (user?.uid) {
              const refreshResponse = await fetch(
                `/api/socials/${accountId}?workspaceId=${workspaceId}&userId=${user.uid}`
              );
              if (refreshResponse.ok) {
                const data = await refreshResponse.json();
                const postsData = data.posts.map((post: Record<string, unknown>) => ({
                  ...post,
                  scheduledFor: post.scheduledFor 
                    ? (post.scheduledFor instanceof Date 
                        ? post.scheduledFor 
                        : new Date(post.scheduledFor as string))
                    : new Date(),
                  createdAt: post.createdAt 
                    ? (post.createdAt instanceof Date 
                        ? post.createdAt 
                        : new Date(post.createdAt as string))
                    : new Date(),
                  updatedAt: post.updatedAt 
                    ? (post.updatedAt instanceof Date 
                        ? post.updatedAt 
                        : new Date(post.updatedAt as string))
                    : new Date(),
                  publishedAt: post.publishedAt 
                    ? (post.publishedAt instanceof Date 
                        ? post.publishedAt 
                        : new Date(post.publishedAt as string))
                    : null,
                })) as ScheduledPost[];
                setPosts(postsData);
                setStats(data.stats);
              }
            }
          }}
          onDelete={() => handleDeletePost(selectedPost)}
        />
      )}

      {/* Delete Confirmation Dialog */}
      <DeletePostConfirmationDialog
        open={showDeleteConfirmation}
        onOpenChange={(open) => {
          setShowDeleteConfirmation(open);
          if (!open) {
            setPostToDelete(null);
          }
        }}
        onConfirm={handleDeleteConfirm}
        isDeleting={isDeleting}
      />
    </div>
  );
}

