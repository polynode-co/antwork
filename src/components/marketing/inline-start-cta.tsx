import { StartLink } from '@/components/marketing/start-link';
import { raisedButtonClass } from '@/components/ui/raised-button';
import type { StartCtaPlacement } from '@/lib/analytics';
import { cn } from '@/lib/utils';

/**
 * An article's inline start CTA: a full-width card inside the page, so a
 * phone reader meets it in the flow instead of only after the whole article,
 * where the rail's `CtaSidebar` lands. Compare pages put one under the short
 * answer and one at the end (#3240); blog posts one after the first section
 * and one at the end of the body (#3242).
 *
 * `href` is the signed-out destination (a topic's `/automate` page, or /login
 * by default); `placement` names it in `start_cta_clicked`.
 */
export function InlineStartCta({
  title,
  body,
  button,
  placement,
  href,
  className,
}: {
  title: string;
  body: string;
  button: string;
  placement: Extract<StartCtaPlacement, 'compare_inline' | 'compare_end' | 'blog_inline' | 'blog_end'>;
  href?: string;
  className?: string;
}) {
  return (
    <aside aria-label={title} className={className}>
      <div className="flex flex-col md:flex-row md:items-center gap-4 md:gap-8 border-[1.5px] border-ink rounded-[4px] bg-band px-5 py-5 md:px-7 md:py-6 shadow-[0_4px_0_0_theme(colors.lift)]">
        <div className="flex flex-col gap-1.5 flex-1 min-w-0">
          <p className="font-ibm-plex font-bold text-[19px] md:text-[21px] leading-[1.25] text-ink">{title}</p>
          <p className="font-sans text-[14.5px] leading-[1.5] text-ink-soft">{body}</p>
        </div>
        <StartLink
          label={button}
          placement={placement}
          href={href}
          className={raisedButtonClass('primary', 'md', 'justify-center shrink-0')}
        />
      </div>
    </aside>
  );
}
