import enMessages from '@/messages/en.json'

/**
 * How many tools the published catalogue lists.
 *
 * Counted from the catalogue itself rather than typed, because it was typed
 * once and went wrong three ways at the same time: `/docs/mcp` computed it,
 * `/docs/mcp/<client>` claimed 40, and the changelog claimed 35. A number a
 * reader can check against the table below it has to come from the table.
 *
 * Read from the English catalogue on purpose. The count is a fact about the
 * server, not about a locale, and `i18n-parity` already guarantees the Spanish
 * catalogue has the same rows — deriving it per-locale would let a translation
 * gap change a number instead of failing a test.
 */
const CATEGORY_IDS = [
  'identity',
  'social',
  'postsRead',
  'postsWrite',
  'publishing',
  'analytics',
  'media',
] as const

export const MCP_TOOL_COUNT: number = CATEGORY_IDS.reduce((sum, id) => {
  const rows = enMessages.docsMcp.tools.categories[id]?.rows
  return sum + (Array.isArray(rows) ? rows.length : 0)
}, 0)
