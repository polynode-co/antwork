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
import {
  ArrowUpRight,
  CalendarClock,
  MoreHorizontal,
  RefreshCw,
  KeyRound,
  LifeBuoy,
  TriangleAlert,
  Unlink,
  UserRoundPlus,
  ArrowRightLeft,
} from 'lucide-react';
import { PostingScheduleDialog } from '@/components/socials/posting-schedule-dialog';
import { offersAccountSwitch } from '@/lib/socials/switch-account';
import { connectGuideHref, hasConnectGuide, localizedConnectGuideHref } from '@/lib/socials/connect-guides';
import { Link } from '@/i18n/routing';
import type { SocialAccount } from '@/types/database';
import { cn } from '@/lib/utils';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { useWorkspace } from '@/contexts/workspace-context';
import { dailyCapView, type WorkspaceLimits } from '@/lib/limits/limits-view';
import { accountSubtitle } from '@/lib/platforms/display-handle';
import { flatButtonClass } from '@/components/ui/flat-button';
import { blockedKind, connectionExpiry, daysUntil, type AttentionKind } from '@/lib/socials/account-attention';

/**
 * The connected accounts, as one table (antwork.pen "WS · Connections v3",
 * frame a9ILvN): a thin "Needs you" section first, holding every account that
 * cannot publish right now with its fix on the row, then "Posting" with the
 * rest.
 *
 * "Needs you" replaced the attention banner that sat above the table and
 * named one account at a time: with two broken accounts the second was only a
 * count. Each one now has its row, its reason and its fix (Reconnect, or the
 * platform's own app for a hold that reconnecting cannot lift).
 *
 * Columns, each answering "can this still post, and when next": status, the
 * next scheduled post, what is left of the rolling 24 hours, and when we last
 * heard from the platform. They drop from the right as the screen narrows; the
 * account, its fix and its menu always stay. A row opens the account's page.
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
   * Facebook, Threads, TikTok) — elsewhere the consent screen already lets you choose.
   */
  onUseDifferentAccount?: (platform: string) => void;
  /**
   * YouTube only: connect one more channel. Google returns just the channel
   * picked on its chooser, so channels are added one connect at a time (#3330).
   */
  onConnectAnotherChannel?: () => void;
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
  /** Under the last row, inside the table's frame (the post-limit line). */
  footer?: React.ReactNode;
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

/** Where a platform hold is cleared: the platform's own app, never a reconnect. */
const HOLD_APP: Partial<
  Record<AttentionKind, { href: string; label: 'openInstagram' | 'openThreads' | 'openFacebook' | 'openX' | 'openPinterest' }>
> = {
  instagramCheckpoint: { href: 'https://www.instagram.com/', label: 'openInstagram' },
  threadsCheckpoint: { href: 'https://www.threads.net/', label: 'openThreads' },
  facebookCheckpoint: { href: 'https://www.facebook.com/', label: 'openFacebook' },
  instagramBlocked: { href: 'https://www.instagram.com/', label: 'openInstagram' },
  instagramRestricted: { href: 'https://www.instagram.com/', label: 'openInstagram' },
  xRestricted: { href: 'https://x.com/', label: 'openX' },
  // Not a fix: where the Pin goes in the meantime, since a reconnect cannot help (#3434).
  pinterestAppAccess: { href: 'https://www.pinterest.com/', label: 'openPinterest' },
};

/** Header and cell widths, shared so the columns line up at every breakpoint. */
const COL = {
  status: 'hidden sm:flex w-[170px] shrink-0',
  next: 'hidden lg:flex w-[110px] shrink-0',
  cap: 'hidden md:flex w-[110px] shrink-0',
  sync: 'hidden xl:flex w-[100px] shrink-0',
  menu: 'w-7 shrink-0',
} as const;

const HEAD_CELL = 'font-mono text-[10px] tracking-[0.12em] uppercase text-ink-soft';

type Tone = 'ok' | 'warn' | 'bad' | 'none';
const TONE_DOT: Record<Tone, string> = {
  ok: 'bg-[#2E9E52]',
  warn: 'bg-flame',
  bad: 'bg-danger',
  none: 'bg-ink-faint',
};
const TONE_TEXT: Record<Tone, string> = {
  ok: 'text-ink',
  warn: 'text-[#C2410C]',
  bad: 'text-danger',
  none: 'text-ink-muted',
};

export function ConnectedAccountsList({
  accounts,
  onDisconnect,
  onRefresh,
  onReauthenticate,
  onUseDifferentAccount,
  onConnectAnotherChannel,
  onReconnectWithFacebook,
  onRowClick,
  limits,
  footer,
}: ConnectedAccountsListProps) {
  const locale = useLocale();
  const t = useTranslations('socials.table');
  const tActions = useTranslations('socials.actions');
  const tSwitch = useTranslations('socials.switchAccount');
  const tYouTube = useTranslations('socials.youtubeConnect');
  const tGuide = useTranslations('socials.connectGuide');
  const tTypes = useTranslations('socials.accountTypes');
  // The next post each account has queued, from the posts the workspace
  // context already holds — no request of its own.
  const { scheduledPosts, postsGlance, currentWorkspace } = useWorkspace();
  const posts = postsGlance?.open ?? scheduledPosts;
  const tSchedule = useTranslations('socials.postingSchedule');
  const [scheduleFor, setScheduleFor] = useState<{ id: string; name: string } | null>(null);
  // Read once: "next" is relative to when the page opened, and a clock read
  // in render would be impure.
  const [now] = useState(() => Date.now());
  const syncAgo = syncAgoFormatter(locale, now);
  const { nextPostAt, queued } = useMemo(() => {
    const next = new Map<string, Date>();
    const count = new Map<string, number>();
    for (const p of posts) {
      if (p.status !== 'scheduled' || !p.accountId || !p.scheduledFor) continue;
      const at = p.scheduledFor instanceof Date ? p.scheduledFor : new Date(p.scheduledFor);
      if (Number.isNaN(at.getTime())) continue;
      count.set(p.accountId, (count.get(p.accountId) ?? 0) + 1);
      if (at.getTime() < now) continue;
      const prev = next.get(p.accountId);
      if (!prev || at < prev) next.set(p.accountId, at);
    }
    return { nextPostAt: next, queued: count };
  }, [posts, now]);

  // Newest first within each section: the order someone setting accounts up
  // expects. Not adjustable, on purpose.
  const { blocked, posting } = useMemo(() => {
    const sorted = [...accounts].sort(
      (a, b) => (b.connectedAt?.getTime() ?? 0) - (a.connectedAt?.getTime() ?? 0)
    );
    const withKind = sorted.map((account) => ({ account, blocked: blockedKind(account, now) }));
    return {
      blocked: withKind.filter((r) => r.blocked !== null) as { account: SocialAccount; blocked: Exclude<AttentionKind, 'expiring'> }[],
      posting: withKind.filter((r) => r.blocked === null).map((r) => r.account),
    };
  }, [accounts, now]);

  const status = (account: SocialAccount, kind: AttentionKind | null): { tone: Tone; label: string } => {
    if (kind === 'expired') return { tone: 'bad', label: t('state.expired') };
    if (kind) return { tone: 'bad', label: t(`state.${kind}`) };
    switch (account.tokenHealthStatus) {
      case 'healthy':
        return { tone: 'ok', label: t('state.healthy') };
      case 'expiring_soon': {
        const days = daysUntil(connectionExpiry(account), now);
        return {
          tone: 'warn',
          label: days !== null && days > 0 ? t('state.expiresIn', { days }) : t('state.expiresToday'),
        };
      }
      default:
        return { tone: 'none', label: t('state.unknown') };
    }
  };

  const renderRow = (account: SocialAccount, kind: Exclude<AttentionKind, 'expiring'> | null) => {
    const brand = PLATFORM_BRAND[account.platform as keyof typeof PLATFORM_BRAND];
    // "Company page", "Business": only where the kind of account varies on the
    // network and we store it (`accountType`); elsewhere the handle tells two
    // same-named accounts apart instead, and for a Google Business Profile
    // location its address, without "@" (`accountSubtitle`).
    const typeKey = accountKind(account);
    const secondary = typeKey ? tTypes(typeKey) : accountSubtitle(account);
    const canRefresh =
      Boolean(onRefresh) &&
      Boolean(account.hasRefreshToken) &&
      account.platform !== 'facebook' &&
      account.platform !== 'threads';
    const canSwitch = Boolean(onUseDifferentAccount) && offersAccountSwitch(account.platform);
    const canAddChannel = Boolean(onConnectAnotherChannel) && account.platform === 'youtube';
    const canSchedule = Boolean(currentWorkspace?.id);
    const canMoveToFacebook =
      Boolean(onReconnectWithFacebook) && account.platform === 'instagram' && account.loginType === 'instagram_business_login';
    const hasActions =
      canSchedule ||
      canRefresh ||
      Boolean(onReauthenticate) ||
      Boolean(onDisconnect) ||
      canSwitch ||
      canAddChannel ||
      canMoveToFacebook ||
      hasConnectGuide(account.platform);
    const next = nextPostAt.get(account.id);
    const cap = dailyCapView(limits?.accounts[account.id]);
    const state = status(account, kind);
    const hold = kind ? HOLD_APP[kind] : undefined;
    const tokenDead = kind === 'expired' || kind === 'needsReconnection';
    const fixLine = kind
      ? tokenDead
        ? t('fix.reconnect', { count: queued.get(account.id) ?? 0 })
        : t(`fix.${kind}`)
      : null;
    // Instagram and Facebook: the connect guide, on the row when a reconnect
    // or a checkpoint holds the account, and always in the menu (#188).
    const guidePlatform = hasConnectGuide(account.platform) ? account.platform : null;
    const rowGuideHref =
      guidePlatform === 'instagram' && (tokenDead || kind === 'instagramCheckpoint')
        ? connectGuideHref('instagram', 'checkpoint')
        : guidePlatform === 'facebook' && (tokenDead || kind === 'facebookCheckpoint')
          ? connectGuideHref('facebook', 'access-revoked')
          : null;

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
          'flex items-center gap-[14px] px-4 border-t border-rule bg-white text-left transition-colors',
          kind ? 'min-h-[52px] py-2.5' : 'min-h-[40px] py-2',
          onRowClick && 'cursor-pointer hover:bg-band/60'
        )}
      >
        {/* Account, and its fix when it has one. */}
        <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
          <div className="flex-1 min-w-0 flex items-center gap-2.5">
            {brand ? (
              <Image
                src={brand.logo}
                alt=""
                width={18}
                height={18}
                className="object-contain w-[18px] h-[18px] shrink-0"
                unoptimized
              />
            ) : (
              <span className="w-[18px] h-[18px] shrink-0" />
            )}
            <span className="flex flex-col gap-px min-w-0">
              <span className="flex items-baseline gap-2 min-w-0">
                <span className="font-sans text-[13.5px] font-medium text-ink truncate">{account.accountName}</span>
                {secondary && (
                  <span className="font-sans text-[12px] text-ink-muted truncate shrink-0 max-w-[45%]">{secondary}</span>
                )}
              </span>
              {fixLine && <span className="font-sans text-[12px] text-ink-soft">{fixLine}</span>}
              {rowGuideHref && (
                <span className="font-sans text-[12px] text-ink-soft">
                  {tGuide('trouble')}{' '}
                  <Link
                    href={rowGuideHref}
                    target="_blank"
                    rel="noopener"
                    onClick={(event) => event.stopPropagation()}
                    className="inline-flex items-center gap-0.5 text-[#C2410C] hover:underline underline-offset-2"
                  >
                    {tGuide('readGuide')}
                    <ArrowUpRight className="w-3 h-3" aria-hidden />
                  </Link>
                </span>
              )}
              {/* The status column is gone on a phone: say it under the name. */}
              <span className={cn('sm:hidden flex items-center gap-1.5 font-sans text-[12px]', TONE_TEXT[state.tone])}>
                <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', TONE_DOT[state.tone])} aria-hidden />
                {state.label}
              </span>
            </span>
          </div>
          {kind && (
            <span className="shrink-0 pl-7 sm:pl-0" onClick={(event) => event.stopPropagation()}>
              {hold ? (
                <a
                  href={hold.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={flatButtonClass('neutral', 'xs')}
                >
                  {t(hold.label)}
                  <ArrowUpRight className="w-3 h-3" aria-hidden />
                </a>
              ) : onReauthenticate ? (
                <button
                  type="button"
                  onClick={() => onReauthenticate(account.id, account.accountName, account.platform)}
                  className={flatButtonClass('neutral', 'xs')}
                >
                  {t('reconnect')}
                </button>
              ) : null}
            </span>
          )}
        </div>

        {/* Status */}
        <span className={cn(COL.status, 'items-center gap-1.5 font-sans text-[12.5px]', TONE_TEXT[state.tone])}>
          <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', TONE_DOT[state.tone])} aria-hidden />
          <span className="truncate">{state.label}</span>
        </span>

        {/* Next post: what this account is about to publish. */}
        <span className={cn(COL.next, 'font-mono text-[11.5px] text-ink tabular-nums')}>
          {next
            ? next.toLocaleString(locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' })
            : '—'}
        </span>

        {/* Next 24h: what is left of the account's rolling 24 hours, counting
            posts already scheduled, as the server counts them. Nothing goes
            out from a blocked account, so it says nothing there. */}
        <span
          className={cn(
            COL.cap,
            'font-mono text-[11.5px] tabular-nums',
            cap?.level === 'full' ? 'text-danger' : cap?.level === 'low' ? 'text-[#C2410C]' : 'text-ink-soft'
          )}
          title={cap && !kind ? t('postsLeftTitle', { left: cap.left, limit: cap.limit }) : undefined}
        >
          {cap && !kind ? t('postsLeft', { left: cap.left, limit: cap.limit }) : '—'}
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
                  className="flex items-center justify-center w-7 h-7 rounded-[6px] hover:bg-band transition-colors"
                  onClick={(event) => event.stopPropagation()}
                >
                  <MoreHorizontal className="w-4 h-4 text-ink-soft" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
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
                {canAddChannel && (
                  <DropdownMenuItem
                    onClick={(event) => {
                      event.stopPropagation();
                      onConnectAnotherChannel?.();
                    }}
                  >
                    <UserRoundPlus />
                    {tYouTube('connectAnother')}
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
                {guidePlatform && (
                  <DropdownMenuItem
                    onClick={(event) => {
                      event.stopPropagation();
                      window.open(localizedConnectGuideHref(locale, guidePlatform), '_blank', 'noopener');
                    }}
                  >
                    <LifeBuoy />
                    {tGuide('menuItem')}
                  </DropdownMenuItem>
                )}
                {onDisconnect && (
                  <>
                    {(canSchedule || canRefresh || onReauthenticate || canSwitch || canAddChannel || canMoveToFacebook || guidePlatform) && (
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
  };

  return (
    <div className="w-full flex flex-col rounded-[6px] border border-rule bg-white overflow-hidden">
      <div className="hidden sm:flex h-9 items-center gap-[14px] px-4 bg-band">
        <span className={cn(HEAD_CELL, 'flex-1 min-w-0')}>{t('account')}</span>
        <span className={cn(HEAD_CELL, COL.status)}>{t('status')}</span>
        <span className={cn(HEAD_CELL, COL.next)}>{t('nextPost')}</span>
        <span className={cn(HEAD_CELL, COL.cap)}>{t('next24h')}</span>
        <span className={cn(HEAD_CELL, COL.sync)}>{t('lastSync')}</span>
        <span className={COL.menu} />
      </div>

      {blocked.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 border-t border-rule bg-[#FFF8F6]">
            <span className="flex items-center gap-2 font-mono text-[10px] tracking-[0.12em] uppercase text-danger">
              <TriangleAlert className="w-3 h-3" aria-hidden />
              {t('needsYou', { count: blocked.length })}
            </span>
            <span className="font-sans text-[12px] text-danger">{t('needsYouHint')}</span>
          </div>
          {blocked.map(({ account, blocked: kind }) => renderRow(account, kind))}
        </>
      )}

      {posting.length > 0 && (
        <>
          {blocked.length > 0 && (
            <div className="px-4 py-2 border-t border-rule bg-band font-mono text-[10px] tracking-[0.12em] uppercase text-ink-soft">
              {t('posting', { count: posting.length })}
            </div>
          )}
          {posting.map((account) => renderRow(account, null))}
        </>
      )}

      {footer && <div className="px-4 py-3 border-t border-rule">{footer}</div>}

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
