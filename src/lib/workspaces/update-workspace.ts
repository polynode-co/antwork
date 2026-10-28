import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { WORKSPACE_NAME_MAX_LENGTH } from '@/lib/workspace-name-limit';
import { pyGet } from '@/lib/mcp/python-format';

/**
 * The one workspace edit: identity (name, website, logo) and settings
 * (timezone, preferred times, outbound-link tagging), the rules each field
 * must pass, and the write.
 *
 * Every surface edits a workspace through `editWorkspace`:
 * - web: `PATCH /api/workspace/[workspaceId]` (the identity modal, the
 *   in-place rename, the create modal's logo step). The browser no longer
 *   writes the workspace document; firestore.rules deny it.
 * - MCP `update_workspace`: the internal `update-workspace` route
 *.
 * - API: `PATCH /api/v1/workspaces/{id}`.
 *
 * Every write bumps `brandVersion` and stamps `updatedAt`: host-memory caches
 * are keyed on `brandVersion`, so a write that skipped the bump would leave a
 * model drafting with yesterday's name. OAuth-connection writes are the one
 * deliberate exception and do not come through here
 * (`bump_connections_modified_at` in the agent).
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
  | {
      ok: false;
      code: 'invalid_name' | 'invalid_website' | 'invalid_logo_url';
      param: string;
      message: string;
      /** `invalid_name` only: which rule failed, so MCP can keep its two sentences. */
      reason?: 'empty' | 'too_long';
    };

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
    // Counted in code points, as MCP `update_workspace` (Python `len`) always
    // has: an emoji is one character, not two UTF-16 units.
    if (!name || [...name].length > WORKSPACE_NAME_MAX_LENGTH) {
      return {
        ok: false,
        code: 'invalid_name',
        param: 'name',
        message: `\`name\` must be text of 1 to ${WORKSPACE_NAME_MAX_LENGTH} characters.`,
        reason: name ? 'too_long' : 'empty',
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

export interface WorkspaceEditInput extends IdentityInput {
  timezone?: unknown;
  preferredTimes?: unknown;
  tagOutboundLinks?: unknown;
}

/** The fields an edit takes, in the order they are checked and reported. */
export const WORKSPACE_EDIT_FIELDS = ['name', 'website', 'logoUrl', 'timezone', 'preferredTimes', 'tagOutboundLinks'] as const;

export type WorkspaceEditRefusal = {
  ok: false;
  code:
    | 'invalid_name'
    | 'invalid_website'
    | 'invalid_logo_url'
    | 'invalid_timezone'
    | 'invalid_preferred_times'
    | 'invalid_tag_outbound_links'
    | 'no_fields';
  param?: string;
  message: string;
  reason?: 'empty' | 'too_long';
  /** The offending value, where the refusal names it (a bad time, a bad zone). */
  value?: string;
};

export type WorkspaceEditValidation =
  | { ok: true; updates: Record<string, unknown>; updatedFields: string[] }
  | WorkspaceEditRefusal;

/** `HH:MM`, MCP's pattern since `update_workspace_settings`: two digits, a colon, two digits. */
const TIME_PATTERN = /^\d{2}:\d{2}$/;

/** An IANA zone this runtime knows, e.g. `Europe/Madrid`; `""` clears the setting. */
function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    // error-reporting: log-only — this IS the validity predicate.
    return false;
  }
}

/**
 * Validate an edit and turn it into Firestore field paths.
 *
 * Settings are written by dotted path (`settings.defaultPostingSchedule.timezone`),
 * never as a whole `settings` object, so an edit to one setting cannot stamp
 * a stale copy of the others. `updatedFields` uses MCP's names, in MCP's order.
 */
export function validateWorkspaceEdit(input: WorkspaceEditInput, hasOtherFields = false): WorkspaceEditValidation {
  if (!hasOtherFields && !WORKSPACE_EDIT_FIELDS.some((field) => input[field] !== undefined)) {
    return { ok: false, code: 'no_fields', message: 'No fields to update. Provide at least one parameter.' };
  }

  const identity = validateIdentity(input);
  if (!identity.ok) return identity;

  const updates: Record<string, unknown> = { ...identity.updates };
  const updatedFields: string[] = (['name', 'website', 'logoUrl'] as const).filter((f) => f in identity.updates);

  if (input.timezone !== undefined) {
    const timezone = input.timezone;
    if (typeof timezone !== 'string' || (timezone && !isTimeZone(timezone))) {
      return {
        ok: false,
        code: 'invalid_timezone',
        param: 'timezone',
        message: '`timezone` must be an IANA timezone such as "Europe/Madrid".',
        value: typeof timezone === 'string' ? timezone : String(timezone),
      };
    }
    updates['settings.defaultPostingSchedule.timezone'] = timezone;
    updatedFields.push('timezone');
  }

  if (input.preferredTimes !== undefined) {
    const times = input.preferredTimes;
    if (!Array.isArray(times)) {
      return {
        ok: false,
        code: 'invalid_preferred_times',
        param: 'preferredTimes',
        message: '`preferredTimes` must be a list of HH:MM times, e.g. ["09:00", "18:00"].',
      };
    }
    for (const time of times) {
      if (typeof time !== 'string' || !TIME_PATTERN.test(time)) {
        return {
          ok: false,
          code: 'invalid_preferred_times',
          param: 'preferredTimes',
          message: `Invalid time format '${String(time)}'. Use HH:MM (e.g. '09:00').`,
          value: String(time),
        };
      }
    }
    updates['settings.defaultPostingSchedule.preferredTimes'] = times;
    updatedFields.push('preferredTimes');
  }

  if (input.tagOutboundLinks !== undefined) {
    if (typeof input.tagOutboundLinks !== 'boolean') {
      return {
        ok: false,
        code: 'invalid_tag_outbound_links',
        param: 'tagOutboundLinks',
        message: '`tagOutboundLinks` must be true or false.',
      };
    }
    updates['settings.tagOutboundLinks'] = input.tagOutboundLinks;
    updatedFields.push('tagOutboundLinks');
  }

  return { ok: true, updates, updatedFields };
}

/**
 * The workspace as MCP shows it: identity plus the scheduling settings.
 * The shape of Python `_workspace_block` (get_post_context, update_workspace).
 */
export interface WorkspaceBlock {
  id: string;
  name: unknown;
  website: unknown;
  logoUrl: unknown;
  brandVersion: unknown;
  timezone: unknown;
  preferredTimes: unknown;
  tagOutboundLinks: boolean;
}

export function workspaceBlock(id: string, data: Record<string, unknown>): WorkspaceBlock {
  const settings = (data.settings as Record<string, unknown> | null | undefined) || {};
  const schedule = (settings.defaultPostingSchedule as Record<string, unknown> | null | undefined) || {};
  return {
    id,
    name: pyGet(data, 'name', ''),
    website: pyGet(data, 'website', ''),
    logoUrl: pyGet(data, 'logoUrl', ''),
    brandVersion: pyGet(data, 'brandVersion', 0),
    timezone: schedule.timezone || null,
    preferredTimes: schedule.preferredTimes || [],
    tagOutboundLinks: Boolean(settings.tagOutboundLinks),
  };
}

export type WorkspaceEditResult =
  | { ok: true; updatedFields: string[]; workspace: WorkspaceBlock | null; data: Record<string, unknown> | null }
  | WorkspaceEditRefusal;

/**
 * Fields only one surface may write, already checked by that surface, written
 * in the same update (the web app's `requireApproval`,
 * `approval-setting.ts`).
 */
export interface SurfaceOnlyEdit {
  updates: Record<string, unknown>;
  updatedFields: string[];
}

/**
 * Validate, write, and read the workspace back as saved.
 *
 * The caller has already checked who may edit it. `workspace` is null only
 * when the read-back finds nothing (the write itself would have thrown).
 */
export async function editWorkspace(
  workspaceId: string,
  input: WorkspaceEditInput,
  surfaceOnly?: SurfaceOnlyEdit,
): Promise<WorkspaceEditResult> {
  const hasOther = Boolean(surfaceOnly && surfaceOnly.updatedFields.length > 0);
  const edit = validateWorkspaceEdit(input, hasOther);
  if (!edit.ok) return edit;
  if (surfaceOnly) {
    Object.assign(edit.updates, surfaceOnly.updates);
    edit.updatedFields.push(...surfaceOnly.updatedFields);
  }
  await updateWorkspace(workspaceId, edit.updates);
  const snap = await getAdminDb().collection('workspaces').doc(workspaceId).get();
  const data = snap.exists ? ((snap.data() ?? {}) as Record<string, unknown>) : null;
  return {
    ok: true,
    updatedFields: edit.updatedFields,
    workspace: data ? workspaceBlock(workspaceId, data) : null,
    data,
  };
}
