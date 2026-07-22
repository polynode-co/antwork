import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import readingTime from 'reading-time';

export interface BlogPost {
  slug: string;
  title: string;
  seoTitle?: string; // Optional shorter title for SEO (used in <title> tag if present)
  description: string;
  date: string;
  dateLabel: string; // Server-formatted short date; pre-computed so client trees stay hydration-safe.
  author: string;
  tags: string[];
  image?: string;
  tldr?: string[];
  published: boolean;
  readingTime: string;
  content: string;
}

// Manual month tables — bypassing Intl avoids Node-vs-browser ICU divergence
// (e.g. "abr" vs "abr." in es-ES) that triggers React hydration error #418
// when card-level date strings render inside client trees.
const MONTHS_SHORT: Record<string, string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
};

export function formatPostDateShort(dateString: string, locale: string): string {
  const d = new Date(dateString);
  const months = MONTHS_SHORT[locale] || MONTHS_SHORT.en;
  const month = months[d.getUTCMonth()];
  const day = d.getUTCDate();
  const year = d.getUTCFullYear();
  return locale === 'es' ? `${day} ${month} ${year}` : `${month} ${day}, ${year}`;
}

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
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  
  return posts;
}

export interface TagInfo {
  slug: string;
  label: string;
  count: number;
}

export function slugifyTag(tag: string): string {
  return tag
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// All tags across a locale's posts, deduped case-insensitively. `label` takes
// the casing from the most recent post carrying that tag (posts come in
// newest-first from getAllPosts), so display casing improves over time
// without needing a canonical taxonomy file.
export async function getAllTags(locale: string = 'en'): Promise<TagInfo[]> {
  const posts = await getAllPosts(locale);
  const bySlug = new Map<string, TagInfo>();

  for (const post of posts) {
    for (const tag of post.tags) {
      const slug = slugifyTag(tag);
      if (!slug) continue;
      const existing = bySlug.get(slug);
      if (existing) {
        existing.count += 1;
      } else {
        bySlug.set(slug, { slug, label: tag, count: 1 });
      }
    }
  }

  return Array.from(bySlug.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export async function getPostsByTag(tagSlug: string, locale: string = 'en'): Promise<BlogPost[]> {
  const posts = await getAllPosts(locale);
  return posts.filter(post => post.tags.some(tag => slugifyTag(tag) === tagSlug));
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

// Get available locales for a specific post slug
// NOTE: This function is deprecated. Blog posts are unique per language (not translations),
// so cross-locale checking is not needed for hreflang generation.
export function getAvailableLocalesForPost(slug: string): string[] {
  const locales = ['en', 'es'];
  return locales.filter(locale => postExistsInLocale(slug, locale));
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
    description: data.description,
    date: data.date,
    dateLabel: formatPostDateShort(data.date, locale),
    author: data.author,
    tags: data.tags || [],
    image: data.image,
    tldr: data.tldr || [],
    published: data.published ?? true,
    readingTime: stats.text,
    content,
  };
}

