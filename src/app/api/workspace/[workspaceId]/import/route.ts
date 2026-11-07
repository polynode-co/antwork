import { NextRequest, NextResponse } from 'next/server'
import { verifyAuthAndSubscription } from '@/lib/api-auth'
import { isWorkspaceMember } from '@/lib/workspace-access'
import { serverErrorResponse } from '@/lib/api-error'
import { IMPORT_BATCH_ROWS, importRows, readRowInput, type ImportRowInput } from '@/lib/posts/import/run'

export const dynamic = 'force-dynamic'
// Media links are fetched while the batch runs.
export const maxDuration = 300

/**
 * POST /api/workspace/[workspaceId]/import
 *
 * One batch of a queue import (`src/lib/posts/import/`): rows the browser
 * parsed from another scheduler's CSV and the user confirmed in the preview.
 * Body `{ rows: ImportRowInput[] }`, at most `IMPORT_BATCH_ROWS`. Answers a
 * result per row; a refused row is a result, not an error status.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params
  let userId: string | undefined
  try {
    const auth = await verifyAuthAndSubscription(request)
    if (auth instanceof NextResponse) return auth
    userId = auth.userId

    if (!(await isWorkspaceMember(userId, workspaceId))) {
      return NextResponse.json({ error: 'Forbidden - not a member of this workspace' }, { status: 403 })
    }

    const body = (await request.json().catch(() => {
      // error-reporting: log-only — a body that is not JSON is the caller's, answered 400 below.
      return null
    })) as { rows?: unknown } | null
    if (!body || !Array.isArray(body.rows) || body.rows.length === 0 || body.rows.length > IMPORT_BATCH_ROWS) {
      return NextResponse.json(
        { error: `Send between 1 and ${IMPORT_BATCH_ROWS} rows.`, code: 'invalid_body' },
        { status: 400 }
      )
    }
    const rows: ImportRowInput[] = []
    for (const raw of body.rows) {
      const row = readRowInput(raw)
      if (!row) return NextResponse.json({ error: 'A row is malformed.', code: 'invalid_body' }, { status: 400 })
      rows.push(row)
    }

    const results = await importRows({ ownerId: userId, workspaceId, rows })
    return NextResponse.json({ results })
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.import', { distinctId: userId, workspaceId, body: { error: 'Import failed' } })
  }
}
