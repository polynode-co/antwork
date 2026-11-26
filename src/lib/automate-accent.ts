/**
 * The accent of an /automate hero: three colours the dot-field ripple runs
 * through, left to right. A hub page is its assistant's own colours; a combo
 * page (assistant × network) runs from the assistant into the network.
 *
 * Brand colours only, so they read as the logos they sit beside; the ripple
 * is decoration and never carries text.
 */

export type Accent = readonly [string, string, string]

const ASSISTANT: Record<string, Accent> = {
  'claude-desktop': ['#D97757', '#E8603C', '#FF6D1F'],
  'claude-code': ['#D97757', '#E8603C', '#FF6D1F'],
  chatgpt: ['#1A1A1A', '#0F7A5F', '#10A37F'],
}

const NETWORK: Record<string, readonly [string, string]> = {
  linkedin: ['#0A66C2', '#0A66C2'],
  instagram: ['#E1306C', '#833AB4'],
  x: ['#536471', '#0F1419'],
  facebook: ['#1877F2', '#1877F2'],
  tiktok: ['#FE2C55', '#25F4EE'],
  youtube: ['#FF0033', '#CC0000'],
}

/** Antwork's own orange, for anything without an entry above. */
const FALLBACK: Accent = ['#FF6D1F', '#FF8A47', '#FF6D1F']

export function automateAccent(client: string, platform?: string): Accent {
  const a = ASSISTANT[client] ?? FALLBACK
  if (!platform) return a
  const n = NETWORK[platform]
  return n ? [a[0], n[0], n[1]] : a
}
