import Image from 'next/image';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';

/**
 * The pieces the blog post and compare templates share (Pencil `p2Cn0` /
 * `R0CZK`): the context bar under the header, the hero byline and the closing
 * author card. Server components; every string arrives as a prop.
 */

/**
 * The person the byline, avatar and author card show. Deliberately not the
 * front matter `author`: 23 older posts say "Antwork", which under Iker's
 * photo would read "Antwork · Founder of Antwork". The old header hardcoded
 * him for the same reason. JSON-LD still uses the front matter value.
 */
export const BYLINE_AUTHOR = 'Iker G.';

/** Authors with a photo, by the name the byline or front matter gives. */
const AUTHOR_PHOTOS: Record<string, string> = {
  [BYLINE_AUTHOR]: '/iker-avatar.png',
};

/** The author's photo path under /public, or undefined when there is none. */
export function authorPhoto(name: string | undefined): string | undefined {
  return name ? AUTHOR_PHOTOS[name] : undefined;
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, '')[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

/**
 * The author's round photo; their initials only when no photo is on file.
 * `alt` empty marks it decorative (the name is printed beside it).
 */
export function AuthorAvatar({
  name,
  size,
  alt = '',
  className,
}: {
  name: string;
  /** Rendered pixel size the image is fetched at (the largest breakpoint). */
  size: number;
  alt?: string;
  className?: string;
}) {
  const photo = authorPhoto(name);
  if (photo) {
    return <Image src={photo} alt={alt} width={size} height={size} className={cn('shrink-0 rounded-full object-cover', className)} />;
  }
  return (
    <span
      aria-hidden={alt ? undefined : true}
      aria-label={alt || undefined}
      role={alt ? 'img' : undefined}
      className={cn('flex shrink-0 items-center justify-center rounded-full font-ibm-plex text-[12px] font-bold', className)}
    >
      {initialsOf(name)}
    </span>
  );
}

/** One content width for both templates: 1200px, 120px gutters at 1440. */
export const ARTICLE_CONTAINER = 'mx-auto w-full max-w-[calc(1200px+5rem)] px-4 md:px-10';

export function ArticleContextBar({
  crumbs,
  meta,
}: {
  /** Last crumb is the current page and is not a link. */
  crumbs: { label: string; href?: string }[];
  meta?: React.ReactNode;
}) {
  return (
    <div className="border-b border-rule">
      <div className={cn(ARTICLE_CONTAINER, 'flex items-center gap-6 py-2.5 md:py-3')}>
        <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
          <ol className="flex items-center gap-1.5 md:gap-2.5 font-sans md:font-mono text-[12.5px] md:text-[11px] md:tracking-[0.4px] text-ink-muted min-w-0">
            {crumbs.map((c, i) => {
              const last = i === crumbs.length - 1;
              return (
                <li
                  key={i}
                  className={cn(
                    'flex items-center gap-1.5 md:gap-2.5 min-w-0',
                    // The middle crumb (category) is dropped on phones, as in
                    // the mobile frames: Compare / <page>.
                    !last && i > 0 && 'hidden md:flex'
                  )}
                >
                  {i > 0 && <span className="text-rule-strong" aria-hidden>/</span>}
                  {last ? (
                    <span aria-current="page" className="truncate text-ink font-medium md:font-normal">
                      {c.label}
                    </span>
                  ) : c.href ? (
                    <Link href={c.href as never} className="hover:text-flame transition-colors whitespace-nowrap">
                      {c.label}
                    </Link>
                  ) : (
                    <span className="whitespace-nowrap">{c.label}</span>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        {meta && (
          <span className="hidden md:block shrink-0 font-mono text-[10px] tracking-[1px] text-ink-muted">{meta}</span>
        )}
      </div>
    </div>
  );
}

export function ArticleByline({
  author,
  role,
  dates,
  compactDates,
}: {
  author: string;
  role: string;
  /** Desktop second line, e.g. "Published 10 Oct 2026 · Updated 10 Oct 2026". */
  dates: React.ReactNode;
  /** Phone line after the name, e.g. "Updated 10 Oct 2026". */
  compactDates: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2.5 md:gap-3 pt-1.5">
      <AuthorAvatar
        name={author}
        alt={author}
        size={36}
        className="w-7 h-7 md:w-9 md:h-9 md:border md:border-rule-strong bg-flame-tint"
      />
      <div className="hidden md:flex flex-col gap-0.5">
        <span className="font-sans text-[14px] font-semibold text-ink">
          <Link
            href="https://www.linkedin.com/in/ikgonzal/"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-flame transition-colors"
          >
            {author}
          </Link>
          {' · '}
          {role}
        </span>
        <span className="font-sans text-[13px] text-ink-muted">{dates}</span>
      </div>
      <span className="md:hidden font-sans text-[13px] text-ink-muted">
        {author} · {compactDates}
      </span>
    </div>
  );
}

export function AuthorCard({ author, title, bio }: { author: string; title: string; bio: string }) {
  return (
    <div className="mt-10 flex items-start gap-4 border-t border-rule pt-[22px]">
      <AuthorAvatar name={author} size={56} className="w-14 h-14 border border-rule-strong bg-flame-tint" />
      <div className="flex flex-col gap-1">
        <span className="font-ibm-plex text-[16px] font-semibold text-ink">{title}</span>
        <p className="font-sans text-[14px] leading-[1.5] text-ink-soft">{bio}</p>
      </div>
    </div>
  );
}
