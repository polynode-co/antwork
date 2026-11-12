import { createHash, randomBytes } from 'crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { ownerTeamLimits } from '@/lib/billing/team-limits';
import { hasFeature } from '@/lib/billing/agency-features';
import {
  can,
  isMemberRole,
  roleIn,
  type MemberRole,
  type WorkspaceAction,
  type WorkspaceRole,
} from '@/lib/workspace-roles';
import { MAX_WORKSPACE_SEATS } from './seat-limit';

/**
 * Inviting people into a workspace.
 *
 * Members are free and the workspace owner pays: everything a member does is
 * billed to `workspace.ownerId` (see `workspaceBillingOwner`). The owner alone
 * removes someone else or deletes the workspace. On Agency, members are admins
 * or editors (`memberRoles`, `lib/workspace-access.ts`): an invite carries the
 * role the person joins with, and only admins invite or change roles. On every
 * other plan any member may invite, as before roles.
 *
 * An invite is a document in `workspace_invites` holding the sha256 of a random
 * token. The token itself only exists in the emailed link, so a database read
 * cannot be turned into an accepted invite. Accepting requires the signed-in
 * email to match the invited one: a forwarded link does not let someone else in.
 */

export const INVITE_TTL_DAYS = 7;
/** Invites a workspace may send in 24 hours, so our mail domain is not a relay. */
export const MAX_INVITES_PER_DAY = 20;
/** One invite cannot be resent more often than this. */
export const RESEND_COOLDOWN_MS = 5 * 60_000;

const INVITES = 'workspace_invites';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type InviteStatus = 'pending' | 'accepted' | 'revoked';

export interface InviteRecord {
  workspaceId: string;
  email: string;
  invitedBy: string;
  tokenHash: string;
  status: InviteStatus;
  locale: 'en' | 'es';
  createdAt: Timestamp;
  /** Last time the email went out: creation, or a resend. */
  lastSentAt?: Timestamp;
  expiresAt: Timestamp;
  acceptedBy?: string;
  acceptedAt?: Timestamp;
  /** The role the person joins with. Absent on invites sent before roles: an editor. */
  role?: MemberRole;
}

export function hashInviteToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function normalizeEmail(email: unknown): string | null {
  if (typeof email !== 'string') return null;
  const e = email.trim().toLowerCase();
  return e.length <= 254 && EMAIL.test(e) ? e : null;
}

function isLive(invite: Pick<InviteRecord, 'status' | 'expiresAt'>, now = Date.now()): boolean {
  return invite.status === 'pending' && invite.expiresAt.toMillis() > now;
}

/**
 * The workspace, when it is live and `actorId` belongs to it (`roleIn`, the
 * test every route makes), with the actor's role. Null otherwise, so a caller
 * outside it cannot tell a workspace that exists from one that does not.
 */
async function readWorkspace(workspaceId: string, actorId: string) {
  const snap = await getAdminDb().collection('workspaces').doc(workspaceId).get();
  const data = snap.data();
  const role = roleIn(data, actorId);
  if (!snap.exists || !data || !role) return null;
  const ownerId = String(data.ownerId ?? '');
  let rolesOn: Promise<boolean> | undefined;
  return {
    ref: snap.ref,
    data,
    role,
    name: typeof data.name === 'string' && data.name ? data.name : 'Antwork',
    ownerId,
    members: Array.isArray(data.members) ? (data.members as string[]) : [],
    /** Whether the owner's plan turns roles on. Read once, when first asked. */
    rolesOn: () => (rolesOn ??= hasFeature(ownerId, 'roles')),
  };
}

/** Whether the actor may take `action` here; the plan is read only when the role alone does not settle it. */
async function allowed(
  workspace: { role: WorkspaceRole; rolesOn: () => Promise<boolean> },
  action: WorkspaceAction
): Promise<boolean> {
  return can(workspace.role, action, true) || can(workspace.role, action, await workspace.rolesOn());
}

export type CreateInviteResult =
  | { ok: true; inviteId: string; token: string; email: string; workspaceName: string; rotated: boolean }
  | {
      ok: false;
      code:
        | 'not_found'
        | 'forbidden'
        | 'invalid_email'
        | 'invalid_role'
        | 'already_member'
        | 'seats_full'
        | 'rate_limited'
        | 'teammates_require_upgrade';
    };

/**
 * Invite `email` into the workspace as `role` (an editor when left out). Any
 * member may invite, unless roles are on, when only admins may. The role is
 * kept only when roles are on: elsewhere everyone joins as an editor, which
 * there means a member with every power. Asking again for an email that
 * already has a live invite rotates its token (a resend), so the older link
 * stops working and no second seat is taken.
 */
export async function createInvite(input: {
  workspaceId: string;
  inviterId: string;
  email: unknown;
  locale?: 'en' | 'es';
  role?: unknown;
}): Promise<CreateInviteResult> {
  const email = normalizeEmail(input.email);
  if (!email) return { ok: false, code: 'invalid_email' };
  if (input.role !== undefined && input.role !== null && !isMemberRole(input.role)) {
    return { ok: false, code: 'invalid_role' };
  }

  const workspace = await readWorkspace(input.workspaceId, input.inviterId);
  if (!workspace) return { ok: false, code: 'not_found' };
  if (!(await allowed(workspace, 'invite'))) return { ok: false, code: 'forbidden' };
  const role: MemberRole = input.role === 'admin' && (await workspace.rolesOn()) ? 'admin' : 'editor';
  // Teammates are a paid-plan feature: Free under the plans model has none.
  if (!(await ownerTeamLimits(workspace.ownerId)).teammates) return { ok: false, code: 'teammates_require_upgrade' };

  // Already in: compare against the members' emails, which live in Auth.
  const memberUsers = workspace.members.length
    ? (await getAdminAuth().getUsers(workspace.members.map((uid) => ({ uid })))).users
    : [];
  if (memberUsers.some((u) => u.email?.toLowerCase() === email)) return { ok: false, code: 'already_member' };

  const db = getAdminDb();
  const now = Date.now();
  const all = await db.collection(INVITES).where('workspaceId', '==', input.workspaceId).get();
  const invites = all.docs.map((d) => ({ id: d.id, ...(d.data() as InviteRecord) }));
  const live = invites.filter((i) => isLive(i, now));
  const sentToday = invites.filter((i) => (i.lastSentAt ?? i.createdAt).toMillis() > now - 86_400_000).length;
  if (sentToday >= MAX_INVITES_PER_DAY) return { ok: false, code: 'rate_limited' };

  const token = randomBytes(32).toString('base64url');
  const fields = {
    tokenHash: hashInviteToken(token),
    invitedBy: input.inviterId,
    locale: input.locale === 'es' ? 'es' : 'en',
    expiresAt: Timestamp.fromMillis(now + INVITE_TTL_DAYS * 86_400_000),
    lastSentAt: Timestamp.fromMillis(now),
    role,
  };

  const existing = live.find((i) => i.email === email);
  if (existing) {
    if ((existing.lastSentAt ?? existing.createdAt).toMillis() > now - RESEND_COOLDOWN_MS) {
      return { ok: false, code: 'rate_limited' };
    }
    await db.collection(INVITES).doc(existing.id).update(fields);
    return { ok: true, inviteId: existing.id, token, email, workspaceName: workspace.name, rotated: true };
  }

  if (workspace.members.length + live.length >= MAX_WORKSPACE_SEATS) return { ok: false, code: 'seats_full' };

  const ref = await db.collection(INVITES).add({
    workspaceId: input.workspaceId,
    email,
    status: 'pending',
    createdAt: Timestamp.fromMillis(now),
    ...fields,
  });
  return { ok: true, inviteId: ref.id, token, email, workspaceName: workspace.name, rotated: false };
}

export type AcceptInviteResult =
  | { ok: true; workspaceId: string; alreadyMember: boolean }
  | { ok: false; code: 'invalid' | 'expired' | 'wrong_email' | 'teammates_require_upgrade'; email?: string };

/**
 * Accept an invite as the signed-in user. The token is single-use, and the
 * signed-in email must be the invited one; a mismatch answers with the invited
 * address so the page can say which account to sign in with.
 */
export async function acceptInvite(input: {
  token: unknown;
  uid: string;
  email: string | undefined;
}): Promise<AcceptInviteResult> {
  if (typeof input.token !== 'string' || input.token.length < 20 || input.token.length > 100) {
    return { ok: false, code: 'invalid' };
  }
  const db = getAdminDb();
  const found = await db.collection(INVITES).where('tokenHash', '==', hashInviteToken(input.token)).limit(1).get();
  if (found.empty) return { ok: false, code: 'invalid' };
  const inviteRef = found.docs[0].ref;

  // An invite sent before the owner dropped to Free cannot add a teammate now.
  // Someone already in (reopening their link) is not refused.
  const pending = found.docs[0].data() as InviteRecord;
  if (pending.status === 'pending') {
    const ws = (await db.collection('workspaces').doc(pending.workspaceId).get()).data();
    if (ws && !roleIn(ws, input.uid) && !(await ownerTeamLimits(String(ws.ownerId ?? ''))).teammates) {
      return { ok: false, code: 'teammates_require_upgrade' };
    }
  }

  const result = await db.runTransaction(async (tx): Promise<AcceptInviteResult> => {
    const inviteSnap = await tx.get(inviteRef);
    const invite = inviteSnap.data() as InviteRecord | undefined;
    if (!invite || invite.status === 'revoked') return { ok: false, code: 'invalid' } as const;
    if (invite.status === 'accepted') {
      // The same person opening the link again lands in the workspace, as
      // long as they are still in it; a removed member cannot rejoin with it.
      if (invite.acceptedBy !== input.uid) return { ok: false, code: 'invalid' } as const;
      const ws = (await tx.get(db.collection('workspaces').doc(invite.workspaceId))).data();
      return Array.isArray(ws?.members) && ws.members.includes(input.uid)
        ? ({ ok: true, workspaceId: invite.workspaceId, alreadyMember: true } as const)
        : ({ ok: false, code: 'invalid' } as const);
    }
    if (invite.expiresAt.toMillis() <= Date.now()) return { ok: false, code: 'expired' } as const;
    if (input.email?.toLowerCase() !== invite.email) {
      return { ok: false, code: 'wrong_email', email: invite.email } as const;
    }

    const wsRef = db.collection('workspaces').doc(invite.workspaceId);
    const ws = (await tx.get(wsRef)).data();
    if (!ws || ws.isActive === false || ws.deletedAt) return { ok: false, code: 'invalid' } as const;
    const alreadyMember = Array.isArray(ws.members) && ws.members.includes(input.uid);

    const now = Timestamp.now();
    tx.update(inviteRef, { status: 'accepted', acceptedBy: input.uid, acceptedAt: now });
    if (!alreadyMember) {
      tx.update(wsRef, {
        members: FieldValue.arrayUnion(input.uid),
        [`memberJoinedAt.${input.uid}`]: now,
        [`memberRoles.${input.uid}`]: invite.role === 'admin' ? 'admin' : 'editor',
        updatedAt: now,
      });
    }
    return { ok: true, workspaceId: invite.workspaceId, alreadyMember } as const;
  });

  // Any other invite still pending for the same person is spent now: they are
  // in. Left alone it would sit in the Members list as "Invited" beside them.
  if (result.ok && input.email) {
    const others = await db
      .collection(INVITES)
      .where('workspaceId', '==', result.workspaceId)
      .where('email', '==', input.email.toLowerCase())
      .get();
    await Promise.all(
      others.docs
        .filter((d) => d.id !== inviteRef.id && d.get('status') === 'pending')
        .map((d) => d.ref.update({ status: 'revoked' }))
    );
  }
  return result;
}

/** Revoke a pending invite. Whoever may invite may revoke: they are the people who send them. */
export async function revokeInvite(workspaceId: string, actorId: string, inviteId: string): Promise<boolean> {
  const workspace = await readWorkspace(workspaceId, actorId);
  if (!workspace || !(await allowed(workspace, 'invite'))) return false;
  const ref = getAdminDb().collection(INVITES).doc(inviteId);
  const invite = (await ref.get()).data() as InviteRecord | undefined;
  if (!invite || invite.workspaceId !== workspaceId || invite.status !== 'pending') return false;
  await ref.update({ status: 'revoked' });
  return true;
}

export type RemoveMemberResult =
  | { ok: true }
  | { ok: false; code: 'not_found' | 'forbidden' | 'owner' };

/**
 * Take `memberId` out of the workspace: the owner removing someone, or a member
 * leaving (`memberId === actorId`). The owner can be neither removed nor leave;
 * the workspace is theirs and so is its bill.
 */
export async function removeMember(workspaceId: string, actorId: string, memberId: string): Promise<RemoveMemberResult> {
  const workspace = await readWorkspace(workspaceId, actorId);
  if (!workspace) return { ok: false, code: 'not_found' };
  if (memberId === workspace.ownerId) return { ok: false, code: 'owner' };
  if (actorId !== memberId && actorId !== workspace.ownerId) return { ok: false, code: 'forbidden' };
  if (!workspace.members.includes(memberId)) return { ok: false, code: 'not_found' };

  await workspace.ref.update({
    members: FieldValue.arrayRemove(memberId),
    [`memberJoinedAt.${memberId}`]: FieldValue.delete(),
    [`memberRoles.${memberId}`]: FieldValue.delete(),
    updatedAt: Timestamp.now(),
  });
  return { ok: true };
}

export type SetMemberRoleResult =
  | { ok: true; role: MemberRole }
  | { ok: false; code: 'not_found' | 'forbidden' | 'owner' | 'invalid_role' | 'roles_require_agency' };

/**
 * Make `memberId` an admin or an editor. Agency only, and only by someone who
 * may set roles: the owner or an admin. The owner's role is fixed (always an
 * admin), so a workspace is never left without one.
 */
export async function setMemberRole(
  workspaceId: string,
  actorId: string,
  memberId: string,
  role: unknown
): Promise<SetMemberRoleResult> {
  if (!isMemberRole(role)) return { ok: false, code: 'invalid_role' };
  const workspace = await readWorkspace(workspaceId, actorId);
  if (!workspace) return { ok: false, code: 'not_found' };
  if (!(await workspace.rolesOn())) return { ok: false, code: 'roles_require_agency' };
  if (!can(workspace.role, 'set_role', true)) return { ok: false, code: 'forbidden' };
  if (memberId === workspace.ownerId) return { ok: false, code: 'owner' };
  if (!workspace.members.includes(memberId)) return { ok: false, code: 'not_found' };

  await workspace.ref.update({ [`memberRoles.${memberId}`]: role, updatedAt: Timestamp.now() });
  return { ok: true, role };
}

export interface MemberView {
  uid: string;
  name: string | null;
  email: string | null;
  photoUrl: string | null;
  isOwner: boolean;
  role: WorkspaceRole;
  joinedAt: string | null;
}

export interface PendingInviteView {
  id: string;
  email: string;
  invitedBy: string;
  expiresAt: string;
  /** When the email last went out: creation, or the latest resend. */
  sentAt: string | null;
  role: MemberRole;
}

export interface MembersView {
  members: MemberView[];
  invites: PendingInviteView[];
  ownerId: string;
  /** Whether roles apply here: the owner is on Agency. */
  rolesOn: boolean;
  /** The caller's own role. */
  viewerRole: WorkspaceRole;
  /**
   * Whether the owner's plan has client approvals (Agency): the settings
   * switch and the review actions show only then.
   */
  approvalsOn: boolean;
  /** Whether the workspace holds every send for approval (`settings.requireApproval`). */
  requireApproval: boolean;
}

/** Members and live invites, for the Members section. Null when the caller is not a member. */
export async function listMembers(workspaceId: string, actorId: string): Promise<MembersView | null> {
  const workspace = await readWorkspace(workspaceId, actorId);
  if (!workspace) return null;

  const joined = (workspace.data.memberJoinedAt ?? {}) as Record<string, Timestamp | undefined>;
  const users = workspace.members.length
    ? (await getAdminAuth().getUsers(workspace.members.map((uid) => ({ uid })))).users
    : [];
  const byUid = new Map(users.map((u) => [u.uid, u]));

  const members: MemberView[] = workspace.members.map((uid) => {
    const u = byUid.get(uid);
    return {
      uid,
      name: u?.displayName ?? null,
      email: u?.email ?? null,
      photoUrl: u?.photoURL ?? null,
      isOwner: uid === workspace.ownerId,
      role: roleIn(workspace.data, uid) ?? 'editor',
      joinedAt: joined[uid]?.toDate().toISOString() ?? null,
    };
  });
  // The owner first, then by when they joined.
  members.sort((a, b) => Number(b.isOwner) - Number(a.isOwner) || (a.joinedAt ?? '').localeCompare(b.joinedAt ?? ''));

  const snap = await getAdminDb().collection(INVITES).where('workspaceId', '==', workspaceId).get();
  const now = Date.now();
  const invites = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as InviteRecord) }))
    .filter((i) => isLive(i, now))
    .map((i) => ({
      id: i.id,
      email: i.email,
      invitedBy: i.invitedBy,
      expiresAt: i.expiresAt.toDate().toISOString(),
      sentAt: new Date((i.lastSentAt ?? i.createdAt).toMillis()).toISOString(),
      role: i.role === 'admin' ? ('admin' as const) : ('editor' as const),
    }));

  return {
    members,
    invites,
    ownerId: workspace.ownerId,
    rolesOn: await workspace.rolesOn(),
    viewerRole: workspace.role,
    approvalsOn: await hasFeature(workspace.ownerId, 'approvals'),
    requireApproval: (workspace.data.settings as { requireApproval?: unknown } | undefined)?.requireApproval === true,
  };
}

/** Everything `workspace-hard-delete` must remove with the workspace. */
export async function deleteWorkspaceInvites(workspaceId: string): Promise<number> {
  const db = getAdminDb();
  const snap = await db.collection(INVITES).where('workspaceId', '==', workspaceId).get();
  await Promise.all(snap.docs.map((d) => d.ref.delete()));
  return snap.size;
}
