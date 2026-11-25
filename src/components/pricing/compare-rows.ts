import { PLANS } from '@/lib/billing/entitlements';
import { usd } from '@/lib/billing/plan-copy-vars';
import { extraAccountPrice, xCreditPackPrice, type PlanCurrency } from '@/lib/billing/currency';
import { QUEUED_POST_CAPS } from '@/lib/posts/daily-cap-limits';
import { PUBLIC_PLATFORM_ORDER } from '@/components/socials/platform-brand';
import type { CardPlan } from './plan-prices';

/**
 * One cell of the compare table. Numbers are formatted by the table for the
 * reader's locale; words come from `aiNative.pricingPage.compare.values`.
 */
export type CompareCell =
  | { kind: 'yes' }
  | { kind: 'no' }
  | { kind: 'number'; value: number }
  | { kind: 'then'; accounts: number; extra: string; currency: PlanCurrency }
  | { kind: 'gb'; value: number }
  | { kind: 'days'; value: number }
  | { kind: 'fairUse'; value: number }
  | { kind: 'xLinks'; included: number; pack: number; price: number; currency: PlanCurrency }
  | { kind: 'word'; word: 'unlimited' | 'noExtraCost' | 'standard' | 'higher' | 'anytime' | 'withinPosts' };

export type CompareRowKey =
  | 'accounts'
  | 'posts'
  | 'queue'
  | 'daily'
  | 'xPosts'
  | 'xLinks'
  | 'drafts'
  | 'scheduleAhead'
  | 'storage'
  | 'workspaces'
  | 'analytics'
  | 'agents'
  | 'networks'
  | 'calendar'
  | 'recurring'
  | 'comments'
  | 'api'
  | 'webhooks'
  | 'routines'
  | 'teammates'
  | 'roles'
  | 'approvals'
  | 'clientLink'
  | 'reports'
  | 'allClients';

export interface CompareRow {
  key: CompareRowKey;
  cells: Record<CardPlan, CompareCell>;
}

const YES: CompareCell = { kind: 'yes' };
const NO: CompareCell = { kind: 'no' };
const COLUMNS: readonly CardPlan[] = ['free', 'builder', 'business', 'scale', 'agency'];

function each(cell: (plan: CardPlan) => CompareCell): Record<CardPlan, CompareCell> {
  return Object.fromEntries(COLUMNS.map((plan) => [plan, cell(plan)])) as Record<CardPlan, CompareCell>;
}

const flag = (on: boolean): CompareCell => (on ? YES : NO);
const countOrUnlimited = (n: number | null): CompareCell =>
  n === null ? { kind: 'word', word: 'unlimited' } : { kind: 'number', value: n };

/**
 * The compare table, every value read from `PLANS` (and the queue cap from
 * `QUEUED_POST_CAPS`, the network count from `PUBLIC_PLATFORM_ORDER`), so repricing
 * or re-limiting a plan is one edit and the table follows.
 *
 * Grouped: limits first, then what every plan can do, then the Agency rows.
 * The REST API is on every plan: `api/user/api-keys` checks only the same
 * active subscription the web app needs. Comments are paid plans only
 * (`plans.json`, checked in `lib/comments/service.ts`), and so are webhooks
 * (checked in `lib/webhooks/endpoints.ts` and `emit.ts`).
 *
 * The prices in it (Agency's extra account, the X link pack) are in
 * `currency`, the one the reader is charged in (#3411).
 */
export function compareRows(currency: PlanCurrency = 'usd'): CompareRow[] {
  return [
    // Limits
    {
      key: 'accounts',
      cells: each((plan) => {
        const p = PLANS[plan];
        return plan === 'agency'
          ? { kind: 'then', accounts: p.accounts, extra: usd(extraAccountPrice(plan, 'month', currency)), currency }
          : { kind: 'number', value: p.accounts };
      }),
    },
    { key: 'posts', cells: each((plan) => countOrUnlimited(PLANS[plan].postsPerMonth)) },
    {
      key: 'queue',
      cells: each((plan) => ({ kind: 'number', value: QUEUED_POST_CAPS[plan === 'free' ? 'free' : 'paid'] })),
    },
    { key: 'daily', cells: each((plan) => ({ kind: 'word', word: plan === 'free' ? 'standard' : 'higher' })) },
    // X posts are metered (`x-allowance.ts`): plain X posts to a fair-use
    // ceiling, then X post credits; Free's within its monthly posts; link
    // posts to the included number, then X link credits (`x-credits.ts`).
    {
      key: 'xPosts',
      cells: each((plan) => {
        const ceiling = PLANS[plan].x.fairUsePostsPerMonth;
        return ceiling === null ? { kind: 'word', word: 'withinPosts' } : { kind: 'fairUse', value: ceiling };
      }),
    },
    {
      key: 'xLinks',
      cells: each((plan) => {
        const included = PLANS[plan].x.linkPostsPerMonth;
        return included === 0
          ? NO
          : { kind: 'xLinks', included, pack: PLANS.xCredits.link.pack, price: xCreditPackPrice('link', currency), currency };
      }),
    },
    { key: 'drafts', cells: each(() => ({ kind: 'word', word: 'unlimited' })) },
    // Media storage per billing owner, across their workspaces (`storage-limit.ts`).
    { key: 'storage', cells: each((plan) => ({ kind: 'gb', value: PLANS[plan].mediaStorageGb })) },
    { key: 'workspaces', cells: each((plan) => countOrUnlimited(PLANS[plan].workspaces)) },
    // How far ahead a post can be scheduled (`scheduleAheadDays`, enforced by
    // `isBeyondOwnerHorizon`): Free 30 days, paid plans any time.
    {
      key: 'scheduleAhead',
      cells: each((plan) => {
        const days = PLANS[plan].scheduleAheadDays;
        return days === null ? { kind: 'word', word: 'anytime' } : { kind: 'days', value: days };
      }),
    },
    // Capabilities
    { key: 'analytics', cells: each((plan) => flag(PLANS[plan].analytics)) },
    { key: 'agents', cells: each(() => YES) },
    { key: 'networks', cells: each(() => YES) },
    { key: 'calendar', cells: each(() => YES) },
    // Repeating posts and the evergreen queue (`lib/posts/recurrence/`).
    { key: 'recurring', cells: each((plan) => flag(PLANS[plan].recurring)) },
    { key: 'comments', cells: each((plan) => flag(PLANS[plan].comments)) },
    { key: 'api', cells: each(() => YES) },
    { key: 'webhooks', cells: each((plan) => flag(PLANS[plan].webhooks)) },
    // Routines your AI runs on a schedule (`src/lib/routines/`): unlimited on every plan since 2026-11-10.
    { key: 'routines', cells: each((plan) => countOrUnlimited(PLANS[plan].routines)) },
    // "No extra cost", not "Free": Free is a plan name, so "Free" here read as
    // "Teammates: the Free plan" on the paid columns (#3263).
    { key: 'teammates', cells: each((plan) => (PLANS[plan].teammates ? { kind: 'word', word: 'noExtraCost' } : NO)) },
    // Agency
    { key: 'roles', cells: each((plan) => flag(PLANS[plan].features.roles)) },
    { key: 'approvals', cells: each((plan) => flag(PLANS[plan].features.approvals)) },
    { key: 'clientLink', cells: each((plan) => flag(PLANS[plan].features.clientLinks)) },
    { key: 'reports', cells: each((plan) => flag(PLANS[plan].features.reports)) },
    { key: 'allClients', cells: each((plan) => flag(PLANS[plan].features.allClients)) },
  ];
}

/** The rows only Agency has, drawn as their own shaded band at the foot of the table. */
export const AGENCY_ROW_KEYS: readonly CompareRowKey[] = ['roles', 'approvals', 'clientLink', 'reports', 'allClients'];

/**
 * How many networks every plan publishes to. A function, not a module-level
 * constant: read at render, never while this module is first evaluated. On
 * 2026-11-06 a client-side navigation to /billing evaluated this module while
 * `platform-brand`'s exports were still undefined in that tab, and the
 * constant threw ("reading 'length'") before the page could render, twice.
 * It did not reproduce on any other path, so the guard is the fix.
 */
export function networkCount(): number {
  return PUBLIC_PLATFORM_ORDER?.length ?? 0;
}
