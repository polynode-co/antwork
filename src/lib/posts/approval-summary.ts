import { getAdminDb } from '@/lib/firebase-admin';
import { CLIENT_ACTOR_PREFIX, isClientActor } from '@/lib/client-links/actor';
import { isDocumentId } from '@/lib/firestore-ids';

/**
 * A post's `approval` (`approve-post.ts`) as every post read shows it: MCP
 * `get_post` / `list_posts` and the REST API's post reads. Without it a draft
 * a client handed back reads like any draft, and the AI never sees the note.
 *
 * `decidedBy` is the client link's name for a decision through the link, and
 * `admin` for one in the app (only owners and admins decide). `requestedFor`
 * is on a pending one only: the time the held send asked for, or `now`.
 */
export interface ApprovalSummary {
  state: 'pending' | 'approved' | 'changes_requested';
  note?: string;
  decidedBy?: string;
  decidedAt?: string | null;
  requestedFor?: string;
}

type Doc = Record<string, unknown>;
const isDict = (value: unknown): value is Doc => typeof value === 'object' && value !== null && !Array.isArray(value);
const STATES = ['pending', 'approved', 'changes_requested'] as const;

const linkIdOf = (approval: unknown): string | null => {
  if (!isDict(approval) || !isClientActor(approval.decidedBy)) return null;
  const id = approval.decidedBy.slice(CLIENT_ACTOR_PREFIX.length);
  return isDocumentId(id) ? id : null;
};

/** The names of the client links that decided these posts, one read per link. */
export async function clientLinkNames(posts: Array<Doc | null | undefined>): Promise<Map<string, string>> {
  const ids = [...new Set(posts.map((p) => linkIdOf(p?.approval)).filter((id): id is string => Boolean(id)))];
  const names = new Map<string, string>();
  if (!ids.length) return names;
  const db = getAdminDb();
  await Promise.all(
    ids.map(async (id) => {
      const snap = await db.collection('client_links').doc(id).get();
      const name = snap.exists ? (snap.data() ?? {}).clientName : null;
      if (typeof name === 'string' && name) names.set(id, name);
    }),
  );
  return names;
}

/** The compact approval, or null when the post never went through approval. */
export function approvalSummary(
  approval: unknown,
  names: Map<string, string>,
  iso: (value: unknown) => string | null,
): ApprovalSummary | null {
  if (!isDict(approval)) return null;
  const state = STATES.find((s) => s === approval.state);
  if (!state) return null;
  const out: ApprovalSummary = { state };
  if (state === 'pending') {
    const intent = isDict(approval.intent) ? approval.intent : {};
    out.requestedFor = intent.kind === 'at' && typeof intent.at === 'string' ? intent.at : 'now';
    return out;
  }
  if (typeof approval.note === 'string' && approval.note) out.note = approval.note;
  const linkId = linkIdOf(approval);
  out.decidedBy = isClientActor(approval.decidedBy) ? (linkId && names.get(linkId)) || 'client' : 'admin';
  out.decidedAt = iso(approval.decidedAt);
  return out;
}
