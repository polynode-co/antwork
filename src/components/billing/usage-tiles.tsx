'use client';

import { useLocale, useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import type { PlansSummary } from '@/lib/billing/plans-summary';

/** Media storage as `/billing` shows it: bytes used and the plan's cap (`null` = no cap). */
export interface StorageUsage {
  usedBytes: number;
  limitBytes: number | null;
}

const GB = 1024 ** 3;

/**
 * "Your usage" from the Pencil frames `n5Hh7c` / `nQ8UT`: one small tile per
 * thing the plan counts. A bar only where the plan has a limit, and the line
 * under it says what is left; the tiles say nothing where nothing is useful.
 */
export function UsageTiles({
  plans,
  storage,
  resetsOn,
}: {
  plans: PlansSummary;
  storage: StorageUsage | null;
  /** The posts count's reset, already formatted. */
  resetsOn: string;
}) {
  const t = useTranslations('plans.page.usage');
  const locale = useLocale();
  const gb = (bytes: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(Math.max(0, bytes) / GB);

  const tiles: TileProps[] = [
    {
      label: t('accounts'),
      value: plans.accountsUsed,
      limit: plans.accountLimit,
      foot: plans.accountLimit !== null ? t('left', { count: Math.max(0, plans.accountLimit - plans.accountsUsed) }) : null,
    },
    {
      label: t('posts'),
      value: plans.postsUsed,
      limit: plans.postsPerMonth,
      foot:
        plans.postsPerMonth === null
          ? t('noLimit')
          : t('left', { count: Math.max(0, plans.postsPerMonth - plans.postsUsed) }),
    },
    {
      label: t('workspaces'),
      value: plans.workspacesOwned,
      limit: plans.workspaceLimit,
      bar: false,
    },
    plans.teammatesAllowed
      ? { label: t('teammates'), value: plans.teammatesUsed }
      : { label: t('teammates'), value: '—', foot: t('paidOnly') },
  ];
  if (storage) {
    tiles.push({
      label: t('storage'),
      value: gb(storage.usedBytes),
      limitLabel: storage.limitBytes !== null ? t('ofGb', { limit: gb(storage.limitBytes) }) : undefined,
      meter: storage.limitBytes !== null ? { used: storage.usedBytes, limit: storage.limitBytes } : undefined,
      foot: storage.limitBytes !== null ? t('gbLeft', { amount: gb(storage.limitBytes - storage.usedBytes) }) : null,
    });
  }

  return (
    <section className="flex flex-col pt-14">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#8C857D]">[{t('title')}]</span>
        <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#8C857D]">
          {t('resets', { date: resetsOn })}
        </span>
      </div>
      <div className={cn('grid grid-cols-2 gap-3 pt-[18px] sm:gap-4', tiles.length === 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4')}>
        {tiles.map((tile) => (
          <Tile key={tile.label} {...tile} ofLabel={(limit) => t('of', { limit })} />
        ))}
      </div>
      {plans.accountsPaused > 0 && (
        <p className="pt-3 font-sans text-[12.5px] text-ink-soft">{t('paused', { count: plans.accountsPaused })}</p>
      )}
    </section>
  );
}

interface TileProps {
  label: string;
  value: number | string;
  /** A count's limit: "of N" beside it and, unless `bar` is false, a bar. `null` = none. */
  limit?: number | null;
  bar?: boolean;
  /** A limit already worded ("of 10 GB"), for a figure that is not a count. */
  limitLabel?: string;
  meter?: { used: number; limit: number };
  /** The mono line at the bottom ("3 left", "No limit"). */
  foot?: string | null;
}

function Tile({ label, value, limit, bar = true, limitLabel, meter, foot, ofLabel }: TileProps & { ofLabel: (limit: number) => string }) {
  const of = limitLabel ?? (typeof limit === 'number' ? ofLabel(limit) : null);
  const fill =
    meter ?? (bar && typeof limit === 'number' && typeof value === 'number' ? { used: value, limit } : undefined);
  const share = fill ? Math.min(1, fill.limit > 0 ? fill.used / fill.limit : 1) : 0;
  return (
    <div className="flex min-w-0 flex-col gap-2.5 rounded-[4px] border border-rule bg-white px-4 py-4 sm:px-[22px] sm:py-5">
      <span className="truncate font-sans text-[13px] text-ink-soft">{label}</span>
      <span className="flex min-w-0 flex-wrap items-end gap-x-1.5">
        <span className="font-ibm-plex text-[30px] font-light leading-[1.08] text-ink tabular-nums sm:text-[34px]">{value}</span>
        {of && <span className="pb-[5px] font-sans text-[14px] text-ink-soft">{of}</span>}
      </span>
      {fill && (
        <span className="h-[3px] w-full bg-[#ECE7DC]" aria-hidden>
          {/* A sliver even at zero-ish use, as drawn, so the bar reads as a bar. */}
          <span className="block h-full bg-ink" style={{ width: `${Math.max(share * 100, 2)}%` }} />
        </span>
      )}
      {foot && (
        <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#8C857D]">{foot}</span>
      )}
    </div>
  );
}
