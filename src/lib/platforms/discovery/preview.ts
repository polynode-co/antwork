import type { DiscoveredFormat, DiscoveredPost } from './types'

/**
 * What a Free refusal of discovery still tells the AI (#2944, Iker chose (a)
 * on 2026-11-20): how many posts the read found and what they talk about,
 * never the posts themselves (no text, author, link or metrics). So the AI can
 * say what is trending before it offers the upgrade.
 */
export interface DiscoveryPreview {
  postCount: number
  /** Hashtags and words most posts share, most common first; `posts` is how many of them carry it. */
  topTopics: Array<{ topic: string; posts: number }>
  /** How many of the posts are each format, most common first. */
  formats: Array<{ format: DiscoveredFormat; posts: number }>
}

const MAX_TOPICS = 5
const MIN_WORD = 4

/** Function words in the two languages the product ships, plus web noise; never a topic. */
const STOPWORDS = new Set(
  (
    'that this with from have been were they them their there what when where which while will would could should ' +
    'about into your yours just like more most some than then also only very much many over such here does doing ' +
    'done make made being because after before other these those each every thing things https http www com ' +
    'para pero como esta este esto estos estas porque cuando donde sobre entre desde hasta tiene tienen hacer ' +
    'todo todos todas cada muy más mas también tambien solo sólo nuestro nuestra vuestro ellos ellas eres somos'
  ).split(' '),
)

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[@#][\p{L}\p{N}_]+/gu, ' ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= MIN_WORD && !/^\d+$/.test(w) && !STOPWORDS.has(w))
}

function hashtags(text: string): string[] {
  return (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((h) => h.toLowerCase())
}

/**
 * `term` is what was searched (or the creator's handle): its own words are
 * not a finding, so they never come back as a topic. A topic counts once per
 * post, and needs two posts to be one (a single post is not a trend).
 */
export function discoveryPreview(posts: DiscoveredPost[], term: string): DiscoveryPreview {
  const asked = new Set([...words(term), ...hashtags(term), ...hashtags(term).map((h) => h.slice(1))])
  const counts = new Map<string, number>()
  for (const post of posts) {
    const seen = new Set<string>()
    for (const tag of hashtags(post.text)) if (!asked.has(tag) && !asked.has(tag.slice(1))) seen.add(tag)
    for (const word of words(post.text)) if (!asked.has(word) && !seen.has(`#${word}`)) seen.add(word)
    for (const topic of seen) counts.set(topic, (counts.get(topic) ?? 0) + 1)
  }
  const topTopics = [...counts.entries()]
    .filter(([, n]) => n >= 2)
    // Ties go to hashtags (an author's own label), then alphabetical, so the answer is stable.
    .sort((a, b) => b[1] - a[1] || Number(b[0].startsWith('#')) - Number(a[0].startsWith('#')) || a[0].localeCompare(b[0]))
    .slice(0, MAX_TOPICS)
    .map(([topic, n]) => ({ topic, posts: n }))

  const byFormat = new Map<DiscoveredFormat, number>()
  for (const post of posts) byFormat.set(post.format, (byFormat.get(post.format) ?? 0) + 1)
  const formats = [...byFormat.entries()].sort((a, b) => b[1] - a[1]).map(([format, n]) => ({ format, posts: n }))

  return { postCount: posts.length, topTopics, formats }
}
