/**
 * The platform settings the web editor does not show, kept through a save.
 *
 * The editor rebuilds each account's `platformMetadata` from its own fields
 * and the update route replaces what was stored, so anything set elsewhere
 * (a YouTube `playlist` or `captions` from the AI or the API, Instagram user
 * tags, LinkedIn mentions) vanished the first time the user saved the post on
 * the web. Keys the editor owns are left to the editor, so clearing a field
 * still clears it; every other stored key is carried as it was.
 */
const EDITOR_KEYS = new Set([
  // Pinterest
  'boardId', 'pinTitle', 'link',
  // TikTok
  'privacyLevel', 'allowComments', 'allowDuet', 'allowStitch', 'brandedContent', 'brandOrganic', 'aiGenerated', 'sendToApp',
  // YouTube
  'privacyStatus', 'title', 'description', 'categoryId', 'defaultAudioLanguage', 'madeForKids',
  'containsSyntheticMedia', 'thumbnailUrl', 'shorts', 'tags',
  // Instagram / Facebook
  'postToGrid', 'coverUrl', 'publishType', 'collaborators',
  // Google Business Profile
  'callToAction', 'callToActionUrl',
  // Slack
  'channelId', 'channelName',
  // Threads
  'replyControl', 'topicTag',
  // Every platform that takes them
  'firstComment', 'threadParts',
])

type Metadata = Record<string, Record<string, unknown>>

/** Per account, the stored keys the editor has no field for. */
export function carriedMetadata(stored: unknown): Metadata {
  if (!stored || typeof stored !== 'object') return {}
  const out: Metadata = {}
  for (const [accountId, meta] of Object.entries(stored as Record<string, unknown>)) {
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) continue
    const kept = Object.fromEntries(Object.entries(meta as Record<string, unknown>).filter(([k]) => !EDITOR_KEYS.has(k)))
    if (Object.keys(kept).length) out[accountId] = kept
  }
  return out
}
