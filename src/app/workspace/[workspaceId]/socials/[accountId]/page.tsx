'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useWorkspace } from '@/contexts/workspace-context';
import { useAuth } from '@/components/auth/auth-context';
import { ArrowLeft, Calendar, Clock, CheckCircle2, AlertCircle, FileText, User, Globe, Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { EmptyState } from '@/components/ui/empty-state';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { POST_STATUS_COLORS } from '@/lib/status-constants';
import { renderBoldText } from '@/lib/utils';
import { toast } from 'sonner';
import type { SocialAccount, ScheduledPost } from '@/types/database';
import Image from 'next/image';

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
  const { currentWorkspace } = useWorkspace();
  const { user } = useAuth();
  
  const workspaceId = params.workspaceId as string;
  const accountId = params.accountId as string;

  const [account, setAccount] = useState<SocialAccount | null>(null);
  const [posts, setPosts] = useState<ScheduledPost[]>([]);
  const [stats, setStats] = useState<AccountStats | null>(null);
  const [loading, setLoading] = useState(true);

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
      case 'discord':
        return { icon: '/discord-logo.svg', color: 'bg-[#5865F2]', isImage: true };
      default:
        return { icon: '?', color: 'bg-gray-500', isImage: false };
    }
  };

  const getPostStatusBadge = (post: ScheduledPost) => {
    const now = new Date();
    if (post.status === 'published' || (post.status === 'scheduled' && post.scheduledFor <= now)) {
      return (
        <Badge className={`text-xs ${POST_STATUS_COLORS.published.full}`}>
          <CheckCircle2 className="h-3 w-3 mr-1" />
          Published
        </Badge>
      );
    }
    if (post.status === 'scheduled' && post.scheduledFor > now) {
      return (
        <Badge className={`text-xs ${POST_STATUS_COLORS.scheduled.full}`}>
          <Clock className="h-3 w-3 mr-1" />
          Scheduled
        </Badge>
      );
    }
    if (post.status === 'failed') {
      return (
        <Badge className={`text-xs ${POST_STATUS_COLORS.failed.full}`}>
          <AlertCircle className="h-3 w-3 mr-1" />
          Failed
        </Badge>
      );
    }
    return (
      <Badge className={`text-xs ${POST_STATUS_COLORS.draft.full}`}>
        <FileText className="h-3 w-3 mr-1" />
        Draft
      </Badge>
    );
  };

  const getAccountTypeDisplay = (type?: string) => {
    if (!type) return 'Personal';
    return type.charAt(0).toUpperCase() + type.slice(1);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen w-full bg-palette-cream">
        <BrandedLoading />
      </div>
    );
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
                        style={account.platform === 'discord' ? { filter: 'brightness(0) invert(1)' } : undefined}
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
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
              <Card className="border-gray-300 bg-white">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-gray-600">Total Posts</p>
                      <p className="text-2xl font-bold text-palette-navy">{stats.total}</p>
                    </div>
                    <FileText className="w-8 h-8 text-gray-400" />
                  </div>
                </CardContent>
              </Card>
              <Card className="border-gray-300 bg-white">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-gray-600">Published</p>
                      <p className="text-2xl font-bold text-green-600">{stats.published}</p>
                    </div>
                    <CheckCircle2 className="w-8 h-8 text-green-400" />
                  </div>
                </CardContent>
              </Card>
              <Card className="border-gray-300 bg-white">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-gray-600">Scheduled</p>
                      <p className="text-2xl font-bold text-blue-600">{stats.scheduled}</p>
                    </div>
                    <Clock className="w-8 h-8 text-blue-400" />
                  </div>
                </CardContent>
              </Card>
              <Card className="border-gray-300 bg-white">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-gray-600">Failed</p>
                      <p className="text-2xl font-bold text-red-600">{stats.failed}</p>
                    </div>
                    <AlertCircle className="w-8 h-8 text-red-400" />
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </div>

        {/* Posts Section */}
        <Card className="border-gray-300 bg-white">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="w-5 h-5" />
              Posts ({posts.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            {posts.length === 0 ? (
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
            ) : (
              <div className="space-y-4">
                {posts.map((post) => (
                  <Card
                    key={post.id}
                    className="border-gray-300 hover:shadow-md transition-shadow cursor-pointer bg-white"
                    onClick={() => router.push(`/workspace/${workspaceId}/posts/${post.id}`)}
                  >
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-3 mb-2 flex-wrap">
                            <div className="text-sm text-gray-600">
                              {post.scheduledFor.toLocaleDateString('en-US', {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                              {' '}
                              {post.scheduledFor.toLocaleTimeString('en-US', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                            {getPostStatusBadge(post)}
                          </div>
                          <p className="text-gray-900 mb-2 line-clamp-2">
                            {renderBoldText(post.content.text)}
                          </p>
                          {post.content.mediaUrls && post.content.mediaUrls.length > 0 && (
                            <div className="flex items-center gap-1 text-sm text-gray-500 mt-2">
                              <Link2 className="w-4 h-4" />
                              <span>{post.content.mediaUrls.length} media file(s)</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

      </div>
    </div>
  );
}

