import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import readingTime from 'reading-time';
import { BlogPost, formatPostDateShort } from './blog-shared';
import { isRetiredPost } from './blog-retired';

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
  
  const fileContents = fs.readFileSync(fullPath, 'utf8');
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
    published: data.published ?? true,
    readingTime: stats.text,
    content,
  };
}

