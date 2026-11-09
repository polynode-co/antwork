'use client';

import React, { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { AlertTriangle } from 'lucide-react';
import type { SocialAccount } from '@/types/database';
import { raisedButtonClass } from '@/components/ui/raised-button';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { selectAttention } from '@/lib/socials/account-attention';

/**
 * "One of these is about to stop publishing", above the connected list.
 *
 * The list already carries a health pill per row, but a pill is something you
 * find only if you go looking — and the one state worth interrupting someone
 * for is the one where scheduled posts are about to start failing. So the
 * account in trouble gets said out loud, at the top, with the fix attached.
 *
 * Only ever renders for an account that genuinely needs the user. Healthy
 * workspaces show nothing, which is what makes the accent mean something when
 * it does appear. Ranking lives in `lib/socials/account-attention` so it can be
 * tested without a DOM.
 */
export function AccountAttentionBanner({
  accounts,
  onReauthenticate,
}: {
  accounts: SocialAccount[];
  onReauthenticate?: (accountId: string, accountName: string, platform: string) => void;
}) {
  const t = useTranslations('socials.attention');
  const attention = useMemo(() => selectAttention(accounts), [accounts]);

  if (!attention) return null;

  const { account, kind, days, others } = attention;
  const platformLabel =
    PLATFORM_BRAND[account.platform as keyof typeof PLATFORM_BRAND]?.name ?? account.platform;
  // Reconnecting does not lift a platform's hold: the fix is in Instagram.
  const isHold = kind === 'instagramCheckpoint' || kind === 'instagramBlocked' || kind === 'xRestricted';
  const showButton = Boolean(onReauthenticate) && !isHold;

  let headline: string;
  if (kind === 'instagramCheckpoint') headline = t('headlineInstagramCheckpoint');
  else if (kind === 'instagramBlocked') headline = t('headlineInstagramBlocked');
  else if (kind === 'xRestricted') headline = t('headlineXRestricted');
  else if (kind === 'expired') headline = t('headlineExpired');
  else if (kind === 'needsReconnection') headline = t('headlineNeedsReconnection');
  else if (days !== null && days > 0) headline = t('headlineExpiresIn', { days });
  else headline = t('headlineExpiresToday');

  const consequence =
    kind === 'instagramCheckpoint'
      ? t('consequenceInstagramCheckpoint')
      : kind === 'instagramBlocked'
        ? t('consequenceInstagramBlocked')
        : kind === 'xRestricted'
          ? t('consequenceXRestricted')
        : kind === 'expiring'
          ? t('consequenceSoon')
          : t('consequenceNow');

  return (
    <div
      role="status"
      className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-[11px] mb-3 py-3.5 pl-3 pr-3.5 bg-flame-tint border-l-[3px] border-l-flame border-y border-r border-y-rule border-r-rule rounded-r-[4px]"
    >
      <AlertTriangle className="w-4 h-4 shrink-0 text-flame" aria-hidden="true" />

      <div className="flex-1 min-w-0 flex flex-col gap-[3px]">
        <p className="font-sans text-[13.5px] font-semibold text-ink">
          {account.accountName} · {platformLabel} {headline}
        </p>
        <p className="font-sans text-[12.5px] text-ink-soft">
          {consequence}
          {others > 0 ? ` ${t('othersAlso', { count: others })}` : ''}
        </p>
      </div>

      {showButton && (
        <button
          type="button"
          className={raisedButtonClass('primary', 'sm', 'shrink-0 self-start sm:self-auto')}
          onClick={() => onReauthenticate?.(account.id, account.accountName, account.platform)}
        >
          {t('reconnect')}
        </button>
      )}
    </div>
  );
}
