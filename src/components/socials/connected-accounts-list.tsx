'use client';

import React, { useMemo, useState } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import Image from 'next/image';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CalendarClock, MoreVertical, RefreshCw, KeyRound, Unlink, UserRoundPlus } from 'lucide-react';
import { PostingScheduleDialog } from '@/components/socials/posting-schedule-dialog';
import { offersAccountSwitch } from '@/lib/socials/switch-account';
import type { SocialAccount } from '@/types/database';
import { cn } from '@/lib/utils';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { AccountHealthPill } from '@/components/socials/account-health-pill';
import { useWorkspace } from '@/contexts/workspace-context';
import { FIELD_LABEL } from '@/components/ui/text-styles';
import { dailyCapView, type WorkspaceLimits } from '@/lib/limits/limits-view';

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
  /**
   * Connect a different account on this platform. Only offered where the
   * provider decides the account from its own login session (Instagram,
   * Facebook, Threads) — elsewhere the consent screen already lets you choose.
   */
  onUseDifferentAccount?: (platform: string) => void;
  onRowClick?: (accountId: string) => void;
  /** Each account's daily cap (`useWorkspaceLimits`); the column stays blank until it lands. */
  limits?: WorkspaceLimits | null;
}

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
  onUseDifferentAccount,
  onRowClick,
  limits,
}: ConnectedAccountsListProps) {
  const locale = useLocale();
  const t = useTranslations('socials.table');
  const tActions = useTranslations('socials.actions');
  const tSwitch = useTranslations('socials.switchAccount');
  // The next post each account has queued, from the posts the workspace
  // context already holds — no request of its own.
  const { scheduledPosts, currentWorkspace } = useWorkspace();
  const tSchedule = useTranslations('socials.postingSchedule');
  const [scheduleFor, setScheduleFor] = useState<{ id: string; name: string } | null>(null);
  // Read once: "next" is relative to when the page opened, and a clock read
  // in render would be impure.
  const [now] = useState(() => Date.now());
  const nextPostAt = useMemo(() => {
    const next = new Map<string, Date>();
    for (const p of scheduledPosts) {
      if (p.status !== 'scheduled' || !p.accountId || !p.scheduledFor) continue;
      const at = p.scheduledFor instanceof Date ? p.scheduledFor : new Date(p.scheduledFor);
      if (Number.isNaN(at.getTime()) || at.getTime() < now) continue;
      const prev = next.get(p.accountId);
      if (!prev || at < prev) next.set(p.accountId, at);
    }
    return next;
  }, [scheduledPosts, now]);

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
    <div className="w-full flex flex-col">
      {sorted.map((account, index) => {
        const brand = PLATFORM_BRAND[account.platform as keyof typeof PLATFORM_BRAND];
        const handle = account.accountHandle?.replace(/^@/, '');
        const canRefresh =
          Boolean(onRefresh) &&
          Boolean(account.hasRefreshToken) &&
          account.platform !== 'facebook' &&
          account.platform !== 'threads';
        const canSwitch = Boolean(onUseDifferentAccount) && offersAccountSwitch(account.platform);
        const canSchedule = Boolean(currentWorkspace?.id);
        const hasActions = canSchedule || canRefresh || Boolean(onReauthenticate) || Boolean(onDisconnect) || canSwitch;
        const stopped =
          account.tokenHealthStatus === 'needs_reconnection' || account.tokenHealthStatus === 'expired';
        const next = nextPostAt.get(account.id);
        const cap = dailyCapView(limits?.accounts[account.id]);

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
              'flex items-center gap-4 sm:gap-5 px-4 sm:px-5 py-3 text-left transition-colors',
              index < sorted.length - 1 && 'border-b border-rule',
              stopped ? 'bg-[#FCEDE9]' : 'bg-white',
              onRowClick && (stopped ? 'cursor-pointer' : 'cursor-pointer hover:bg-band')
            )}
          >
            {/* Identity */}
            <div className="flex-1 min-w-0 flex items-center gap-[11px]">
              <span className="w-[30px] h-[30px] shrink-0 flex items-center justify-center bg-white border border-rule">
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
            <AccountHealthPill
              status={account.tokenHealthStatus}
              className="hidden sm:inline-flex"
            />

            {/* Next post: what this account is about to publish. */}
            <span className="hidden lg:flex w-[150px] shrink-0 flex-col gap-0.5">
              <span className={FIELD_LABEL}>
                {t('nextPost')}
              </span>
              <span className="font-mono text-[11.5px] text-ink-soft tabular-nums">
                {next
                  ? next.toLocaleString(locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' })
                  : '—'}
              </span>
            </span>

            {/* Daily cap: what is left of the account's rolling 24 hours,
                counting posts already scheduled, as the server counts them. */}
            <span className="hidden md:flex w-[120px] shrink-0 flex-col gap-0.5">
              <span className={FIELD_LABEL}>
                {t('next24h')}
              </span>
              <span
                className={cn(
                  'font-mono text-[11.5px] tabular-nums',
                  cap?.level === 'full' ? 'text-danger' : cap?.level === 'low' ? 'text-ink-warm' : 'text-ink-soft'
                )}
                title={cap ? t('postsLeftTitle', { left: cap.left, limit: cap.limit }) : undefined}
              >
                {cap ? t('postsLeft', { left: cap.left, limit: cap.limit }) : '—'}
              </span>
            </span>

            {/* Last sync */}
            <span className="hidden xl:flex w-[170px] shrink-0 flex-col gap-0.5">
              <span className={FIELD_LABEL}>
                {t('lastSync')}
              </span>
              <span className="font-sans text-[12px] text-ink-soft tabular-nums">
                {formatDateTime(account.lastSyncAt, locale)}
              </span>
            </span>

            {/* A stopped account says the fix on its row, not only in a menu. */}
            {stopped && onReauthenticate && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onReauthenticate(account.id, account.accountName, account.platform);
                }}
                className="shrink-0 bg-danger px-3 py-1.5 font-sans text-[12.5px] font-semibold text-white hover:brightness-110"
              >
                {t('reconnect')} →
              </button>
            )}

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
                  <DropdownMenuContent align="end" className="w-52">
                    {canSchedule && (
                      <DropdownMenuItem
                        onClick={(event) => {
                          event.stopPropagation();
                          setScheduleFor({ id: account.id, name: account.accountName });
                        }}
                      >
                        <CalendarClock />
                        {tSchedule('menuItem')}
                      </DropdownMenuItem>
                    )}
                    {canRefresh && (
                      <DropdownMenuItem
                        onClick={(event) => {
                          event.stopPropagation();
                          onRefresh?.(account.id, account.accountName, account.platform);
                        }}
                      >
                        <RefreshCw />
                        {tActions('refreshConnection')}
                      </DropdownMenuItem>
                    )}
                    {onReauthenticate && (
                      <DropdownMenuItem
                        onClick={(event) => {
                          event.stopPropagation();
                          onReauthenticate(account.id, account.accountName, account.platform);
                        }}
                      >
                        <KeyRound />
                        {tActions('reauthenticate')}
                      </DropdownMenuItem>
                    )}
                    {canSwitch && (
                      <DropdownMenuItem
                        onClick={(event) => {
                          event.stopPropagation();
                          onUseDifferentAccount?.(account.platform);
                        }}
                      >
                        <UserRoundPlus />
                        {tSwitch('menuItem')}
                      </DropdownMenuItem>
                    )}
                    {onDisconnect && (
                      <>
                        {(canSchedule || canRefresh || onReauthenticate || canSwitch) && (
                          <DropdownMenuSeparator />
                        )}
                        <DropdownMenuItem
                          onClick={(event) => {
                            event.stopPropagation();
                            onDisconnect(account.id, account.accountName, account.platform);
                          }}
                          variant="destructive"
                        >
                          <Unlink />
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
      {scheduleFor && currentWorkspace?.id && (
        <PostingScheduleDialog
          open
          onOpenChange={(open) => !open && setScheduleFor(null)}
          workspaceId={currentWorkspace.id}
          accountId={scheduleFor.id}
          accountName={scheduleFor.name}
        />
      )}
    </div>
  );
}
