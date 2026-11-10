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
import type { PaidPlan } from './entitlements';

export type LimitKind = 'posts' | 'workspaces' | 'analytics' | 'comments' | 'discovery' | 'storage' | 'x_links' | 'daily_cap';

/**
 * The plan page, tagged with where the user came from (`ref`), and with the
 * card to highlight and the line saying why (`plan`, `reason`): the same
 * landing the app's own upgrade prompts give (`billingHref`). A link carrying
 * only `ref`, which the page never reads, left a user stopped by a limit on the
 * bare plan list.
 */
export function billingUrl(ref?: string, focus: { plan?: PaidPlan | null; reason?: UpgradeReason | null } = {}): string {
  const base = (process.env.APP_URL ?? 'https://antwork.io').replace(/\/$/, '');
  const href = billingHref(focus);
  if (!ref) return `${base}${href}`;
  return `${base}${href}${href.includes('?') ? '&' : '?'}ref=${encodeURIComponent(ref)}`;
}

/** The reason each AI limit shows on the plan page. */
const LIMIT_REASON: Record<LimitKind, UpgradeReason> = {
  posts: 'post_limit',
  workspaces: 'workspaces',
  analytics: 'analytics',
  comments: 'comments',
  discovery: 'discovery',
  storage: 'storage_limit',
  x_links: 'x_links',
  daily_cap: 'daily_cap',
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
  } = {}
): { userMessage: string; upgradeUrl: string; instruction: string } {
  // Every limit here is answered by Pro, the cheapest paid plan, except a full
  // media library, where the page works out the next plan up from the reader's.
  const upgradeUrl = billingUrl(`mcp_${kind}`, {
    plan: kind === 'storage' ? null : 'builder',
    reason: LIMIT_REASON[kind],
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
        : kind === 'x_links'
        ? 'A plan limit, not an error: tell the user `userMessage` as written, with its link, and let them choose. The same post again gets this same answer; without the link it publishes.'
        : 'A plan limit, not an error: tell the user `userMessage` as written, with its link, and do not retry.',
  };
}

/** The fields of an `analytics_requires_upgrade` refusal (the internal analytics routes). */
export function analyticsRefusalFields() {
  const reply = limitReply('analytics');
  return {
    message: `${reply.instruction} Analytics are part of every paid plan (Pro, Business, Scale and Agency); this workspace's owner is on Free. Drafting, scheduling and publishing keep working.`,
    userMessage: reply.userMessage,
    upgradeUrl: reply.upgradeUrl,
  };
}
