'use client';

import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';

/**
 * The article's key-takeaways aside.
 *
 * Flat ink border, not the raised card: this sits inside the reading column,
 * where a lifted surface competes with the prose. Within an article only the
 * CTA lifts (see `blog-post-sidebar.tsx`), which is the app-surface rule —
 * shadow marks the primary action, not every box.
 *
 * The `keyTakeaways` string already existed in both locales and was never
 * rendered, so the panel had no label at all.
 */
export function BlogTldr({ items }: { items: string[] }) {
  const t = useTranslations('blogPost');

  if (!items || items.length === 0) return null;

  return (
    <aside className="mb-12 bg-band border-[1.5px] border-ink p-6 md:p-7 flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <span className="w-6 h-px bg-flame" aria-hidden />
        <h2 className="font-sans text-[11px] font-bold tracking-[0.25em] text-flame uppercase">
          {t('keyTakeaways')}
        </h2>
      </div>
      <ul className="flex flex-col gap-3.5">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-3">
            <Check className="w-4 h-4 text-flame mt-1 shrink-0" strokeWidth={2.5} />
            <p className="font-sans text-[15px] leading-[1.65] text-ink">
              {item}
            </p>
          </li>
        ))}
      </ul>
    </aside>
  );
}
