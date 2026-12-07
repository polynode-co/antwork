/**
 * What an AI tells its user when a plan limit stops a tool call.
 *
 * One sentence, written for the user, that the model relays as it is: what
 * stopped, the link to upgrade, and that it will carry on once they have. The
 * link is `/billing`, the plan page the founding-offer email also opens, so
 * there is one place to upgrade from. Signed out, it signs in first.
 *
 * Every limit refusal a model can receive builds its `userMessage` and
 * `upgradeUrl` here, so the wording cannot drift between tools.
 */

import { billingHref, type UpgradeReason } from './billing-link';
import { PAID_PLAN_NAMES, PLANS, publicPlanId, type PaidPlan } from './entitlements';

export type LimitKind =
  | 'posts'
  | 'workspaces'
  | 'analytics'
  | 'comments'
  | 'discovery'
  | 'storage'
  | 'x_links'
  | 'daily_cap'
  | 'x_fair_use'
  | 'x_link_credits';

/**
 * The plan page, tagged with where the user came from (`ref`), and with the
 * card to highlight and the line saying why (`plan`, `reason`): the same
 * landing the app's own upgrade prompts give (`billingHref`). A link carrying
 * only `ref`, which the page never reads, left a user stopped by a limit on the
 * bare plan list.
 */
export function billingUrl(
  ref?: string,
  focus: { plan?: PaidPlan | null; reason?: UpgradeReason | null; workspaceId?: string | null } = {}
): string {
  const base = (process.env.APP_URL ?? 'https://antwork.io').replace(/\/$/, '');
  const href = billingHref(focus);
  if (!ref) return `${base}${href}`;
  return `${base}${href}${href.includes('?') ? '&' : '?'}ref=${encodeURIComponent(ref)}`;
}

/**
 * Straight to Stripe Checkout for `plan`, monthly: `/pricing?start=<plan>&interval=month`
 * (`ProCheckoutStarter`) signs in if needed and opens Checkout, which is the
 * confirm step. The post limit uses it instead of the plan page: a reply that
 * sends the user to the plan list and tells the model not to retry can end
 * with the model deleting the draft and posting elsewhere. Monthly, the
 * plan's default interval.
 */
export function checkoutUrl(ref: string, plan: PaidPlan = 'builder'): string {
  const base = (process.env.APP_URL ?? 'https://antwork.io').replace(/\/$/, '');
  return `${base}/pricing?start=${publicPlanId(plan)}&interval=month&ref=${encodeURIComponent(ref)}`;
}

/** "November 16", for a sentence a model relays as written. */
export function dayLabel(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** A trial this recent is still why someone is on Free, worth saying. */
const RECENT_TRIAL_MS = 30 * 24 * 60 * 60 * 1000;

/** The reason each AI limit shows on the plan page. */
const LIMIT_REASON: Record<LimitKind, UpgradeReason | null> = {
  posts: 'post_limit',
  workspaces: 'workspaces',
  analytics: 'analytics',
  comments: 'comments',
  discovery: 'discovery',
  storage: 'storage_limit',
  x_links: 'x_links',
  daily_cap: 'daily_cap',
  x_fair_use: 'choose',
  x_link_credits: null,
};

const SUPPORT_EMAIL = 'iker.gonzalez@antwork.io';

const CARRY_ON = "Once you've upgraded, let me know and I'll pick up from here.";

/**
 * `upgradeUrl` and the sentence to relay. `instruction` goes in the payload's
 * `message`, so a model that reads only that still does the right thing.
 */
export function limitReply(
  kind: LimitKind,
  vars: {
    limit?: number;
    plan?: string;
    topPlan?: boolean;
    /** `daily_cap`: the paid plans' daily posts on this account. */
    paidLimit?: number;
    /** `daily_cap`: the network, as the user knows it ("X", "Threads"). */
    platform?: string;
    /** `daily_cap`: when the post next fits, already worded for a person. */
    nextFreeLabel?: string;
    /** `x_fair_use`: when the billing cycle restarts. */
    resetsAt?: Date;
    /** `x_fair_use`: link credits are on sale, the way past the ceiling (#2725). */
    creditsOnSale?: boolean;
    /**
     * The workspace the refused call acted on: the link opens its Settings on
     * the Plan & billing section. Without one it is `/billing`, which redirects.
     */
    workspaceId?: string | null;
    /** `storage` / `x_fair_use`: the plan that answers it, when the caller worked it out. */
    nextPlan?: PaidPlan | null;
    /** `posts`: when the no-card trial ended, if it did. */
    trialEndedAt?: Date | null;
    /** `posts`: the plan that trial gave (absent = Pro). */
    trialPlan?: PaidPlan | null;
    /** `posts`: when the month's posts reset. */
    cycleEnd?: Date | null;
    /**
     * `posts`: when the full month began. After `now`, the refused post is
     * dated in a later month that is already full (#3603): waiting for a
     * reset does not help, so the reply offers another month instead.
     */
    cycleStart?: Date | null;
    /** `posts`: for tests; the trial counts as recent against this. */
    now?: Date;
  } = {}
): { userMessage: string; upgradeUrl: string; instruction: string } {
  // Every limit here is answered by Pro, the cheapest paid plan, except a full
  // media library and the X fair-use ceiling, where the page works out the next
  // plan up from the reader's. Link credits are bought on the plan page, in its
  // X link credits section.
  const postsPlan: PaidPlan = vars.trialPlan ?? 'builder';
  const upgradeUrl =
    kind === 'posts'
      ? checkoutUrl(`mcp_${kind}`, postsPlan)
      : kind === 'x_link_credits'
      ? `${billingUrl(`mcp_${kind}`, { workspaceId: vars.workspaceId })}#x-link-credits`
      : billingUrl(`mcp_${kind}`, {
          plan: kind === 'storage' || kind === 'x_fair_use' ? (vars.nextPlan ?? null) : 'builder',
          reason: LIMIT_REASON[kind],
          workspaceId: vars.workspaceId,
        });
  const plan = vars.plan ?? 'Free';
  const nowMs = (vars.now ?? new Date()).getTime();
  // The refused post is dated in a later month that is already full (#3603).
  const laterMonth = kind === 'posts' && !!vars.cycleStart && vars.cycleStart.getTime() > nowMs;
  let userMessage: string;
  if (kind === 'posts') {
    // Someone meeting this cap may be on Free because a trial just ended,
    // mid-routine. Saying why they are on Free, what the paid plan costs and that the
    // link is one step makes upgrading an option the model can offer; the
    // reset date and freeing a slot are the other two, so the user chooses.
    // In a later month, only that month's posts make room and this month's
    // reset changes nothing, so the third way is another month.
    const ended = vars.trialEndedAt;
    const trialName = PAID_PLAN_NAMES[postsPlan];
    const trialLine =
      ended && nowMs - ended.getTime() < RECENT_TRIAL_MS && nowMs >= ended.getTime()
        ? `Your ${trialName} trial ended on ${dayLabel(ended)}, so your account is on ${plan} now. `
        : '';
    const price = PLANS[postsPlan];
    const reset = vars.cycleEnd ? `, or new posts fit again from ${dayLabel(vars.cycleEnd)}` : '';
    const used = laterMonth
      ? `The ${vars.limit} posts a month included in your ${plan} plan are already scheduled for the month starting ${dayLabel(vars.cycleStart!)}, the month this post is dated in, so I can't schedule this one there.`
      : `You've used the ${vars.limit} posts a month included in your ${plan} plan, so I can't schedule or publish this one right now.`;
    const otherwise = laterMonth
      ? "Otherwise I can free a slot by removing a post you've scheduled in that month, or date this one in another month."
      : `Otherwise I can free a slot by removing a post you've scheduled${reset}.`;
    userMessage =
      trialLine +
      `${used} The draft is saved. ` +
      `${trialName} has no monthly post limit, for $${price.monthlyUsd} a month ($${price.yearlyUsd} a year), and you can start it in one step here: ${upgradeUrl}. ` +
      `${otherwise} ${CARRY_ON}`;
  } else if (kind === 'workspaces') {
    const n = vars.limit ?? 1;
    userMessage =
      `Your ${plan} plan includes ${n} workspace${n === 1 ? '' : 's'}, so I can't create another one right now. ` +
      `To add more, upgrade here: ${upgradeUrl}. ${CARRY_ON}`;
  } else if (kind === 'storage' && vars.topPlan) {
    // Agency is the largest plan: there is nothing to upgrade to, so the way
    // forward is making room, or asking us for more.
    userMessage =
      `Your ${plan} plan includes ${vars.limit} GB of media storage across your workspaces, and this file would go past it, so I can't add it right now. ` +
      `Everything already in your library still publishes. ${plan} is the largest plan, so deleting files you no longer need is how to make room; for more storage, write to ${SUPPORT_EMAIL}.`;
  } else if (kind === 'storage') {
    // `limit` is the plan's media storage in GB. Nothing already stored is
    // touched, so the sentence says what still works and how to make room.
    userMessage =
      `Your ${plan} plan includes ${vars.limit} GB of media storage across your workspaces, and this file would go past it, so I can't add it right now. ` +
      `Everything already in your library still publishes, and deleting files you no longer need frees space. For more storage, upgrade here: ${upgradeUrl}. ${CARRY_ON}`;
  } else if (kind === 'x_links') {
    // Two ways forward, and the user picks: otherwise an agent may drop a
    // link the user needed, or hold the post.
    userMessage =
      `Links in X posts are included on paid plans, because X charges about 13 times more for a post with one, so I can't post this one with its link on your ${plan} plan. ` +
      `I can post it without the link (your profile bio is the usual place for it), or you can upgrade here: ${upgradeUrl}. ${CARRY_ON}`;
  } else if (kind === 'daily_cap') {
    // Two ways forward, and the user picks: wait for the next free time, or
    // upgrade. A conversation that met this cap could end there, without either being offered.
    const when = vars.nextFreeLabel ? `I can schedule it for ${vars.nextFreeLabel}, the next time it fits, ` : 'I can schedule it for later, ';
    userMessage =
      `Your ${plan} plan posts up to ${vars.limit} times a day on this ${vars.platform ?? ''} account and that's reached, so I can't send this one right now. ` +
      `The draft is saved. ${when}or you can upgrade to post up to ${vars.paidLimit} a day: ${upgradeUrl}. ${CARRY_ON}`;
  } else if (kind === 'x_fair_use') {
    // X bills every post, so a plan includes a number of them per cycle; past
    // it, X post credits pay for each one at what X charges (#2877). Other
    // networks still post.
    const when = vars.resetsAt ? ` on ${vars.resetsAt.toISOString().slice(0, 10)}` : '';
    // A lifetime plan includes no X posts (#2878): every one is a credit, and nothing resets.
    const creditsOnly = vars.limit === 0;
    userMessage =
      (creditsOnly
        ? `Your plan posts to X with X post credits, one per post, and none are left, so I can't schedule this X post right now. ` +
          `Your other networks aren't affected. `
        : `You've used the ${vars.limit} X posts your plan includes this month, so I can't schedule this X post right now. ` +
          `Your other networks aren't affected, and X posting resets with your billing cycle${when}. `) +
      (vars.creditsOnSale
        ? `To keep posting on X now, buy X post credits (one per post, at what X charges us: ${xCreditsPackLine('post')}) here: ${billingUrl(`mcp_${kind}`, { workspaceId: vars.workspaceId })}#x-link-credits, or a larger plan is here: ${upgradeUrl}. ${CARRY_ON}`
        : `For more X posts, a larger plan is here: ${upgradeUrl}. ${CARRY_ON}`);
  } else if (kind === 'x_link_credits') {
    const included = vars.limit ? `${vars.limit} X link posts` : 'X link posts';
    userMessage =
      (vars.limit === 0
        ? `X charges about 13 times more for a post with a link, and your plan posts each one with an X link credit, with none left, so I can't post this one with its link right now. `
        : `X charges about 13 times more for a post with a link, and the ${included} included in your plan this month are used, so I can't post this one with its link right now. `) +
      `I can post it without the link (your profile bio is the usual place for it), or you can buy X link credits (one per link post, at what X charges us: ${xCreditsPackLine('link')}) here: ${upgradeUrl}. ${CARRY_ON}`;
  } else if (kind === 'comments') {
    userMessage =
      `Reading and replying to comments isn't included in the ${plan} plan, so I can't open this post's comments right now. ` +
      `To use it, upgrade here: ${upgradeUrl}. ${CARRY_ON}`;
  } else if (kind === 'discovery') {
    userMessage =
      `Finding posts that went viral in your niche isn't included in the ${plan} plan, so I can't search other accounts' posts right now. ` +
      `Your own posts still work, and you can paste a post you like into the chat for me to study. To search, upgrade here: ${upgradeUrl}. ${CARRY_ON}`;
  } else {
    userMessage =
      `Analytics aren't included in the ${plan} plan, so I can't read how these posts performed right now. ` +
      `To see them, upgrade here: ${upgradeUrl}. ${CARRY_ON}`;
  }
  return {
    userMessage,
    upgradeUrl,
    instruction:
      kind === 'storage' && vars.topPlan
        ? 'A plan limit, not an error: tell the user `userMessage` as written, and do not retry.'
        : kind === 'daily_cap'
        ? 'A plan limit, not an error: tell the user `userMessage` as written, with its link, and let them choose. To schedule, call schedule_post on this same post at `nextFreeAt`. Do not create the post again.'
        : kind === 'posts' && laterMonth
        ? 'A plan limit, not an error: tell the user `userMessage` as written, with its link, and let them choose: upgrade, free a slot by deleting a post scheduled in that same month they name, or date this post in another month. Do not retry or delete anything until they choose.'
        : kind === 'posts'
        ? 'A plan limit, not an error: tell the user `userMessage` as written, with its link, and let them choose: upgrade, free a slot by deleting a scheduled post they name, or wait for the reset. Do not retry or delete anything until they choose.'
        : kind === 'x_links' || kind === 'x_link_credits'
        ? 'A plan limit, not an error: tell the user `userMessage` as written, with its link, and let them choose. The same post again gets this same answer; without the link it publishes.'
        : 'A plan limit, not an error: tell the user `userMessage` as written, with its link, and do not retry.',
  };
}

/** The fields of an `analytics_requires_upgrade` refusal (the internal analytics routes). */
export function analyticsRefusalFields(workspaceId?: string | null) {
  const reply = limitReply('analytics', { workspaceId });
  return {
    message: `${reply.instruction} Analytics are part of every paid plan (Pro, Business, Scale and Agency); this workspace's owner is on Free. Drafting, scheduling and publishing keep working.`,
    userMessage: reply.userMessage,
    upgradeUrl: reply.upgradeUrl,
  };
}

/** One pack as a sentence fragment: `250 for $5.59`. */
function xCreditsPackLine(kind: 'post' | 'link'): string {
  const p = PLANS.xCredits[kind];
  return `${p.pack} for $${p.usd.toFixed(2)}`;
}
