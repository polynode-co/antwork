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
  RefreshCw,
  KeyRound,
  Unlink
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { EmptyState } from '@/components/ui/empty-state';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { toast } from 'sonner';
import type { SocialAccount, ScheduledPost } from '@/types/database';
import { PostDetailsModal } from '@/components/posts/dialogs/post-details-modal';
import { MobilePreviewDialog } from '@/components/posts/previews/mobile-preview-dialog';
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog';
import { PublicationsTable } from '@/components/posts/tables/publications-table';
import { 
  PostPlatformRow,
  getPostPlatformAccounts,
  getPlatformStatus
} from '@/components/posts/shared/table-utils';
import { POST_STATUS_COLORS } from '@/lib/status-constants';
import { useSocialAccounts } from '@/components/forms/shared/platform-selector';
import { db } from '@/lib/firebase';
import { doc, updateDoc } from 'firebase/firestore';
import Image from 'next/image';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface AccountStats {
  total: number;
  published: number;
  scheduled: number;
  draft: number;
  failed: number;
  successful: number;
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
  const [mobilePreviewPlatformAccounts, setMobilePreviewPlatformAccounts] = useState<Array<{ platform: string; account: SocialAccount | null }> | null>(null);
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
  const [sortBy, setSortBy] = useState<'date' | 'status' | 'platform' | 'created'>('date');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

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


  // Get social accounts for the account selector
  const { socialAccounts: allSocialAccounts } = useSocialAccounts();

  const handlePreviewClick = (row: PostPlatformRow & { platformAccounts?: Array<{ platform: string; account: SocialAccount | null }> }, e: React.MouseEvent) => {
    e.stopPropagation();
    setMobilePreviewPost(row.post);
    
    // If platformAccounts are provided, use them for the account selector
    if (row.platformAccounts && row.platformAccounts.length > 0) {
      setMobilePreviewPlatformAccounts(row.platformAccounts);
    } else {
      // Get platform accounts from the post
      const platformAccounts = getPostPlatformAccounts(row.post, allSocialAccounts);
      setMobilePreviewPlatformAccounts(platformAccounts);
    }
  };

  const handleEditPost = (post: ScheduledPost) => {
    setSelectedPost(post);
  };

  const handleSortChange = (column: 'date' | 'status' | 'platform' | 'created') => {
    if (sortBy === column) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(column);
      setSortOrder('asc');
    }
  };

  // Convert posts to PublicationsTable format (one row per post for this account)
  const convertPostsToRows = (posts: ScheduledPost[]): PostPlatformRow[] => {
    if (!account) return [];
    
    return posts.map(post => {
      const platformStatus = getPlatformStatus(post, account.platform);
      return {
        post,
        platform: account.platform,
        account: account,
        platformStatus
      };
    });
  };

  // Calculate post platform counts and color map for publications view
  const getPostColorMap = (rows: PostPlatformRow[]) => {
    const postColorMap = new Map<string, string>();
    const colors = ['border-l-green-400 dark:border-l-green-500', 'border-l-blue-900'];
    let colorIndex = 0;
    const seenPostIds = new Set<string>();
    
    rows.forEach(row => {
      if (!seenPostIds.has(row.post.id)) {
        seenPostIds.add(row.post.id);
        postColorMap.set(row.post.id, colors[colorIndex % colors.length]);
        colorIndex++;
      }
    });
    
    return postColorMap;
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

  const handleRefreshAccount = async () => {
    if (!user?.uid || !currentWorkspace?.id || !account) return;

    try {
      toast.loading(`Refreshing ${account.accountName}...`, { id: `refresh-${accountId}` });
      
      const response = await fetch(
        `/api/socials/${accountId}/refresh?workspaceId=${workspaceId}&userId=${user.uid}`,
        { method: 'POST' }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to refresh token');
      }

      toast.success(`${account.accountName} token refreshed successfully`, { id: `refresh-${accountId}` });
      
      // Reload account data
      const refreshResponse = await fetch(
        `/api/socials/${accountId}?workspaceId=${workspaceId}&userId=${user.uid}`
      );
      if (refreshResponse.ok) {
        const refreshData = await refreshResponse.json();
        const accountData = {
          ...refreshData.account,
          connectedAt: refreshData.account.connectedAt 
            ? (refreshData.account.connectedAt instanceof Date 
                ? refreshData.account.connectedAt 
                : new Date(refreshData.account.connectedAt))
            : null,
          lastSyncAt: refreshData.account.lastSyncAt 
            ? (refreshData.account.lastSyncAt instanceof Date 
                ? refreshData.account.lastSyncAt 
                : new Date(refreshData.account.lastSyncAt))
            : null,
          expiresAt: refreshData.account.expiresAt 
            ? (refreshData.account.expiresAt instanceof Date 
                ? refreshData.account.expiresAt 
                : new Date(refreshData.account.expiresAt))
            : null,
        };
        setAccount(accountData);
      }
    } catch (error) {
      console.error('Error refreshing account:', error);
      const errorMessage = error instanceof Error ? error.message : 'Failed to refresh token';
      toast.error(errorMessage, { id: `refresh-${accountId}` });
    }
  };

  const handleReauthenticateAccount = async () => {
    if (!user?.uid || !currentWorkspace?.id || !account) return;

    try {
      toast.loading(`Initiating reauthentication for ${account.accountName}...`, { id: `reauth-${accountId}` });
      
      const response = await fetch(
        `/api/socials/${accountId}/reauthenticate?workspaceId=${workspaceId}&userId=${user.uid}`,
        { method: 'POST' }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to initiate reauthentication');
      }

      if (data.redirectUrl) {
        toast.success(`Redirecting to ${account.platform}...`, { id: `reauth-${accountId}` });
        // Redirect to OAuth flow
        window.location.href = data.redirectUrl;
      } else {
        throw new Error('No redirect URL provided');
      }
    } catch (error) {
      console.error('Error reauthenticating account:', error);
      const errorMessage = error instanceof Error ? error.message : 'Failed to reauthenticate';
      toast.error(errorMessage, { id: `reauth-${accountId}` });
    }
  };

  const handleDisconnectAccount = async () => {
    if (!user?.uid || !account) return;

    try {
      toast.loading(`Disconnecting ${account.accountName}...`, { id: `disconnect-${accountId}` });
      
      // Mark account as inactive
      const accountRef = doc(db, 'social_accounts', accountId);
      await updateDoc(accountRef, {
        isActive: false,
        updatedAt: new Date(),
      });

      toast.success(`${account.accountName} disconnected successfully`, { id: `disconnect-${accountId}` });
      
      // Redirect back to socials page
      router.push(`/workspace/${workspaceId}/socials`);
    } catch (error) {
      console.error('Error disconnecting account:', error);
      toast.error('Failed to disconnect account', { id: `disconnect-${accountId}` });
    }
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
  const renderPostsTable = (groupPosts: ScheduledPost[]) => {
    if (groupPosts.length === 0 || !account) return null;

    const rows = convertPostsToRows(groupPosts);
    const postColorMap = getPostColorMap(rows);
    const postPlatformCounts = new Map<string, number>();
    
    // Since we're showing one row per post for this account, each post has count 1
    rows.forEach(row => {
      postPlatformCounts.set(row.post.id, 1);
    });
    
    return (
      <PublicationsTable
        rows={rows}
        campaigns={campaigns.filter(c => c.workspaceId === workspaceId)}
        socialAccounts={allSocialAccounts}
        loading={loading}
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={handleSortChange}
        onPreviewClick={handlePreviewClick}
        onEditPost={handleEditPost}
        onDeletePost={handleDeletePost}
        postPlatformCounts={postPlatformCounts}
        postColorMap={postColorMap}
      />
    );
  };

  if (loading) {
    return <BrandedLoading />;
  }

  if (!account) {
    return (
      <div className="flex items-center justify-center h-screen w-full bg-white dark:bg-[#222222]">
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
    <div className="min-h-screen bg-white dark:bg-[#222222] p-4 md:p-8">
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
          <Card className="border-gray-300 dark:border-palette-cream/20 bg-white dark:bg-[#222222] mb-6">
            <CardContent className="p-6">
              <div className="flex flex-col md:flex-row items-start md:items-center gap-6">
                {/* Profile Picture */}
                <div className="relative">
                  <Avatar className="w-24 h-24 border-2 border-gray-200 dark:border-palette-cream/20 shadow-md">
                    <AvatarImage src={account.profileImageUrl} alt={account.accountName} />
                    <AvatarFallback className="bg-gradient-to-br from-gray-400 to-gray-600 dark:from-gray-600 dark:to-gray-800 text-white font-bold text-2xl">
                      {account.accountName.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  {/* Platform Badge */}
                  <div
                    className={`absolute -bottom-1 -right-1 rounded-full flex items-center justify-center border-2 border-white dark:border-[#222222] shadow-md w-8 h-8 ${
                      platformIcon.isImage
                        ? (account.platform === 'youtube' || account.platform === 'reddit' || account.platform === 'pinterest')
                          ? 'bg-white dark:bg-palette-cream/20 p-1'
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
                    <h1 className="text-2xl md:text-3xl font-bold text-palette-navy dark:text-palette-cream">
                      {account.accountName}
                    </h1>
                    <Badge
                      variant={account.isActive ? 'default' : 'secondary'}
                      className={account.isActive ? 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300' : ''}
                    >
                      {account.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                    {/* Action Menu */}
                    <div className="ml-auto">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="outline" size="sm" className="border-gray-300 dark:border-palette-cream/20">
                            Actions
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="bg-white dark:bg-[#222222] border-gray-300 dark:border-palette-cream/20">
                          {account.refreshToken && 
                           account.platform !== 'facebook' && 
                           account.platform !== 'threads' && (
                            <DropdownMenuItem
                              onClick={handleRefreshAccount}
                              className="cursor-pointer"
                            >
                              <RefreshCw className="w-4 h-4 mr-2" />
                              Refresh Token
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            onClick={handleReauthenticateAccount}
                            className="cursor-pointer"
                          >
                            <KeyRound className="w-4 h-4 mr-2" />
                            Reauthenticate
                          </DropdownMenuItem>
                          {(account.refreshToken && account.platform !== 'facebook' && account.platform !== 'threads') && (
                            <DropdownMenuSeparator />
                          )}
                          <DropdownMenuItem
                            onClick={handleDisconnectAccount}
                            className="cursor-pointer text-red-600 dark:text-red-400 focus:text-red-700 dark:focus:text-red-300 focus:bg-red-50 dark:focus:bg-red-900/20"
                          >
                            <Unlink className="w-4 h-4 mr-2" />
                            Disconnect
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                  {account.accountHandle && (
                    <p className="text-gray-600 dark:text-palette-cream/70 text-lg mb-2">@{account.accountHandle}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-4 text-sm text-gray-500 dark:text-palette-cream/70 mt-3">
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
              <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-[#2a2a2a]">
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 ${POST_STATUS_COLORS.draft.bg} rounded-lg flex items-center justify-center`}>
                      <FileText className={`h-6 w-6 ${POST_STATUS_COLORS.draft.icon}`} />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-palette-navy dark:text-palette-cream">{stats.draft}</p>
                      <p className="text-sm text-gray-500 dark:text-palette-cream/70">Drafts</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
              <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-[#2a2a2a]">
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 ${POST_STATUS_COLORS.scheduled.bg} rounded-lg flex items-center justify-center`}>
                      <Clock className={`h-6 w-6 ${POST_STATUS_COLORS.scheduled.icon}`} />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-palette-navy dark:text-palette-cream">{stats.scheduled}</p>
                      <p className="text-sm text-gray-500 dark:text-gray-400">Scheduled</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
              <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-[#2a2a2a]">
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 ${POST_STATUS_COLORS.published.bg} rounded-lg flex items-center justify-center`}>
                      <CheckCircle2 className={`h-6 w-6 ${POST_STATUS_COLORS.published.icon}`} />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-palette-navy dark:text-palette-cream">{stats.published}</p>
                      <p className="text-sm text-gray-500 dark:text-gray-400">Published</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
              <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-[#2a2a2a]">
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 ${POST_STATUS_COLORS.failed.bg} rounded-lg flex items-center justify-center`}>
                      <AlertCircle className={`h-6 w-6 ${POST_STATUS_COLORS.failed.icon}`} />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-palette-navy dark:text-palette-cream">{stats.failed}</p>
                      <p className="text-sm text-gray-500 dark:text-gray-400">Failed</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </div>

        {/* Posts Section */}
        {posts.length === 0 ? (
          <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-[#2a2a2a]">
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
                  <Clock className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                  <h2 className="text-lg font-semibold text-palette-navy dark:text-palette-cream flex-1">
                    Scheduled ({groupedPosts.scheduled.length})
                  </h2>
                  {collapsedGroups.scheduled ? (
                    <ChevronDown className="h-5 w-5 text-palette-navy/60 dark:text-palette-cream/70" />
                  ) : (
                    <ChevronUp className="h-5 w-5 text-palette-navy/60 dark:text-palette-cream/70" />
                  )}
                </button>
                {!collapsedGroups.scheduled && renderPostsTable(groupedPosts.scheduled)}
              </div>
            )}

            {/* Published Posts */}
            {groupedPosts.published.length > 0 && (
              <div>
                <button
                  onClick={() => toggleGroup('published')}
                  className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                >
                  <CheckCircle2 className="h-5 w-5 text-green-600 dark:text-green-400" />
                  <h2 className="text-lg font-semibold text-palette-navy dark:text-palette-cream flex-1">
                    Published ({groupedPosts.published.length})
                  </h2>
                  {collapsedGroups.published ? (
                    <ChevronDown className="h-5 w-5 text-palette-navy/60 dark:text-palette-cream/70" />
                  ) : (
                    <ChevronUp className="h-5 w-5 text-palette-navy/60 dark:text-palette-cream/70" />
                  )}
                </button>
                {!collapsedGroups.published && renderPostsTable(groupedPosts.published)}
              </div>
            )}

            {/* Draft Posts */}
            {groupedPosts.draft.length > 0 && (
              <div>
                <button
                  onClick={() => toggleGroup('draft')}
                  className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                >
                  <FileText className="h-5 w-5 text-gray-600 dark:text-palette-cream/70" />
                  <h2 className="text-lg font-semibold text-palette-navy dark:text-palette-cream flex-1">
                    Drafts ({groupedPosts.draft.length})
                  </h2>
                  {collapsedGroups.draft ? (
                    <ChevronDown className="h-5 w-5 text-palette-navy/60 dark:text-palette-cream/70" />
                  ) : (
                    <ChevronUp className="h-5 w-5 text-palette-navy/60 dark:text-palette-cream/70" />
                  )}
                </button>
                {!collapsedGroups.draft && renderPostsTable(groupedPosts.draft)}
              </div>
            )}

            {/* Failed Posts */}
            {groupedPosts.failed.length > 0 && (
              <div>
                <button
                  onClick={() => toggleGroup('failed')}
                  className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                >
                  <AlertCircle className="h-5 w-5 text-red-600 dark:text-red-400" />
                  <h2 className="text-lg font-semibold text-palette-navy dark:text-palette-cream flex-1">
                    Failed ({groupedPosts.failed.length})
                  </h2>
                  {collapsedGroups.failed ? (
                    <ChevronDown className="h-5 w-5 text-palette-navy/60 dark:text-palette-cream/70" />
                  ) : (
                    <ChevronUp className="h-5 w-5 text-palette-navy/60 dark:text-palette-cream/70" />
                  )}
                </button>
                {!collapsedGroups.failed && renderPostsTable(groupedPosts.failed)}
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
          platformAccounts={mobilePreviewPlatformAccounts || undefined}
          open={!!mobilePreviewPost}
          onOpenChange={(open) => {
            if (!open) {
              setMobilePreviewPost(null);
              setMobilePreviewPlatformAccounts(null);
            }
          }}
        />
      )}

      {/* Post Details Modal */}
      {selectedPost && (
        <PostDetailsModal
          post={selectedPost}
          campaign={campaigns.find(c => c.id === selectedPost.campaignId)}
          socialAccounts={[account]}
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

