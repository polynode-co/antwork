import { Link } from '@/i18n/routing';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { BlogPost } from '@/lib/blog';

export function BlogCard({ post, featured = false }: { post: BlogPost; featured?: boolean }) {
  const locale = useLocale();
  const t = useTranslations('blogListing');
  if (featured) {
    return (
      <Link
        href={`/blog/${post.slug}`}
        className="group block rounded-2xl overflow-hidden bg-[#141414] border border-[#222222] hover:border-[#333333] transition-all duration-300"
      >
        <div className="flex flex-col lg:flex-row h-auto lg:h-[360px]">
          {/* Image */}
          <div className="relative w-full lg:w-[560px] h-48 lg:h-full flex-shrink-0 overflow-hidden">
            {post.image ? (
              <Image
                src={post.image}
                alt={post.title}
                fill
                className="object-cover group-hover:scale-105 transition-transform duration-300"
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-palette-orange/10 to-[#222222]" />
            )}
            <span className="absolute top-6 left-6 font-jetbrains text-[11px] font-bold text-palette-orange tracking-[3px]">
              {t('featured')}
            </span>
          </div>

          {/* Content */}
          <div className="flex flex-col justify-center p-8 lg:p-10 gap-4">
            {post.tags.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {post.tags.slice(0, 2).map((tag, i) => (
                  <span
                    key={tag}
                    className={`font-jetbrains text-[11px] font-semibold px-2.5 py-1 rounded ${
                      i === 0
                        ? 'bg-palette-orange/15 text-palette-orange'
                        : 'bg-[#1a1a1a] text-[#999999]'
                    }`}
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}

            <h3 className="text-2xl font-bold text-white leading-snug group-hover:text-palette-orange transition-colors">
              {post.title}
            </h3>

            <p className="text-sm text-[#999999] leading-relaxed line-clamp-2">
              {post.description}
            </p>

            <div className="flex items-center gap-4 font-jetbrains text-xs text-[#555555]">
              <span>{new Date(post.date).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
              <span>·</span>
              <span>{post.readingTime}</span>
            </div>
          </div>
        </div>
      </Link>
    );
  }

  return (
    <Link
      href={`/blog/${post.slug}`}
      className="group block rounded-xl overflow-hidden bg-[#141414] border border-[#222222] hover:border-[#333333] transition-all duration-300"
    >
      {/* Image */}
      <div className="relative h-[180px] w-full overflow-hidden">
        {post.image ? (
          <Image
            src={post.image}
            alt={post.title}
            fill
            className="object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-palette-orange/10 to-[#222222]" />
        )}
      </div>

      {/* Body */}
      <div className="p-5 pb-6 space-y-3">
        {post.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {post.tags.slice(0, 2).map((tag, i) => (
              <span
                key={tag}
                className={`font-jetbrains text-[10px] font-semibold px-2 py-0.5 rounded ${
                  i === 0
                    ? 'bg-palette-orange/15 text-palette-orange'
                    : 'bg-[#1a1a1a] text-[#999999]'
                }`}
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        <h3 className="text-[17px] font-bold text-white leading-snug group-hover:text-palette-orange transition-colors line-clamp-2">
          {post.title}
        </h3>

        <p className="text-[13px] text-[#777777] leading-relaxed line-clamp-2">
          {post.description}
        </p>

        <div className="flex items-center gap-3 font-jetbrains text-[11px] text-[#555555]">
          <span>{new Date(post.date).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
          <span>·</span>
          <span>{post.readingTime}</span>
        </div>
      </div>
    </Link>
  );
}
