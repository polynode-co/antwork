import { Link } from '@/i18n/routing';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { BlogPost } from '@/lib/blog';

export function BlogCard({ post, featured = false }: { post: BlogPost; featured?: boolean }) {
  const locale = useLocale();
  const t = useTranslations('blogListing');
  const dateLabel = new Date(post.date).toLocaleDateString(
    locale === 'es' ? 'es-ES' : 'en-US',
    { month: 'short', day: 'numeric', year: 'numeric' }
  );
  const primaryTag = post.tags[0];

  if (featured) {
    return (
      <Link
        href={`/blog/${post.slug}`}
        className="group flex flex-col lg:flex-row bg-[#FAF7F1] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors overflow-hidden"
      >
        <div className="relative w-full lg:w-[560px] h-56 lg:h-[400px] flex-shrink-0 overflow-hidden bg-[#17151B]">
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
        </div>

        <div className="flex flex-col justify-center gap-4 p-8 md:p-12 lg:p-14">
          <span className="font-sans text-[11px] font-bold tracking-[0.22em] text-[#FF6D1F] uppercase">
            {primaryTag ? `${primaryTag}  ·  ${post.readingTime}` : post.readingTime}
          </span>
          <h2 className="font-playfair font-semibold text-[28px] md:text-[34px] lg:text-[40px] leading-[1.1] tracking-[-0.02em] text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors">
            {post.title}
          </h2>
          <p className="font-sans text-[#555555] text-[15px] md:text-[16px] leading-[1.65] line-clamp-3">
            {post.description}
          </p>
          <div className="flex items-center gap-3 pt-2 font-sans text-[13px] text-[#777777]">
            <span className="font-semibold text-[#1A1A1A]">Antwork</span>
            <span className="text-[#CCCCCC]">·</span>
            <span>{dateLabel}</span>
          </div>
        </div>
      </Link>
    );
  }

  return (
    <Link
      href={`/blog/${post.slug}`}
      className="group flex flex-col bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors overflow-hidden"
    >
      <div className="relative h-[200px] w-full overflow-hidden bg-[#FAF7F1]">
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
      </div>

      <div className="flex flex-col gap-3.5 px-6 py-7">
        <span className="font-sans text-[11px] font-bold tracking-[0.22em] text-[#FF6D1F] uppercase">
          {primaryTag ? `${primaryTag}  ·  ${post.readingTime}` : post.readingTime}
        </span>
        <h3 className="font-playfair font-semibold text-[22px] leading-[1.18] tracking-[-0.012em] text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors line-clamp-2">
          {post.title}
        </h3>
        <p className="font-sans text-[14px] text-[#555555] leading-[1.6] line-clamp-2">
          {post.description}
        </p>
        <div className="flex items-center gap-2 pt-1 font-sans text-[12px] text-[#777777]">
          <span>{dateLabel}</span>
        </div>
      </div>
    </Link>
  );
}
