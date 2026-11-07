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
import { CalendarClock, MoreHorizontal, RefreshCw, KeyRound, Unlink, UserRoundPlus, ArrowRightLeft } from 'lucide-react';
import { PostingScheduleDialog } from '@/components/socials/posting-schedule-dialog';
import { offersAccountSwitch } from '@/lib/socials/switch-account';
import type { SocialAccount } from '@/types/database';
import { cn } from '@/lib/utils';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { AccountHealthPill } from '@/components/socials/account-health-pill';
import { useWorkspace } from '@/contexts/workspace-context';
import { dailyCapView, type WorkspaceLimits } from '@/lib/limits/limits-view';
import { accountSubtitle } from '@/lib/platforms/display-handle';

/**
 * The connected accounts, as a table: antwork.pen "Connections v2 · C
 * (two-pane)", which puts them first on Connections, above the networks to add.
 *
 * One header row and five columns, each answering "can this still post, and
 * when next": status, the next scheduled post, what is left of the account's
 * rolling 24 hours, and when we last heard from the platform. Columns drop from
 * the right as the screen narrows; the account and its menu always stay.
 *
 * No sorting. The list is short, newest first, and a
 * click on a row opens the account's own page (connected date, profile
 * picture, everything else).
 *
 * The avatar is the platform mark rather than the profile picture: in a list of
 * connections the thing you scan for is which network a row is.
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
  /**
   * Move an Instagram Login account onto Meta's Unified Login (the Facebook
   * login), in place: the reconnect with `loginVia=unified`. Offered only on
   * `instagram_business_login` accounts, which cannot read other creators
   * (Business Discovery lives on graph.facebook.com only).
   */
  onReconnectWithFacebook?: (accountId: string, accountName: string, platform: string) => void;
  onRowClick?: (accountId: string) => void;
  /** Each account's daily cap (`useWorkspaceLimits`); the column stays blank until it lands. */
  limits?: WorkspaceLimits | null;
}

/** "2 min ago", "1 hr ago", "3 days ago": how long since the platform last answered. */
function syncAgoFormatter(locale: string, now: number) {
  return (date: Date | undefined): string => {
    if (!date || Number.isNaN(date.getTime())) return '—';
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' });
    const mins = Math.round((now - date.getTime()) / 60_000);
    if (mins < 60) return rtf.format(-Math.max(mins, 0), 'minute');
    const hours = Math.round(mins / 60);
    if (hours < 24) return rtf.format(-hours, 'hour');
    return rtf.format(-Math.round(hours / 24), 'day');
  };
}

/**
 * The kind of account worth naming in the row: a LinkedIn profile or company
 * page, a Facebook Page, an Instagram Business or Creator account. The other
 * callbacks stamp `personal` on everything, which says nothing.
 * Instagram's callback stores the API's `account_type` lowercased
 * (`business`, `media_creator`).
 */
function accountKind(account: SocialAccount): 'personal' | 'organization' | 'page' | 'business' | 'creator' | null {
  const type = account.accountType as string | undefined;
  if (account.platform === 'linkedin' && (type === 'personal' || type === 'organization')) return type;
  if (account.platform === 'facebook' && type === 'page') return 'page';
  if (account.platform === 'instagram') {
    if (type === 'business') return 'business';
    if (type === 'media_creator' || type === 'creator') return 'creator';
  }
  return null;
}

/** Header and cell widths, shared so the columns line up at every breakpoint. */
const COL = {
  status: 'hidden sm:flex w-[150px] shrink-0',
  next: 'hidden lg:flex w-[130px] shrink-0',
  cap: 'hidden md:flex w-[150px] shrink-0',
  sync: 'hidden xl:flex w-[130px] shrink-0',
  menu: 'w-7 shrink-0',
} as const;

const HEAD_CELL = 'font-mono text-[10px] tracking-[0.1em] uppercase text-ink-soft';

export function ConnectedAccountsList({
  accounts,
  onDisconnect,
  onRefresh,
  onReauthenticate,
  onUseDifferentAccount,
  onReconnectWithFacebook,
  onRowClick,
  limits,
}: ConnectedAccountsListProps) {
  const locale = useLocale();
  const t = useTranslations('socials.table');
  const tActions = useTranslations('socials.actions');
  const tSwitch = useTranslations('socials.switchAccount');
  const tTypes = useTranslations('socials.accountTypes');
  // The next post each account has queued, from the posts the workspace
  // context already holds — no request of its own.
  const { scheduledPosts, currentWorkspace } = useWorkspace();
  const tSchedule = useTranslations('socials.postingSchedule');
  const [scheduleFor, setScheduleFor] = useState<{ id: string; name: string } | null>(null);
  // Read once: "next" is relative to when the page opened, and a clock read
  // in render would be impure.
  const [now] = useState(() => Date.now());
  const syncAgo = syncAgoFormatter(locale, now);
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
      <div className="hidden sm:flex h-9 items-center gap-[14px] px-5 bg-band border-b border-rule">
        <span className={cn(HEAD_CELL, 'flex-1 min-w-0')}>{t('account')}</span>
        <span className={cn(HEAD_CELL, COL.status)}>{t('status')}</span>
        <span className={cn(HEAD_CELL, COL.next)}>{t('nextPost')}</span>
        <span className={cn(HEAD_CELL, COL.cap)}>{t('next24h')}</span>
        <span className={cn(HEAD_CELL, COL.sync)}>{t('lastSync')}</span>
        <span className={COL.menu} />
      </div>
      {sorted.map((account, index) => {
        const brand = PLATFORM_BRAND[account.platform as keyof typeof PLATFORM_BRAND];
        // "Instagram · Business" in the design. Only where the kind of account
        // varies on the network and we store it (`accountType`); elsewhere the
        // handle tells two same-named accounts apart instead, and for a Google
        // Business Profile location its address, without "@" (`accountSubtitle`).
        const kind = accountKind(account);
        const secondary = [
          brand?.name ?? account.platform,
          kind ? tTypes(kind) : accountSubtitle(account),
        ]
          .filter(Boolean)
          .join(' · ');
        const canRefresh =
          Boolean(onRefresh) &&
          Boolean(account.hasRefreshToken) &&
          account.platform !== 'facebook' &&
          account.platform !== 'threads';
        const canSwitch = Boolean(onUseDifferentAccount) && offersAccountSwitch(account.platform);
        const canSchedule = Boolean(currentWorkspace?.id);
        const canMoveToFacebook =
          Boolean(onReconnectWithFacebook) && account.platform === 'instagram' && account.loginType === 'instagram_business_login';
        const hasActions =
          canSchedule || canRefresh || Boolean(onReauthenticate) || Boolean(onDisconnect) || canSwitch || canMoveToFacebook;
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
              'flex items-center gap-[14px] px-4 sm:px-5 min-h-[62px] py-3 text-left transition-colors',
              index < sorted.length - 1 && 'border-b border-rule',
              stopped ? 'bg-[#FCEDE9]' : 'bg-white',
              onRowClick && (stopped ? 'cursor-pointer' : 'cursor-pointer hover:bg-band')
            )}
          >
            {/* Account */}
            <div className="flex-1 min-w-0 flex items-center gap-[11px]">
              <span className="w-[30px] h-[30px] shrink-0 flex items-center justify-center bg-white border border-rule">
                {brand ? (
                  <Image
                    src={brand.logo}
                    alt=""
                    width={16}
                    height={16}
                    className="object-contain w-4 h-4"
                    unoptimized
                  />
                ) : null}
              </span>
              <span className="flex flex-col gap-[3px] min-w-0">
                <span className="font-sans text-[13.5px] font-semibold text-ink truncate">
                  {account.accountName}
                </span>
                <span className="font-mono text-[11px] text-ink-soft truncate">{secondary}</span>
              </span>
              {/* A stopped account says the fix on its row, not only in a menu.
                  Inside the account cell, so the columns stay aligned. */}
              {stopped && onReauthenticate && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onReauthenticate(account.id, account.accountName, account.platform);
                  }}
                  className="ml-auto shrink-0 bg-danger px-3 py-1.5 font-sans text-[12.5px] font-semibold text-white hover:brightness-110"
                >
                  {t('reconnect')} →
                </button>
              )}
            </div>

            {/* Status */}
            <span className={COL.status}>
              <AccountHealthPill status={account.tokenHealthStatus} />
            </span>

            {/* Next post: what this account is about to publish. */}
            <span className={cn(COL.next, 'font-mono text-[11.5px] text-ink tabular-nums')}>
              {next
                ? next.toLocaleString(locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' })
                : '—'}
            </span>

            {/* Next 24h: what is left of the account's rolling 24 hours,
                counting posts already scheduled, as the server counts them. */}
            <span
              className={cn(
                COL.cap,
                'font-mono text-[11.5px] tabular-nums',
                cap?.level === 'full' ? 'text-danger' : cap?.level === 'low' ? 'text-ink-warm' : 'text-ink-soft'
              )}
              title={cap ? t('postsLeftTitle', { left: cap.left, limit: cap.limit }) : undefined}
            >
              {cap ? t('postsLeft', { left: cap.left, limit: cap.limit }) : '—'}
            </span>

            {/* Last sync */}
            <span
              className={cn(COL.sync, 'font-mono text-[11.5px] text-ink-soft tabular-nums')}
              title={account.lastSyncAt?.toLocaleString(locale)}
            >
              {syncAgo(account.lastSyncAt)}
            </span>

            {/* Actions */}
            <span className={COL.menu} onClick={(event) => event.stopPropagation()}>
              {hasActions ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={t('actions')}
                      className="flex items-center justify-center w-7 h-7 rounded-[3px] hover:bg-[#F0EBE0] transition-colors"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <MoreHorizontal className="w-4 h-4 text-ink-soft" />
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
                    {canMoveToFacebook && (
                      <DropdownMenuItem
                        onClick={(event) => {
                          event.stopPropagation();
                          onReconnectWithFacebook?.(account.id, account.accountName, account.platform);
                        }}
                      >
                        <ArrowRightLeft />
                        {tActions('reconnectWithFacebook')}
                      </DropdownMenuItem>
                    )}
                    {onDisconnect && (
                      <>
                        {(canSchedule || canRefresh || onReauthenticate || canSwitch || canMoveToFacebook) && (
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
