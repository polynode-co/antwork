import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { WORKSPACE_NAME_MAX_LENGTH } from '@/lib/workspace-name-limit';

/**
 * The server-side workspace write, and the identity rules it enforces.
 *
 * Every write here bumps `brandVersion` and stamps `updatedAt`, exactly as
 * Python `update_workspace` (`agent-service/app/firestore/workspace.py`) and
 * the browser's `DatabaseService.updateWorkspace` do: host-memory caches are
 * keyed on `brandVersion`, so a write that skipped the bump would leave a
 * model drafting with yesterday's name. OAuth-connection writes are the one
 * deliberate exception and do not come through here
 * (`bump_connections_modified_at`).
 *
 * The browser keeps its own client-SDK write for now: moving the identity
 * modal onto this would mean a new authenticated route and a different save
 * path for the web app, which is not a refactor without a behaviour change.
 */

/** Fields as Firestore takes them: top-level names or dotted paths. */
export async function updateWorkspace(workspaceId: string, updates: Record<string, unknown>): Promise<void> {
  await getAdminDb()
    .collection('workspaces')
    .doc(workspaceId)
    .update({
      ...updates,
      updatedAt: Timestamp.now(),
      brandVersion: FieldValue.increment(1),
    });
}

export interface IdentityInput {
  name?: unknown;
  website?: unknown;
  logoUrl?: unknown;
}

export type IdentityValidation =
  | { ok: true; updates: { name?: string; website?: string; logoUrl?: string } }
  | { ok: false; code: 'invalid_name' | 'invalid_website' | 'invalid_logo_url'; param: string; message: string };

/** `example.com` → `https://example.com`; empty stays empty (it clears the field). Python `_with_https`. */
function withHttps(value: string): string {
  const trimmed = value.trim();
  return !trimmed || trimmed.includes('://') ? trimmed : `https://${trimmed}`;
}

/**
 * An absolute https URL with a dotted hostname, at most 2,048 characters.
 * Python `_is_https_url`: both values are fetched server-side later (logo
 * inlining), so anything else is refused before it is stored.
 */
function isHttpsUrl(value: string): boolean {
  if (value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.includes('.') && !url.hostname.endsWith('.');
  } catch {
    // error-reporting: log-only — this IS the validity predicate.
    return false;
  }
}

/**
 * The MCP `update_workspace` rules for name, website and logo, so the two
 * surfaces refuse the same input: a name is trimmed, not empty, at most 60
 * characters; a website or logo is https with a real hostname, a bare host
 * gets `https://`, and an empty string (or null) clears it.
 */
export function validateIdentity(input: IdentityInput): IdentityValidation {
  const updates: { name?: string; website?: string; logoUrl?: string } = {};

  if (input.name !== undefined) {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > WORKSPACE_NAME_MAX_LENGTH) {
      return {
        ok: false,
        code: 'invalid_name',
        param: 'name',
        message: `\`name\` must be text of 1 to ${WORKSPACE_NAME_MAX_LENGTH} characters.`,
      };
    }
    updates.name = name;
  }

  const URL_FIELDS = [
    { field: 'website', code: 'invalid_website' },
    { field: 'logoUrl', code: 'invalid_logo_url' },
  ] as const;
  for (const { field, code } of URL_FIELDS) {
    const raw = input[field];
    if (raw === undefined) continue;
    if (raw !== null && typeof raw !== 'string') {
      return { ok: false, code, param: field, message: `\`${field}\` must be an https:// URL, or empty to clear it.` };
    }
    const value = withHttps(raw ?? '');
    if (value && !isHttpsUrl(value)) {
      return { ok: false, code, param: field, message: `\`${field}\` must be an https:// URL, or empty to clear it.` };
    }
    updates[field] = value;
  }

  return { ok: true, updates };
}
