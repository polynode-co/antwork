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

const getPlatformIcon = (platform: string): { src: string; invert?: boolean; unoptimized?: boolean } => {
  switch (platform) {
    case 'linkedin':
      return { src: '/linkedin-logo.svg' };
    case 'x':
      return { src: '/x-logo.svg', invert: true };
    case 'facebook':
      return { src: '/facebook-logo.svg' };
    case 'threads':
      return { src: '/threads-white-icon.webp', unoptimized: true };
    case 'youtube':
      return { src: '/youtube-logo.svg' };
    case 'instagram':
      return { src: '/Instagram_logo_2022.svg.webp', unoptimized: true };
    case 'tiktok':
      return { src: '/tiktok-logo.svg', invert: true };
    case 'pinterest':
      return { src: '/pinterest-logo.svg' };
    default:
      return { src: '' };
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
    return <ArrowUpDown className="h-3 w-3 text-[#C9C4BA]" />;
  }
  return sortOrder === 'asc' ? (
    <ArrowUp className="h-3 w-3 text-[#1A1A1A]" />
  ) : (
    <ArrowDown className="h-3 w-3 text-[#1A1A1A]" />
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

  const thClasses = "font-sans text-[10px] font-semibold text-[#777777] uppercase tracking-[1px]";
  const sortBtnClasses = "h-auto p-0 font-sans text-[10px] font-semibold text-[#777777] uppercase tracking-[1px] hover:text-[#1A1A1A] hover:bg-transparent";

  return (
    <div className="w-full overflow-x-auto border border-[#E5E2DC] bg-[#FDFCF9]">
      <Table className="[&_tbody_tr]:border-[#E5E2DC] [&_thead_tr]:border-[#E5E2DC]">
        <TableHeader>
          <TableRow className="bg-[#FAF7F1] hover:bg-[#FAF7F1] border-b border-[#E5E2DC]">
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
              <TableCell colSpan={6} className="text-center py-8 font-sans text-[12px] text-[#777777]">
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
                    "hover:bg-[#FAF7F1] transition-colors border-b border-[#E5E2DC]",
                    onRowClick && "cursor-pointer"
                  )}
                  onClick={() => onRowClick?.(account.id)}
                >
                  {/* Platform Icon */}
                  <TableCell className="py-3">
                    <div className="flex items-center gap-3">
                      <div className="relative">
                        <div
                          className="w-7 h-7 rounded flex items-center justify-center bg-[#FAF7F1] border border-[#E5E2DC]"
                        >
                          <Image
                            src={platformIcon.src}
                            alt={account.platform}
                            width={16}
                            height={16}
                            className={cn(
                              'object-contain',
                              platformIcon.invert && 'brightness-0',
                            )}
                            unoptimized={platformIcon.unoptimized}
                          />
                        </div>
                      </div>
                    </div>
                  </TableCell>

                  {/* Account Name + Handle */}
                  <TableCell className="py-3">
                    <div className="flex items-center gap-2">
                      {profileImageUrl && (
                        <Avatar className="w-5 h-5 border border-[#E5E2DC]">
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
                          <AvatarFallback className="bg-[#FAF7F1] text-[#777777] font-sans text-[8px] font-semibold">
                            {getIcon(account.accountName)}
                          </AvatarFallback>
                        </Avatar>
                      )}
                      <div>
                        <div className="font-sans text-[13px] font-semibold text-[#1A1A1A]">{account.accountName}</div>
                        {account.accountHandle && account.accountHandle !== account.accountName && (
                          <div className="font-sans text-[11px] text-[#777777] truncate max-w-[200px]">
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
                    <span className="font-sans text-[12px] text-[#777777]">
                      {formatDate(account.connectedAt, locale)}
                    </span>
                  </TableCell>

                  {/* Last Sync */}
                  <TableCell className="hidden lg:table-cell py-3">
                    <span className="font-sans text-[12px] text-[#777777]">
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
                            className="h-7 w-7 p-0 hover:bg-[#F0EBE0]"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreVertical className="h-3.5 w-3.5 text-[#777777]" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="bg-[#FDFCF9] border-[#E5E2DC] rounded-none shadow-[0_10px_40px_-10px_rgba(0,0,0,0.15)]">
                          {onRefresh &&
                            account.refreshToken &&
                            account.platform !== 'facebook' &&
                            account.platform !== 'threads' && (
                              <DropdownMenuItem
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRefresh(account.id, account.accountName, account.platform);
                                }}
                                className="cursor-pointer font-sans text-[12px] text-[#1A1A1A] hover:!bg-[#FAF7F1] hover:!text-[#1A1A1A]"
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
                              className="cursor-pointer font-sans text-[12px] text-[#1A1A1A] hover:!bg-[#FAF7F1] hover:!text-[#1A1A1A]"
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
                                onReauthenticate) && <DropdownMenuSeparator className="bg-[#E5E2DC]" />}
                              <DropdownMenuItem
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDisconnect(account.id, account.accountName, account.platform);
                                }}
                                className="cursor-pointer font-sans text-[12px] text-[#B91C1C] hover:!bg-[#FAF7F1] hover:!text-[#991B1B]"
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










