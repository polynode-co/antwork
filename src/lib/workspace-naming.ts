import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { DEFAULT_WORKSPACE_NAME } from '@/lib/workspace-provisioning';
import { WORKSPACE_NAME_MAX_LENGTH } from '@/lib/workspace-name-limit';

/**
 * Names a workspace after its first connected account, while it still has the
 * name nobody chose.
 *
 * Every first workspace is created as "My brand" (and, before that, "My
 * Workspace"). It is also what an AI host reads as the brand.
 * On 2026-10-12 Claude saw "My brand", decided it was not the user's brand, and created a
 * second, empty workspace named after the brand beside the one holding their Instagram, so
 * every later call had two
 * workspaces to choose from and the right one looked wrong.
 *
 * Only a placeholder is ever replaced, so a name the user typed is never
 * touched, and after one rename this is a no-op. Older placeholder workspaces
 * get named the next time their owner connects or reconnects anything.
 */

/** Names nobody chose: the current default and the one it replaced. */
export const PLACEHOLDER_WORKSPACE_NAMES: readonly string[] = [DEFAULT_WORKSPACE_NAME, 'My Workspace'];

export function isPlaceholderWorkspaceName(name: unknown): boolean {
  return typeof name === 'string' && PLACEHOLDER_WORKSPACE_NAMES.includes(name.trim());
}

type AccountForNaming = {
  accountName?: unknown;
  accountType?: unknown;
  isActive?: unknown;
  connectedAt?: { toMillis?: () => number } | Date | null;
};

function connectedMillis(account: AccountForNaming): number {
  const at = account.connectedAt;
  if (at instanceof Date) return at.getTime();
  if (at && typeof at.toMillis === 'function') return at.toMillis();
  return Number.MAX_SAFE_INTEGER;
}

/**
 * The name to give a workspace from its accounts, or null if none fits.
 *
 * A page or organisation is the brand when there is one (LinkedIn hands back
 * a person and every page they administer from one consent); otherwise the
 * earliest-connected account. A leading `@` is dropped; the handle is otherwise
 * kept as it is, since it is how the user knows the account.
 */
export function pickWorkspaceName(accounts: AccountForNaming[]): string | null {
  const named = accounts
    .filter((a) => a.isActive === true && typeof a.accountName === 'string' && a.accountName.trim())
    .sort((a, b) => connectedMillis(a) - connectedMillis(b));
  const brand = named.find((a) => a.accountType === 'organization' || a.accountType === 'page') ?? named[0];
  if (!brand) return null;
  const name = (brand.accountName as string).trim().replace(/^@+/, '').slice(0, WORKSPACE_NAME_MAX_LENGTH).trim();
  return name && !isPlaceholderWorkspaceName(name) ? name : null;
}

/**
 * Call after an account is connected to `workspaceId`. Never throws: the
 * connection already succeeded, and a name is not worth failing it over.
 *
 * Bumps `brandVersion` like every other identity edit, so the agent's cached
 * workspace identity (`antwork:ws:<id>:brand`) is refreshed.
 */
export async function nameWorkspaceAfterAccount(workspaceId: string | null | undefined): Promise<void> {
  if (!workspaceId) return;
  try {
    const db = getAdminDb();
    const ref = db.collection('workspaces').doc(workspaceId);
    const workspace = await ref.get();
    if (!workspace.exists || !isPlaceholderWorkspaceName(workspace.get('name'))) return;

    const accounts = await db.collection('social_accounts').where('workspaceId', '==', workspaceId).get();
    const name = pickWorkspaceName(accounts.docs.map((d) => d.data() as AccountForNaming));
    if (!name) return;

    await ref.update({
      name,
      brandVersion: FieldValue.increment(1),
      updatedAt: Timestamp.now(),
    });
  } catch (error) {
    // error-reporting: log-only — best effort after a connection that already
    // succeeded; the workspace keeps its placeholder and the next connect retries.
    console.error('[workspace-naming] could not name workspace after its account', error);
  }
}
