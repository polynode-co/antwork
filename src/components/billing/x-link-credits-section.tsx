'use client';

import * as React from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/components/auth/auth-context';
import { planButtonClass } from '@/components/pricing/plan-card';
import type { XUsage } from '@/lib/posts/x-allowance';

interface XLinkCreditsState {
  usage: XUsage | null;
  canBuy: boolean;
  pack: number;
  packUsd: number;
}

/**
 * X on the plan page: this billing cycle's X posts against the fair-use
 * ceiling, link posts against those included, the X link credits left, and a
 * pack to buy (`/api/billing/x-link-credits`). X charges Antwork per post and
 * 13 times more with a link, which is why links are counted at all.
 *
 * Hidden for anyone without links on X (Free) who holds no credits, and
 * until the figures load.
 */
export function XLinkCreditsSection() {
  const t = useTranslations('plans.page.xLinks');
  const locale = useLocale();
  const { user } = useAuth();
  const [state, setState] = React.useState<XLinkCreditsState | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    if (!user) return;
    let live = true;
    (async () => {
      try {
        const response = await fetch('/api/billing/x-link-credits', {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        });
        if (live && response.ok) setState((await response.json()) as XLinkCreditsState);
      } catch {
        // error-reporting: log-only — the section stays hidden; the route reports its own failures.
      }
    })();
    return () => {
      live = false;
    };
  }, [user]);

  const usage = state?.usage;
  if (!state || !usage || (!state.canBuy && usage.linkCredits === 0)) return null;

  const buy = async () => {
    if (!user) return;
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch('/api/billing/x-link-credits', {
        method: 'POST',
        headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ packs: 1 }),
      });
      // error-reporting: log-only — an unreadable answer is shown as a failed checkout below.
      const body = (await response.json().catch(() => null)) as { url?: string } | null;
      if (response.ok && body?.url) {
        window.location.assign(body.url);
        return;
      }
      setFailed(true);
    } catch {
      // error-reporting: log-only — shown to the user; the route reports its own failures.
      setFailed(true);
    }
    setBusy(false);
  };

  const n = (value: number) => new Intl.NumberFormat(locale).format(value);
  const price = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' }).format(state.packUsd);

  return (
    <section id="x-link-credits" className="flex flex-col pt-14">
      <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#8C857D]">[{t('title')}]</span>
      <div className="mt-[18px] flex flex-col gap-5 rounded-[4px] border border-rule bg-white px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-[22px]">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="font-sans text-[14px] text-ink">
            {usage.fairUseCeiling !== null
              ? t('posts', { used: n(usage.posts), ceiling: n(usage.fairUseCeiling) })
              : t('postsNoCeiling', { used: n(usage.posts) })}
          </p>
          {usage.linkPostsIncluded !== null && (
            <p className="font-sans text-[14px] text-ink">
              {t('links', { used: n(usage.linkPosts), included: n(usage.linkPostsIncluded) })}
            </p>
          )}
          <p className="font-sans text-[14px] font-semibold text-ink">{t('credits', { count: usage.linkCredits })}</p>
          {/* From 80% of the fair-use ceiling (#2725): past it, each X post uses one credit. */}
          {usage.warning && (
            <p className="font-sans text-[13px] font-semibold text-flame">
              {t(
                usage.warning.creditsOnSale
                  ? usage.warning.level === 'near' ? 'warningNear' : 'warningReached'
                  : usage.warning.level === 'near' ? 'warningNearWait' : 'warningReachedWait',
                {
                  used: n(usage.warning.used),
                  ceiling: n(usage.warning.ceiling),
                }
              )}
            </p>
          )}
          <p className="font-sans text-[12.5px] text-ink-soft">{t('why')}</p>
          {failed && <p className="font-sans text-[12.5px] text-flame">{t('failed')}</p>}
        </div>
        {state.canBuy && (
          <button type="button" onClick={buy} disabled={busy} className={planButtonClass('dark', 'sm:w-auto sm:min-w-[220px]')}>
            {busy ? t('working') : t('buy', { pack: state.pack, price })}
          </button>
        )}
      </div>
    </section>
  );
}
