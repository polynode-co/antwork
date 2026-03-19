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
import { ArrowUp, ArrowDown, ArrowUpDown, MoreVertical, RefreshCw, KeyRound, Unlink, Loader2, Mic, MicOff, AlertCircle } from 'lucide-react';
import type { SocialAccount } from '@/types/database';
import { cn } from '@/lib/utils';
import { getImageUrl } from '@/lib/image-utils';

interface ConnectedAccountsTableProps {
  accounts: SocialAccount[];
  onDisconnect?: (accountId: string, accountName: string, platform: string) => void;
  onRefresh?: (accountId: string, accountName: string, platform: string) => void;
  onReauthenticate?: (accountId: string, accountName: string, platform: string) => void;
  onRowClick?: (accountId: string) => void;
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
          <Badge className="bg-green-100 hover:bg-green-100 dark:bg-green-900/30 dark:hover:bg-green-900/30 text-green-700 dark:text-green-300 border-green-200 dark:border-green-700">
            Healthy
          </Badge>
        );
      case 'expiring_soon':
        return (
          <Badge className="bg-yellow-100 hover:bg-yellow-100 dark:bg-yellow-900/30 dark:hover:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300 border-yellow-200 dark:border-yellow-700">
            Expiring Soon
          </Badge>
        );
      case 'expired':
        return (
          <Badge className="bg-red-100 hover:bg-red-100 dark:bg-red-900/30 dark:hover:bg-red-900/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-700">
            Expired
          </Badge>
        );
      case 'needs_reconnection':
        return (
          <Badge className="bg-orange-100 hover:bg-orange-100 dark:bg-orange-900/30 dark:hover:bg-orange-900/30 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-700">
            Needs Reconnection
          </Badge>
        );
      default:
        return (
          <Badge variant="outline" className="bg-gray-50 hover:bg-gray-50 dark:bg-palette-dark dark:hover:bg-palette-dark text-gray-600 dark:text-palette-cream/70 border-gray-200 dark:border-palette-cream/20">
            Unknown
          </Badge>
        );
    }
  }
  
  switch (status) {
    case 'healthy':
      return (
        <Badge className="bg-green-100 hover:bg-green-100 dark:bg-green-900/30 dark:hover:bg-green-900/30 text-green-700 dark:text-green-300 border-green-200 dark:border-green-700">
          {tHealth('healthy')}
        </Badge>
      );
    case 'expiring_soon':
      return (
        <Badge className="bg-yellow-100 hover:bg-yellow-100 dark:bg-yellow-900/30 dark:hover:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300 border-yellow-200 dark:border-yellow-700">
          {tHealth('expiringSoon')}
        </Badge>
      );
    case 'expired':
      return (
        <Badge className="bg-red-100 hover:bg-red-100 dark:bg-red-900/30 dark:hover:bg-red-900/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-700">
          {tHealth('expired')}
        </Badge>
      );
    case 'needs_reconnection':
      return (
        <Badge className="bg-orange-100 hover:bg-orange-100 dark:bg-orange-900/30 dark:hover:bg-orange-900/30 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-700">
          {tHealth('needsReconnection')}
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="bg-gray-50 hover:bg-gray-50 dark:bg-palette-dark dark:hover:bg-palette-dark text-gray-600 dark:text-palette-cream/70 border-gray-200 dark:border-palette-cream/20">
          {tHealth('unknown')}
        </Badge>
      );
  }
};

const getVoiceProfileBadge = (status?: string, postCount?: number, options?: { notAvailable?: boolean }) => {
  if (options?.notAvailable && !status) {
    return (
      <Badge variant="outline" className="bg-gray-50 hover:bg-gray-50 dark:bg-palette-dark dark:hover:bg-palette-dark text-gray-400 dark:text-palette-cream/40 border-gray-200 dark:border-palette-cream/20">
        <MicOff className="w-3 h-3 mr-1" />
        Not available
      </Badge>
    );
  }
  switch (status) {
    case 'fetching':
      return (
        <Badge className="bg-blue-100 hover:bg-blue-100 dark:bg-blue-900/30 dark:hover:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-700">
          <Loader2 className="w-3 h-3 mr-1 animate-spin" />
          Fetching posts
        </Badge>
      );
    case 'analyzing':
      return (
        <Badge className="bg-blue-100 hover:bg-blue-100 dark:bg-blue-900/30 dark:hover:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-700">
          <Loader2 className="w-3 h-3 mr-1 animate-spin" />
          Analyzing voice
        </Badge>
      );
    case 'completed':
      return (
        <Badge className="bg-green-100 hover:bg-green-100 dark:bg-green-900/30 dark:hover:bg-green-900/30 text-green-700 dark:text-green-300 border-green-200 dark:border-green-700">
          <Mic className="w-3 h-3 mr-1" />
          {postCount ? `Ready · ${postCount} posts` : 'Ready'}
        </Badge>
      );
    case 'failed':
      return (
        <Badge className="bg-red-100 hover:bg-red-100 dark:bg-red-900/30 dark:hover:bg-red-900/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-700">
          <AlertCircle className="w-3 h-3 mr-1" />
          Failed
        </Badge>
      );
    case 'pending':
      return (
        <Badge variant="outline" className="bg-gray-50 hover:bg-gray-50 dark:bg-palette-dark dark:hover:bg-palette-dark text-gray-500 dark:text-palette-cream/50 border-gray-200 dark:border-palette-cream/20">
          <MicOff className="w-3 h-3 mr-1" />
          Pending
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="bg-gray-50 hover:bg-gray-50 dark:bg-palette-dark dark:hover:bg-palette-dark text-gray-500 dark:text-palette-cream/50 border-gray-200 dark:border-palette-cream/20">
          <MicOff className="w-3 h-3 mr-1" />
          Not started
        </Badge>
      );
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

export function ConnectedAccountsTable({
  accounts,
  onDisconnect,
  onRefresh,
  onReauthenticate,
  onRowClick,
}: ConnectedAccountsTableProps) {
  const locale = useLocale();
  const t = useTranslations('socials.table');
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
                onClick={() => handleSort('name')}
              >
                <div className="flex items-center gap-1">
                  {t('username')}
                  {getSortIcon('name', sortBy, sortOrder)}
                </div>
              </Button>
            </TableHead>
            <TableHead>
              <span className="font-semibold text-gray-700 dark:text-palette-cream/90">{t('connectionHealth')}</span>
            </TableHead>
            <TableHead>
              <span className="font-semibold text-gray-700 dark:text-palette-cream/90">{t('voiceProfile')}</span>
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
              <TableCell colSpan={8} className="text-center py-8 text-gray-500 dark:text-palette-cream/70">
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

              // Profile images are now stored in Firebase Storage (GCS), so we can use Next.js Image
              // consistently. For legacy accounts with external CDN URLs, use unoptimized img tag.
              const isStoredInGCS = account.profileImageUrl?.includes('storage.googleapis.com') ||
                                   account.profileImageUrl?.includes('firebasestorage.googleapis.com');
              const shouldUseUnoptimized = !isStoredInGCS;
              // Use getImageUrl for Firebase Storage URLs, pass through for public GCS URLs
              const profileImageUrl = account.profileImageUrl
                ? getImageUrl(account.profileImageUrl) || account.profileImageUrl
                : null;

              return (
                <TableRow
                  key={account.id}
                  className={cn(
                    "hover:bg-gray-50 dark:hover:bg-palette-dark transition-all duration-200 border-b border-gray-200 dark:border-palette-cream/10",
                    onRowClick && "cursor-pointer"
                  )}
                  onClick={() => onRowClick?.(account.id)}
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
                                ''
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

                  {/* Connection Health */}
                  <TableCell>
                    {getTokenHealthBadge(account.tokenHealthStatus, tHealth)}
                  </TableCell>

                  {/* Voice Profile */}
                  <TableCell>
                    {getVoiceProfileBadge(account.voiceProfileStatus, account.voicePostCount, {
                      notAvailable: account.platform.toLowerCase() === 'linkedin' && account.accountType === 'personal',
                    })}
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










