import { Link } from '@/i18n/routing';
import Image from 'next/image';
import { ComparePost } from '@/lib/compare';

export function CompareCard({ post }: { post: ComparePost }) {
  const primaryTag = post.tags[0];

  return (
    <Link
      href={`/compare/${post.slug}`}
      className="group flex flex-col bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors overflow-hidden"
    >
      {/* VS header — cream pillarbox */}
      <div className="flex items-center justify-center gap-5 h-40 bg-[#FAF7F1] border-b border-[#E5E2DC]">
        <div className="w-12 h-12 bg-[#FF6D1F] flex items-center justify-center">
          <span className="font-playfair italic font-bold text-[20px] text-[#FDFCF9]">A</span>
        </div>
        <span className="font-playfair italic font-semibold text-[18px] text-[#777777]">vs</span>
        <div className="w-12 h-12 bg-[#FDFCF9] border border-[#E5E2DC] flex items-center justify-center">
          {post.competitorLogo ? (
            <Image
              src={post.competitorLogo}
              alt={post.competitor || 'Competitor'}
              width={28}
              height={28}
              className="object-contain"
            />
          ) : (
            <span className="font-playfair font-semibold text-[18px] text-[#777777]">
              {post.competitor?.charAt(0) || '?'}
            </span>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="flex flex-col gap-3 px-5 py-6">
        {primaryTag && (
          <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#FF6D1F] uppercase">
            {primaryTag}
          </span>
        )}

        <h3 className="font-playfair text-[20px] font-semibold tracking-[-0.012em] text-[#1A1A1A] leading-[1.2] group-hover:text-[#FF6D1F] transition-colors line-clamp-2">
          {post.title}
        </h3>

        <p className="font-sans text-[14px] text-[#555555] leading-[1.55] line-clamp-2">
          {post.description}
        </p>

        <div className="flex items-center gap-2 mt-1 font-sans text-[12px] text-[#777777]">
          <span>{new Date(post.date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}</span>
          <span className="text-[#CCCCCC]">·</span>
          <span>{post.readingTime}</span>
        </div>
      </div>
    </Link>
  );
}
