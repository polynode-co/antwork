import Image from 'next/image';
import type { ComparePost } from '@/lib/compare';

const SIZES = {
  lg: { logo: 64, logoClass: 'w-14 h-14 md:w-16 md:h-16', mark: 36, vs: 'text-[20px] md:text-[24px]', name: 'text-[18px] md:text-[20px]' },
  md: { logo: 48, logoClass: 'w-12 h-12', mark: 28, vs: 'text-[18px]', name: 'text-[15px]' },
  sm: { logo: 40, logoClass: 'w-10 h-10', mark: 22, vs: 'text-[15px]', name: 'text-[13px]' },
} as const;

/**
 * The picture at the top of a comparison: "Antwork vs <competitor>".
 *
 * A roundup compares many tools, not Antwork against one, so it has no
 * `competitor` and gets its primary tag as a label instead. Drawing
 * "Antwork vs Competitor" on it would misdescribe the page.
 */
export function CompareVisual({ post, size }: { post: ComparePost; size: keyof typeof SIZES }) {
  const s = SIZES[size];

  if (!post.competitor) {
    return (
      <span className={`font-mono font-semibold uppercase tracking-[0.14em] text-[#FF6D1F] ${s.name}`}>
        {post.tags[0] ?? ''}
      </span>
    );
  }

  return (
    <>
      <Image src="/logo.svg" alt="Antwork" width={s.logo} height={s.logo} className={s.logoClass} />
      <span className={`font-semibold text-[#777777] ${s.vs}`}>vs</span>
      <div className={`${s.logoClass} flex items-center justify-center`}>
        {post.competitorLogo ? (
          <Image
            src={post.competitorLogo}
            alt={post.competitor}
            width={s.mark}
            height={s.mark}
            className="object-contain"
          />
        ) : (
          <span className={`font-semibold text-[#777777] ${s.vs}`}>{post.competitor.charAt(0)}</span>
        )}
      </div>
    </>
  );
}
