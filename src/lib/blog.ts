import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import readingTime from 'reading-time';
import { BlogPost, formatPostDateShort, parsePostFinding, parsePostType } from './blog-shared';
import { isRetiredPost } from './blog-retired';
import { developersApiTokens, fillTokens } from './developers-api-facts';

// Re-exported so server callers keep a single import site. Client components must
// import these from './blog-shared' directly — reaching them through here drags
// `fs` into the browser bundle.
export type { BlogPost };
export { formatPostDateShort };

// Get all blog posts for a locale
export async function getAllPosts(locale: string = 'en'): Promise<BlogPost[]> {
  const postsDirectory = path.join(process.cwd(), 'content', 'blog', locale);
  
  if (!fs.existsSync(postsDirectory)) {
    return [];
  }

  const fileNames = fs.readdirSync(postsDirectory);
  
  const posts = fileNames
    .filter(fileName => fileName.endsWith('.mdx'))
    .map(fileName => {
      const slug = fileName.replace(/\.mdx$/, '');
      return getPostBySlug(slug, locale);
    })
    .filter(post => post.published)
    // Noindexed and merged posts stay out of the index, related posts and the
    // sitemap; see content/blog/retired.json.
    .filter(post => !isRetiredPost(post.slug, locale))
    // Listing cards draw the cover, so a file that isn't there becomes the
    // placeholder rather than a broken image (#3438).
    .map(post => ({ ...post, image: drawableCover(post.image) }))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  
  return posts;
}

// Check if a post exists in a specific locale
export function postExistsInLocale(slug: string, locale: string = 'en'): boolean {
  const fullPath = path.join(
    process.cwd(),
    'content',
    'blog',
    locale,
    `${slug}.mdx`
  );
  
  return fs.existsSync(fullPath);
}

/**
 * The post's cover if it can actually be drawn: a remote URL, or a file that
 * exists under `public/`. One post (es/gestor-redes-sociales-ia-2026) names a
 * cover that was never committed, and the template frames the cover, so a
 * missing file would be an empty ink box. Display only: metadata and JSON-LD
 * keep the front matter value.
 */
export function drawableCover(image?: string): string | undefined {
  if (!image) return undefined;
  if (/^https?:\/\//.test(image)) return image;
  return fs.existsSync(path.join(process.cwd(), 'public', image)) ? image : undefined;
}

/**
 * A cover's width / height, read from its PNG or WebP header under `public/`,
 * so the post header can show it whole: several covers carry their title as
 * text, and a fixed frame cut it. `undefined` when it cannot be read (remote,
 * missing, another format), and the caller picks a frame.
 */
export function coverAspectRatio(image?: string): number | undefined {
  if (!image || /^https?:\/\//.test(image)) return undefined;
  try {
    const buf = fs.readFileSync(path.join(process.cwd(), 'public', image));
    if (buf.toString('ascii', 1, 4) === 'PNG') return buf.readUInt32BE(16) / buf.readUInt32BE(20);
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8X') return (1 + buf.readUIntLE(24, 3)) / (1 + buf.readUIntLE(27, 3));
      if (chunk === 'VP8 ') return (buf.readUInt16LE(26) & 0x3fff) / (buf.readUInt16LE(28) & 0x3fff);
      if (chunk === 'VP8L') {
        const bits = buf.readUInt32LE(21);
        return ((bits & 0x3fff) + 1) / (((bits >> 14) & 0x3fff) + 1);
      }
    }
  } catch {
    // error-reporting: log-only — a cover we cannot measure just gets the default frame
  }
  return undefined;
}

// Get related posts by tag overlap, filling remaining slots with recent posts
export async function getRelatedPosts(
  currentSlug: string,
  locale: string = 'en',
  maxPosts: number = 3
): Promise<BlogPost[]> {
  const allPosts = await getAllPosts(locale);
  const currentPost = allPosts.find(p => p.slug === currentSlug);
  if (!currentPost) return [];

  const currentTags = currentPost.tags.map(t => t.toLowerCase());
  const candidates = allPosts.filter(p => p.slug !== currentSlug);

  // Score by shared tags
  const scored = candidates.map(post => {
    const postTags = post.tags.map(t => t.toLowerCase());
    const score = postTags.filter(t => currentTags.includes(t)).length;
    return { post, score };
  });

  // Sort by score desc, then date desc
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return new Date(b.post.date).getTime() - new Date(a.post.date).getTime();
  });

  // Strip content to avoid shipping MDX to the client
  return scored.slice(0, maxPosts).map(({ post }) => ({
    ...post,
    image: drawableCover(post.image),
    content: '',
  }));
}

// Get single post by slug
export function getPostBySlug(slug: string, locale: string = 'en'): BlogPost {
  const fullPath = path.join(
    process.cwd(),
    'content',
    'blog',
    locale,
    `${slug}.mdx`
  );
  
  // Plan prices and limits are written as `{{proPrice}}`-style tokens, the
  // same ones the compare pages fill, so a price change in `PLANS` reaches
  // every post without editing it.
  const fileContents = fillTokens(
    fs.readFileSync(fullPath, 'utf8'),
    developersApiTokens(locale === 'es' ? 'es' : 'en'),
  );
  const { data, content } = matter(fileContents);
  const stats = readingTime(content);
  
  return {
    slug,
    title: data.title,
    seoTitle: data.seoTitle,
    shortTitle: data.shortTitle,
    description: data.description,
    date: data.date,
    updated: data.updated,
    dateLabel: formatPostDateShort(data.date, locale),
    author: data.author,
    tags: data.tags || [],
    image: data.image,
    tldr: data.tldr || [],
    faqs: data.faqs || [],
    faqTitle: data.faqTitle,
    type: parsePostType(data.type),
    finding: parsePostFinding(data.finding),
    translation: typeof data.translation === 'string' ? data.translation : undefined,
    platform: typeof data.platform === 'string' ? data.platform : undefined,
    topic: typeof data.topic === 'string' ? data.topic : undefined,
    published: data.published ?? true,
    readingTime: stats.text,
    content,
  };
}

