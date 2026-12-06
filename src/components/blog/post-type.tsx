import Image from 'next/image';
import { BarChart3, Feather, ListChecks } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PostType } from '@/lib/blog-shared';
import { CoverPlaceholder } from '@/components/blog/cover-placeholder';

/**
 * The pieces every blog surface shares, so the home, the post header and the
 * related cards read as one blog: the type badge (Guide, Data study,
 * Article), its icon, and a cover frame. No hooks: server and client trees
 * both render them, with the label passed in from the caller's translations.
 */

export const blogEyebrow = 'font-mono text-[11px] font-semibold uppercase tracking-[1.4px]';

export function TypeIcon({ type, className }: { type: PostType; className?: string }) {
  if (type === 'guide') return <ListChecks className={className} aria-hidden />;
  if (type === 'data') return <BarChart3 className={className} aria-hidden />;
  return <Feather className={className} aria-hidden />;
}

/** Data studies wear the orange badge, guides the ink one, articles the outline. */
export function TypeBadge({ type, label, className }: { type: PostType; label: string; className?: string }) {
  return (
    <span
      className={cn(
        blogEyebrow,
        'inline-flex shrink-0 items-center gap-1.5 rounded-[3px] border-[1.5px] border-ink px-2 py-[3px] text-[10px] leading-none',
        type === 'data' ? 'bg-flame text-ink' : type === 'guide' ? 'bg-ink text-white' : 'bg-paper text-ink',
        className
      )}
    >
      <TypeIcon type={type} className="h-3 w-3" />
      {label}
    </span>
  );
}

/** A post's cover, shown whole when `aspect` is given, or the Antwork mark when there is none (#3438). */
export function BlogCover({
  image,
  alt = '',
  className,
  aspect,
  sizes,
  priority = false,
}: {
  image?: string;
  /** The post title on the post's own header; empty beside a title that already says it. */
  alt?: string;
  className?: string;
  /** Width / height, so the cover is not cropped: several covers carry their title as text. */
  aspect?: number;
  sizes: string;
  priority?: boolean;
}) {
  return (
    <div className={cn('relative overflow-hidden bg-band', className)} style={aspect ? { aspectRatio: String(aspect) } : undefined}>
      {/* `priority` preloads the cover, and on a phone it is the post's LCP:
          `fetchPriority` puts it ahead of the page's ~30 script chunks, which
          otherwise share the connection with it (#3746). */}
      {image ? (
        <Image src={image} alt={alt} fill sizes={sizes} priority={priority} fetchPriority={priority ? 'high' : undefined} className="object-cover" />
      ) : (
        <CoverPlaceholder />
      )}
    </div>
  );
}
