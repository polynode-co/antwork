import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import readingTime from 'reading-time';

export interface ComparePost {
  slug: string;
  title: string;
  seoTitle?: string;
  description: string;
  date: string;
  author: string;
  tags: string[];
  image?: string;
  competitor?: string;
  competitorLogo?: string;
  tldr?: string[];
  faqs?: { question: string; answer: string }[];
  published: boolean;
  readingTime: string;
  content: string;
}

export async function getAllComparePosts(locale: string = 'en'): Promise<ComparePost[]> {
  const postsDirectory = path.join(process.cwd(), 'content', 'compare', locale);

  if (!fs.existsSync(postsDirectory)) {
    return [];
  }

  const fileNames = fs.readdirSync(postsDirectory);

  const posts = fileNames
    .filter(fileName => fileName.endsWith('.mdx'))
    .map(fileName => {
      const slug = fileName.replace(/\.mdx$/, '');
      return getComparePostBySlug(slug, locale);
    })
    .filter(post => post.published)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return posts;
}

export function comparePostExistsInLocale(slug: string, locale: string = 'en'): boolean {
  const fullPath = path.join(
    process.cwd(),
    'content',
    'compare',
    locale,
    `${slug}.mdx`
  );

  return fs.existsSync(fullPath);
}

export function getComparePostBySlug(slug: string, locale: string = 'en'): ComparePost {
  const fullPath = path.join(
    process.cwd(),
    'content',
    'compare',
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
    author: data.author,
    tags: data.tags || [],
    image: data.image,
    competitor: data.competitor,
    competitorLogo: data.competitorLogo,
    tldr: data.tldr || [],
    faqs: data.faqs || [],
    published: data.published ?? true,
    readingTime: stats.text,
    content,
  };
}
