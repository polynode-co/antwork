import { FaqSection } from '@/components/marketing/faq-section';
import { ARTICLE_CONTAINER } from '@/components/blog/article-chrome';
import { cn } from '@/lib/utils';

/**
 * Compare-page FAQ (Pencil `ArGse`): a full-width band holding the site's one
 * FAQ accordion, first answer open. `data-toc-label` puts it in the article's
 * table of contents as "FAQ" rather than its full headline.
 *
 * No "Still stuck? Talk to us" link: the footer right under it carries the
 * page's closing call to action.
 */
export function CompareFaq({
  faqs,
  title,
  tocLabel,
}: {
  faqs: { question: string; answer: string }[];
  title: string;
  tocLabel: string;
}) {
  if (!faqs || faqs.length === 0) return null;

  return (
    <section id="faq" data-toc-label={tocLabel} className="scroll-mt-24 bg-band border-y border-rule">
      <div className={cn(ARTICLE_CONTAINER, 'py-10 md:py-[72px]')}>
        <FaqSection title={title} items={faqs} link={null} />
      </div>
    </section>
  );
}
