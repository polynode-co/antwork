/**
 * Who gets a "your drafts are ready" email, decided from the manager's drafts
 * and each owner's last digest. Pure, so the cron's rules are testable.
 *
 * A run creates its drafts within a minute or two, and an hourly cron can land
 * in the middle of one. So an owner is only digested once their newest manager
 * draft is SETTLE_MS old: the run has finished, and one email covers it whole.
 * Drafts at or before `lastDigestAt` were already announced.
 */
export const SETTLE_MS = 10 * 60 * 1000

export interface ManagerDraft {
  ownerId: string
  workspaceId: string
  accountId: string | null
  createdAt: number
}

export interface Digest {
  ownerId: string
  workspaceId: string
  count: number
  accounts: number
  newestAt: number
}

export function pickDigests(
  drafts: ReadonlyArray<ManagerDraft>,
  lastDigestAt: ReadonlyMap<string, number>,
  now: number,
): Digest[] {
  const byOwner = new Map<string, ManagerDraft[]>()
  for (const d of drafts) {
    if (d.createdAt <= (lastDigestAt.get(d.ownerId) ?? 0)) continue
    const list = byOwner.get(d.ownerId) ?? []
    list.push(d)
    byOwner.set(d.ownerId, list)
  }
  const digests: Digest[] = []
  for (const [ownerId, list] of byOwner) {
    const newestAt = Math.max(...list.map((d) => d.createdAt))
    if (now - newestAt < SETTLE_MS) continue
    // The workspace with the most new drafts is where the email links.
    const perWorkspace = new Map<string, number>()
    for (const d of list) perWorkspace.set(d.workspaceId, (perWorkspace.get(d.workspaceId) ?? 0) + 1)
    const workspaceId = [...perWorkspace.entries()].sort((a, b) => b[1] - a[1])[0][0]
    digests.push({
      ownerId,
      workspaceId,
      count: list.length,
      accounts: new Set(list.map((d) => d.accountId).filter(Boolean)).size,
      newestAt,
    })
  }
  return digests
}

/** The manager campaign ids a run made today or yesterday (UTC), for an equality query. */
export function recentManagerCampaignIds(now: number): string[] {
  const day = 24 * 60 * 60 * 1000
  return [0, 1].map((back) => `manager-${new Date(now - back * day).toISOString().slice(0, 10)}`)
}
