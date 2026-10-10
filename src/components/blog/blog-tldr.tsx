import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';

/**
 * "The short version" (Pencil `TL;DR` in `cqnnu`): the post's `tldr` as a
 * checked list in a band box at the top of the reading column. Flat ink
 * border, not the raised card: within an article only the CTA lifts.
 */
export function BlogTldr({ items }: { items: string[] }) {
  const t = useTranslations('blogPost');

  if (!items || items.length === 0) return null;

  return (
    <aside className="mb-10 flex flex-col gap-3 border-[1.5px] border-ink rounded-[4px] bg-band px-[18px] py-5 md:px-[22px]">
      <h2 className="font-mono text-[11px] font-semibold tracking-[1.4px] uppercase text-flame">
        {t('shortVersion')}
      </h2>
      <ul className="flex flex-col gap-3">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-2.5">
            <Check className="w-4 h-4 text-flame mt-[3px] shrink-0" strokeWidth={2.25} aria-hidden />
            <p className="font-sans text-[15px] md:text-[15.5px] leading-[1.5] text-ink">{item}</p>
          </li>
        ))}
      </ul>
    </aside>
  );
}
