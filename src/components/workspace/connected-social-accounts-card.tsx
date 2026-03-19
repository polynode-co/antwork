'use client';

import React, { useMemo } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ArrowRight, Plus, Loader2 } from 'lucide-react';
import type { SocialAccount } from '@/types/database';
import { useTranslations } from 'next-intl';
import { getImageUrl } from '@/lib/image-utils';
import { cn } from '@/lib/utils';

interface ConnectedSocialAccountsCardProps {
  workspaceId: string;
  socialAccounts: SocialAccount[];
}

const getPlatformIcon = (platform: string) => {
  switch (platform) {
    case 'linkedin':
      return { icon: 'in', isImage: false };
    case 'x':
      return { icon: '𝕏', isImage: false };
    case 'facebook':
      return { icon: 'f', isImage: false };
    case 'threads':
      return { icon: '/threads-logo.webp', isImage: true };
    case 'youtube':
      return { icon: '/youtube-logo.svg', isImage: true };
    case 'instagram':
      return { icon: '/instagram-logo.png', isImage: true };
    case 'tiktok':
      return { icon: '/tiktok-logo.svg', isImage: true };
    case 'pinterest':
      return { icon: '/pinterest-logo.svg', isImage: true };
    default:
      return { icon: '?', isImage: false };
  }
};

const getPlatformName = (platform: string) => {
  switch (platform) {
    case 'x':
      return 'X';
    case 'linkedin':
      return 'LinkedIn';
    case 'facebook':
      return 'Facebook';
    case 'threads':
      return 'Threads';
    case 'youtube':
      return 'YouTube';
    case 'instagram':
      return 'Instagram';
    case 'tiktok':
      return 'TikTok';
    case 'pinterest':
      return 'Pinterest';
    default:
      return platform;
  }
};

const getIcon = (name: string) => {
  if (name.length <= 2) return name.toUpperCase();
  return name.substring(0, 1).toUpperCase();
};

export function ConnectedSocialAccountsCard({
  workspaceId,
  socialAccounts,
}: ConnectedSocialAccountsCardProps) {
  const t = useTranslations('analytics.connectedAccounts');

  // Filter accounts for this workspace and group by platform
  const groupedAccounts = useMemo(() => {
    const workspaceAccounts = socialAccounts.filter(
      (account) => account.workspaceId === workspaceId && account.isActive
    );

    // Group by platform
    const grouped = workspaceAccounts.reduce((acc, account) => {
      const platform = account.platform;
      if (!acc[platform]) {
        acc[platform] = [];
      }
      acc[platform].push(account);
      return acc;
    }, {} as Record<string, SocialAccount[]>);

    return grouped;
  }, [socialAccounts, workspaceId]);

  const totalConnectedAccounts = Object.values(groupedAccounts).flat().length;
  const platformCount = Object.keys(groupedAccounts).length;

  return (
    <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-lg font-semibold text-gray-900">
              {t('title')}
            </CardTitle>
            <CardDescription>{t('description')}</CardDescription>
          </div>
          <Link href={`/workspace/${workspaceId}/socials`}>
            <Button variant="ghost" size="sm" className="gap-2">
              <Plus className="h-4 w-4" />
              {t('addNew')}
            </Button>
          </Link>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {totalConnectedAccounts === 0 ? (
          <div className="text-center py-8">
            <p className="text-sm text-gray-500 mb-3">{t('noAccounts')}</p>
            <Link href={`/workspace/${workspaceId}/socials`}>
              <Button variant="outline" size="sm" className="gap-2">
                <Plus className="h-4 w-4" />
                {t('connectFirst')}
              </Button>
            </Link>
          </div>
        ) : (
          <>
            {/* Summary */}
            <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 border border-gray-200">
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-600">{t('totalConnected')}</span>
              </div>
              <div className="flex items-center gap-4">
                <Badge variant="secondary" className="bg-green-100 text-green-800">
                  {platformCount} {t('platforms')}
                </Badge>
                <Badge variant="secondary" className="bg-blue-100 text-blue-800">
                  {totalConnectedAccounts} {t('accounts')}
                </Badge>
              </div>
            </div>

            {/* List of platforms with accounts */}
            <div className="space-y-2 max-h-[280px] overflow-y-auto">
              {Object.entries(groupedAccounts).map(([platform, accounts]) => {
                const platformIcon = getPlatformIcon(platform);
                const platformName = getPlatformName(platform);

                return (
                  <div
                    key={platform}
                    className="p-3 rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        {/* Platform Badge */}
                        <div
                          className={cn(
                            'rounded-full flex items-center justify-center border-2 border-white dark:border-palette-dark shadow-sm w-6 h-6',
                            platformIcon.isImage
                              ? platform === 'youtube' || platform === 'pinterest'
                                ? 'bg-white dark:bg-white p-0.5'
                                : 'p-0.5'
                              : ''
                          )}
                          style={{
                            backgroundColor: platform === 'linkedin' ? '#0A66C2' :
                                           platform === 'youtube' ? '#FFFFFF' :
                                           platform === 'facebook' ? '#1877F2' :
                                           platform === 'x' ? '#000000' :
                                           platform === 'threads' ? '#000000' :
                                           platform === 'tiktok' ? '#000000' :
                                           platform === 'pinterest' ? '#FFFFFF' :
                                           platform === 'instagram' ? undefined :
                                           '#6B7280',
                            ...(platform === 'instagram' ? {
                              backgroundImage: 'linear-gradient(to right, #E4405F, #FCAF45)'
                            } : {})
                          }}
                        >
                          {platformIcon.isImage ? (
                            <Image
                              src={platformIcon.icon}
                              alt={platform}
                              width={16}
                              height={16}
                              className={cn(
                                'object-contain w-full h-full',
                                platform === 'tiktok' ? 'brightness-0 invert' : '',
                                ''
                              )}
                            />
                          ) : (
                            <span className="text-white font-bold text-[10px]">
                              {platformIcon.icon}
                            </span>
                          )}
                        </div>
                        <span className="text-sm font-medium text-gray-900">
                          {platformName}
                        </span>
                      </div>
                      <Badge variant="outline" className="bg-white text-gray-600">
                        {accounts.length}
                      </Badge>
                    </div>

                    {/* Show first 2 accounts */}
                    <div className="space-y-1.5 mt-2">
                      {accounts.slice(0, 2).map((account) => {
                        // Bypass Next.js optimization for platforms with CDN restrictions
                        const shouldUseUnoptimized =
                          account.platform === 'tiktok' || 
                          account.platform === 'instagram' || 
                          account.platform === 'facebook';
                        const profileImageUrl = account.profileImageUrl
                          ? account.profileImageUrl.includes('firebasestorage.googleapis.com')
                            ? getImageUrl(account.profileImageUrl)
                            : account.profileImageUrl
                          : null;

                        return (
                          <div
                            key={account.id}
                            className="flex items-center gap-2 p-2 rounded"
                          >
                            <Avatar className="w-6 h-6 border border-gray-200">
                              {profileImageUrl ? (
                                shouldUseUnoptimized ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={profileImageUrl}
                                    alt={account.accountName}
                                    className="w-full h-full object-cover rounded-full"
                                    crossOrigin="anonymous"
                                    referrerPolicy="no-referrer"
                                    onError={(e) => {
                                      const target = e.target as HTMLImageElement;
                                      target.style.display = 'none';
                                    }}
                                  />
                                ) : (
                                  <Image
                                    src={profileImageUrl}
                                    alt={account.accountName}
                                    fill
                                    sizes="24px"
                                    className="object-cover"
                                    onError={(e) => {
                                      const target = e.target as HTMLImageElement;
                                      target.style.display = 'none';
                                    }}
                                  />
                                )
                              ) : null}
                              <AvatarFallback className="bg-gradient-to-br from-gray-400 to-gray-600 text-white font-bold text-[10px]">
                                {getIcon(account.accountName)}
                              </AvatarFallback>
                            </Avatar>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="text-xs font-medium text-gray-900 truncate">
                                  {account.accountName}
                                </p>
                                {/* Voice profile status dot */}
                                {account.voiceProfileStatus === 'completed' && (
                                  <div
                                    className="w-2 h-2 rounded-full bg-green-500 flex-shrink-0"
                                    title={`Voice profile ready${account.voicePostCount ? ` · ${account.voicePostCount} posts` : ''}`}
                                  />
                                )}
                                {(account.voiceProfileStatus === 'fetching' || account.voiceProfileStatus === 'analyzing') && (
                                  <Loader2 className="w-3 h-3 text-blue-500 animate-spin flex-shrink-0" />
                                )}
                                {account.voiceProfileStatus === 'failed' && (
                                  <div
                                    className="w-2 h-2 rounded-full bg-red-500 flex-shrink-0"
                                    title="Voice profile failed"
                                  />
                                )}
                              </div>
                              {account.accountHandle &&
                                account.accountHandle !== account.accountName && (
                                  <p className="text-[10px] text-gray-500 truncate">
                                    {account.accountHandle}
                                  </p>
                                )}
                            </div>
                          </div>
                        );
                      })}

                      {/* Show "X more" if there are more than 2 accounts */}
                      {accounts.length > 2 && (
                        <Link
                          href={`/workspace/${workspaceId}/socials`}
                          className="block text-xs text-blue-600 hover:text-blue-700 pl-2 pt-1"
                        >
                          +{accounts.length - 2} {t('more')}
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* View All Link */}
            <Link
              href={`/workspace/${workspaceId}/socials`}
              className="flex items-center justify-center gap-2 p-2 rounded-lg hover:bg-gray-50 transition-colors group"
            >
              <span className="text-sm text-blue-600 font-medium">{t('viewAll')}</span>
              <ArrowRight className="h-4 w-4 text-blue-600 group-hover:translate-x-1 transition-transform" />
            </Link>
          </>
        )}
      </CardContent>
    </Card>
  );
}






