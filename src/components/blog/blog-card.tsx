import { Link } from '@/i18n/routing';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { BlogPost, slugifyTag } from '@/lib/blog-shared';

export function BlogCard({ post, featured = false }: { post: BlogPost; featured?: boolean }) {
  const t = useTranslations('blogListing');
  const dateLabel = post.dateLabel;
  const primaryTag = post.tags[0];
  const postHref = `/blog/${post.slug}`;

  // Rendered as a sibling of the post-navigation links (never nested inside
  // one) so the tag itself stays clickable to its own archive page.
  const tagChip = primaryTag && (
    <Link
      href={`/blog/tags/${slugifyTag(primaryTag)}` as never}
      className="hover:underline underline-offset-2"
    >
      {primaryTag}
    </Link>
  );

  if (featured) {
    return (
      <div className="group flex flex-col lg:flex-row bg-[#FAF7F1] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors overflow-hidden">
        <Link
          href={postHref}
          className="relative block w-full lg:w-[560px] h-56 lg:h-[400px] flex-shrink-0 overflow-hidden bg-[#17151B]"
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
              style={{
                background:
                  'linear-gradient(135deg, #FF6D1F 0%, #1A1A1A 100%)',
              }}
            />
          )}
          <span className="absolute top-7 left-7 font-sans text-[11px] font-bold tracking-[0.25em] text-[#FDFCF9]">
            {t('featured')}
          </span>
        </Link>

        <div className="flex flex-col justify-center gap-4 p-8 md:p-12 lg:p-14">
          <span className="font-sans text-[11px] font-bold tracking-[0.22em] text-[#FF6D1F] uppercase">
            {tagChip}
            {primaryTag ? `  ·  ${post.readingTime}` : post.readingTime}
          </span>
          <Link href={postHref} className="block">
            <h2 className="font-sans font-bold text-[24px] md:text-[29px] lg:text-[32px] leading-[1.15] tracking-[-0.025em] text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors">
              {post.title}
            </h2>
          </Link>
          <p className="font-sans text-[#555555] text-[15px] md:text-[16px] leading-[1.65] line-clamp-3">
            {post.description}
          </p>
          <div className="flex items-center gap-3 pt-2 font-sans text-[13px] text-[#777777]">
            <span className="font-semibold text-[#1A1A1A]">Antwork</span>
            <span className="text-[#CCCCCC]">·</span>
            <span>{dateLabel}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex flex-col bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors overflow-hidden">
      <Link href={postHref} className="relative block h-[200px] w-full overflow-hidden bg-[#FAF7F1]">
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
            style={{
              background:
                'linear-gradient(135deg, #F5D38B 0%, #FF6D1F 100%)',
            }}
          />
        )}
      </Link>

      <div className="flex flex-col gap-3.5 px-6 py-7">
        <span className="font-sans text-[11px] font-bold tracking-[0.22em] text-[#FF6D1F] uppercase">
          {tagChip}
          {primaryTag ? `  ·  ${post.readingTime}` : post.readingTime}
        </span>
        <Link href={postHref} className="block">
          <h3 className="font-sans font-bold text-[19px] leading-[1.25] tracking-[-0.015em] text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors line-clamp-2">
            {post.title}
          </h3>
        </Link>
        <p className="font-sans text-[14px] text-[#555555] leading-[1.6] line-clamp-2">
          {post.description}
        </p>
        <div className="flex items-center gap-2 pt-1 font-sans text-[12px] text-[#777777]">
          <span>{dateLabel}</span>
        </div>
      </div>
    </div>
  );
}
