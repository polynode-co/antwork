import type { WorkspacePerformance } from './performance-core'
import { deriveInsights } from './analytics-insights'
import { buildSlotHeatmap, summariseKpis } from './analytics-summary'
import { bestFormatFinding, doMoreFindings, type Finding } from './analytics-overview'

/**
 * "Do more of this" for a workspace: the one place its findings are made.
 *
 * Home draws them (from rows it builds from the posts it already holds, see
 * `assemblePerformance`) and its week strip places two of them on empty days.
 * Home used to have its own pattern engine (`findPatterns`) that could
 * disagree with this one about what was working; there is one now.
 */
export function workspaceFindings(perf: WorkspacePerformance): Finding[] {
  const rows = perf.rows
  const active = perf.accounts.filter((a) => a.isActive)
  const kpis = summariseKpis(perf.platforms)
  const previous = perf.previous ? summariseKpis(perf.previous) : null
  const heatmap = buildSlotHeatmap(rows)
  return doMoreFindings(
    bestFormatFinding(rows, active),
    deriveInsights({ platforms: perf.platforms, rows, kpis, previous, heatmap }),
    rows,
  )
}
