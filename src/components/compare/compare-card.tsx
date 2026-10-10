import { Link } from '@/i18n/routing';
import { ComparePost } from '@/lib/compare';
import { shortTitleOf } from '@/lib/article-content';
import { cn } from '@/lib/utils';

/** What sort of comparison a card leads to, as its flame eyebrow. */
export function compareKind(post: ComparePost, labels: { headToHead: string; alternatives: string }): string {
  if (post.competitor) return labels.headToHead;
  if (post.slug.endsWith('-alternatives')) return labels.alternatives;
  return post.category ?? post.tags[0] ?? '';
}

/** Chips under a card: the two products of a head-to-head, else "12 servers". */
export function compareChips(post: ComparePost): string[] {
  if (post.competitor) return [post.competitor, 'Antwork'];
  if (post.itemCount && post.itemNoun) return [`${post.itemCount} ${post.itemNoun}`];
  return [];
}

/**
 * A comparison card, text only (Pencil `Card - …` in `UhOvz` / `k4tyW`). The
 * old one led with a cover: a "vs" logo pair, or for a roundup with no single
 * competitor, its tag set in big mono type in an empty box. Used by "Keep
 * comparing" and the /compare index.
 */
export function CompareCard({
  post,
  kind,
  compact = false,
  className,
}: {
  post: ComparePost;
  kind: string;
  /** Mobile swipe card: eyebrow and title only. */
  compact?: boolean;
  className?: string;
}) {
  const chips = compareChips(post);
  return (
    <Link
      href={`/compare/${post.slug}`}
      className={cn(
        'group flex flex-col gap-2 md:gap-3 bg-white border border-rule-strong rounded-[4px] p-4 md:p-5 hover:border-ink transition-colors',
        className
      )}
    >
      {kind && (
        <span className="font-mono text-[10.5px] md:text-[11px] font-semibold tracking-[1.2px] uppercase text-flame">
          {kind}
        </span>
      )}
      <h3 className="font-ibm-plex text-[16px] md:text-[18px] font-semibold leading-[1.3] text-ink group-hover:text-flame transition-colors">
        {shortTitleOf(post)}
      </h3>
      {!compact && post.description && (
        <p className="font-sans text-[14px] leading-[1.5] text-ink-soft line-clamp-3">{post.description}</p>
      )}
      {!compact && chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1 mt-auto">
          {chips.map((c) => (
            <span key={c} className="border border-rule-strong rounded-[3px] bg-band px-2 py-[2px] font-sans text-[12px] text-ink-soft">
              {c}
            </span>
          ))}
        </div>
      )}
    </Link>
  );
}
