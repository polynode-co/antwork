import type { SlackMessageKind } from './types';

/**
 * Slack Block Kit for every message Antwork posts. Pure: `render.ts` reads the
 * posts and hands them in, so a message is always drawn from the posts as
 * they are now. The same function draws the first post, the update after a
 * click, and the update after something happened in Antwork instead.
 *
 * Post text is the user's (or their AI's) copy, shown as `plain_text`, so an
 * `<!channel>` or a disguised link in a draft does nothing in Slack. Only our
 * own lines are mrkdwn, escaped.
 */

type Block = Record<string, unknown>;

export const ACTIONS = {
  publish: 'aw_publish',
  schedule: 'aw_schedule',
  discard: 'aw_discard',
  approve: 'aw_approve',
  changes: 'aw_changes',
  retry: 'aw_retry',
  open: 'aw_open',
} as const;
export type SlackActionId = (typeof ACTIONS)[keyof typeof ACTIONS];

export interface PostForSlack {
  id: string;
  platform: string;
  platformName: string;
  /** "@handle" or the account's name. */
  account: string;
  status: string;
  text: string;
  mediaCount: number;
  /** The platform refuses this post without an image or video. */
  needsMedia: boolean;
  scheduledFor: string | null;
  publishedUrl: string | null;
  /** The failure's advice, else its message. */
  error: string | null;
  editUrl: string | null;
}

export interface AccountForSlack {
  platformName: string;
  account: string;
}

export interface MessageInput {
  kind: SlackMessageKind;
  /** The `slack_messages` id, carried by every button. */
  messageId: string;
  posts: PostForSlack[];
  account?: AccountForSlack;
  /** App connections get buttons; a webhook only links. */
  interactive: boolean;
  /** "Published by <@U123>", under the message once something was done from Slack. */
  lastAction?: string | null;
  workspaceName: string;
  /** Where a link without a post goes: the workspace's posts, or its connections. */
  workspaceUrl: string;
  connectionsUrl: string;
}

/** Slack's three control characters, for our own mrkdwn lines. */
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const plain = (text: string, max = 2000) => ({
  type: 'plain_text',
  text: text.length > max ? `${text.slice(0, max - 1)}…` : text || ' ',
  emoji: false,
});

/** A button label (plain, emoji allowed, Slack's 75-character cap). */
const label = (text: string) => ({ type: 'plain_text', text: text.slice(0, 75), emoji: true });

/** Slack renders this in the reader's own time zone. */
export function slackDate(iso: string): string {
  const t = Math.floor(new Date(iso).getTime() / 1000);
  if (!Number.isFinite(t)) return iso;
  return `<!date^${t}^{date_short_pretty} at {time}|${iso}>`;
}

function statusLine(p: PostForSlack): string {
  switch (p.status) {
    case 'draft':
      return 'Draft';
    case 'pending_approval':
      return 'Waiting for approval';
    case 'scheduled':
      return p.scheduledFor ? `:calendar: Scheduled for ${slackDate(p.scheduledFor)}` : ':calendar: Scheduled';
    case 'publishing':
      return ':hourglass_flowing_sand: Publishing';
    case 'published':
      return p.publishedUrl ? `:white_check_mark: <${p.publishedUrl}|Published>` : ':white_check_mark: Published';
    case 'failed':
      return ':x: Failed';
    case 'deleted':
      return ':wastebasket: Discarded';
    default:
      return esc(p.status);
  }
}

/** Which status a kind's buttons act on. */
export const ACTIONABLE_STATUS: Partial<Record<SlackMessageKind, string>> = {
  drafts: 'draft',
  approvals: 'pending_approval',
  failure: 'failed',
};

function heading(input: MessageInput, actionable: number): string {
  const n = input.posts.length;
  const versions = n > 1 ? ` · ${n} networks` : '';
  switch (input.kind) {
    case 'drafts':
      return actionable > 0 ? `:memo: *A draft is waiting to be sent*${versions}` : `:memo: *Draft*${versions}`;
    case 'approvals':
      return actionable > 0 ? `:raised_hand: *Waiting for your approval*${versions}` : `:raised_hand: *Approval*${versions}`;
    case 'failure': {
      const p = input.posts[0];
      return actionable > 0 && p ? `:x: *Didn't publish to ${esc(p.platformName)}*` : ':x: *Publish failure*';
    }
    case 'published': {
      const p = input.posts[0];
      return p ? `:white_check_mark: *Published to ${esc(p.platformName)}*` : ':white_check_mark: *Published*';
    }
    case 'reconnect':
      return input.account
        ? `:electric_plug: *${esc(input.account.platformName)} needs reconnecting* · ${esc(input.account.account)}`
        : ':electric_plug: *An account needs reconnecting*';
  }
}

const MAX_POSTS = 15;

export function messageBlocks(input: MessageInput): Block[] {
  const status = ACTIONABLE_STATUS[input.kind];
  const actionable = status ? input.posts.filter((p) => p.status === status).length : 0;
  const blocks: Block[] = [
    { type: 'section', text: { type: 'mrkdwn', text: `${heading(input, actionable)}\n_${esc(input.workspaceName)}_` } },
  ];

  if (input.kind === 'reconnect') {
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: 'Posts to this account will fail until it is connected again.' },
    });
    blocks.push({
      type: 'actions',
      elements: [{ type: 'button', action_id: ACTIONS.open, text: label('Reconnect in Antwork'), url: input.connectionsUrl, style: 'primary' }],
    });
    return blocks;
  }

  const many = input.posts.length > 1;
  for (const p of input.posts.slice(0, MAX_POSTS)) {
    const media = p.mediaCount > 0 ? ` · :frame_with_picture: ${p.mediaCount}` : '';
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: `*${esc(p.platformName)}* · ${esc(p.account)} · ${statusLine(p)}${media}` }],
    });
    blocks.push({ type: 'section', text: plain(p.text || '(no text)', many ? 700 : 2500) });
    if (p.needsMedia && p.mediaCount === 0 && (p.status === 'draft' || p.status === 'pending_approval')) {
      blocks.push({
        type: 'context',
        elements: [{ type: 'mrkdwn', text: `:warning: ${esc(p.platformName)} needs an image or video: add it in Antwork before sending.` }],
      });
    }
    if (p.status === 'failed' && p.error) {
      blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `:information_source: ${esc(p.error)}` }] });
    }
  }
  if (input.posts.length > MAX_POSTS) {
    blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `…and ${input.posts.length - MAX_POSTS} more in Antwork` }] });
  }

  const first = input.posts.find((p) => p.status === status) ?? input.posts[0];
  const openUrl = first?.editUrl ?? input.workspaceUrl;
  const buttons: Block[] = [];
  if (input.interactive && actionable > 0) {
    const value = input.messageId;
    const all = many ? ' all' : '';
    if (input.kind === 'drafts') {
      buttons.push(
        {
          type: 'button',
          action_id: ACTIONS.publish,
          text: label(`Publish${all} now`),
          style: 'primary',
          value,
          confirm: {
            title: plain('Publish now?'),
            text: plain(actionable > 1 ? `Antwork publishes these ${actionable} posts now.` : 'Antwork publishes this post now.'),
            confirm: plain('Publish'),
            deny: plain('Cancel'),
          },
        },
        { type: 'button', action_id: ACTIONS.schedule, text: label('Schedule for next slot'), value },
        {
          type: 'button',
          action_id: ACTIONS.discard,
          text: label('Discard'),
          style: 'danger',
          value,
          confirm: {
            title: plain('Discard this draft?'),
            text: plain('The draft is deleted from Antwork.'),
            confirm: plain('Discard'),
            deny: plain('Cancel'),
          },
        },
      );
    } else if (input.kind === 'approvals') {
      buttons.push(
        {
          type: 'button',
          action_id: ACTIONS.approve,
          text: label(`Approve${all}`),
          style: 'primary',
          value,
          confirm: {
            title: plain('Approve?'),
            text: plain('Approved posts go out as they were sent for approval: now, or at their scheduled time.'),
            confirm: plain('Approve'),
            deny: plain('Cancel'),
          },
        },
        { type: 'button', action_id: ACTIONS.changes, text: label('Request changes'), value },
      );
    } else if (input.kind === 'failure') {
      buttons.push({ type: 'button', action_id: ACTIONS.retry, text: label('Retry'), style: 'primary', value });
    }
  }
  if (input.kind !== 'published' || first?.publishedUrl) {
    const url = input.kind === 'published' && first?.publishedUrl ? first.publishedUrl : openUrl;
    const text = input.kind === 'published' ? 'View post' : input.interactive && actionable > 0 ? 'Edit in Antwork' : 'Open in Antwork';
    buttons.push({ type: 'button', action_id: ACTIONS.open, text: label(text), url });
  }
  if (buttons.length) blocks.push({ type: 'actions', block_id: `aw:${input.messageId}`.slice(0, 255), elements: buttons });

  if (input.lastAction) blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: input.lastAction }] });
  return blocks;
}

/** The notification text (shown in push notifications and where blocks cannot render). */
export function messageText(input: Pick<MessageInput, 'kind' | 'posts' | 'account'>): string {
  const p = input.posts[0];
  switch (input.kind) {
    case 'drafts':
      return p ? `Draft waiting: ${p.platformName}${input.posts.length > 1 ? ` and ${input.posts.length - 1} more` : ''}` : 'Draft waiting';
    case 'approvals':
      return 'A post is waiting for your approval';
    case 'failure':
      return p ? `A post didn't publish to ${p.platformName}` : 'A post did not publish';
    case 'published':
      return p ? `Published to ${p.platformName}` : 'Published';
    case 'reconnect':
      return input.account ? `${input.account.platformName} needs reconnecting` : 'An account needs reconnecting';
  }
}
