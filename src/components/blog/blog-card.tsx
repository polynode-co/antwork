import { Link } from '@/i18n/routing';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { BlogPost } from '@/lib/blog-shared';
import { readingMinutes } from '@/lib/article-content';
import { raisedCardClass } from '@/components/ui/raised-button';

/**
 * Blog cards in the marketing kit's language (see `marketing/page-sections.tsx`).
 *
 * They used to be hairline `#E5E2DC` boxes that turned their border orange on
 * hover — the one card treatment on the site that wasn't the raised one. Now
 * they're `raisedCardClass`, so the journal grid and the feature grid lift the
 * same way, and the orange is spent on the eyebrow and the title instead of on
 * a border state nothing else uses.
 */
export function BlogCard({ post }: { post: BlogPost }) {
  const dateLabel = post.dateLabel;
  const t = useTranslations('blogListing');
  const primaryTag = post.tags[0];
  const minRead = t('minRead', { count: readingMinutes(post.readingTime) });
  const postHref = `/blog/${post.slug}`;

  // Label only. Tag archive pages were removed (2026-08-12) — the chip stays as
  // a visual category marker, not a link.
  const tagChip = primaryTag && <span>{primaryTag}</span>;

  // Written out, not assembled from a variable: Tailwind scans this file as
  // text, so a class built from a prop would be purged (see pricing-calculator).
  const eyebrow = (
    <span className="font-sans text-[11px] font-bold tracking-[0.22em] text-flame uppercase">
      {tagChip}
      {primaryTag ? `  ·  ${minRead}` : minRead}
    </span>
  );

  return (
    <div className={raisedCardClass('group flex flex-col overflow-hidden')}>
      <Link
        href={postHref}
        className="relative block h-[200px] w-full overflow-hidden bg-shell border-b-[1.5px] border-ink"
      >
        {post.image ? (
          <Image
            src={post.image}
            alt={post.title}
            fill
            className="object-cover group-hover:scale-[1.03] transition-transform duration-500"
          />
        ) : (
          <div
            className="absolute inset-0"
            style={{ background: 'linear-gradient(135deg, #F5D38B 0%, #FF6D1F 100%)' }}
          />
        )}
      </Link>

      <div className="flex flex-col gap-3.5 px-6 py-7">
        {eyebrow}
        <Link href={postHref} className="block">
          <h3 className="font-sans font-bold text-[19px] leading-[1.25] tracking-[-0.015em] text-ink group-hover:text-flame transition-colors line-clamp-2">
            {post.title}
          </h3>
        </Link>
        <div className="flex items-center gap-2 pt-1 font-sans text-[12px] text-ink-muted">
          <span>{dateLabel}</span>
        </div>
      </div>
    </div>
  );
}
