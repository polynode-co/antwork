import { ApiResponseError } from '@/lib/client-failure'
import { POST_ALREADY_PUBLISHED } from '@/lib/posts/already-published'
import type { DraftAssessment } from '@/lib/posts/post-readiness'
import type { PublishVerdict } from '@/lib/posts/publish-verdict'
import type { TargetDraftPayload } from './draft-payload'

/**
 * The composer's draft saves, sent to `/api/posts/draft` one post at a time.
 *
 * - **Latest state wins.** Each post (or each new draft's request id) has one
 *   save in flight at most. A save sent while another is in flight waits, and
 *   a third replaces the second: only the newest state is sent, and every
 *   caller that was waiting gets that save's answer. An in-flight request is
 *   never aborted, because the server may already have written it, and a
 *   newer save overtaking it on the wire could land first and be overwritten
 *   by the older one.
 * - **Retries.** A network failure, a 5xx, a 408 or a 429 is retried with
 *   backoff. A newer save cuts the wait short and goes in its place. Silent
 *   saves back off for about a minute; a save the user clicked for retries
 *   twice, so the button does not spin for a minute. A save that runs out of
 *   retries is kept, resent on `retryFailed()` (the page calls it when the
 *   browser comes back online), and counted by `hasUnsaved()` (the page warns
 *   before the tab closes). The composer's own state and its local snapshot
 *   keep the text either way.
 * - **Refusals are not retried**: 404 is `gone` (deleted under the composer),
 *   any other 4xx is `refused`.
 * - **A published post is final.** Once the route answers that a post already
 *   published, `onAlreadyPublished` runs once and every later save of it gets
 *   that same refusal without a request.
 *
 * No React in here, so the queue is tested with a fake fetch and clock.
 */

/** A draft as the route takes it: the payload builder's output, time as ISO. */
export interface WireDraft {
  content: TargetDraftPayload['content'] & Record<string, unknown>
  accountId?: string
  scheduledFor: string
  platformMetadata?: Record<string, unknown>
}

export type DraftSaveRequest =
  | { kind: 'create'; workspaceId: string; requestId: string; draft: WireDraft }
  | { kind: 'update'; postId: string; draft: WireDraft }

/** The route's `awaitingSend` (`AwaitingSendOutcome`), as the composer reads it. */
export interface AwaitingSendNotice {
  sent: boolean
  status?: 'publishing' | 'scheduled' | 'pending_approval'
  reason?: 'approval_expired' | 'refused'
  message: string
  refusal?: { message?: unknown; error?: unknown }
}

export type DraftSaveResult =
  | {
      ok: true
      postId: string
      created: boolean
      readiness: DraftAssessment | null
      /** What would stop a send of this state now (`publish-verdict.ts`). */
      publish: PublishVerdict | null
      /**
       * A held ChatGPT send this save's image completed (`awaiting-media.ts`,
       * #3555): sent now, or why not. Absent when the post had none.
       */
      awaitingSend?: AwaitingSendNotice | null
    }
  | { ok: false; reason: 'gone' | 'refused' | 'unavailable'; error: Error }

export type DraftSaverStatus = 'idle' | 'saving' | 'retrying' | 'saved' | 'failed'

export interface DraftSaverOptions {
  getToken: () => Promise<string>
  fetchImpl?: typeof fetch
  /** Resolves after `ms`, or as soon as `signal` aborts. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  /** Waits between attempts for silent saves. */
  backgroundDelays?: readonly number[]
  /** Waits between attempts for a save the user clicked. */
  interactiveDelays?: readonly number[]
  onStatus?: (status: DraftSaverStatus) => void
  /**
   * Every save that landed, with the state it sent: the newest one, when a
   * burst was coalesced. The composer keeps the readiness the server returned
   * for that state (`server-readiness.ts`).
   */
  onSaved?: (req: DraftSaveRequest, result: Extract<DraftSaveResult, { ok: true }>) => void
  /** The first save refused because its post already published (#519). */
  onAlreadyPublished?: (req: DraftSaveRequest) => void
}

export const BACKGROUND_DELAYS = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000] as const
export const INTERACTIVE_DELAYS = [500, 1_500] as const

/** `buildTargetDraftPayload`'s output, as the route takes it. */
export function toWireDraft(payload: TargetDraftPayload): WireDraft {
  return {
    content: payload.content,
    ...(payload.accountId ? { accountId: payload.accountId } : {}),
    scheduledFor: payload.scheduledFor.toISOString(),
    ...(payload.platformMetadata ? { platformMetadata: payload.platformMetadata } : {}),
  }
}

/** A fresh id for a new draft's first save; reused by every retry of it. */
export function newDraftRequestId(): string {
  const uuid = globalThis.crypto?.randomUUID?.()
  return uuid ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

const keyOf = (req: DraftSaveRequest) =>
  req.kind === 'create' ? `create:${req.requestId}` : `update:${req.postId}`

interface Job {
  req: DraftSaveRequest
  interactive: boolean
  waiters: Array<(result: DraftSaveResult) => void>
}

interface Slot {
  running: boolean
  retrying: boolean
  next: Job | null
  /** The newest state, when its save ran out of retries. */
  stranded: DraftSaveRequest | null
  /** The route's refusal, once it said the post already published. */
  published: DraftSaveResult | null
  wake: AbortController | null
}

/** Worth another try; `error` is what the last attempt failed with. */
interface Retry {
  retry: true
  error: Error
}

const defaultSleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    const id = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(id)
      resolve()
    }, { once: true })
  })

export function createDraftSaver(options: DraftSaverOptions) {
  const fetchImpl = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args))
  const sleep = options.sleep ?? defaultSleep
  const backgroundDelays = options.backgroundDelays ?? BACKGROUND_DELAYS
  const interactiveDelays = options.interactiveDelays ?? INTERACTIVE_DELAYS
  const slots = new Map<string, Slot>()
  let lastStatus: DraftSaverStatus = 'idle'
  let everSaved = false

  function computeStatus(): DraftSaverStatus {
    const all = Array.from(slots.values())
    if (all.some((s) => s.running && s.retrying)) return 'retrying'
    if (all.some((s) => s.running)) return 'saving'
    if (all.some((s) => s.stranded)) return 'failed'
    return everSaved ? 'saved' : 'idle'
  }

  function publish() {
    const status = computeStatus()
    if (status === lastStatus) return
    lastStatus = status
    options.onStatus?.(status)
  }

  async function attempt(req: DraftSaveRequest): Promise<DraftSaveResult | Retry> {
    let res: Response
    try {
      const token = await options.getToken()
      res = await fetchImpl('/api/posts/draft', {
        method: req.kind === 'create' ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(
          req.kind === 'create'
            ? { workspaceId: req.workspaceId, requestId: req.requestId, draft: req.draft }
            : { postId: req.postId, draft: req.draft },
        ),
      })
    } catch (error) {
      // error-reporting: log-only — no verdict reached us (offline, a dropped
      // connection); the save is retried and, failing that, kept. The error
      // is handed on as is, so the caller's classifier sees a network failure.
      return { retry: true, error: error instanceof Error ? error : new Error(String(error)) }
    }
    if (res.status >= 500 || res.status === 408 || res.status === 429) {
      // The route reported its own 5xx; this is its verdict, not a new defect.
      return { retry: true, error: new ApiResponseError(`Failed to save draft (${res.status})`, res.status) }
    }
    // error-reporting: log-only — an unparseable body still has its status
    const body = (await res.json().catch(() => ({}))) as {
      postId?: string
      created?: boolean
      readiness?: DraftAssessment | null
      publish?: PublishVerdict | null
      awaitingSend?: AwaitingSendNotice | null
      error?: string
      code?: string
    }
    if (res.ok && typeof body.postId === 'string') {
      return {
        ok: true,
        postId: body.postId,
        created: Boolean(body.created),
        readiness: body.readiness ?? null,
        publish: body.publish ?? null,
        ...(body.awaitingSend ? { awaitingSend: body.awaitingSend } : {}),
      }
    }
    const error = new ApiResponseError(
      body.error || `Failed to save draft (${res.status})`,
      res.status,
      body.error,
      body.code,
    )
    return { ok: false, reason: res.status === 404 ? 'gone' : 'refused', error }
  }

  async function drain(slot: Slot) {
    slot.running = true
    publish()
    while (slot.next) {
      const job = slot.next
      slot.next = null
      slot.stranded = null
      const delays = job.interactive ? interactiveDelays : backgroundDelays
      let result: DraftSaveResult | null = null
      for (let i = 0; ; i++) {
        const outcome = slot.published ?? await attempt(job.req)
        if (!('retry' in outcome)) {
          result = outcome
          break
        }
        // A newer state is waiting: send that instead of this one again.
        if (slot.next) break
        if (i >= delays.length) {
          result = { ok: false, reason: 'unavailable', error: outcome.error }
          slot.stranded = job.req
          break
        }
        slot.retrying = true
        publish()
        slot.wake = new AbortController()
        await sleep(delays[i], slot.wake.signal)
        slot.wake = null
        slot.retrying = false
        publish()
        if (slot.next) break
      }
      if (!result) {
        // Superseded: whoever waited on this state waits on the newer one,
        // which contains it.
        const newer = slot.next as Job | null
        if (newer) {
          newer.waiters.unshift(...job.waiters)
          newer.interactive = newer.interactive || job.interactive
        }
        continue
      }
      if (result.ok) {
        everSaved = true
        options.onSaved?.(job.req, result)
      } else if (!slot.published && result.error instanceof ApiResponseError && result.error.code === POST_ALREADY_PUBLISHED) {
        slot.published = result
        options.onAlreadyPublished?.(job.req)
      }
      for (const resolve of job.waiters) resolve(result)
    }
    slot.running = false
    publish()
  }

  function save(req: DraftSaveRequest, opts: { interactive?: boolean } = {}): Promise<DraftSaveResult> {
    const key = keyOf(req)
    let slot = slots.get(key)
    if (!slot) {
      slot = { running: false, retrying: false, next: null, stranded: null, published: null, wake: null }
      slots.set(key, slot)
    }
    return new Promise<DraftSaveResult>((resolve) => {
      const s = slot as Slot
      const interactive = Boolean(opts.interactive)
      if (s.next) {
        // Replaced: the queued state is older than this one and never sent.
        s.next.req = req
        s.next.interactive = s.next.interactive || interactive
        s.next.waiters.push(resolve)
      } else {
        s.next = { req, interactive, waiters: [resolve] }
      }
      s.stranded = null
      // Cut a backoff wait short: the newer state goes now.
      s.wake?.abort()
      if (!s.running) void drain(s)
    })
  }

  /** Resend every save that ran out of retries (the browser is back online). */
  function retryFailed() {
    for (const slot of Array.from(slots.values())) {
      if (slot.stranded && !slot.running && !slot.next) {
        slot.next = { req: slot.stranded, interactive: false, waiters: [] }
        void drain(slot)
      }
    }
  }

  /** Something typed is not on the server yet: in flight, queued, or failed. */
  function hasUnsaved() {
    return Array.from(slots.values()).some((s) => s.running || s.next || s.stranded)
  }

  return { save, retryFailed, hasUnsaved, status: () => lastStatus }
}

export type DraftSaver = ReturnType<typeof createDraftSaver>
