import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { canInWorkspace, isWorkspaceMember, workspaceBillingOwner } from '@/lib/workspace-access';
import { isDocumentId } from '@/lib/firestore-ids';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { createPosts } from '@/lib/posts/create-posts';

/**
 * Ideas: notes for a post that is not bound to an account yet (a title, notes,
 * links, media). They sit on the Ideas tab of Posts, before Drafts, apart from the
 * unscheduled drafts until someone picks the accounts, which turns one into a
 * draft per account and marks it converted.
 *
 * Why: a place to keep concepts before they are posts, whether an AI is asked
 * to "save it for later" or content moves in from Notion, Todoist or Sheets. A post is always one
 * later", people moved content in from Notion, Todoist or Sheets, and a user asked
 * account (CLAUDE.md), so an idea is its own document, not an account-less post.
 *
 * One engine for the web routes and the agent's internal route (MCP
 * `create_post(idea=true)`, `list_posts(status="idea")`,
 * `create_post(idea_id=…)`). Refusals are snake_case codes each surface words.
 */

export const IDEAS_COLLECTION = 'ideas';
export const MAX_IDEAS_PER_WORKSPACE = 1000;
const MAX_TITLE = 200;
const MAX_NOTES = 5000;
const MAX_LINKS = 10;
const MAX_MEDIA = 10;
const MAX_SOURCE = 40;

export type IdeaSurface = 'web' | 'mcp';

export interface IdeaDoc {
  workspaceId: string;
  ownerId: string;
  createdBy: string;
  title: string;
  notes: string;
  links: string[];
  mediaUrls: string[];
  /** Where it came from, as the user would say it: "Todoist", "ChatGPT", "web". */
  source: string | null;
  surface: IdeaSurface;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  convertedAt: Timestamp | null;
  convertedPostIds: string[];
  /** The draft it was moved from ("Move to Ideas", `from-posts.ts`). */
  fromPostId?: string;
}

export interface PublicIdea {
  object: 'idea';
  id: string;
  workspaceId: string;
  title: string;
  notes: string;
  links: string[];
  mediaUrls: string[];
  source: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  convertedAt: string | null;
  convertedPostIds: string[];
  /** Who saved it and through what, for "Saved by" on the Ideas tab. */
  createdBy: string | null;
  surface: IdeaSurface;
  /** Set when "Move to Ideas" made it from a draft. */
  fromPostId: string | null;
}

export type IdeaRefusalCode =
  | 'workspace_not_found'
  | 'role_forbidden'
  | 'idea_not_found'
  | 'invalid_idea'
  | 'idea_limit_reached'
  | 'idea_already_converted'
  | 'accounts_required'
  | 'no_drafts_created'
  | 'invalid_posts';

export interface IdeaRefusal {
  ok: false;
  code: IdeaRefusalCode;
  message: string;
  param?: string;
}

export function refuse(code: IdeaRefusalCode, message: string, param?: string): IdeaRefusal {
  return { ok: false, code, message, ...(param ? { param } : {}) };
}

const iso = (t: Timestamp | null | undefined) => (t && typeof t.toDate === 'function' ? t.toDate().toISOString() : null);

export function serializeIdea(id: string, d: IdeaDoc): PublicIdea {
  return {
    object: 'idea',
    id,
    workspaceId: d.workspaceId,
    title: d.title,
    notes: d.notes ?? '',
    links: d.links ?? [],
    mediaUrls: d.mediaUrls ?? [],
    source: d.source ?? null,
    createdAt: iso(d.createdAt),
    updatedAt: iso(d.updatedAt),
    convertedAt: iso(d.convertedAt),
    convertedPostIds: d.convertedPostIds ?? [],
    createdBy: d.createdBy ?? null,
    surface: d.surface === 'mcp' ? 'mcp' : 'web',
    fromPostId: d.fromPostId ?? null,
  };
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function urlList(v: unknown, max: number, param: string): { ok: true; urls: string[] } | IdeaRefusal {
  if (v === undefined || v === null) return { ok: true, urls: [] };
  const raw = typeof v === 'string' ? v.split(/\s+/) : Array.isArray(v) ? v : null;
  if (!raw) return refuse('invalid_idea', `\`${param}\` must be a list of https links.`, param);
  const urls = Array.from(new Set(raw.map(str).filter(Boolean)));
  if (urls.length > max) return refuse('invalid_idea', `An idea keeps up to ${max} ${param === 'links' ? 'links' : 'media files'}.`, param);
  for (const u of urls) {
    let ok = false;
    try {
      ok = new URL(u).protocol === 'https:';
    } catch {
      // error-reporting: log-only — a malformed link is refused with the message below.
      ok = false;
    }
    if (!ok) return refuse('invalid_idea', `\`${u}\` is not an https link.`, param);
  }
  return { ok: true, urls };
}

/** The title an idea shows: its own, else the first line of its notes. */
export function deriveTitle(title: string, notes: string): string {
  if (title) return title.slice(0, MAX_TITLE);
  const first = notes.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  return first.length > 80 ? `${first.slice(0, 79).trimEnd()}…` : first;
}

/**
 * Over-long notes: the length, the limit and the next step. Told only "Notes
 * are up to 5000 characters.", an AI can resend the same text and give up
 * with nothing saved (#3236).
 */
export function notesTooLong(length: number): string {
  const parts = Math.ceil(length / MAX_NOTES);
  return (
    `Notes are up to ${MAX_NOTES} characters; these are ${length}. Nothing was saved. ` +
    `Split them into ${parts} ideas of up to ${MAX_NOTES} characters each (one per topic or section), or shorten them, and send again.`
  );
}

type Fields = Pick<IdeaDoc, 'title' | 'notes' | 'links' | 'mediaUrls' | 'source'>;

/** Validate a create (`partial` false) or an edit (only the fields given). */
export function validateIdeaFields(
  input: Record<string, unknown>,
  partial: boolean,
): { ok: true; fields: Partial<Fields> } | IdeaRefusal {
  const out: Partial<Fields> = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k);
  if (!partial || has('title')) {
    const title = str(input.title);
    if (title.length > MAX_TITLE) return refuse('invalid_idea', `A title is up to ${MAX_TITLE} characters.`, 'title');
    out.title = title;
  }
  if (!partial || has('notes')) {
    const notes = typeof input.notes === 'string' ? input.notes.trim() : '';
    if (notes.length > MAX_NOTES) return refuse('invalid_idea', notesTooLong(notes.length), 'notes');
    out.notes = notes;
  }
  if (!partial || has('links')) {
    const links = urlList(input.links, MAX_LINKS, 'links');
    if (!links.ok) return links;
    out.links = links.urls;
  }
  if (!partial || has('mediaUrls')) {
    const media = urlList(input.mediaUrls, MAX_MEDIA, 'mediaUrls');
    if (!media.ok) return media;
    out.mediaUrls = media.urls;
  }
  if (!partial || has('source')) {
    const source = str(input.source).slice(0, MAX_SOURCE);
    out.source = source || null;
  }
  if (!partial && !out.title && !out.notes && !out.links?.length && !out.mediaUrls?.length) {
    return refuse('invalid_idea', 'An idea needs a title, notes, a link or media.', 'title');
  }
  return { ok: true, fields: out };
}

export async function gate(userId: string, workspaceId: string, write: boolean): Promise<IdeaRefusal | null> {
  if (!(await isWorkspaceMember(userId, workspaceId))) {
    return refuse('workspace_not_found', `No workspace \`${workspaceId}\` on this account.`, 'workspaceId');
  }
  if (write && !(await canInWorkspace(userId, workspaceId, 'edit_post'))) {
    return refuse('role_forbidden', 'Your role in this workspace cannot edit posts, so it cannot change ideas.');
  }
  return null;
}

async function load(workspaceId: string, ideaId: string) {
  if (!isDocumentId(ideaId)) return null;
  const ref = getAdminDb().collection(IDEAS_COLLECTION).doc(ideaId);
  const snap = await ref.get();
  const doc = snap.exists ? (snap.data() as IdeaDoc) : null;
  if (!doc || doc.workspaceId !== workspaceId) return null;
  return { ref, doc };
}

const notFound = (ideaId: string) => refuse('idea_not_found', `No idea \`${ideaId}\` in this workspace.`, 'ideaId');

/** The workspace's ideas not yet turned into posts, oldest first. */
export async function listIdeas(userId: string, workspaceId: string, opts: { includeConverted?: boolean } = {}) {
  const g = await gate(userId, workspaceId, false);
  if (g) return g;
  const snap = await getAdminDb().collection(IDEAS_COLLECTION).where('workspaceId', '==', workspaceId).get();
  const ideas = snap.docs
    .map((d) => serializeIdea(d.id, d.data() as IdeaDoc))
    .filter((i) => opts.includeConverted || !i.convertedAt)
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  return { ok: true as const, ideas };
}

/** One idea, open or already turned into posts: the idea page (`posts/ideas/[ideaId]`). */
export async function getIdea(userId: string, workspaceId: string, ideaId: string) {
  const g = await gate(userId, workspaceId, false);
  if (g) return g;
  const loaded = await load(workspaceId, ideaId);
  if (!loaded) return notFound(ideaId);
  return { ok: true as const, idea: serializeIdea(ideaId, loaded.doc) };
}

export async function createIdea(userId: string, workspaceId: string, input: Record<string, unknown>, surface: IdeaSurface) {
  const g = await gate(userId, workspaceId, true);
  if (g) return g;
  const checked = validateIdeaFields(input, false);
  if (!checked.ok) return checked;
  const f = checked.fields as Fields;

  const db = getAdminDb();
  const open = await db
    .collection(IDEAS_COLLECTION)
    .where('workspaceId', '==', workspaceId)
    .where('convertedAt', '==', null)
    .count()
    .get();
  if (open.data().count >= MAX_IDEAS_PER_WORKSPACE) {
    return refuse('idea_limit_reached', `A workspace keeps up to ${MAX_IDEAS_PER_WORKSPACE} open ideas. Turn some into posts or delete them first.`);
  }

  const now = Timestamp.now();
  const doc: IdeaDoc = {
    workspaceId,
    ownerId: await workspaceBillingOwner(workspaceId, userId),
    createdBy: userId,
    title: deriveTitle(f.title, f.notes),
    notes: f.notes,
    links: f.links,
    mediaUrls: f.mediaUrls,
    source: f.source ?? null,
    surface,
    createdAt: now,
    updatedAt: now,
    convertedAt: null,
    convertedPostIds: [],
  };
  const ref = await db.collection(IDEAS_COLLECTION).add(doc);
  await captureServer(
    userId,
    EVENTS.IDEA_CREATED,
    { workspace_id: workspaceId, has_links: doc.links.length > 0, has_media: doc.mediaUrls.length > 0 },
    undefined,
    surface === 'mcp' ? { surface: 'mcp' } : undefined,
  );
  return { ok: true as const, idea: serializeIdea(ref.id, doc) };
}

export async function updateIdea(userId: string, workspaceId: string, ideaId: string, input: Record<string, unknown>) {
  const g = await gate(userId, workspaceId, true);
  if (g) return g;
  const loaded = await load(workspaceId, ideaId);
  if (!loaded) return notFound(ideaId);
  const checked = validateIdeaFields(input, true);
  if (!checked.ok) return checked;
  const next = { ...loaded.doc, ...checked.fields, updatedAt: Timestamp.now() } as IdeaDoc;
  next.title = deriveTitle(next.title, next.notes);
  if (!next.title && !next.links.length && !next.mediaUrls.length) {
    return refuse('invalid_idea', 'An idea needs a title, notes, a link or media.', 'title');
  }
  await loaded.ref.set(next);
  return { ok: true as const, idea: serializeIdea(ideaId, next) };
}

/**
 * Media onto an idea: the `post-media` route's answer when a target id is an
 * idea, not a post, so MCP `add_media(attach_to_post_ids=[ideaId])` and
 * `attach_media(post_id=ideaId)` work on ideas too. `append` adds the files not already
 * there, `replace` sets the exact list. `null` when no such idea exists, so the
 * caller answers its own not-found.
 */
export async function setIdeaMedia(
  userId: string,
  workspaceId: string,
  ideaId: string,
  urls: string[],
  mode: 'append' | 'replace',
): Promise<{ ok: true; idea: PublicIdea } | IdeaRefusal | null> {
  const loaded = await load(workspaceId, ideaId);
  if (!loaded) return null;
  const current = loaded.doc.mediaUrls ?? [];
  const mediaUrls = mode === 'append' ? [...current, ...urls.filter((u) => !current.includes(u))] : urls;
  return updateIdea(userId, workspaceId, ideaId, { mediaUrls });
}

export async function deleteIdea(userId: string, workspaceId: string, ideaId: string) {
  const g = await gate(userId, workspaceId, true);
  if (g) return g;
  const loaded = await load(workspaceId, ideaId);
  if (!loaded) return notFound(ideaId);
  await loaded.ref.delete();
  return { ok: true as const, deleted: ideaId };
}

/** The copy a draft made from an idea starts with: its notes (else title), then any link not in them. */
export function ideaDraftText(idea: Pick<IdeaDoc, 'title' | 'notes' | 'links'>): string {
  const body = idea.notes || idea.title;
  const extra = (idea.links ?? []).filter((l) => !body.includes(l));
  return [body, ...extra].filter(Boolean).join('\n\n');
}

/**
 * Mark an idea as turned into these posts. MCP calls it after its own
 * `create_post` wrote the drafts (in each account's voice); the web's
 * `convertIdea` after it wrote them from the idea's text.
 */
export async function markIdeaConverted(
  userId: string,
  workspaceId: string,
  ideaId: string,
  postIds: string[],
  surface: IdeaSurface,
) {
  const g = await gate(userId, workspaceId, true);
  if (g) return g;
  const loaded = await load(workspaceId, ideaId);
  if (!loaded) return notFound(ideaId);
  const ids = Array.from(new Set([...(loaded.doc.convertedPostIds ?? []), ...postIds.filter(isDocumentId)]));
  const first = !loaded.doc.convertedAt;
  const now = Timestamp.now();
  const next: IdeaDoc = { ...loaded.doc, convertedAt: loaded.doc.convertedAt ?? now, convertedPostIds: ids, updatedAt: now };
  await loaded.ref.set(next);
  if (first) {
    await captureServer(
      userId,
      EVENTS.IDEA_CONVERTED,
      { workspace_id: workspaceId, posts: postIds.length },
      undefined,
      surface === 'mcp' ? { surface: 'mcp' } : undefined,
    );
  }
  return { ok: true as const, idea: serializeIdea(ideaId, next) };
}

/**
 * The web's "Turn into post": one draft per chosen account, starting from the
 * idea's text and media, through the same `createPosts` the composer uses.
 * The user edits each draft's copy afterwards; an AI does this through its own
 * `create_post(idea_id=…)` instead, writing each version itself.
 */
export async function convertIdea(userId: string, workspaceId: string, ideaId: string, accountIds: unknown) {
  const g = await gate(userId, workspaceId, true);
  if (g) return g;
  const loaded = await load(workspaceId, ideaId);
  if (!loaded) return notFound(ideaId);
  if (loaded.doc.convertedAt) {
    return refuse('idea_already_converted', 'This idea is already turned into posts.', 'ideaId');
  }
  const targets = Array.isArray(accountIds)
    ? Array.from(new Set(accountIds.filter((id): id is string => typeof id === 'string' && isDocumentId(id)))).slice(0, 25)
    : [];
  if (targets.length === 0) return refuse('accounts_required', 'Pick at least one account.', 'accountIds');

  const result = await createPosts({
    ownerId: userId,
    workspaceId,
    targets,
    content: {
      text: ideaDraftText(loaded.doc),
      ...(loaded.doc.mediaUrls.length ? { mediaUrls: loaded.doc.mediaUrls } : {}),
    },
    scheduledDate: new Date(),
    isDraft: true,
    publishNow: false,
    status: 'draft',
    createdVia: 'web',
    surface: 'web_create',
    requireResolvedAccount: true,
  });
  const postIds = result.queued.map((p) => p.postId).filter((id): id is string => typeof id === 'string');
  if (postIds.length === 0) {
    const reasons = Array.from(new Set(result.posts.map((p) => p.error).filter((e): e is string => Boolean(e))));
    return refuse('no_drafts_created', reasons.join(' ') || 'No draft could be created for those accounts.');
  }
  const marked = await markIdeaConverted(userId, workspaceId, ideaId, postIds, 'web');
  if (!marked.ok) return marked;
  const failed = result.posts
    .filter((p) => !p.postId)
    .map((p) => ({ accountId: p.accountId ?? null, error: p.error ?? null }));
  return { ok: true as const, idea: marked.idea, postIds, campaignId: result.campaignId ?? null, failed };
}

export type IdeaOutcome = IdeaRefusal | { ok: true };

export function ideaRefusalStatus(code: IdeaRefusalCode): number {
  switch (code) {
    case 'workspace_not_found':
    case 'idea_not_found':
      return 404;
    case 'role_forbidden':
      return 403;
    case 'idea_already_converted':
    case 'idea_limit_reached':
    case 'no_drafts_created':
      return 409;
    default:
      return 400;
  }
}
