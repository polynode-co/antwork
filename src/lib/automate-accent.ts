/**
 * The accent of an /automate hero: three colours the dot-field ripple runs
 * through, left to right. A hub page is its assistant's own colours; a combo
 * page (assistant × network) runs from the assistant into the network.
 *
 * Brand colours only, so they read as the logos they sit beside; the ripple
 * is decoration and never carries text.
 */

export type Accent = readonly [string, string, string]

const CLAUDE: Accent = ['#D97757', '#E8603C', '#FF6D1F']
const OPENAI: Accent = ['#1A1A1A', '#0F7A5F', '#10A37F']
const INK: Accent = ['#1A1A1A', '#4A4A4A', '#8A8A8A']
const GEMINI: Accent = ['#4285F4', '#9B72CB', '#D96570']

const ASSISTANT: Record<string, Accent> = {
  'claude-desktop': CLAUDE,
  'claude-code': CLAUDE,
  'claude-duet': CLAUDE,
  chatgpt: OPENAI,
  codex: OPENAI,
  'openai-dots': OPENAI,
  cursor: INK,
  grok: INK,
  'grok-bot': INK,
  vscode: ['#0065A9', '#007ACC', '#23A9F2'],
  'gemini-app': GEMINI,
  'gemini-cli': GEMINI,
  antigravity: ['#4285F4', '#34A853', '#FBBC05'],
  perplexity: ['#20808D', '#1FB8CD', '#20808D'],
  'le-chat': ['#FA500F', '#FF8205', '#FFD800'],
  muse: ['#0064E0', '#0081FB', '#00A2FF'],
  n8n: ['#EA4B71', '#FF6D5A', '#EA4B71'],
  make: ['#6D00CC', '#A100FF', '#F02AA6'],
  // Not a client: the /automate/zapier page.
  zapier: ['#FF4F00', '#FF7A3D', '#FF4F00'],
}

const NETWORK: Record<string, readonly [string, string]> = {
  linkedin: ['#0A66C2', '#0A66C2'],
  instagram: ['#E1306C', '#833AB4'],
  x: ['#536471', '#0F1419'],
  facebook: ['#1877F2', '#1877F2'],
  tiktok: ['#FE2C55', '#25F4EE'],
  youtube: ['#FF0033', '#CC0000'],
  telegram: ['#26A5E4', '#229ED9'],
  whatsapp: ['#25D366', '#128C7E'],
}

/** Antwork's own orange, for anything without an entry above. */
const FALLBACK: Accent = ['#FF6D1F', '#FF8A47', '#FF6D1F']

/** A network page with no assistant (/automate/telegram, /automate/whatsapp): Antwork orange into the network. */
export function networkAccent(platform: string): Accent {
  const n = NETWORK[platform]
  return n ? [FALLBACK[0], n[0], n[1]] : FALLBACK
}

export function automateAccent(client: string, platform?: string): Accent {
  const a = ASSISTANT[client] ?? FALLBACK
  if (!platform) return a
  const n = NETWORK[platform]
  return n ? [a[0], n[0], n[1]] : a
}
