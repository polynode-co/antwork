/**
 * Keep the lifecycle emails PostHog sends identical to the ones in this repo.
 *
 * Git is the only writer. The prd deploy calls `syncLifecycleEmails` with
 * `apply: true` once the new revision is serving (so the logos and links the
 * new copy points at already exist), which also overwrites any edit made in
 * PostHog's editor since the last deploy.
 *
 * Run by `scripts/sync-posthog-email-templates.mjs` in a bare `node:24` step,
 * so it is written for Node's built-in type stripping: erasable syntax only,
 * no imports, no path aliases.
 *
 * Why patching is safe here, when a hand-rolled PATCH of a design is not: every
 * one of these emails is ONE Unlayer `html` block holding the whole message.
 * The step-email endpoint applies design operations and re-renders the sent
 * HTML from the result server-side, so writing that one block keeps the design
 * and what goes out in step by construction.
 */

export interface SyncTarget {
  kind: 'unpublished' | 'messaging_template' | 'hog_flow_action'
  id?: string
  actionId?: string
}

export interface SyncEmail {
  key: string
  target: SyncTarget
  subject: string
  preheader: string
  html: string
  text: string
}

export interface PostHogApi {
  get(path: string): Promise<unknown>
  patch(path: string, body: unknown): Promise<unknown>
  post(path: string, body: unknown): Promise<unknown>
}

/** The parts of PostHog's shapes this reads. Everything else passes through untouched. */
interface DesignContent {
  id: string
  type: string
  values?: { html?: string }
}
interface Design {
  body?: {
    rows?: Array<{ id: string; columns?: Array<{ contents?: DesignContent[] }> }>
    values?: { backgroundColor?: string }
  }
}

/**
 * The editor body's own background, outside our html block. Never set by the
 * repo before 2026-10-14, so each step kept whatever the PostHog editor gave
 * it: cream (#F0ECE3) on some, grey (#F7F8F9) on others, as a band around the
 * white message. Git owns it now, like the html.
 */
export const EMAIL_BODY_BACKGROUND = '#ffffff'

/**
 * The sender name on every lifecycle email. Owned by git like the html: it was
 * "Iker from Antwork", set by hand per step in the PostHog editor. The address
 * and integration stay as PostHog has them; only the name is patched (deep
 * merge). Keep in step with `EmailService.fromEmail` for transactional mail.
 */
export const EMAIL_FROM_NAME = 'Iker @ antwork 🐜'
interface StepEmail {
  design?: Design
  from?: { name?: string; email?: string }
  subject?: string
  preheader?: string
  text?: string
}
interface Flow {
  status?: string
  draft?: unknown
  updated_at?: string
  actions?: Array<{ id: string; config?: { inputs?: { email?: { value?: StepEmail } } } }>
}
interface PublishPreview {
  confirm_token?: string
  impact?: { deleted_steps?: unknown[]; empty_variables?: unknown[]; schedule_conflicts?: unknown[] } | null
}

export type SyncStatus =
  | 'in_sync'
  | 'drifted'
  | 'updated'
  | 'unpublished'
  | 'library_only'
  | 'error'

export interface SyncResult {
  key: string
  status: SyncStatus
  problems: string[]
}

/** The `html` content blocks of an Unlayer design, with their ids. */
export function htmlBlocks(design: Design | undefined): Array<{ id: string; html: string }> {
  const blocks: Array<{ id: string; html: string }> = []
  for (const row of design?.body?.rows ?? []) {
    for (const column of row.columns ?? []) {
      for (const content of column.contents ?? []) {
        if (content.type === 'html') blocks.push({ id: content.id, html: content.values?.html ?? '' })
      }
    }
  }
  return blocks
}

/** What differs between the repo's email and a workflow step's email value. */
export function compareEmail(expected: SyncEmail, live: StepEmail): string[] {
  const problems: string[] = []
  const blocks = htmlBlocks(live.design)
  if (blocks.length !== 1) {
    problems.push(`design holds ${blocks.length} html blocks, expected 1 (edited in the visual builder)`)
  } else if (blocks[0].html !== expected.html) {
    problems.push('html differs')
  }
  if ((live.design?.body?.values?.backgroundColor ?? '').toLowerCase() !== EMAIL_BODY_BACKGROUND) {
    problems.push('body background differs')
  }
  if (live.from?.name !== EMAIL_FROM_NAME) problems.push('sender name differs')
  if (live.subject !== expected.subject) problems.push('subject differs')
  if (live.text !== expected.text) problems.push('text differs')
  if (live.preheader !== expected.preheader) problems.push('preheader differs')
  return problems
}

/**
 * The design operations that make the step's design the repo's single block.
 *
 * One block already there: overwrite its html. Anything else means someone
 * rebuilt it in the visual editor, and git wins: every row goes and one row
 * holding the repo's block takes its place.
 */
export function designOperations(design: Design | undefined, html: string): unknown[] {
  const background = { op: 'update_body', patch: { values: { backgroundColor: EMAIL_BODY_BACKGROUND } } }
  const blocks = htmlBlocks(design)
  if (blocks.length === 1) {
    return [{ op: 'update_content', id: blocks[0].id, patch: { values: { html } } }, background]
  }
  const rows = design?.body?.rows ?? []
  return [
    ...rows.map((row) => ({ op: 'remove_row', id: row.id })),
    {
      op: 'add_row',
      row: { cells: [1], columns: [{ contents: [{ type: 'html', values: { html } }], values: {} }], values: {} },
    },
    background,
  ]
}

function stepEmail(flow: Flow, actionId: string): StepEmail {
  const action = (flow.actions ?? []).find((a) => a.id === actionId)
  if (!action) throw new Error(`workflow has no step "${actionId}"; it was renamed or removed`)
  return action.config?.inputs?.email?.value ?? {}
}

/**
 * A publish that only changes email content deletes no step and orphans no
 * variable. Anything else means the staged draft holds more than this sync
 * wrote, and confirming it would ship someone's unfinished graph edit.
 */
function contentOnly(impact: PublishPreview['impact']): boolean {
  return (
    (impact?.deleted_steps ?? []).length === 0 &&
    (impact?.empty_variables ?? []).length === 0 &&
    (impact?.schedule_conflicts ?? []).length === 0
  )
}

async function syncOne(api: PostHogApi, email: SyncEmail, apply: boolean): Promise<SyncResult> {
  const { key, target } = email
  if (target.kind === 'unpublished') return { key, status: 'unpublished', problems: [] }
  if (target.kind === 'messaging_template') {
    // A library template sends nothing; the workflow step that does is the
    // target to point this email at.
    return { key, status: 'library_only', problems: ['targets a library template, which sends nothing'] }
  }

  const path = `/hog_flows/${target.id}/`
  const flow = (await api.get(path)) as Flow
  const live = stepEmail(flow, target.actionId as string)
  const problems = compareEmail(email, live)
  if (problems.length === 0) return { key, status: 'in_sync', problems }
  if (!apply) return { key, status: 'drifted', problems }

  // Someone is mid-edit in PostHog. Patching would compose with their draft
  // and publishing would ship it, so leave the workflow alone and say so.
  if (flow.draft) {
    return { key, status: 'error', problems: [...problems, 'workflow has an unpublished draft; not touching it'] }
  }

  await api.patch(`${path}actions/${target.actionId}/email/`, {
    base_updated_at: flow.updated_at,
    operations: designOperations(live.design, email.html),
    email_patch: {
      subject: email.subject,
      preheader: email.preheader,
      text: email.text,
      from: { name: EMAIL_FROM_NAME },
    },
  })

  // The step-email endpoint can stage a draft or write the live workflow
  // directly. The first prd run (2026-10-09) found every active workflow
  // edited in place, so publish only when the edit left a draft behind:
  // posting publish with nothing staged is a 400, which read as every email
  // failing when all of them had landed.
  const after = (await api.get(path)) as Flow
  if (after.draft) {
    const preview = (await api.post(`${path}publish/`, {})) as PublishPreview
    if (!contentOnly(preview.impact)) {
      return { key, status: 'error', problems: [...problems, 'publish preview showed more than a content change; left as a draft'] }
    }
    await api.post(`${path}publish/`, { confirm: true, confirm_token: preview.confirm_token })
  }
  return { key, status: 'updated', problems }
}

/** Check (or, with `apply`, push) every email. One failure never stops the rest. */
export async function syncLifecycleEmails(
  emails: readonly SyncEmail[],
  api: PostHogApi,
  { apply }: { apply: boolean }
): Promise<SyncResult[]> {
  const results: SyncResult[] = []
  for (const email of emails) {
    try {
      results.push(await syncOne(api, email, apply))
    } catch (error) {
      // error-reporting: log-only — returned as an `error` result, which the deploy step prints.
      results.push({
        key: email.key,
        status: 'error',
        problems: [error instanceof Error ? error.message : String(error)],
      })
    }
  }
  return results
}

/** A `fetch`-backed client for one PostHog project. */
export function postHogApi({ host, projectId, key }: { host: string; projectId: string; key: string }): PostHogApi {
  const base = `${host.replace(/\/$/, '')}/api/projects/${projectId}`
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 300)
      throw new Error(`${method} ${path} → ${res.status} ${detail}`)
    }
    return res.json()
  }
  return {
    get: (path) => call('GET', path),
    patch: (path, body) => call('PATCH', path, body),
    post: (path, body) => call('POST', path, body),
  }
}
