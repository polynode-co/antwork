'use client';

import React, { useMemo } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import Image from 'next/image';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { MoreVertical, RefreshCw, KeyRound, Unlink } from 'lucide-react';
import type { SocialAccount } from '@/types/database';
import { cn } from '@/lib/utils';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';

/**
 * The connected accounts, as a list.
 *
 * This was a sortable five-column table — account, health, connected date, last
 * sync, actions — with a header row carrying four sort controls. Sorting a list
 * of a few rows gains nothing from it, and the
 * header made the second half of Connections read as a data grid dropped into a
 * setup page.
 *
 * Now: one row per account, no header, and only the two facts that answer "can
 * this still post" — connection health and when we last heard from the platform.
 * The connected date moved to the account's own page, which is one click away on
 * the row.
 *
 * The avatar is the platform mark rather than the profile picture. In a list of
 * connections the thing you scan for is which network a row is, and the name and
 * handle below already say who. The profile picture is still on the detail page.
 */

interface ConnectedAccountsListProps {
  accounts: SocialAccount[];
  onDisconnect?: (accountId: string, accountName: string, platform: string) => void;
  onRefresh?: (accountId: string, accountName: string, platform: string) => void;
  onReauthenticate?: (accountId: string, accountName: string, platform: string) => void;
  onRowClick?: (accountId: string) => void;
}

/** Pill colours per token health. The design only draws HEALTHY; the rest
 *  degrade to the same shape so a broken connection can't read as a fine one. */
const HEALTH_TONE: Record<string, { pill: string; dot: string }> = {
  healthy: { pill: 'bg-flame-tint text-ink', dot: 'bg-flame' },
  expiring_soon: { pill: 'bg-band text-ink', dot: 'bg-flame' },
  expired: { pill: 'bg-band text-danger', dot: 'bg-danger' },
  needs_reconnection: { pill: 'bg-band text-danger', dot: 'bg-danger' },
};
const HEALTH_UNKNOWN = { pill: 'bg-band text-ink-muted', dot: 'bg-ink-faint' };

const HEALTH_LABEL_KEY: Record<string, 'healthy' | 'expiringSoon' | 'expired' | 'needsReconnection'> = {
  healthy: 'healthy',
  expiring_soon: 'expiringSoon',
  expired: 'expired',
  needs_reconnection: 'needsReconnection',
};

const formatDateTime = (date: Date | undefined, locale: string): string => {
  if (!date) return '—';
  return date.toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export function ConnectedAccountsList({
  accounts,
  onDisconnect,
  onRefresh,
  onReauthenticate,
  onRowClick,
}: ConnectedAccountsListProps) {
  const locale = useLocale();
  const t = useTranslations('socials.table');
  const tHealth = useTranslations('socials.healthStatus');
  const tActions = useTranslations('socials.actions');

  // Newest first. Not adjustable any more, which is the point — see the note
  // above; this is the order someone setting accounts up expects to see.
  const sorted = useMemo(
    () =>
      [...accounts].sort(
        (a, b) => (b.connectedAt?.getTime() ?? 0) - (a.connectedAt?.getTime() ?? 0)
      ),
    [accounts]
  );

  return (
    <div className="w-full flex flex-col border border-[#D8D3C9] rounded-[4px] overflow-hidden">
      {sorted.map((account, index) => {
        const brand = PLATFORM_BRAND[account.platform as keyof typeof PLATFORM_BRAND];
        const status = account.tokenHealthStatus ?? 'unknown';
        const tone = HEALTH_TONE[status] ?? HEALTH_UNKNOWN;
        const labelKey = HEALTH_LABEL_KEY[status];
        const handle = account.accountHandle?.replace(/^@/, '');
        const canRefresh =
          Boolean(onRefresh) &&
          Boolean(account.refreshToken) &&
          account.platform !== 'facebook' &&
          account.platform !== 'threads';
        const hasActions = canRefresh || Boolean(onReauthenticate) || Boolean(onDisconnect);

        return (
          <div
            key={account.id}
            role={onRowClick ? 'button' : undefined}
            tabIndex={onRowClick ? 0 : undefined}
            onClick={() => onRowClick?.(account.id)}
            onKeyDown={(event) => {
              if (!onRowClick) return;
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onRowClick(account.id);
              }
            }}
            className={cn(
              'flex items-center gap-4 sm:gap-5 px-4 py-3.5 bg-paper text-left transition-colors',
              index < sorted.length - 1 && 'border-b border-rule',
              onRowClick && 'cursor-pointer hover:bg-band'
            )}
          >
            {/* Identity */}
            <div className="flex-1 min-w-0 flex items-center gap-[11px]">
              <span className="w-[30px] h-[30px] shrink-0 flex items-center justify-center bg-band border border-[#D8D3C9] rounded-[4px]">
                {brand ? (
                  <Image
                    src={brand.logo}
                    alt=""
                    width={15}
                    height={15}
                    className="object-contain w-[15px] h-[15px]"
                    unoptimized
                  />
                ) : null}
              </span>
              <span className="flex flex-col gap-px min-w-0">
                <span className="font-sans text-[14px] font-semibold text-ink truncate">
                  {account.accountName}
                </span>
                {handle && handle.toLowerCase() !== account.accountName.toLowerCase() && (
                  <span className="font-mono text-[11px] text-ink-muted truncate">@{handle}</span>
                )}
              </span>
            </div>

            {/* Connection health */}
            <span
              className={cn(
                'hidden sm:inline-flex items-center gap-1.5 px-[9px] py-[5px] rounded-[3px] shrink-0',
                tone.pill
              )}
            >
              <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', tone.dot)} />
              <span className="font-mono text-[10px] font-semibold tracking-[0.08em] uppercase whitespace-nowrap">
                {labelKey ? tHealth(labelKey) : tHealth('unknown')}
              </span>
            </span>

            {/* Last sync */}
            <span className="hidden lg:flex w-[190px] shrink-0 flex-col gap-0.5">
              <span className="font-mono text-[9px] tracking-[0.1em] uppercase text-[#8C857D]">
                {t('lastSync')}
              </span>
              <span className="font-sans text-[12px] text-ink-soft tabular-nums">
                {formatDateTime(account.lastSyncAt, locale)}
              </span>
            </span>

            {/* Actions */}
            <span className="shrink-0" onClick={(event) => event.stopPropagation()}>
              {hasActions ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={tActions('disconnect')}
                      className="flex items-center justify-center w-7 h-7 rounded-[3px] hover:bg-[#F0EBE0] transition-colors"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <MoreVertical className="w-4 h-4 text-[#8C857D]" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="bg-paper border-rule rounded-none shadow-[0_10px_40px_-10px_rgba(0,0,0,0.15)]"
                  >
                    {canRefresh && (
                      <DropdownMenuItem
                        onClick={(event) => {
                          event.stopPropagation();
                          onRefresh?.(account.id, account.accountName, account.platform);
                        }}
                        className="cursor-pointer font-sans text-[12px] text-ink hover:!bg-band hover:!text-ink"
                      >
                        <RefreshCw className="w-3 h-3 mr-2" />
                        {tActions('refreshConnection')}
                      </DropdownMenuItem>
                    )}
                    {onReauthenticate && (
                      <DropdownMenuItem
                        onClick={(event) => {
                          event.stopPropagation();
                          onReauthenticate(account.id, account.accountName, account.platform);
                        }}
                        className="cursor-pointer font-sans text-[12px] text-ink hover:!bg-band hover:!text-ink"
                      >
                        <KeyRound className="w-3 h-3 mr-2" />
                        {tActions('reauthenticate')}
                      </DropdownMenuItem>
                    )}
                    {onDisconnect && (
                      <>
                        {(canRefresh || onReauthenticate) && (
                          <DropdownMenuSeparator className="bg-rule" />
                        )}
                        <DropdownMenuItem
                          onClick={(event) => {
                            event.stopPropagation();
                            onDisconnect(account.id, account.accountName, account.platform);
                          }}
                          className="cursor-pointer font-sans text-[12px] text-danger hover:!bg-band hover:!text-danger"
                        >
                          <Unlink className="w-3 h-3 mr-2" />
                          {tActions('disconnect')}
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <span className="block w-7" />
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
