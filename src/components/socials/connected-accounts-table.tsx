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

// eslint-disable-next-line @typescript-eslint/no-unused-vars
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
    return <ArrowUpDown className="h-3 w-3 text-[#333]" />;
  }
  return sortOrder === 'asc' ? (
    <ArrowUp className="h-3 w-3 text-[#9CA3AF]" />
  ) : (
    <ArrowDown className="h-3 w-3 text-[#9CA3AF]" />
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

  const thClasses = "font-jetbrains text-[10px] font-semibold text-[#4B5563] uppercase tracking-[1px]";
  const sortBtnClasses = "h-auto p-0 font-jetbrains text-[10px] font-semibold text-[#4B5563] uppercase tracking-[1px] hover:text-[#9CA3AF] hover:bg-transparent";

  return (
    <div className="w-full overflow-x-auto border border-[#1a1a1a] bg-[#0F0F0F]">
      <Table className="[&_tbody_tr]:border-[#1a1a1a] [&_thead_tr]:border-[#1a1a1a]">
        <TableHeader>
          <TableRow className="bg-[#0A0A0A] hover:bg-[#0A0A0A] border-b border-[#1a1a1a]">
            <TableHead className="w-[80px]">
              <span className={thClasses}>{t('account')}</span>
            </TableHead>
            <TableHead>
              <Button variant="ghost" size="sm" className={sortBtnClasses} onClick={() => handleSort('name')}>
                <div className="flex items-center gap-1">
                  {t('username')}
                  {getSortIcon('name', sortBy, sortOrder)}
                </div>
              </Button>
            </TableHead>
            <TableHead>
              <span className={thClasses}>{t('connectionHealth')}</span>
            </TableHead>
            <TableHead>
              <Button variant="ghost" size="sm" className={sortBtnClasses} onClick={() => handleSort('connectedDate')}>
                <div className="flex items-center gap-1">
                  {t('connected')}
                  {getSortIcon('connectedDate', sortBy, sortOrder)}
                </div>
              </Button>
            </TableHead>
            <TableHead className="hidden lg:table-cell">
              <Button variant="ghost" size="sm" className={sortBtnClasses} onClick={() => handleSort('lastSync')}>
                <div className="flex items-center gap-1">
                  {t('lastSync')}
                  {getSortIcon('lastSync', sortBy, sortOrder)}
                </div>
              </Button>
            </TableHead>
            <TableHead className="w-[60px] text-right">
              <span className={thClasses}>{t('actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sortedAccounts.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="text-center py-8 font-jetbrains text-[11px] text-[#4B5563]">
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

              const isStoredInGCS = account.profileImageUrl?.includes('storage.googleapis.com') ||
                                   account.profileImageUrl?.includes('firebasestorage.googleapis.com');
              const shouldUseUnoptimized = !isStoredInGCS;
              const profileImageUrl = account.profileImageUrl
                ? getImageUrl(account.profileImageUrl) || account.profileImageUrl
                : null;

              return (
                <TableRow
                  key={account.id}
                  className={cn(
                    "hover:bg-[#141414] transition-colors border-b border-[#1a1a1a]",
                    onRowClick && "cursor-pointer"
                  )}
                  onClick={() => onRowClick?.(account.id)}
                >
                  {/* Platform Icon */}
                  <TableCell className="py-3">
                    <div className="flex items-center gap-3">
                      <div className="relative">
                        <div
                          className="w-7 h-7 rounded flex items-center justify-center"
                          style={{
                            backgroundColor: account.platform === 'linkedin' ? '#0077B5' :
                                           account.platform === 'youtube' ? '#FF0000' :
                                           account.platform === 'facebook' ? '#1877F2' :
                                           account.platform === 'x' ? '#1a1a1a' :
                                           account.platform === 'threads' ? '#1a1a1a' :
                                           account.platform === 'tiktok' ? '#1a1a1a' :
                                           account.platform === 'pinterest' ? '#E60023' :
                                           account.platform === 'instagram' ? '#E1306C' :
                                           '#1a1a1a',
                            ...(account.platform === 'x' || account.platform === 'threads' || account.platform === 'tiktok' ? {
                              border: '1px solid #2a2a2a'
                            } : {})
                          }}
                        >
                          {platformIcon.isImage ? (
                            <Image
                              src={platformIcon.icon}
                              alt={account.platform}
                              width={14}
                              height={14}
                              className={cn(
                                'object-contain',
                                account.platform === 'tiktok' ? 'brightness-0 invert' : '',
                              )}
                            />
                          ) : (
                            <span className="text-white font-jetbrains font-bold text-[9px]">
                              {platformIcon.icon}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </TableCell>

                  {/* Account Name + Handle */}
                  <TableCell className="py-3">
                    <div className="flex items-center gap-2">
                      {profileImageUrl && (
                        <Avatar className="w-5 h-5 border border-[#2a2a2a]">
                          {shouldUseUnoptimized ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={profileImageUrl}
                              alt={account.accountName}
                              className="w-full h-full object-cover rounded-full"
                              crossOrigin="anonymous"
                              referrerPolicy="no-referrer"
                              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                            />
                          ) : (
                            <Image
                              src={profileImageUrl}
                              alt={account.accountName}
                              fill
                              sizes="20px"
                              className="object-cover"
                              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                            />
                          )}
                          <AvatarFallback className="bg-[#1a1a1a] text-[#4B5563] font-jetbrains text-[8px] font-semibold">
                            {getIcon(account.accountName)}
                          </AvatarFallback>
                        </Avatar>
                      )}
                      <div>
                        <div className="font-jetbrains text-[11px] font-semibold text-[#FAFAFA]">{account.accountName}</div>
                        {account.accountHandle && account.accountHandle !== account.accountName && (
                          <div className="font-jetbrains text-[9px] text-[#4B5563] truncate max-w-[200px]">
                            {account.platform} · {account.accountHandle}
                          </div>
                        )}
                      </div>
                    </div>
                  </TableCell>

                  {/* Connection Health */}
                  <TableCell className="py-3">
                    {getTokenHealthBadge(account.tokenHealthStatus, tHealth)}
                  </TableCell>

                  {/* Connected Date */}
                  <TableCell className="py-3">
                    <span className="font-jetbrains text-[11px] text-[#333]">
                      {formatDate(account.connectedAt, locale)}
                    </span>
                  </TableCell>

                  {/* Last Sync */}
                  <TableCell className="hidden lg:table-cell py-3">
                    <span className="font-jetbrains text-[11px] text-[#333]">
                      {formatDateTime(account.lastSyncAt, locale)}
                    </span>
                  </TableCell>

                  {/* Actions */}
                  <TableCell className="text-right py-3" onClick={(e) => e.stopPropagation()}>
                    {hasActions ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0 hover:bg-[#1a1a1a]"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreVertical className="h-3.5 w-3.5 text-[#4B5563]" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="bg-[#0F0F0F] border-[#2a2a2a] rounded-none shadow-2xl">
                          {onRefresh &&
                            account.refreshToken &&
                            account.platform !== 'facebook' &&
                            account.platform !== 'threads' && (
                              <DropdownMenuItem
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRefresh(account.id, account.accountName, account.platform);
                                }}
                                className="cursor-pointer font-jetbrains text-[11px] text-[#9CA3AF] hover:!bg-[#1a1a1a] hover:!text-[#FAFAFA]"
                              >
                                <RefreshCw className="w-3 h-3 mr-2" />
                                {tActions('refreshConnection')}
                              </DropdownMenuItem>
                            )}
                          {onReauthenticate && (
                            <DropdownMenuItem
                              onClick={(e) => {
                                e.stopPropagation();
                                onReauthenticate(account.id, account.accountName, account.platform);
                              }}
                              className="cursor-pointer font-jetbrains text-[11px] text-[#9CA3AF] hover:!bg-[#1a1a1a] hover:!text-[#FAFAFA]"
                            >
                              <KeyRound className="w-3 h-3 mr-2" />
                              {tActions('reauthenticate')}
                            </DropdownMenuItem>
                          )}
                          {onDisconnect && (
                            <>
                              {((onRefresh &&
                                account.refreshToken &&
                                account.platform !== 'facebook' &&
                                account.platform !== 'threads') ||
                                onReauthenticate) && <DropdownMenuSeparator className="bg-[#1a1a1a]" />}
                              <DropdownMenuItem
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDisconnect(account.id, account.accountName, account.platform);
                                }}
                                className="cursor-pointer font-jetbrains text-[11px] text-red-400 hover:!bg-[#1a1a1a] hover:!text-red-300"
                              >
                                <Unlink className="w-3 h-3 mr-2" />
                                {tActions('disconnect')}
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : (
                      <div className="w-7" />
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










