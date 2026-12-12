import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { mintConnectToken } from '@/lib/mcp-connect-token';
import { reauthUrl, resumeCheckoutUrl } from '@/lib/posts/account-guard';
import { reportServerError } from '@/lib/server-error-reporting';
import {
  readAccountProfile,
  updateAccountProfile,
  type ProfileChange,
  type ProfileRefusal,
} from '@/lib/profiles/account-profile';

/**
 * POST /api/internal/workspace/[workspaceId]/account-profile
 *
 * Called by the agent service (OIDC auth) for MCP `update_profile`:
 * `readAccountProfile` / `updateAccountProfile` in
 * `src/lib/profiles/account-profile.ts`.
 *
 * Body: { actorId, accountId, change? } — no `change` reads the profile.
 * 200:  { ok, accountId, platform, profile, editable, editElsewhere, changed? }
 * 4xx:  { error: <code>, message, platform?, fields?, editable?, chooseActiveUrl?,
 *       scopes?, reconnectUrl? } — `account_not_found`, `role_forbidden`,
 *       `account_paused`, `approval_required`, `profile_unsupported`,
 *       `profile_field_unsupported`, `invalid_profile`, `reconnect_for_profile`;
 *       502 `platform_error`.
 */
const CHANGE_KEYS = ['displayName', 'bio', 'website', 'avatarUrl', 'bannerUrl'] as const;

function changeFrom(value: unknown): ProfileChange | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const change: Record<string, unknown> = {};
  for (const key of CHANGE_KEYS) {
    if (source[key] !== undefined && source[key] !== null) change[key] = source[key];
  }
  return change as ProfileChange;
}

async function refusalBody(refusal: ProfileRefusal, actorId: string, workspaceId: string): Promise<Record<string, unknown>> {
  const { code, message, platform, fields, editable, chooseActiveUrl, scopes, reconnect } = refusal;
  const body: Record<string, unknown> = {
    error: code,
    message,
    ...(platform ? { platform } : {}),
    ...(fields ? { fields } : {}),
    ...(editable ? { editable } : {}),
    ...(chooseActiveUrl ? { chooseActiveUrl } : {}),
    ...(scopes ? { scopes } : {}),
  };
  if (!reconnect) return body;
  let token: string | null = null;
  try {
    token = mintConnectToken(actorId, workspaceId);
  } catch (error) {
    // Only an unset MCP_CONNECT_SECRET throws: our deployment, not the user's input.
    await reportServerError(error, 'profiles.reconnect_link.mint', { workspaceId });
  }
  return {
    ...body,
    accountId: reconnect.accountId,
    reconnectUrl: reauthUrl(workspaceId, actorId, reconnect.platform, reconnect.accountId, token) ?? resumeCheckoutUrl(workspaceId),
  };
}

export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await request.json()) as { actorId?: unknown; accountId?: unknown; change?: unknown };
    if (typeof body.actorId !== 'string' || !body.actorId || typeof body.accountId !== 'string' || !body.accountId) {
      // error-reporting: log-only — the agent sent no actor or account id: invalid_arguments, nothing read or changed.
      return NextResponse.json({ error: 'invalid_arguments', message: 'actorId and accountId are required.' }, { status: 400 });
    }
    const change = body.change === undefined || body.change === null ? null : changeFrom(body.change);
    if (body.change !== undefined && body.change !== null && !change) {
      // error-reporting: log-only — a malformed change from the agent, refused with a code.
      return NextResponse.json({ error: 'invalid_arguments', message: 'change must be an object.' }, { status: 400 });
    }
    const input = { workspaceId, accountId: body.accountId, actorId: body.actorId };
    const outcome = change ? await updateAccountProfile({ ...input, change }) : await readAccountProfile(input);
    if (!outcome.ok) {
      // error-reporting: log-only — a refusal with a code (role, plan, network, permission); update_profile relays it.
      return NextResponse.json(await refusalBody(outcome, body.actorId, workspaceId), { status: outcome.status });
    }
    return NextResponse.json(outcome);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.account_profile', {
      body: { error: 'Failed to read or change the profile.' },
      workspaceId,
    });
  }
}
