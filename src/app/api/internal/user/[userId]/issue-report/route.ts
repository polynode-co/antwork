import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { reportIssue, type IssueTrailCall } from '@/lib/issue-reports';

/**
 * POST /api/internal/user/[userId]/issue-report
 *
 * Called by the agent service (OIDC auth) for MCP `report_issue`: an AI
 * client's report of what looks like an Antwork defect. `reportIssue` in
 * `src/lib/issue-reports.ts` records it, files it in the private tracker when
 * it can, and, unless throttled, emails Iker.
 *
 * Body: { whatHappened, expected?, toolName?, postId?, workspaceId?, clientName?, clientSurface?, agentRevision?, trail? }
 * 200:  { ok, reference, emailed, groupKey, filed, message }
 * 400:  { error: 'invalid_arguments', message }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ userId: string }> }) {
  const { userId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => {
      // error-reporting: log-only — a malformed body is answered with the 400 below.
      return {};
    })) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
    const result = await reportIssue({
      userId,
      whatHappened: typeof body.whatHappened === 'string' ? body.whatHappened : '',
      expected: str(body.expected),
      toolName: str(body.toolName),
      postId: str(body.postId),
      workspaceId: str(body.workspaceId),
      clientName: str(body.clientName),
      clientSurface: str(body.clientSurface),
      agentRevision: str(body.agentRevision),
      trail: Array.isArray(body.trail) ? (body.trail as IssueTrailCall[]) : [],
    });
    if (!result.ok) {
      // error-reporting: log-only — the report had no description; report_issue returns the code to the model.
      return NextResponse.json({ error: result.code, message: result.message }, { status: 400 });
    }
    return NextResponse.json(result);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.issue_report', {
      body: { error: 'Failed to record the report.' },
    });
  }
}
