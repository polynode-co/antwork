import type { User } from 'firebase/auth'
import type { TrialBannerData, TrialEndedData } from '@/components/billing/trial-ending-banner'

/**
 * The browser's read of `/api/billing/trial-status` (the trial countdown, the
 * review card, what Free keeps after), its per-tab cache, and the read started
 * early. Kept apart from `TrialEndingBanner` so the signed-in app's shell can
 * start the read without loading the banner.
 */
export interface TrialStatusData {
  trial: TrialBannerData | null
  ended: TrialEndedData | null
}

/** One read per ten minutes per tab: the counts move only when the user schedules. */
const CACHE_MS = 10 * 60_000
export const trialCacheKey = (uid: string) => `antwork:trial-banner:${uid}`
export const CONNECTED_KEY = 'antwork:account-connected-at'

/** When an account was last connected in this tab (`noteAccountConnected`), 0 for never. */
export function connectedAt(): number {
  try {
    return Number(window.sessionStorage.getItem(CONNECTED_KEY) ?? 0)
  } catch {
    // error-reporting: log-only — storage blocked; no connect is known.
    return 0
  }
}

/** This tab's cached read, and whether it is still fresh (ten minutes, and no connect since). */
export function readCachedTrialStatus(uid: string): { data: TrialStatusData; fresh: boolean } | null {
  try {
    const cached = window.sessionStorage.getItem(trialCacheKey(uid))
    if (!cached) return null
    const { at, trial, ended } = JSON.parse(cached) as {
      at: number
      trial: TrialBannerData | null
      ended?: TrialEndedData | null
    }
    // A connect after the cache was written makes it stale.
    return { data: { trial, ended: ended ?? null }, fresh: Date.now() - at < CACHE_MS && connectedAt() <= at }
  } catch {
    // error-reporting: log-only — storage blocked or a stale shape; the caller fetches.
    return null
  }
}

/** `/api/billing/trial-status`, or `null` when it did not answer 2xx. */
export async function fetchTrialStatus(user: User): Promise<TrialStatusData | null> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const res = await fetch(`/api/billing/trial-status?tz=${encodeURIComponent(tz)}`, {
    headers: { Authorization: `Bearer ${await user.getIdToken()}` },
  })
  if (!res.ok) return null
  const { trial, ended = null } = (await res.json()) as {
    trial: TrialBannerData | null
    ended?: TrialEndedData | null
  }
  return { trial, ended }
}

/**
 * The read started as soon as the user is known (`prefetchTrialStatus`, from
 * the signed-in app's shell), before the workspace layout and its banner
 * mount. Kept in memory, not in the tab's cache, so the banner's first load
 * treats it as its own fetch: the "connected an account the end will pause"
 * comparison against the cache is unchanged. Used for a first load within
 * `HEAD_START_MS`; a reload after a connect asks again.
 */
const HEAD_START_MS = 10_000
type HeadStart = { uid: string; at: number; promise: Promise<void>; value?: TrialStatusData | null }
let headStart: HeadStart | null = null

function liveHeadStart(uid: string): HeadStart | null {
  return headStart && headStart.uid === uid && Date.now() - headStart.at < HEAD_START_MS ? headStart : null
}

export function prefetchTrialStatus(user: User): void {
  if (liveHeadStart(user.uid) || readCachedTrialStatus(user.uid)?.fresh) return
  const entry: HeadStart = { uid: user.uid, at: Date.now(), promise: Promise.resolve() }
  entry.promise = fetchTrialStatus(user).then(
    (value) => {
      entry.value = value
    },
    () => {
      // error-reporting: log-only — a head start only; the banner fetches on its own and is a reminder either way.
      entry.value = null
    }
  )
  headStart = entry
}

/** The early read's answer, if it has arrived. */
export function headStartTrialStatus(uid: string): TrialStatusData | null {
  return liveHeadStart(uid)?.value ?? null
}

/** The early read's answer for a first load, or a read of its own when there is none or it failed. */
export async function firstTrialStatus(user: User): Promise<TrialStatusData | null> {
  const live = liveHeadStart(user.uid)
  if (live) {
    await live.promise
    if (live.value) return live.value
  }
  return fetchTrialStatus(user)
}

/** Settles once the early read has answered (at once when there is none): what the workspace layout waits on. */
export function whenTrialStatusReady(uid: string): Promise<void> {
  return liveHeadStart(uid)?.promise ?? Promise.resolve()
}
