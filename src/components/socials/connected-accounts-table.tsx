'use client';

import React, { useState, useMemo } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import Image from 'next/image';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { ArrowUp, ArrowDown, ArrowUpDown, MoreVertical, RefreshCw, KeyRound, Unlink } from 'lucide-react';
import type { SocialAccount } from '@/types/database';
import { cn } from '@/lib/utils';
import { getImageUrl } from '@/lib/image-utils';

interface ConnectedAccountsTableProps {
  accounts: SocialAccount[];
  onDisconnect?: (accountId: string, accountName: string, platform: string) => void;
  onRefresh?: (accountId: string, accountName: string, platform: string) => void;
  onReauthenticate?: (accountId: string, accountName: string, platform: string) => void;
}

type SortColumn = 'platform' | 'name' | 'connectedDate' | 'lastSync';
type SortOrder = 'asc' | 'desc';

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

const getTokenHealthBadge = (status?: string, tHealth?: ReturnType<typeof useTranslations<'socials.healthStatus'>>) => {
  if (!tHealth) {
    // Fallback for when translations aren't available
    switch (status) {
      case 'healthy':
        return (
          <Badge className="bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 border-green-200 dark:border-green-700 hover:bg-green-100 dark:hover:bg-green-900/30">
            Healthy
          </Badge>
        );
      case 'expiring_soon':
        return (
          <Badge className="bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300 border-yellow-200 dark:border-yellow-700 hover:bg-yellow-100 dark:hover:bg-yellow-900/30">
            Expiring Soon
          </Badge>
        );
      case 'expired':
        return (
          <Badge className="bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-700 hover:bg-red-100 dark:hover:bg-red-900/30">
            Expired
          </Badge>
        );
      case 'needs_reconnection':
        return (
          <Badge className="bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-700 hover:bg-orange-100 dark:hover:bg-orange-900/30">
            Needs Reconnection
          </Badge>
        );
      default:
        return (
          <Badge variant="outline" className="bg-gray-50 dark:bg-palette-dark text-gray-600 dark:text-palette-cream/70 border-gray-200 dark:border-palette-cream/20">
            Unknown
          </Badge>
        );
    }
  }
  
  switch (status) {
    case 'healthy':
      return (
        <Badge className="bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 border-green-200 dark:border-green-700 hover:bg-green-100 dark:hover:bg-green-900/30">
          {tHealth('healthy')}
        </Badge>
      );
    case 'expiring_soon':
      return (
        <Badge className="bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300 border-yellow-200 dark:border-yellow-700 hover:bg-yellow-100 dark:hover:bg-yellow-900/30">
          {tHealth('expiringSoon')}
        </Badge>
      );
    case 'expired':
      return (
        <Badge className="bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-700 hover:bg-red-100 dark:hover:bg-red-900/30">
          {tHealth('expired')}
        </Badge>
      );
    case 'needs_reconnection':
      return (
        <Badge className="bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-700 hover:bg-orange-100 dark:hover:bg-orange-900/30">
          {tHealth('needsReconnection')}
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="bg-gray-50 dark:bg-palette-dark text-gray-600 dark:text-palette-cream/70 border-gray-200 dark:border-palette-cream/20">
          {tHealth('unknown')}
        </Badge>
      );
  }
};

const getAccountTypeBadge = (type?: string, tTypes?: ReturnType<typeof useTranslations<'socials.accountTypes'>>) => {
  if (!tTypes) {
    // Fallback for when translations aren't available
    switch (type) {
      case 'personal':
        return (
          <Badge variant="outline" className="bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700">
            Personal
          </Badge>
        );
      case 'organization':
        return (
          <Badge variant="outline" className="bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700">
            Organization
          </Badge>
        );
      case 'page':
        return (
          <Badge variant="outline" className="bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700">
            Page
          </Badge>
        );
      default:
        return null;
    }
  }
  
  switch (type) {
    case 'personal':
      return (
        <Badge variant="outline" className="bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700">
          {tTypes('personal')}
        </Badge>
      );
    case 'organization':
      return (
        <Badge variant="outline" className="bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700">
          {tTypes('organization')}
        </Badge>
      );
    case 'page':
      return (
        <Badge variant="outline" className="bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700">
          {tTypes('page')}
        </Badge>
      );
    default:
      return null;
  }
};

const formatDate = (date?: Date, locale?: string): string => {
  if (!date) return '—';
  return date.toLocaleDateString(locale || 'en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const formatDateTime = (date?: Date, locale?: string): string => {
  if (!date) return '—';
  return date.toLocaleString(locale || 'en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const getSortIcon = (
  column: SortColumn,
  sortBy: SortColumn,
  sortOrder: SortOrder
) => {
  if (sortBy !== column) {
        return <ArrowUpDown className="h-4 w-4 text-gray-400 dark:text-palette-cream/50" />;
  }
  return sortOrder === 'asc' ? (
    <ArrowUp className="h-4 w-4 text-palette-navy dark:text-palette-cream/90" />
  ) : (
    <ArrowDown className="h-4 w-4 text-palette-navy dark:text-palette-cream/90" />
  );
};

const getIcon = (name: string) => {
  if (name.length <= 2) return name.toUpperCase();
  return name.substring(0, 1).toUpperCase();
};

const getPlatformDisplayName = (platform: string): string => {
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
      return platform.charAt(0).toUpperCase() + platform.slice(1);
  }
};

export function ConnectedAccountsTable({
  accounts,
  onDisconnect,
  onRefresh,
  onReauthenticate,
}: ConnectedAccountsTableProps) {
  const locale = useLocale();
  const t = useTranslations('socials.table');
  const tTypes = useTranslations('socials.accountTypes');
  const tHealth = useTranslations('socials.healthStatus');
  const tActions = useTranslations('socials.actions');
  const tEmpty = useTranslations('socials.connectedAccounts');
  
  const [sortBy, setSortBy] = useState<SortColumn>('connectedDate');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  const handleSort = (column: SortColumn) => {
    if (sortBy === column) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(column);
      setSortOrder('asc');
    }
  };

  const sortedAccounts = useMemo(() => {
    const sorted = [...accounts];
    sorted.sort((a, b) => {
      let aValue: string | Date | undefined;
      let bValue: string | Date | undefined;

      switch (sortBy) {
        case 'platform':
          aValue = a.platform.toLowerCase();
          bValue = b.platform.toLowerCase();
          break;
        case 'name':
          aValue = a.accountName.toLowerCase();
          bValue = b.accountName.toLowerCase();
          break;
        case 'connectedDate':
          aValue = a.connectedAt;
          bValue = b.connectedAt;
          break;
        case 'lastSync':
          aValue = a.lastSyncAt;
          bValue = b.lastSyncAt;
          break;
      }

      if (aValue === undefined && bValue === undefined) return 0;
      if (aValue === undefined) return 1;
      if (bValue === undefined) return -1;

      if (aValue instanceof Date && bValue instanceof Date) {
        return sortOrder === 'asc'
          ? aValue.getTime() - bValue.getTime()
          : bValue.getTime() - aValue.getTime();
      }

      const comparison = String(aValue).localeCompare(String(bValue));
      return sortOrder === 'asc' ? comparison : -comparison;
    });

    return sorted;
  }, [accounts, sortBy, sortOrder]);

  return (
    <div className="w-full overflow-x-auto border border-gray-200 dark:border-palette-cream/10 rounded-lg bg-white dark:bg-palette-dark-lighter">
      <Table className="[&_tbody_tr]:border-gray-200 dark:[&_tbody_tr]:border-palette-cream/10 [&_thead_tr]:border-gray-200 dark:[&_thead_tr]:border-palette-cream/10">
        <TableHeader>
          <TableRow className="bg-gray-50 dark:bg-palette-dark-lighter hover:bg-gray-50 dark:hover:bg-palette-dark-lighter border-b border-gray-200 dark:border-palette-cream/10">
            <TableHead className="w-[120px]">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-gray-700 dark:text-palette-cream/90">{t('account')}</span>
              </div>
            </TableHead>
            <TableHead>
              <Button
                variant="ghost"
                size="sm"
                className="h-auto p-0 font-semibold text-gray-700 dark:text-palette-cream/90 hover:text-palette-navy dark:hover:text-palette-cream hover:bg-transparent"
                onClick={() => handleSort('platform')}
              >
                <div className="flex items-center gap-1">
                  {t('platform')}
                  {getSortIcon('platform', sortBy, sortOrder)}
                </div>
              </Button>
            </TableHead>
            <TableHead>
              <Button
                variant="ghost"
                size="sm"
                className="h-auto p-0 font-semibold text-gray-700 dark:text-palette-cream/90 hover:text-palette-navy dark:hover:text-palette-cream hover:bg-transparent"
                onClick={() => handleSort('name')}
              >
                <div className="flex items-center gap-1">
                  {t('username')}
                  {getSortIcon('name', sortBy, sortOrder)}
                </div>
              </Button>
            </TableHead>
            <TableHead className="hidden lg:table-cell">
              <span className="font-semibold text-gray-700 dark:text-palette-cream/90">{t('accountType')}</span>
            </TableHead>
            <TableHead>
              <span className="font-semibold text-gray-700 dark:text-palette-cream/90">{t('connectionHealth')}</span>
            </TableHead>
            <TableHead>
              <Button
                variant="ghost"
                size="sm"
                className="h-auto p-0 font-semibold text-gray-700 dark:text-palette-cream/90 hover:text-palette-navy dark:hover:text-palette-cream hover:bg-transparent"
                onClick={() => handleSort('connectedDate')}
              >
                <div className="flex items-center gap-1">
                  {t('connected')}
                  {getSortIcon('connectedDate', sortBy, sortOrder)}
                </div>
              </Button>
            </TableHead>
            <TableHead className="hidden lg:table-cell">
              <Button
                variant="ghost"
                size="sm"
                className="h-auto p-0 font-semibold text-gray-700 dark:text-palette-cream/90 hover:text-palette-navy dark:hover:text-palette-cream hover:bg-transparent"
                onClick={() => handleSort('lastSync')}
              >
                <div className="flex items-center gap-1">
                  {t('lastSync')}
                  {getSortIcon('lastSync', sortBy, sortOrder)}
                </div>
              </Button>
            </TableHead>
            <TableHead className="hidden xl:table-cell">
              <span className="font-semibold text-gray-700 dark:text-palette-cream/90">{t('connectionExpiration')}</span>
            </TableHead>
            <TableHead className="w-[80px] text-right">
              <span className="font-semibold text-gray-700 dark:text-palette-cream/90">{t('actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sortedAccounts.length === 0 ? (
            <TableRow>
              <TableCell colSpan={9} className="text-center py-8 text-gray-500 dark:text-palette-cream/70">
                {tEmpty('noAccounts')}
              </TableCell>
            </TableRow>
          ) : (
            sortedAccounts.map((account) => {
              const platformIcon = getPlatformIcon(account.platform);
              const hasActions =
                (onRefresh && account.refreshToken && account.platform !== 'facebook' && account.platform !== 'threads') ||
                onReauthenticate ||
                onDisconnect;

              // For TikTok, Instagram, and Facebook, use regular img tag to bypass Next.js optimization
              // These platforms' CDN URLs sometimes have CORS/authentication issues
              const shouldUseUnoptimized = account.platform === 'tiktok' || account.platform === 'instagram' || account.platform === 'facebook';
              // Use getImageUrl for Firebase Storage URLs, but keep original URLs for external CDNs
              const profileImageUrl = account.profileImageUrl 
                ? (account.profileImageUrl.includes('firebasestorage.googleapis.com') 
                    ? getImageUrl(account.profileImageUrl) 
                    : account.profileImageUrl)
                : null;

              return (
                <TableRow
                  key={account.id}
                  className="hover:bg-gray-50 dark:hover:bg-palette-dark transition-all duration-200 border-b border-gray-200 dark:border-palette-cream/10"
                >
                  {/* Profile/Platform */}
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <div className="relative">
                        <Avatar className="w-10 h-10 border-2 border-gray-200 dark:border-palette-cream/20">
                          {profileImageUrl ? (
                            shouldUseUnoptimized ? (
                              // For TikTok, Instagram, and Facebook, use regular img tag to bypass Next.js optimization
                              // This allows the browser to handle CORS/authentication directly
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={profileImageUrl}
                                alt={account.accountName}
                                className="w-full h-full object-cover rounded-full"
                                crossOrigin="anonymous"
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  // Hide the image on error, fallback will show
                                  const target = e.target as HTMLImageElement;
                                  target.style.display = 'none';
                                }}
                              />
                            ) : (
                              <Image
                                src={profileImageUrl}
                                alt={account.accountName}
                                fill
                                sizes="40px"
                                className="object-cover"
                                onError={(e) => {
                                  // Hide the image on error, fallback will show
                                  const target = e.target as HTMLImageElement;
                                  target.style.display = 'none';
                                }}
                              />
                            )
                          ) : null}
                          <AvatarFallback className="bg-gradient-to-br from-gray-400 to-gray-600 text-white font-bold text-sm">
                            {getIcon(account.accountName)}
                          </AvatarFallback>
                        </Avatar>
                        {/* Platform Badge */}
                        <div
                          className={cn(
                            'absolute -bottom-1 -right-1 rounded-full flex items-center justify-center border-2 border-white dark:border-palette-dark shadow-md',
                            'w-5 h-5',
                            platformIcon.isImage
                              ? account.platform === 'youtube' || account.platform === 'pinterest'
                                ? 'bg-white dark:bg-white p-0.5'
                                : 'p-0.5'
                              : ''
                          )}
                          style={{
                            backgroundColor: account.platform === 'linkedin' ? '#0A66C2' :
                                           account.platform === 'youtube' ? '#FFFFFF' :
                                           account.platform === 'facebook' ? '#1877F2' :
                                           account.platform === 'x' ? '#000000' :
                                           account.platform === 'threads' ? '#000000' :
                                           account.platform === 'tiktok' ? '#000000' :
                                           account.platform === 'pinterest' ? '#FFFFFF' :
                                           account.platform === 'instagram' ? undefined :
                                           '#6B7280',
                            ...(account.platform === 'instagram' ? {
                              backgroundImage: 'linear-gradient(to right, #E4405F, #FCAF45)'
                            } : {})
                          }}
                        >
                          {platformIcon.isImage ? (
                            <Image
                              src={platformIcon.icon}
                              alt={account.platform}
                              width={16}
                              height={16}
                              className={cn(
                                'object-contain w-full h-full',
                                account.platform === 'tiktok' ? 'brightness-0 invert' : '',
                                account.platform === 'pinterest' ? 'brightness-0 invert' : ''
                              )}
                            />
                          ) : (
                            <span className="text-white font-bold text-[10px]">
                              {platformIcon.icon}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </TableCell>

                  {/* Platform */}
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <div
                        className={cn(
                          'rounded-full flex items-center justify-center border-2 border-white dark:border-palette-dark shadow-sm',
                          'w-6 h-6',
                          platformIcon.isImage
                            ? account.platform === 'youtube' || account.platform === 'pinterest'
                              ? 'bg-white dark:bg-white p-0.5'
                              : 'p-0.5'
                            : ''
                        )}
                        style={{
                          backgroundColor: account.platform === 'linkedin' ? '#0A66C2' :
                                         account.platform === 'youtube' ? '#FFFFFF' :
                                         account.platform === 'facebook' ? '#1877F2' :
                                         account.platform === 'x' ? '#000000' :
                                         account.platform === 'threads' ? '#000000' :
                                         account.platform === 'tiktok' ? '#000000' :
                                         account.platform === 'pinterest' ? '#FFFFFF' :
                                         account.platform === 'instagram' ? undefined :
                                         '#6B7280',
                          ...(account.platform === 'instagram' ? {
                            backgroundImage: 'linear-gradient(to right, #E4405F, #FCAF45)'
                          } : {})
                        }}
                      >
                        {platformIcon.isImage ? (
                          <Image
                            src={platformIcon.icon}
                            alt={account.platform}
                            width={16}
                            height={16}
                            className={cn(
                              'object-contain w-full h-full',
                              account.platform === 'tiktok' ? 'brightness-0 invert' : '',
                              account.platform === 'pinterest' ? 'brightness-0 invert' : ''
                            )}
                          />
                        ) : (
                          <span className="text-white font-bold text-[10px]">
                            {platformIcon.icon}
                          </span>
                        )}
                      </div>
                      <span className="text-sm font-medium text-gray-900 dark:text-palette-cream">
                        {getPlatformDisplayName(account.platform)}
                      </span>
                    </div>
                  </TableCell>

                  {/* Username (Account Name + Handle) */}
                  <TableCell>
                    <div className="flex flex-col">
                      <div className="font-medium text-gray-900 dark:text-palette-cream">{account.accountName}</div>
                      {account.accountHandle && account.accountHandle !== account.accountName && (
                        <div className="text-sm text-gray-600 dark:text-palette-cream/70 truncate max-w-[200px]">
                          {account.accountHandle}
                        </div>
                      )}
                    </div>
                  </TableCell>

                  {/* Account Type */}
                  <TableCell className="hidden lg:table-cell">
                    {getAccountTypeBadge(account.accountType, tTypes)}
                  </TableCell>

                  {/* Connection Health */}
                  <TableCell>
                    {getTokenHealthBadge(account.tokenHealthStatus, tHealth)}
                  </TableCell>

                  {/* Connected Date */}
                  <TableCell>
                    <div className="text-sm text-gray-600 dark:text-palette-cream/70">
                      {formatDate(account.connectedAt, locale)}
                    </div>
                  </TableCell>

                  {/* Last Sync */}
                  <TableCell className="hidden lg:table-cell">
                    <div className="text-sm text-gray-600 dark:text-palette-cream/70">
                      {formatDateTime(account.lastSyncAt, locale)}
                    </div>
                  </TableCell>

                  {/* Connection Expiration */}
                  <TableCell className="hidden xl:table-cell">
                    <div className="text-sm text-gray-600 dark:text-palette-cream/70">
                      {formatDateTime(account.expiresAt, locale)}
                    </div>
                  </TableCell>

                  {/* Actions */}
                  <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                    {hasActions ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreVertical className="h-4 w-4 text-gray-600 dark:text-palette-cream/70" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/20">
                          {onRefresh &&
                            account.refreshToken &&
                            account.platform !== 'facebook' &&
                            account.platform !== 'threads' && (
                              <DropdownMenuItem
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRefresh(account.id, account.accountName, account.platform);
                                }}
                                className="cursor-pointer"
                              >
                                <RefreshCw className="w-4 h-4 mr-2" />
                                {tActions('refreshConnection')}
                              </DropdownMenuItem>
                            )}
                          {onReauthenticate && (
                            <DropdownMenuItem
                              onClick={(e) => {
                                e.stopPropagation();
                                onReauthenticate(account.id, account.accountName, account.platform);
                              }}
                              className="cursor-pointer"
                            >
                              <KeyRound className="w-4 h-4 mr-2" />
                              {tActions('reauthenticate')}
                            </DropdownMenuItem>
                          )}
                          {onDisconnect && (
                            <>
                              {((onRefresh &&
                                account.refreshToken &&
                                account.platform !== 'facebook' &&
                                account.platform !== 'threads') ||
                                onReauthenticate) && <DropdownMenuSeparator />}
                              <DropdownMenuItem
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDisconnect(account.id, account.accountName, account.platform);
                                }}
                                className="cursor-pointer text-red-600 dark:text-red-400 focus:text-red-700 dark:focus:text-red-300 focus:bg-red-50 dark:focus:bg-red-900/20"
                              >
                                <Unlink className="w-4 h-4 mr-2" />
                                {tActions('disconnect')}
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : (
                      <div className="w-8" />
                    )}
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
}










