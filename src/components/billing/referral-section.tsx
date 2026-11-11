'use client';

import * as React from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Check, Copy } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { planButtonClass } from '@/components/pricing/plan-card';

interface ReferralState {
  link: string;
  referred: number;
  earned: Array<{ currency: string; amount: number }>;
  earning: boolean;
}

/**
 * The referral program on the plan page (#2618): the user's link, how many
 * signed up through it, and the credit earned. 30% of each payment a referred
 * customer makes comes off the referrer's next invoice, while the referrer
 * pays (`lib/referrals/referral-credit.ts`). Hidden until the figures load.
 */
export function ReferralSection() {
  const t = useTranslations('plans.page.referral');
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
    <section id="referrals" className="flex flex-col pt-14">
      <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#8C857D]">[{t('title')}]</span>
      <div className="mt-[18px] flex flex-col gap-4 rounded-[4px] border border-rule bg-white px-4 py-5 sm:px-[22px]">
        <p className="font-sans text-[14px] text-ink">{t('body')}</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            readOnly
            value={state.link}
            aria-label={t('linkLabel')}
            onFocus={(e) => e.currentTarget.select()}
            className="min-w-0 flex-1 rounded-[4px] border border-rule bg-[#FAF8F5] px-3 py-2 font-mono text-[13px] text-ink"
          />
          <button type="button" onClick={copy} className={planButtonClass('dark', 'sm:w-auto sm:min-w-[140px]')}>
            {copied ? <Check className="mr-1.5 inline h-4 w-4" aria-hidden /> : <Copy className="mr-1.5 inline h-4 w-4" aria-hidden />}
            {copied ? t('copied') : t('copy')}
          </button>
        </div>
        <p className="font-sans text-[14px] text-ink">
          {t('referred', { count: state.referred })}
          {earned ? ` ${t('earned', { amount: earned })}` : ''}
        </p>
        {!state.earning && <p className="font-sans text-[12.5px] text-ink-soft">{t('notEarning')}</p>}
        <p className="font-sans text-[12.5px] text-ink-soft">
          <Link href="/referral-terms" className="underline underline-offset-2">
            {t('terms')}
          </Link>
        </p>
      </div>
    </section>
  );
}
