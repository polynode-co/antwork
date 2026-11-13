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
import { PLANS, type PaidPlan } from './entitlements';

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
  } = {}
): { userMessage: string; upgradeUrl: string; instruction: string } {
  // Every limit here is answered by Pro, the cheapest paid plan, except a full
  // media library and the X fair-use ceiling, where the page works out the next
  // plan up from the reader's. Link credits are bought on the plan page, in its
  // X link credits section.
  const upgradeUrl =
    kind === 'x_link_credits'
      ? `${billingUrl(`mcp_${kind}`, { workspaceId: vars.workspaceId })}#x-link-credits`
      : billingUrl(`mcp_${kind}`, {
          plan: kind === 'storage' || kind === 'x_fair_use' ? (vars.nextPlan ?? null) : 'builder',
          reason: LIMIT_REASON[kind],
          workspaceId: vars.workspaceId,
        });
  const plan = vars.plan ?? 'Free';
  let userMessage: string;
  if (kind === 'posts') {
    userMessage =
      `You've used the ${vars.limit} posts a month included in your ${plan} plan, so I can't schedule or publish this one right now. ` +
      `The draft is saved. To keep going, upgrade here: ${upgradeUrl}. ${CARRY_ON}`;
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
    userMessage =
      `You've used the ${vars.limit} X posts your plan includes this month, so I can't schedule this X post right now. ` +
      `Your other networks aren't affected, and X posting resets with your billing cycle${when}. ` +
      (vars.creditsOnSale
        ? `To keep posting on X now, buy X post credits (one per post, at what X charges us: ${xCreditsPackLine('post')}) here: ${billingUrl(`mcp_${kind}`, { workspaceId: vars.workspaceId })}#x-link-credits, or a larger plan is here: ${upgradeUrl}. ${CARRY_ON}`
        : `For more X posts, a larger plan is here: ${upgradeUrl}. ${CARRY_ON}`);
  } else if (kind === 'x_link_credits') {
    const included = vars.limit ? `${vars.limit} X link posts` : 'X link posts';
    userMessage =
      `X charges about 13 times more for a post with a link, and the ${included} included in your plan this month are used, so I can't post this one with its link right now. ` +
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
