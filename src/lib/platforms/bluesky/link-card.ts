import { ssrfSafeFetch } from '@/lib/ssrf-safe-fetch';
import { prepareImageForBluesky, type PreparedImage } from './media';

/**
 * The link card (`app.bsky.embed.external`) for a post whose text has a URL
 * and no media.
 *
 * Bluesky does not unfurl links itself: the card is whatever the posting
 * client puts in the record, so without this a link post is bare text. Built
 * from the page's Open Graph tags. Entirely best-effort: a page that will not
 * load, has no tags or is blocked by the SSRF guard yields no card, and the
 * post goes out with its clickable link facet regardless.
 *
 * Every fetch goes through `ssrfSafeFetch`. The URL is user-supplied and the
 * fetch runs inside our VPC.
 */

export interface LinkCardData {
  uri: string;
  title: string;
  description: string;
  image?: PreparedImage;
}

const HTML_MAX_BYTES = 2 * 1024 * 1024;
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; AntworkBot/1.0; +https://antwork.io)',
  Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
};

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .trim();
}

/** `<meta property|name="key" content="...">`, either attribute order. */
function metaContent(html: string, key: string): string | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]*content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${escaped}["']`, 'i'),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) return decodeEntities(m[1]);
  }
  return null;
}

/** Title, description and image URL out of a page. Pure, for tests. */
export function parseOpenGraph(html: string, pageUrl: string): { title: string; description: string; imageUrl: string | null } {
  const titleTag = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1];
  const title =
    metaContent(html, 'og:title') ?? metaContent(html, 'twitter:title') ?? (titleTag ? decodeEntities(titleTag) : '');
  const description = metaContent(html, 'og:description') ?? metaContent(html, 'description') ?? '';
  const rawImage = metaContent(html, 'og:image') ?? metaContent(html, 'twitter:image');
  let imageUrl: string | null = null;
  if (rawImage) {
    try {
      imageUrl = new URL(rawImage, pageUrl).href;
    } catch {
      // error-reporting: log-only — an unparseable image URL means a card
      // without a thumbnail, which is still a card
      imageUrl = null;
    }
  }
  return { title: title.slice(0, 300), description: description.slice(0, 1000), imageUrl };
}

export async function fetchLinkCard(uri: string): Promise<LinkCardData | null> {
  try {
    const page = await ssrfSafeFetch(uri, {
      allowedProtocols: ['http:', 'https:'],
      maxBytes: HTML_MAX_BYTES,
      timeoutMs: 8_000,
      headers: FETCH_HEADERS,
    });
    if (!page.ok) return null;
    const type = page.headers.get('content-type') || '';
    if (type && !type.includes('html')) return null;

    const og = parseOpenGraph(page.body.toString('utf-8'), page.finalUrl);
    if (!og.title && !og.description) return null;

    let image: PreparedImage | undefined;
    if (og.imageUrl) {
      try {
        const img = await ssrfSafeFetch(og.imageUrl, {
          allowedProtocols: ['http:', 'https:'],
          maxBytes: IMAGE_MAX_BYTES,
          timeoutMs: 8_000,
          headers: { 'User-Agent': FETCH_HEADERS['User-Agent'] },
        });
        const imgType = (img.headers.get('content-type') || '').split(';')[0].trim();
        if (img.ok && imgType.startsWith('image/')) {
          image = (await prepareImageForBluesky(img.body, imgType)) ?? undefined;
        }
      } catch (error) {
        // error-reporting: log-only — third-party image fetch; the card goes
        // out without a thumbnail
        console.warn('[bluesky] link card image skipped:', error instanceof Error ? error.message : error);
      }
    }

    return { uri, title: og.title, description: og.description, image };
  } catch (error) {
    // error-reporting: log-only — a third-party URL fetch (CLAUDE.md: log
    // tier). No card; the link facet still makes the URL clickable.
    console.warn('[bluesky] link card skipped:', error instanceof Error ? error.message : error);
    return null;
  }
}
