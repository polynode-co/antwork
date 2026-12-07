'use client';

import * as React from 'react';
import Image from 'next/image';
import { Image as ImageIcon, LayoutGrid, Link2, Plug, Send, Ticket, Users, type LucideIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/components/auth/auth-context';
import { SettingsCard, SettingsSection } from '@/components/settings/settings-ui';
import { flatButtonClass } from '@/components/ui/flat-button';
import { formatStorageGb, gbToBytes } from '@/lib/media/storage-format';
import type { PlansSummary } from '@/lib/billing/plans-summary';
import type { XUsage } from '@/lib/posts/x-allowance';
import { cn } from '@/lib/utils';

type XCreditKind = 'post' | 'link';

interface XCreditsState {
  usage: XUsage | null;
  kinds: Record<XCreditKind, { canBuy: boolean; pack: number; packUsd: number; packPrice?: number }>;
  /** The currency the checkout charges (#3411); absent from an older server: USD. */
  currency?: 'usd' | 'eur';
}

/** From this share of a limit, the bar and the figure turn flame (antwork.pen E2xkIC). */
const WARN_AT = 0.8;

/**
 * Usage on Plan & billing (antwork.pen dGxDU / E2xkIC): one row per thing
 * the plan counts, across every workspace the person owns. A bar only where
 * there is a limit, and what is left on the right. Under it, X's billing
 * cycle: X posts against the fair-use ceiling, link posts against those
 * included, and the two prepaid X credits, each with a pack to buy at cost
 * (`/api/billing/x-link-credits`): X post credits past the ceiling, X link
 * credits past the included links. X charges Antwork per post and about 13
 * times more with a link, which is why links are counted at all. The X rows
 * hide for anyone who can buy neither kind and holds no credits (Free).
 */
export function BillingUsage({ plans, postsResetOn, shortDate }: {
  plans: PlansSummary;
  /** The posts count's reset, already formatted. */
  postsResetOn: string;
  shortDate: (iso: string) => string;
}) {
  const t = useTranslations('plans.billing.usage');
  const tX = useTranslations('plans.page.xLinks');
  const locale = useLocale();
  const x = useXCredits();
  const xRef = React.useRef<HTMLDivElement>(null);

  // `#x-link-credits` (an AI's credits link, the credits checkout's return)
  // lands on the X rows once they have loaded.
  React.useEffect(() => {
    if (x.state && window.location.hash === '#x-link-credits') {
      xRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [x.state]);

  const n = (value: number) => new Intl.NumberFormat(locale).format(value);
  const storageUsed = plans.mediaStorageUsedBytes;
  const storageLimit = plans.mediaStorageGb === null ? null : gbToBytes(plans.mediaStorageGb);
  const left = (limit: number | null, used: number) =>
    limit === null ? t('noLimit') : t('left', { count: Math.max(0, limit - used) });

  const usage = x.state?.usage;
  const kinds = x.state?.kinds;
  const held = (kind: XCreditKind) => (kind === 'post' ? (usage?.postCredits ?? 0) : (usage?.linkCredits ?? 0));
  const showsKind = (kind: XCreditKind) => !!kinds?.[kind] && (kinds[kind].canBuy || held(kind) > 0);
  const showsX = !!usage && (showsKind('post') || showsKind('link'));
  const currency = x.state?.currency === 'eur' ? 'EUR' : 'USD';
  const price = (amount: number) => new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount);

  return (
    <SettingsSection
      id="usage"
      title={t('title')}
      description={t('description')}
      aside={t('postsReset', { date: postsResetOn })}
    >
      <SettingsCard>
        <UsageRow
          icon={<RowIcon icon={Plug} />}
          label={t('accounts')}
          value={plans.accountsUsed}
          of={plans.accountLimit !== null ? t('of', { limit: plans.accountLimit }) : null}
          meter={plans.accountLimit !== null ? { used: plans.accountsUsed, limit: plans.accountLimit, warn: true } : null}
          foot={left(plans.accountLimit, plans.accountsUsed)}
        />
        <UsageRow
          icon={<RowIcon icon={Send} />}
          label={t('posts')}
          value={plans.postsUsed}
          of={plans.postsPerMonth !== null ? t('of', { limit: plans.postsPerMonth }) : null}
          meter={plans.postsPerMonth !== null ? { used: plans.postsUsed, limit: plans.postsPerMonth, warn: true } : null}
          foot={left(plans.postsPerMonth, plans.postsUsed)}
        />
        <UsageRow
          icon={<RowIcon icon={LayoutGrid} />}
          label={t('workspaces')}
          value={plans.workspacesOwned}
          of={plans.workspaceLimit !== null ? t('of', { limit: plans.workspaceLimit }) : null}
          meter={plans.workspaceLimit !== null ? { used: plans.workspacesOwned, limit: plans.workspaceLimit, warn: false } : null}
          foot={left(plans.workspaceLimit, plans.workspacesOwned)}
        />
        <UsageRow
          icon={<RowIcon icon={Users} />}
          label={t('teammates')}
          value={plans.teammatesAllowed ? plans.teammatesUsed : '–'}
          foot={plans.teammatesAllowed ? t('included') : t('paidOnly')}
        />
        <UsageRow
          icon={<RowIcon icon={ImageIcon} />}
          label={t('storage')}
          value={formatStorageGb(storageUsed)}
          // A comp has no cap: the figure in GB, no bar.
          of={plans.mediaStorageGb !== null ? t('ofGb', { limit: plans.mediaStorageGb }) : 'GB'}
          meter={storageLimit !== null ? { used: storageUsed, limit: storageLimit, warn: true } : null}
          foot={storageLimit !== null ? t('gbLeft', { amount: formatStorageGb(Math.max(0, storageLimit - storageUsed)) }) : t('noLimit')}
        />

        {showsX && usage && x.state && (
          <div ref={xRef} id="x-link-credits" className="scroll-mt-6 flex flex-col divide-y divide-rule">
            <div className="flex items-center justify-between gap-4 bg-band px-4 py-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-warm">[{t('xCycle')}]</span>
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-warm">
                {t('xResets', { date: shortDate(usage.cycleEnd) })}
              </span>
            </div>
            <UsageRow
              icon={<Image src="/x-logo.svg" alt="" width={14} height={14} className="h-3.5 w-3.5 shrink-0" />}
              label={t('xPosts')}
              value={n(usage.posts)}
              // A plan with no X posts included (a lifetime plan) has no meter: each X post is a credit.
              of={usage.fairUseCeiling ? t('of', { limit: n(usage.fairUseCeiling) }) : null}
              meter={usage.fairUseCeiling ? { used: usage.posts, limit: usage.fairUseCeiling, warn: true } : null}
              foot={
                usage.fairUseCeiling === 0
                  ? t('creditsOnly')
                  : usage.fairUseCeiling !== null
                    ? t('left', { count: Math.max(0, usage.fairUseCeiling - usage.posts) })
                    : t('noLimit')
              }
            />
            {usage.linksAllowed && !!usage.linkPostsIncluded && (
              <UsageRow
                icon={<RowIcon icon={Link2} />}
                label={t('xLinkPosts')}
                value={n(usage.linkPosts)}
                of={t('of', { limit: n(usage.linkPostsIncluded) })}
                meter={{ used: usage.linkPosts, limit: usage.linkPostsIncluded, warn: false }}
                foot={t('includedLeft', { count: Math.max(0, usage.linkPostsIncluded - usage.linkPosts) })}
              />
            )}
            {(['post', 'link'] as const).filter(showsKind).map((kind) => (
              <div key={kind} className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:gap-6">
                <RowLabel icon={<RowIcon icon={Ticket} />} label={t(kind === 'post' ? 'xPostCredits' : 'xCredits')} />
                <span className="flex items-baseline gap-1.5 md:w-[120px] md:shrink-0">
                  <span className="font-mono text-[13px] text-ink tabular-nums">{n(held(kind))}</span>
                  <span className="font-mono text-[11px] text-ink-warm">{t('creditsUnit', { count: held(kind) })}</span>
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="font-sans text-[12px] leading-[17px] text-ink-muted">
                    {t(kind === 'post' ? 'postCreditsHint' : 'creditsHint')}
                  </span>
                  {/* From 80% of the fair-use ceiling (#2725), on the row that answers it. */}
                  {kind === 'post' && usage.warning && (
                    <span className="font-sans text-[12px] font-medium leading-[17px] text-flame">
                      {tX(
                        usage.warning.creditsOnSale
                          ? usage.warning.level === 'near' ? 'warningNear' : 'warningReached'
                          : usage.warning.level === 'near' ? 'warningNearWait' : 'warningReachedWait',
                        { used: n(usage.warning.used), ceiling: n(usage.warning.ceiling) }
                      )}
                    </span>
                  )}
                  {x.failed === kind && <span className="font-sans text-[12px] text-danger">{tX('failed')}</span>}
                </div>
                {kinds?.[kind].canBuy && (
                  <button
                    type="button"
                    onClick={() => void x.buy(kind)}
                    disabled={x.busy !== null}
                    className={flatButtonClass('neutral', 'sm', 'self-start md:self-auto')}
                  >
                    {x.busy === kind ? tX('working') : t('buy', { pack: n(kinds[kind].pack), price: price(kinds[kind].packPrice ?? kinds[kind].packUsd) })}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </SettingsCard>
      {plans.accountsPaused > 0 && (
        <p className="font-sans text-[12.5px] text-ink-soft">{t('paused', { count: plans.accountsPaused })}</p>
      )}
    </SettingsSection>
  );
}

/** The figures, and the one-pack checkout of either kind that opens Stripe. */
function useXCredits() {
  const { user } = useAuth();
  const [state, setState] = React.useState<XCreditsState | null>(null);
  const [busy, setBusy] = React.useState<XCreditKind | null>(null);
  const [failed, setFailed] = React.useState<XCreditKind | null>(null);

  React.useEffect(() => {
    if (!user) return;
    let live = true;
    (async () => {
      try {
        const response = await fetch('/api/billing/x-link-credits', {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        });
        if (live && response.ok) setState((await response.json()) as XCreditsState);
      } catch {
        // error-reporting: log-only — the X rows stay hidden; the route reports its own failures.
      }
    })();
    return () => {
      live = false;
    };
  }, [user]);

  const buy = async (kind: XCreditKind) => {
    if (!user) return;
    setBusy(kind);
    setFailed(null);
    try {
      const response = await fetch('/api/billing/x-link-credits', {
        method: 'POST',
        headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, packs: 1 }),
      });
      // error-reporting: log-only — an unreadable answer is shown as a failed checkout.
      const body = (await response.json().catch(() => null)) as { url?: string } | null;
      if (response.ok && body?.url) {
        window.location.assign(body.url);
        return;
      }
      setFailed(kind);
    } catch {
      // error-reporting: log-only — shown to the user; the route reports its own failures.
      setFailed(kind);
    }
    setBusy(null);
  };

  return { state, busy, failed, buy };
}

function RowIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon aria-hidden className="h-[15px] w-[15px] shrink-0 text-ink-muted" strokeWidth={1.75} />;
}

function RowLabel({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5 md:w-[190px] md:shrink-0">
      {icon}
      <span className="truncate font-sans text-[13.5px] font-medium text-ink">{label}</span>
    </span>
  );
}

/** One usage row: what, how much (of what), a bar where there is a limit, and what is left. */
function UsageRow({
  icon,
  label,
  value,
  of,
  meter,
  foot,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | string;
  of?: string | null;
  meter?: { used: number; limit: number; warn: boolean } | null;
  foot?: string | null;
}) {
  const share = meter ? Math.min(1, meter.limit > 0 ? meter.used / meter.limit : 1) : 0;
  const warn = !!meter?.warn && share >= WARN_AT;
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-2 px-4 py-3 md:flex">
      <RowLabel icon={icon} label={label} />
      <span className="flex items-baseline justify-end gap-1.5 md:w-[120px] md:shrink-0 md:justify-start">
        <span className={cn('font-mono text-[13px] tabular-nums', warn ? 'text-flame' : 'text-ink')}>{value}</span>
        {of && <span className="font-mono text-[11px] text-ink-warm">{of}</span>}
      </span>
      <span className={cn('col-span-2 h-[3px] min-w-0 md:flex-1', meter ? 'bg-[#ECE7DC]' : 'hidden md:block')} aria-hidden>
        {meter && (
          // A sliver even at zero-ish use, as drawn, so the bar reads as a bar.
          <span className={cn('block h-full', warn ? 'bg-flame' : 'bg-ink')} style={{ width: `${Math.max(share * 100, 2)}%` }} />
        )}
      </span>
      <span
        className={cn(
          'hidden font-mono text-[11px] md:block md:w-[150px] md:shrink-0 md:text-right',
          warn ? 'text-flame' : 'text-ink-warm'
        )}
      >
        {foot}
      </span>
    </div>
  );
}
