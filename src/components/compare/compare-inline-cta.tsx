import { StartLink } from '@/components/marketing/start-link';
import { ARTICLE_CONTAINER } from '@/components/blog/article-chrome';
import { raisedButtonClass } from '@/components/ui/raised-button';
import type { StartCtaPlacement } from '@/lib/analytics';
import { cn } from '@/lib/utils';

/**
 * A compare page's inline start CTA (#3240): one under the short answer and
 * key takeaways, one at the end. The rail's `CtaSidebar` was the only ask and
 * on a phone it sits after the whole article.
 * Full width at every size, so it is the first thing a
 * phone reader meets after the short answer.
 */
export function CompareInlineCta({
  title,
  body,
  button,
  placement,
  className,
}: {
  title: string;
  body: string;
  button: string;
  placement: Extract<StartCtaPlacement, 'compare_inline' | 'compare_end'>;
  className?: string;
}) {
  return (
    <aside aria-label={title} className={cn(ARTICLE_CONTAINER, className)}>
      <div className="flex flex-col md:flex-row md:items-center gap-4 md:gap-8 border-[1.5px] border-ink rounded-[4px] bg-band px-5 py-5 md:px-7 md:py-6 shadow-[0_4px_0_0_theme(colors.lift)]">
        <div className="flex flex-col gap-1.5 flex-1 min-w-0">
          <p className="font-ibm-plex font-bold text-[19px] md:text-[21px] leading-[1.25] text-ink">{title}</p>
          <p className="font-sans text-[14.5px] leading-[1.5] text-ink-soft">{body}</p>
        </div>
        <StartLink
          label={button}
          placement={placement}
          className={raisedButtonClass('primary', 'md', 'justify-center shrink-0')}
        />
      </div>
    </aside>
  );
}
