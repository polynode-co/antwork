import { Link } from '@/i18n/routing';
import Image from 'next/image';
import { Bot } from 'lucide-react';
import { ComparePost } from '@/lib/compare';

export function CompareCard({ post }: { post: ComparePost }) {
  return (
    <Link
      href={`/compare/${post.slug}`}
      className="group flex flex-col bg-[#141414] border border-[#222222] rounded-xl overflow-hidden hover:border-[#333333] transition-all duration-300"
    >
      {/* VS Header */}
      <div className="flex items-center justify-center gap-6 h-40 bg-gradient-to-br from-[#FF6D1F10] to-[#141414]">
        <div className="w-14 h-14 rounded-xl bg-palette-orange/10 border border-palette-orange/20 flex items-center justify-center">
          <Bot className="w-7 h-7 text-palette-orange" />
        </div>
        <span className="font-jetbrains text-xl font-extrabold text-palette-orange">vs</span>
        <div className="w-14 h-14 rounded-xl bg-white/[0.06] border border-white/[0.12] flex items-center justify-center">
          {post.competitorLogo ? (
            <Image
              src={post.competitorLogo}
              alt={post.competitor || 'Competitor'}
              width={32}
              height={32}
              className="rounded"
            />
          ) : (
            <span className="text-2xl font-bold text-white/40">
              {post.competitor?.charAt(0) || '?'}
            </span>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="flex flex-col gap-3 p-5 pt-5">
        {post.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {post.tags.slice(0, 2).map(tag => (
              <span
                key={tag}
                className="font-jetbrains text-[10px] font-semibold px-2 py-0.5 bg-palette-orange/10 text-palette-orange rounded"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        <h3 className="text-[17px] font-bold text-white leading-snug group-hover:text-palette-orange transition-colors">
          {post.title}
        </h3>

        <p className="text-[13px] text-[#777777] leading-relaxed line-clamp-2">
          {post.description}
        </p>

        <div className="flex items-center gap-3 text-[11px] text-[#555555] font-jetbrains">
          <span>{new Date(post.date).toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
          })}</span>
          <span>·</span>
          <span>{post.readingTime}</span>
        </div>
      </div>
    </Link>
  );
}
