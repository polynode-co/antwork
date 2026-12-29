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
 *
 * Where git owns more than the copy, the same run writes it: a workflow's
 * trigger and mask (`workflow`), and the steps between trigger and email with
 * every edge (`graph`).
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
  /** The From display name (`SENDER_NAMES`); the address is left as PostHog has it. */
  fromName: string
  /** The workflow's trigger and mask, when git owns them (`LifecycleEmail.workflow`). */
  workflow?: SyncWorkflow
  /** The steps between trigger and email, and every edge, when git owns them (`LifecycleEmail.graph`). */
  graph?: SyncGraph
}

/** Mirrors `LifecycleGraph` in `./lifecycle/types`. */
export interface SyncGraph {
  steps: Array<{ id: string; type: string; name: string; description: string; config: Record<string, unknown> }>
  edges: FlowEdge[]
}
interface FlowEdge {
  from: string
  to: string
  type: string
  index?: number
}

/** Mirrors `LifecycleWorkflow` in `./lifecycle/types` (this file imports nothing). */
export interface SyncWorkflow {
  trigger: { type: string; filters: TriggerFilters }
  trigger_masking: { hash: string; ttl: number; threshold: number | null } | null
}
interface TriggerFilters {
  events?: Array<{ id: string; name?: string; type?: string; properties?: unknown[] }>
  source?: string
  /** Filters on the person. */
  properties?: unknown[]
  filter_test_accounts?: boolean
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

interface StepEmail {
  design?: Design
  from?: { name?: string; email?: string }
  subject?: string
  preheader?: string
  text?: string
}
interface FlowAction {
  id: string
  type?: string
  name?: string
  description?: string
  config?: { inputs?: { email?: { value?: StepEmail } } } & Record<string, unknown>
}
interface Flow {
  status?: string
  draft?: { actions?: FlowAction[]; edges?: FlowEdge[] } | null
  edges?: FlowEdge[]
  updated_at?: string
  trigger?: { type?: string; filters?: TriggerFilters } | null
  trigger_masking?: { hash?: string; ttl?: number | null; threshold?: number | null } | null
  actions?: FlowAction[]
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
  if (live.from?.name !== expected.fromName) problems.push('sender name differs')
  if (live.subject !== expected.subject) problems.push('subject differs')
  if (live.text !== expected.text) problems.push('text differs')
  if (live.preheader !== expected.preheader) problems.push('preheader differs')
  return problems
}

/** A trigger's event filters with what PostHog adds on save (`order`, bytecode) left out, comparable as JSON. */
function triggerShape(filters: TriggerFilters | undefined): string {
  const events = (filters?.events ?? [])
    .map((e) => ({ id: e.id, properties: e.properties ?? [] }))
    .sort((a, b) => a.id.localeCompare(b.id))
  return JSON.stringify({ events, filter_test_accounts: filters?.filter_test_accounts ?? false })
}

/** What differs between the repo's trigger and mask and the workflow's. */
export function compareWorkflow(expected: SyncWorkflow, live: Flow): string[] {
  const problems: string[] = []
  if (triggerShape(live.trigger?.filters) !== triggerShape(expected.trigger.filters)) problems.push('trigger differs')
  // Only where the repo lists them: a workflow it says nothing about keeps its own.
  const people = expected.trigger.filters.properties
  if (people && canonical(people) !== canonical(live.trigger?.filters?.properties ?? [])) problems.push('person filters differ')
  const mask = live.trigger_masking ?? null
  const want = expected.trigger_masking
  const same =
    want === null
      ? mask === null
      : mask !== null && mask.hash === want.hash && mask.ttl === want.ttl && (mask.threshold ?? null) === want.threshold
  if (!same) problems.push('trigger mask differs')
  return problems
}

/** A value with what PostHog adds on save (compiled bytecode, `order`) left out, and an empty filter list as none. */
function uncompiled(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(uncompiled)
  if (value === null || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, v] of Object.entries(value)) {
    if (key === 'bytecode' || key === 'bytecode_contract' || key === 'order' || v === undefined) continue
    if (key === 'properties' && Array.isArray(v) && v.length === 0) continue
    out[key] = uncompiled(v)
  }
  return out
}

/** Object keys in one order, so two shapes compare as JSON whatever order they were written in. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]]))
      : v
  )
}

const stepShape = (s: FlowAction | SyncGraph['steps'][number]) =>
  canonical(uncompiled({ id: s.id, type: s.type, name: s.name ?? '', description: s.description ?? '', config: s.config ?? null }))

const edgeShapes = (edges: readonly FlowEdge[]) =>
  edges.map((e) => canonical({ from: e.from, to: e.to, type: e.type, index: e.index ?? null })).sort()

/**
 * What differs between the repo's graph and the workflow's. The trigger and
 * the email step are not part of it: each has its own owner.
 */
export function compareGraph(expected: SyncGraph, live: Flow, emailStepId: string): string[] {
  const problems: string[] = []
  const owned = new Map(expected.steps.map((s) => [s.id, s]))
  const liveSteps = (live.actions ?? []).filter((a) => a.type !== 'trigger' && a.id !== emailStepId)
  const liveIds = new Set(liveSteps.map((a) => a.id))
  for (const step of expected.steps) {
    if (!liveIds.has(step.id)) problems.push(`step "${step.id}" missing`)
  }
  for (const step of liveSteps) {
    const want = owned.get(step.id)
    if (!want) problems.push(`step "${step.id}" is not in the repo`)
    else if (stepShape(step) !== stepShape(want)) problems.push(`step "${step.id}" differs`)
  }
  if (canonical(edgeShapes(live.edges ?? [])) !== canonical(edgeShapes(expected.edges))) problems.push('edges differ')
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
  const emailProblems = compareEmail(email, live)
  const workflowProblems = email.workflow ? compareWorkflow(email.workflow, flow) : []
  const graphProblems = email.graph ? compareGraph(email.graph, flow, target.actionId as string) : []
  const problems = [...emailProblems, ...workflowProblems, ...graphProblems]
  if (problems.length === 0) return { key, status: 'in_sync', problems }
  if (!apply) return { key, status: 'drifted', problems }

  // Someone is mid-edit in PostHog. Patching would compose with their draft
  // and publishing would ship it, so leave the workflow alone and say so.
  if (flow.draft) {
    return { key, status: 'error', problems: [...problems, 'workflow has an unpublished draft; not touching it'] }
  }

  if (emailProblems.length > 0) {
    await api.patch(`${path}actions/${target.actionId}/email/`, {
      base_updated_at: flow.updated_at,
      operations: designOperations(live.design, email.html),
      email_patch: {
        subject: email.subject,
        preheader: email.preheader,
        text: email.text,
        from: { name: email.fromName },
      },
    })
  }

  // The trigger is the `trigger` step's config (PostHog derives the
  // top-level `trigger` from it), so the whole step list goes back with only
  // what git owns changed. Read after the email write, and from the draft when
  // that write staged one, so the list carries the new copy, not the old.
  const writeTrigger = Boolean(email.workflow) && workflowProblems.length > 0
  const writeGraph = Boolean(email.graph) && graphProblems.length > 0
  if (writeTrigger || writeGraph) {
    const current = (await api.get(path)) as Flow
    let steps = current.draft?.actions ?? current.actions ?? []
    if (!steps.some((a) => a.type === 'trigger')) throw new Error('workflow has no trigger step')
    if (writeTrigger) steps = steps.map((a) => (a.type === 'trigger' ? { ...a, config: email.workflow!.trigger } : a))
    if (writeGraph) {
      // Git owns every step but these two, so the rest is the repo's list.
      // Removing a step people may be parked on is a release someone
      // watches, so a write that would drop one writes nothing: the edit on
      // an active workflow can land live, before any publish preview.
      const trigger = steps.find((a) => a.type === 'trigger')!
      const emailStep = steps.find((a) => a.id === target.actionId)
      if (!emailStep) throw new Error(`workflow has no step "${target.actionId}"; it was renamed or removed`)
      const kept = new Set(email.graph!.steps.map((s) => s.id))
      const dropped = steps.filter((a) => a.type !== 'trigger' && a.id !== target.actionId && !kept.has(a.id)).map((a) => a.id)
      if (dropped.length > 0) {
        return { key, status: 'error', problems: [...problems, `graph would remove ${dropped.join(', ')}; remove by hand, then sync`] }
      }
      steps = [trigger, ...email.graph!.steps.map((s) => ({ ...s, filters: null, on_error: null, output_variable: null })), emailStep]
    }
    await api.patch(path, {
      ...(writeTrigger ? { trigger_masking: email.workflow!.trigger_masking } : {}),
      actions: steps,
      ...(writeGraph ? { edges: email.graph!.edges } : {}),
    })
  }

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
