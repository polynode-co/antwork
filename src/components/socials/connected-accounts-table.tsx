'use client';

import React, { useState, useMemo } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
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
  workspaceId: string;
  onDisconnect?: (accountId: string, accountName: string, platform: string) => void;
  onRefresh?: (accountId: string, accountName: string, platform: string) => void;
  onReauthenticate?: (accountId: string, accountName: string, platform: string) => void;
}

type SortColumn = 'platform' | 'name' | 'connectedDate' | 'lastSync';
type SortOrder = 'asc' | 'desc';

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

const getTokenHealthBadge = (status?: string, tHealth?: ReturnType<typeof useTranslations<'socials.healthStatus'>>) => {
  if (!tHealth) {
    // Fallback for when translations aren't available
    switch (status) {
      case 'healthy':
        return (
          <Badge className="bg-green-100 text-green-700 border-green-200 hover:bg-green-100">
            Healthy
          </Badge>
        );
      case 'expiring_soon':
        return (
          <Badge className="bg-yellow-100 text-yellow-700 border-yellow-200 hover:bg-yellow-100">
            Expiring Soon
          </Badge>
        );
      case 'expired':
        return (
          <Badge className="bg-red-100 text-red-700 border-red-200 hover:bg-red-100">
            Expired
          </Badge>
        );
      case 'needs_reconnection':
        return (
          <Badge className="bg-orange-100 text-orange-700 border-orange-200 hover:bg-orange-100">
            Needs Reconnection
          </Badge>
        );
      default:
        return (
          <Badge variant="outline" className="bg-gray-50 text-gray-600 border-gray-200">
            Unknown
          </Badge>
        );
    }
  }
  
  switch (status) {
    case 'healthy':
      return (
        <Badge className="bg-green-100 text-green-700 border-green-200 hover:bg-green-100">
          {tHealth('healthy')}
        </Badge>
      );
    case 'expiring_soon':
      return (
        <Badge className="bg-yellow-100 text-yellow-700 border-yellow-200 hover:bg-yellow-100">
          {tHealth('expiringSoon')}
        </Badge>
      );
    case 'expired':
      return (
        <Badge className="bg-red-100 text-red-700 border-red-200 hover:bg-red-100">
          {tHealth('expired')}
        </Badge>
      );
    case 'needs_reconnection':
      return (
        <Badge className="bg-orange-100 text-orange-700 border-orange-200 hover:bg-orange-100">
          {tHealth('needsReconnection')}
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="bg-gray-50 text-gray-600 border-gray-200">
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
          <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200">
            Personal
          </Badge>
        );
      case 'organization':
        return (
          <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200">
            Organization
          </Badge>
        );
      case 'page':
        return (
          <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200">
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
        <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200">
          {tTypes('personal')}
        </Badge>
      );
    case 'organization':
      return (
        <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200">
          {tTypes('organization')}
        </Badge>
      );
    case 'page':
      return (
        <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200">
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
    return <ArrowUpDown className="h-4 w-4 text-gray-400" />;
  }
  return sortOrder === 'asc' ? (
    <ArrowUp className="h-4 w-4 text-palette-navy" />
  ) : (
    <ArrowDown className="h-4 w-4 text-palette-navy" />
  );
};

const getIcon = (name: string) => {
  if (name.length <= 2) return name.toUpperCase();
  return name.substring(0, 1).toUpperCase();
};

export function ConnectedAccountsTable({
  accounts,
  workspaceId,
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
  
  const router = useRouter();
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

  const handleRowClick = (accountId: string) => {
    router.push(`/workspace/${workspaceId}/socials/account/${accountId}`);
  };

  return (
    <div className="w-full overflow-x-auto border border-gray-200 rounded-lg bg-white">
      <Table className="[&_tbody_tr]:border-gray-200 [&_thead_tr]:border-gray-200">
        <TableHeader>
          <TableRow className="bg-gray-50 hover:bg-gray-50 border-b border-gray-200">
            <TableHead className="w-[120px]">
              <div className="flex items-center gap-2">
                <span>{t('account')}</span>
              </div>
            </TableHead>
            <TableHead>
              <Button
                variant="ghost"
                size="sm"
                className="h-auto p-0 font-semibold text-gray-700 hover:text-palette-navy"
                onClick={() => handleSort('name')}
              >
                <div className="flex items-center gap-1">
                  {t('username')}
                  {getSortIcon('name', sortBy, sortOrder)}
                </div>
              </Button>
            </TableHead>
            <TableHead className="hidden lg:table-cell">{t('accountType')}</TableHead>
            <TableHead>{t('connectionHealth')}</TableHead>
            <TableHead>
              <Button
                variant="ghost"
                size="sm"
                className="h-auto p-0 font-semibold text-gray-700 hover:text-palette-navy"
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
                className="h-auto p-0 font-semibold text-gray-700 hover:text-palette-navy"
                onClick={() => handleSort('lastSync')}
              >
                <div className="flex items-center gap-1">
                  {t('lastSync')}
                  {getSortIcon('lastSync', sortBy, sortOrder)}
                </div>
              </Button>
            </TableHead>
            <TableHead className="hidden xl:table-cell">{t('connectionExpiration')}</TableHead>
            <TableHead className="w-[80px] text-right">{t('actions')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sortedAccounts.length === 0 ? (
            <TableRow>
              <TableCell colSpan={8} className="text-center py-8 text-gray-500">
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

              // For TikTok and Instagram, use regular img tag to bypass Next.js optimization
              // These platforms' CDN URLs sometimes have CORS/authentication issues
              const shouldUseUnoptimized = account.platform === 'tiktok' || account.platform === 'instagram';
              // Use getImageUrl for Firebase Storage URLs, but keep original URLs for external CDNs
              const profileImageUrl = account.profileImageUrl 
                ? (account.profileImageUrl.includes('firebasestorage.googleapis.com') 
                    ? getImageUrl(account.profileImageUrl) 
                    : account.profileImageUrl)
                : null;

              return (
                <TableRow
                  key={account.id}
                  className="cursor-pointer hover:bg-gray-50 transition-colors border-b border-gray-200"
                  onClick={() => handleRowClick(account.id)}
                >
                  {/* Profile/Platform */}
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <div className="relative">
                        <Avatar className="w-10 h-10 border-2 border-gray-200">
                          {profileImageUrl ? (
                            shouldUseUnoptimized ? (
                              // For TikTok and Instagram, use regular img tag to bypass Next.js optimization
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
                            'absolute -bottom-1 -right-1 rounded-full flex items-center justify-center border-2 border-white shadow-md',
                            'w-5 h-5',
                            platformIcon.isImage
                              ? account.platform === 'youtube' || account.platform === 'reddit' || account.platform === 'pinterest'
                                ? 'bg-white p-0.5'
                                : `${platformIcon.color} p-0.5`
                              : platformIcon.color
                          )}
                        >
                          {platformIcon.isImage ? (
                            <Image
                              src={platformIcon.icon}
                              alt={account.platform}
                              width={16}
                              height={16}
                              className={`object-contain w-full h-full ${account.platform === 'tiktok' ? 'brightness-0 invert' : ''}`}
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
                      <div className="font-medium text-gray-900">{account.accountName}</div>
                      {account.accountHandle && account.accountHandle !== account.accountName && (
                        <div className="text-sm text-gray-600 truncate max-w-[200px]">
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
                    <div className="text-sm text-gray-600">
                      {formatDate(account.connectedAt, locale)}
                    </div>
                  </TableCell>

                  {/* Last Sync */}
                  <TableCell className="hidden lg:table-cell">
                    <div className="text-sm text-gray-600">
                      {formatDateTime(account.lastSyncAt, locale)}
                    </div>
                  </TableCell>

                  {/* Connection Expiration */}
                  <TableCell className="hidden xl:table-cell">
                    <div className="text-sm text-gray-600">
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
                            <MoreVertical className="h-4 w-4 text-gray-600" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="bg-white border-gray-300">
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
                                className="cursor-pointer text-red-600 focus:text-red-700 focus:bg-red-50"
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










