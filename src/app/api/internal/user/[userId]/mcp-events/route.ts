import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { listMcpEvents, subscribeMcpEvent, unsubscribeMcpEvent, type RpcAnswer } from '@/lib/routines/mcp-events';

/**
 * POST /api/internal/user/[userId]/mcp-events — the agent service's MCP
 * `events/list`, `events/subscribe` and `events/unsubscribe` for ChatGPT
 * (`src/lib/routines/mcp-events.ts`), for the OAuth user the request came in as.
 *
 * Body `{op: 'list' | 'subscribe' | 'unsubscribe', params}`. Always 200 with
 * `{result}` or `{rpcError: {code, message}}`: a refused subscription is a
 * JSON-RPC answer for the client, not a failure of this route.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ userId: string }> }) {
  const { userId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  // error-reporting: log-only — an unparseable body is answered as invalid params below.
  const body = (await request.json().catch(() => ({}))) as { op?: unknown; params?: unknown };
  const params = body.params && typeof body.params === 'object' ? (body.params as Record<string, unknown>) : {};
  try {
    let answer: RpcAnswer;
    if (body.op === 'list') answer = listMcpEvents();
    else if (body.op === 'subscribe') answer = await subscribeMcpEvent(userId, params);
    else if (body.op === 'unsubscribe') answer = await unsubscribeMcpEvent(userId, params);
    else answer = { rpcError: { code: -32601, message: 'Unknown events method.' } };
    return NextResponse.json(answer);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.mcp_events', { userId, op: String(body.op) });
  }
}
