import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { canInWorkspace, isWorkspaceMember } from '@/lib/workspace-access';
import { publishPostById, scheduleStoredPost, type SendRefusalKind } from '@/lib/posts/publish-post';
import { requeueFailedPost } from '@/lib/posts/retry-post';
import { dispatchRefusal } from '@/lib/posts/dispatch-guards';
import { youtubeUploadLimitHold, youtubeUploadLimitMessage } from '@/lib/posts/youtube-upload-limit';
import { resolveNextSlot } from '@/lib/posts/next-slot';
import { deletePostWithCascade } from '@/lib/posts/delete-post';
import { approvePost, canDecideApproval, requestChanges, type DecisionRefusal } from '@/lib/posts/approve-post';
import { PostQuotaExceededError } from '@/lib/posts/commit-post';
import { isLaterCycle } from '@/lib/posts/post-quota-wording';
import { dailyCapMessage, isDailyCapRefusal } from '@/lib/posts/daily-cap';
import { isPostingGuardRefusal, postingGuardMessage } from '@/lib/posts/posting-guards';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { SlackError, appUrl, respondTo, slackApi } from './api';
import { ACTIONABLE_STATUS, ACTIONS, esc, type SlackActionId } from './blocks';
import { refreshMessage } from './deliver';
import { openSlackSecret } from './crypto';
import { readSlackConnection } from './connection';
import { SLACK_CONNECTIONS_COLLECTION, SLACK_MESSAGES_COLLECTION, type SlackConnectionDoc, type SlackMessageDoc } from './types';

/**
 * Button clicks and `/antwork`. Both arrive signed by Slack (checked by the
 * routes); here they are matched to an Antwork member by the email Slack has
 * for the clicker, and that member's own rights decide what they may do: the
 * same `canInWorkspace` / `canDecideApproval` the app uses. Anyone else gets
 * a private note and nothing happens.
 *
 * Every action goes through the engine every other surface uses
 * (`publishPostById`, `scheduleStoredPost`, `approvePost`, …), so a post is
 * refused from Slack for exactly the reasons it would be anywhere else.
 */

type Json = Record<string, unknown>;

export interface SlackInteraction {
  type?: string;
  team?: { id?: string };
  user?: { id?: string };
  response_url?: string;
  actions?: { action_id?: string; value?: string }[];
}

const ACTING: ReadonlySet<string> = new Set([ACTIONS.publish, ACTIONS.schedule, ACTIONS.discard, ACTIONS.approve, ACTIONS.changes, ACTIONS.retry]);

/** The Antwork user behind a Slack user: Slack's email for them, matched to a sign-in. */
async function antworkUserFor(token: string, slackUserId: string): Promise<string | null> {
  const info = await slackApi<{ ok: boolean; user?: { profile?: { email?: string } } }>('users.info', token, { user: slackUserId });
  const email = info.user?.profile?.email?.trim().toLowerCase();
  if (!email) return null;
  try {
    return (await getAdminAuth().getUserByEmail(email)).uid;
  } catch {
    // error-reporting: log-only — no Antwork account with this email: answered as "not a member".
    return null;
  }
}

/** The words for a send the engine refused, for a person in Slack. */
export function sendRefusalText(r: SendRefusalKind): string {
  switch (r.kind) {
    case 'published':
      return 'It is already published.';
    case 'not_bound':
      return 'It is not tied to a connected account.';
    case 'pinterest_board':
      return r.message;
    case 'dispatch': {
      const m = r.refusal.message ?? r.refusal.error;
      return typeof m === 'string' ? m : 'A platform rule refused it.';
    }
    case 'commit': {
      const e = r.error;
      if (isDailyCapRefusal(e)) return dailyCapMessage(e);
      if (e instanceof PostQuotaExceededError) {
        return isLaterCycle(e.quota)
          ? `All ${e.quota.limit} posts on your plan are already scheduled for the month this post is dated in.`
          : `You have used all ${e.quota.limit} posts on your plan for this billing cycle.`;
      }
      if (isPostingGuardRefusal(e)) return postingGuardMessage(e);
      return 'It could not be sent.';
    }
  }
}

function decisionText(r: DecisionRefusal): string {
  switch (r.kind) {
    case 'not_found':
      return 'The post is gone.';
    case 'forbidden':
      return 'Only an owner or admin can approve on this plan.';
    case 'not_pending':
      return 'It is no longer waiting for approval.';
    case 'invalid_time':
      return 'Its time has passed: pick a new one in Antwork.';
    case 'send':
      return sendRefusalText(r.refusal);
  }
}

const VERB: Record<string, string> = {
  [ACTIONS.publish]: 'Publishing now',
  [ACTIONS.schedule]: 'Scheduled',
  [ACTIONS.discard]: 'Discarded',
  [ACTIONS.approve]: 'Approved',
  [ACTIONS.changes]: 'Changes requested',
  [ACTIONS.retry]: 'Retrying',
};

/** One post, one action. A refusal is a sentence; success is null. */
async function act(action: SlackActionId, postId: string, post: Json, workspaceId: string, uid: string): Promise<string | null> {
  switch (action) {
    case ACTIONS.publish: {
      const out = await publishPostById({ postId, post, workspaceId, surface: 'slack', actorId: uid });
      return out.ok ? null : sendRefusalText(out.refusal);
    }
    case ACTIONS.schedule: {
      const slot = await resolveNextSlot({
        workspaceId,
        accountId: post.accountId as string | undefined,
        platform: post.platform as string | undefined,
        postId,
      });
      if (!slot.ok) return `${slot.message} Pick a time in Antwork instead.`;
      const out = await scheduleStoredPost({ postId, post, workspaceId, surface: 'slack', actorId: uid, at: slot.at });
      return out.ok ? null : sendRefusalText(out.refusal);
    }
    case ACTIONS.discard:
      await deletePostWithCascade(postId, { userId: uid, requireMembership: true });
      return null;
    case ACTIONS.approve: {
      const out = await approvePost({ postId, workspaceId, actor: uid, via: 'app' });
      return out.ok ? null : decisionText(out.refusal);
    }
    case ACTIONS.changes: {
      const out = await requestChanges({ postId, workspaceId, actor: uid, via: 'app', note: 'Changes requested from Slack.' });
      return out.ok ? null : decisionText(out.refusal);
    }
    case ACTIONS.retry: {
      if (!post.platform) return 'It is not tied to a connected account.';
      const uploadLimit = youtubeUploadLimitHold(post);
      if (uploadLimit) return youtubeUploadLimitMessage(uploadLimit);
      const guard = await dispatchRefusal(postId, post, workspaceId);
      if (guard) return sendRefusalText({ kind: 'dispatch', refusal: guard });
      const snap = await getAdminDb().collection('posts').doc(postId).get();
      try {
        await requeueFailedPost(snap, workspaceId, 'slack', 'slack');
        return null;
      } catch (error) {
        if (isDailyCapRefusal(error) || error instanceof PostQuotaExceededError || isPostingGuardRefusal(error)) {
          // error-reporting: log-only — a plan or account limit: the clicker is told why.
          return sendRefusalText({ kind: 'commit', error });
        }
        throw error;
      }
    }
    default:
      return null;
  }
}

async function allowed(action: SlackActionId, uid: string, workspaceId: string): Promise<boolean> {
  if (action === ACTIONS.approve || action === ACTIONS.changes) return canDecideApproval(uid, workspaceId);
  return canInWorkspace(uid, workspaceId, action === ACTIONS.discard ? 'edit_post' : 'send_post');
}

/**
 * A click on one of Antwork's messages. Answers through `response_url` (a
 * private note) and redraws the message itself through `chat.update`.
 */
export async function handleSlackInteraction(payload: SlackInteraction): Promise<{ outcome: string }> {
  const action = payload.actions?.[0];
  const actionId = action?.action_id;
  if (payload.type !== 'block_actions' || !actionId || !ACTING.has(actionId) || !action?.value) return { outcome: 'ignored' };
  const note = (text: string) => respondTo(payload.response_url, { response_type: 'ephemeral', replace_original: false, text });

  const msgSnap = await getAdminDb().collection(SLACK_MESSAGES_COLLECTION).doc(action.value).get();
  const msg = msgSnap.exists ? (msgSnap.data() as SlackMessageDoc) : null;
  const conn = msg ? await readSlackConnection(msg.workspaceId) : null;
  // The click must come from the Slack workspace this Antwork workspace connected.
  if (!msg || !conn || conn.kind !== 'app' || !payload.team?.id || conn.teamId !== payload.team.id || !payload.user?.id) {
    await note('This message is not connected to an Antwork workspace any more.');
    return { outcome: 'unknown_message' };
  }
  const token = openSlackSecret(conn.secretSealed);
  if (!token) {
    await note('Antwork can no longer read this Slack connection. Connect Slack again from Antwork.');
    return { outcome: 'unsealable' };
  }

  let uid: string | null;
  try {
    uid = await antworkUserFor(token, payload.user.id);
  } catch (err) {
    // error-reporting: log-only — Slack refused the lookup (a revoked token, a
    // missing scope): said in Slack instead of failing the click.
    if (!(err instanceof SlackError)) throw err;
    await note(`Couldn't check who you are in Slack (${err.code}). Do it in Antwork instead.`);
    return { outcome: 'lookup_failed' };
  }
  const id = actionId as SlackActionId;
  if (!uid || !(await allowed(id, uid, msg.workspaceId))) {
    await note(
      uid
        ? "Your role in this Antwork workspace can't do that."
        : 'Only members of this Antwork workspace can do that. Your Slack email has to match the one you sign in to Antwork with.',
    );
    return { outcome: 'not_allowed' };
  }

  // Act on the posts still in the state the button is for; the rest moved on.
  const status = ACTIONABLE_STATUS[msg.kind];
  const db = getAdminDb();
  const snaps = msg.postIds.length ? await db.getAll(...msg.postIds.map((p) => db.collection('posts').doc(p))) : [];
  const targets = snaps.filter((s) => s.exists && (s.data() as Json).status === status && !(s.data() as Json).deletedAt);
  if (!targets.length) {
    await refreshMessage(action.value, conn);
    await note('Nothing left to do here: it was already dealt with.');
    return { outcome: 'nothing_to_do' };
  }

  const refusals: string[] = [];
  for (const s of targets) {
    const post = s.data() as Json;
    const refused = await act(id, s.id, post, msg.workspaceId, uid);
    if (refused) refusals.push(`• ${esc(String(post.platform ?? 'post'))}: ${esc(refused)}`);
  }
  const done = targets.length - refusals.length;
  const by = `${VERB[id]} by <@${payload.user.id}>`;
  await refreshMessage(action.value, conn, done > 0 ? by : undefined);
  if (refusals.length) await note(`${done > 0 ? `Done for ${done}, but not for ${refusals.length}:` : "Antwork couldn't do that:"}\n${refusals.join('\n')}`);

  await captureServer(uid, EVENTS.SLACK_ACTION, {
    workspace_id: msg.workspaceId,
    action: id.replace(/^aw_/, ''),
    kind: msg.kind,
    posts: targets.length,
    refused: refusals.length,
  });
  return { outcome: refusals.length ? (done ? 'partial' : 'refused') : 'done' };
}

// ── /antwork ────────────────────────────────────────────────────────────────

const ephemeral = (text: string) => ({ response_type: 'ephemeral', text });

/** `/antwork` (or `/antwork status`): what is waiting, privately. `/antwork help` explains. */
export async function handleSlackCommand(form: { team_id?: string; channel_id?: string; user_id?: string; text?: string }) {
  const text = (form.text ?? '').trim().toLowerCase();
  if (text === 'help') {
    return ephemeral(
      '`/antwork` shows what is waiting in the Antwork workspace connected to this channel: drafts, posts to approve, failed posts and what is scheduled. Act on them from the messages Antwork posts here, or in Antwork.',
    );
  }
  if (text && text !== 'status') return ephemeral(`Unknown command \`${esc(text)}\`. Try \`/antwork\` or \`/antwork help\`.`);

  const db = getAdminDb();
  const conns = form.team_id
    ? (await db.collection(SLACK_CONNECTIONS_COLLECTION).where('teamId', '==', form.team_id).limit(20).get()).docs
        .map((d) => d.data() as SlackConnectionDoc)
        .filter((c) => c.kind === 'app')
    : [];
  // One Slack workspace connected to several Antwork workspaces: the one posting to this channel wins.
  const conn = conns.find((c) => c.channelId === form.channel_id) ?? conns[0];
  if (!conn || !form.user_id) return ephemeral('This Slack workspace is not connected to Antwork. Connect it from the Slack page of your Antwork workspace.');
  const token = openSlackSecret(conn.secretSealed);
  if (!token) return ephemeral('Antwork can no longer read this Slack connection. Connect Slack again from Antwork.');
  const uid = await antworkUserFor(token, form.user_id);
  if (!uid || !(await isWorkspaceMember(uid, conn.workspaceId))) {
    return ephemeral('Only members of the connected Antwork workspace can use /antwork. Your Slack email has to match the one you sign in to Antwork with.');
  }

  const posts = db.collection('posts').where('workspaceId', '==', conn.workspaceId);
  const count = async (status: string, since?: Date) => {
    const q = posts.where('status', '==', status);
    return (await (since ? q.where('updatedAt', '>=', since) : q).count().get()).data().count;
  };
  const [drafts, pending, failed, scheduled, ws] = await Promise.all([
    count('draft'),
    count('pending_approval'),
    // Recent ones only: an old failure was dealt with or given up on.
    count('failed', new Date(Date.now() - 7 * 86_400_000)),
    count('scheduled'),
    db.collection('workspaces').doc(conn.workspaceId).get(),
  ]);
  const name = typeof ws.data()?.name === 'string' ? (ws.data()!.name as string) : 'Antwork';
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const lines = [
    `*${esc(name)}*`,
    `• ${plural(drafts, 'draft', 'drafts')} waiting to be sent`,
    ...(pending ? [`• ${plural(pending, 'post', 'posts')} waiting for approval`] : []),
    `• ${plural(scheduled, 'post', 'posts')} scheduled`,
    ...(failed ? [`• ${plural(failed, 'post', 'posts')} that failed this week`] : []),
    `<${appUrl()}/workspace/${conn.workspaceId}/posts|Open in Antwork>`,
  ];
  return ephemeral(lines.join('\n'));
}
