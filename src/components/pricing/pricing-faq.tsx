import { ChevronDown } from 'lucide-react';
import { BracketLabel } from './plan-card';

/**
 * The pricing page's FAQ, as the Pencil frame draws it: the heading on the
 * left over a short flame rule, one bordered question per row on the right,
 * the first one open. Native `<details>`, so the answers are in the server
 * HTML and need no client state.
 */
export function PricingFaq({
  eyebrow,
  title,
  items,
}: {
  eyebrow: string;
  title: string;
  items: { question: string; answer: string }[];
}) {
  return (
    <section className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1.9fr)] md:gap-14">
      <div className="flex flex-col gap-3">
        <BracketLabel>{eyebrow}</BracketLabel>
        <h2 className="max-w-[320px] font-ibm-plex text-[32px] font-light leading-[1.15] text-ink md:text-[40px]">
          {title}
        </h2>
        <span className="mt-2 h-[3px] w-12 bg-flame" aria-hidden />
      </div>
      <div className="flex flex-col gap-3">
        {items.map((item, i) => (
          <details
            key={i}
            open={i === 0}
            className="group border-[1.5px] border-rule bg-band px-5 py-4 open:border-ink open:bg-white"
          >
            <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
              <span className="flex-1 font-sans text-[15px] font-semibold text-ink">{item.question}</span>
              <ChevronDown
                aria-hidden
                className="h-4 w-4 shrink-0 text-ink transition-transform group-open:rotate-180"
              />
            </summary>
            <p className="pt-2.5 font-sans text-[14px] leading-[1.6] text-ink-soft">{item.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
