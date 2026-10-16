/**
 * Rendering for `whoami`'s human output.
 *
 * Its own module rather than a function in `index.ts`, which has a shebang and
 * calls `main()` at import time — a test that imported it would run the CLI.
 *
 * `antwork whoami` reads the `list_workspaces` tool (the server's `whoami`
 * tool was folded into it on 2026-10-16): the profile, plan and quota arrive
 * under `account`, beside `workspaces` and `activeWorkspace`. `whoamiPayload`
 * flattens that back into the shape this command has always printed, so
 * `--json` keeps its fields. Every field is defined in
 * `agent-service/app/mcp/server.py`. Both bugs this file exists to fix were
 * the same mistake: the CLI guessed a shape the server never sent, and because
 * every read was optional-chained, the guess failed silently rather than
 * loudly. Keep the shape assertions in `cli.test.ts` pinned to that payload.
 */

interface Quota {
  used?: unknown
  limit?: unknown
  unlimited?: unknown
  usageUnavailable?: unknown
}

/** `""` is what the server sends for an absent string, so `??` is not enough. */
function present(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function label(text: string, value: string): string {
  return `${text.padEnd(15)}${value}`
}

/**
 * The posting line.
 *
 * The old code read `quota.used` / `quota.limit`. The payload nests them one
 * level deeper, under `quota.posts`, so both were `undefined` and the defaults
 * took over: every user saw "0 / unlimited this cycle" regardless of plan or
 * usage. It read correctly only on an account that really was unlimited and
 * really had used nothing, which is exactly the account it was tested on.
 */
function postsLine(posts: Quota): string | null {
  const limit = typeof posts.limit === 'number' ? posts.limit : null
  const used = typeof posts.used === 'number' ? posts.used : null

  // The server sets this when the usage index is unavailable, and says plainly
  // that `used` is not a real count. Printing it anyway would report zero usage
  // as fact — the one number a user would act on without checking.
  if (posts.usageUnavailable === true) {
    return limit === null ? 'usage unavailable' : `usage unavailable (limit ${limit})`
  }

  if (posts.unlimited === true || limit === null) {
    return used === null ? 'no limit on this plan' : `${used} this cycle, no limit`
  }
  return `${used ?? 0} / ${limit} this cycle`
}

/**
 * `list_workspaces` → the flat `whoami` shape: the account's own fields, the
 * default workspace id, and the workspace this session resolves to by name.
 */
export function whoamiPayload(listed: Record<string, unknown>): Record<string, unknown> {
  const account = (listed.account as Record<string, unknown> | undefined) ?? {}
  const workspaces = Array.isArray(listed.workspaces) ? (listed.workspaces as Record<string, unknown>[]) : []
  const active = listed.activeWorkspace as Record<string, unknown> | undefined
  const fallback =
    workspaces.find((w) => w.isDefault === true) ?? (workspaces.length === 1 ? workspaces[0] : undefined)
  const workspace = present(active?.name) ? active : fallback
  return {
    ...account,
    defaultWorkspaceId: listed.defaultWorkspaceId ?? null,
    ...(workspace ? { defaultWorkspace: { id: workspace.id, name: workspace.name } } : {}),
    workspaceCount: workspaces.length,
  }
}

export function formatWhoami(me: Record<string, unknown>): string {
  const lines = [
    label('Signed in as', present(me.email) ?? present(me.userId) ?? 'unknown'),
    label('Plan', present(me.plan) ?? 'unknown'),
  ]

  // The resolved workspace's name when there is one (a single workspace, or a
  // default), else the bare `defaultWorkspaceId`.
  const workspace = me.defaultWorkspace as Record<string, unknown> | undefined
  const workspaceName = present(workspace?.name) ?? present(me.defaultWorkspaceId)
  if (workspaceName) lines.push(label('Workspace', workspaceName))

  const quota = me.quota as Record<string, unknown> | undefined
  const posts = quota?.posts as Quota | undefined
  if (posts) {
    const line = postsLine(posts)
    if (line) lines.push(label('Posts', line))
  }

  return lines.join('\n')
}
