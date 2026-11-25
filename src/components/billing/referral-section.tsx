'use client';

import * as React from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Check, Copy } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { SettingsCard, SettingsSection, fieldInputClass } from '@/components/settings/settings-ui';
import { flatButtonClass } from '@/components/ui/flat-button';
import { cn } from '@/lib/utils';

interface ReferralState {
  link: string;
  referred: number;
  earned: Array<{ currency: string; amount: number }>;
  earning: boolean;
  /** A partner (#3401): the card links their partner page. */
  partner?: boolean;
}

/**
 * Refer a friend on Plan & billing (#2618, antwork.pen dGxDU): the user's
 * link, how many signed up through it, and the credit earned. 30% of each
 * payment a referred customer makes comes off the referrer's next invoice,
 * while the referrer pays (`lib/referrals/referral-credit.ts`). Hidden until
 * the figures load.
 */
export function ReferralSection() {
  const t = useTranslations('plans.billing.referral');
  const tOld = useTranslations('plans.page.referral');
  const locale = useLocale();
  const { user } = useAuth();
  const [state, setState] = React.useState<ReferralState | null>(null);
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!user) return;
    let live = true;
    (async () => {
      try {
        const response = await fetch('/api/user/referrals', {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        });
        if (live && response.ok) setState((await response.json()) as ReferralState);
      } catch {
        // error-reporting: log-only — the section stays hidden; the route reports its own failures.
      }
    })();
    return () => {
      live = false;
    };
  }, [user]);

  if (!state) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(state.link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // error-reporting: log-only — the link stays on screen to copy by hand.
    }
  };

  const earned = state.earned.length
    ? state.earned
        .map((e) => new Intl.NumberFormat(locale, { style: 'currency', currency: e.currency.toUpperCase() }).format(e.amount / 100))
        .join(' + ')
    : null;

  return (
    <SettingsSection id="referrals" title={t('title')} description={t('body')}>
      <SettingsCard>
        <div className="flex flex-col gap-3 px-4 py-3.5 md:flex-row md:items-center md:gap-3">
          <input
            readOnly
            value={state.link}
            aria-label={tOld('linkLabel')}
            onFocus={(e) => e.currentTarget.select()}
            className={cn(fieldInputClass, 'bg-band font-mono text-[12.5px] md:max-w-[320px]')}
          />
          <button type="button" onClick={copy} className={flatButtonClass('neutral', 'sm', 'self-start md:self-auto')}>
            {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
            {copied ? tOld('copied') : tOld('copy')}
          </button>
          <div className="flex flex-col gap-0.5 md:ml-auto md:items-end md:text-right">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink">
              {[t('signedUp', { count: state.referred }), earned ? t('credit', { amount: earned }) : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
            {state.earning ? (
              <Link href="/referral-terms" className="font-sans text-[12px] text-ink-muted underline-offset-2 hover:underline">
                {tOld('terms')}
              </Link>
            ) : (
              <span className="font-sans text-[12px] text-ink-muted">{tOld('notEarning')}</span>
            )}
            {state.partner ? (
              <Link href="/partner" className="font-sans text-[12px] text-ink underline-offset-2 hover:underline">
                {tOld('partnerDashboard')}
              </Link>
            ) : null}
          </div>
        </div>
      </SettingsCard>
    </SettingsSection>
  );
}
