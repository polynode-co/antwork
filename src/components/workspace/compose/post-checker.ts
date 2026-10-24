import type { DraftAssessment } from '@/lib/posts/post-readiness'
import type { PublishVerdict } from '@/lib/posts/publish-verdict'
import type { WireDraft } from './draft-saver'
import { readinessState, type ReadinessTarget, type ServerReadiness } from './server-readiness'

/**
 * The composer's live check: the post on screen, sent to the read-only
 * `/api/posts/check` once the user pauses, so the validation bar has the
 * engine's verdict without a save (typing does not save).
 *
 * - **Debounced.** `request` is called on every change to the text, media,
 *   accounts or options; the check goes out `debounceMs` after the last one.
 * - **Never the same state twice.** A state already sent (in flight or
 *   answered), or one the page already holds an answer for, sends nothing.
 *   Only the account, content and options count, as in `readinessState`.
 * - **Newest wins.** Each check carries a sequence number; sending a newer one
 *   aborts the older one, and an answer that is not for the newest check sent
 *   is dropped. Aborting is safe: the route writes nothing.
 * - **Failures say nothing.** A network error, a 429 or a 5xx leaves the bar
 *   without a verdict until the next change; the route reports its own 5xx,
 *   and the send refuses for itself whatever the bar showed.
 *
 * No React in here, so the queue is tested with a fake fetch and fake timers.
 */

export interface CheckAnswer {
  accountId: string
  /** The draft this answer judged, as sent. */
  draft: WireDraft
  readiness: ServerReadiness
}

export interface PostCheckerOptions {
  getToken: () => Promise<string>
  fetchImpl?: typeof fetch
  debounceMs?: number
  setTimer?: (run: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
  /** The newest check's answers, one per account the route judged. */
  onAnswers: (answers: CheckAnswer[]) => void
}

export const CHECK_DEBOUNCE_MS = 600

interface RouteResult {
  accountId?: string
  readiness?: DraftAssessment | null
  publish?: PublishVerdict | null
}

/** The identity of a check: which workspace, and every target's state. */
export function checkKey(workspaceId: string, targets: readonly ReadinessTarget[]): string {
  return JSON.stringify([workspaceId, targets.map((t) => readinessState(t.draft))])
}

export function createPostChecker(options: PostCheckerOptions) {
  const fetchImpl = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args))
  const debounceMs = options.debounceMs ?? CHECK_DEBOUNCE_MS
  const setTimer = options.setTimer ?? ((run: () => void, ms: number) => setTimeout(run, ms))
  const clearTimer = options.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))

  let timer: unknown = null
  let inFlight: AbortController | null = null
  /** The state last sent or already answered: asking for it again sends nothing. */
  let lastKey: string | null = null
  let seq = 0
  let sent = 0

  function stopTimer() {
    if (timer !== null) clearTimer(timer)
    timer = null
  }

  async function send(id: number, key: string, workspaceId: string, targets: ReadinessTarget[]) {
    inFlight?.abort()
    const controller = new AbortController()
    inFlight = controller
    sent += 1
    const forget = () => {
      // Lets the same state be asked again on the next change back to it.
      if (id === seq && lastKey === key) lastKey = null
    }
    let res: Response
    try {
      const token = await options.getToken()
      res = await fetchImpl('/api/posts/check', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ workspaceId, drafts: targets.map((t) => t.draft) }),
      })
    } catch {
      // error-reporting: log-only — aborted for a newer check, or offline; the
      // bar shows no verdict and the send refuses for itself.
      forget()
      return
    } finally {
      if (inFlight === controller) inFlight = null
    }
    if (id !== seq) return
    if (!res.ok) {
      // The route's verdict (a 4xx) or its own reported 5xx; nothing to show.
      forget()
      return
    }
    // error-reporting: log-only — an unreadable body is "no verdict", as above
    const body = (await res.json().catch(() => null)) as { results?: RouteResult[] } | null
    if (id !== seq) return
    const byAccount = new Map(targets.map((t) => [t.accountId, t.draft]))
    const answers: CheckAnswer[] = []
    for (const result of body?.results ?? []) {
      const draft = result.accountId ? byAccount.get(result.accountId) : undefined
      if (!draft || !result.readiness || !result.accountId) continue
      answers.push({
        accountId: result.accountId,
        draft,
        readiness: { ...result.readiness, publish: result.publish ?? null },
      })
    }
    if (answers.length) options.onAnswers(answers)
  }

  /**
   * The composer's state changed. `answered`: the page already holds an
   * answer for exactly this state (a draft save's, say), so none is sent. A
   * function is asked again when the debounce ends, so a save answered in the
   * meantime (the silent save after a media change) spares the check.
   */
  function request(
    workspaceId: string,
    targets: readonly ReadinessTarget[],
    opts: { answered?: boolean | (() => boolean) } = {},
  ) {
    const live = targets.filter((t) => Boolean(t.accountId))
    if (live.length === 0) return cancel()
    const key = checkKey(workspaceId, live)
    if (key === lastKey) return
    stopTimer()
    // A newer state: whatever is in flight answers for an older one.
    seq += 1
    inFlight?.abort()
    lastKey = key
    const answered = () => (typeof opts.answered === 'function' ? opts.answered() : Boolean(opts.answered))
    if (answered()) return
    const id = seq
    timer = setTimer(() => {
      timer = null
      if (answered()) return
      void send(id, key, workspaceId, [...live])
    }, debounceMs)
  }

  /** Nothing to check (no account, uploads pending, the page closing). */
  function cancel() {
    stopTimer()
    seq += 1
    inFlight?.abort()
    lastKey = null
  }

  return { request, cancel, sentCount: () => sent }
}

export type PostChecker = ReturnType<typeof createPostChecker>
