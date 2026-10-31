'use client';

import React from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

/**
 * Whether a connection can still publish, as one pill.
 *
 * Lived inside `connected-accounts-list.tsx` until the account page needed the
 * same badge and drew its own — green/yellow/red shadcn `Badge`s, the only
 * place in the workspace still on the Tailwind default palette. Two components
 * telling the same fact in two colour languages is how a reader learns to
 * distrust both.
 *
 * HEALTHY is green, as antwork.pen "Connections v2" draws it; everything else
 * degrades to the same shape in a warning tone, so a broken connection can
 * never read as a fine one.
 */
const HEALTH_TONE: Record<string, { pill: string; dot: string }> = {
  healthy: { pill: 'bg-[#EAF5EC] text-[#1F7A3D]', dot: 'bg-[#1F7A3D]' },
  expiring_soon: { pill: 'bg-band text-ink', dot: 'bg-flame' },
  expired: { pill: 'bg-band text-danger', dot: 'bg-danger' },
  needs_reconnection: { pill: 'bg-band text-danger', dot: 'bg-danger' },
};

const HEALTH_UNKNOWN = { pill: 'bg-band text-ink-muted', dot: 'bg-ink-faint' };

const HEALTH_LABEL_KEY: Record<
  string,
  'healthy' | 'expiringSoon' | 'expired' | 'needsReconnection'
> = {
  healthy: 'healthy',
  expiring_soon: 'expiringSoon',
  expired: 'expired',
  needs_reconnection: 'needsReconnection',
};

export function AccountHealthPill({
  status,
  className,
}: {
  status?: string;
  className?: string;
}) {
  const t = useTranslations('socials.healthStatus');
  const key = status ?? 'unknown';
  const tone = HEALTH_TONE[key] ?? HEALTH_UNKNOWN;
  const labelKey = HEALTH_LABEL_KEY[key];

  return (
    <span
      className={cn(
        'inline-flex items-center gap-[5px] px-[7px] py-[3px] rounded-[3px] shrink-0',
        tone.pill,
        className
      )}
    >
      <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', tone.dot)} />
      <span className="font-mono text-[10px] font-semibold tracking-[0.08em] uppercase whitespace-nowrap">
        {labelKey ? t(labelKey) : t('unknown')}
      </span>
    </span>
  );
}
