import React from 'react';
import { getMessages, createTranslator } from '@/lib/translations';
import { SOURCES } from './platform-data';

/**
 * Credits every study the numbers come from.
 *
 * This is not decoration. The page states specific hours as fact, and until
 * 2026-09 those hours were invented — a set of curves typed to look plausible,
 * carrying a code comment that admitted as much while the page said nothing.
 * Naming the studies is what makes the claims checkable by a reader, and it is
 * also what a page has to do to be worth citing on a query this competitive.
 */
export default function DataSources({ locale }: { locale: string }) {
  const t = createTranslator(getMessages(locale), 'tools.bestTimeToPost.sources');
  const tDatasets = createTranslator(getMessages(locale), 'tools.bestTimeToPost.platformPage.datasets');

  return (
    <section className="py-12 px-4 bg-[#FDFCF9] border-t border-[#E5E2DC]">
      <div className="container mx-auto">
        <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-3">
          {t('eyebrow')}
        </p>
        <p className="text-[13.5px] leading-[21px] text-[#555555] max-w-3xl mb-5">
          {t('intro')}
        </p>
        <ul className="flex flex-col gap-3 max-w-3xl">
          {SOURCES.map((source) => (
            <li key={source.url} className="text-[13px] leading-[20px] text-[#555555]">
              <a
                href={source.url}
                target="_blank"
                rel="noopener nofollow"
                className="font-semibold text-[#1A1A1A] underline decoration-[#D8D3C9] underline-offset-2 hover:decoration-[#FF6D1F]"
              >
                {source.publisher}, &ldquo;{source.title}&rdquo;
              </a>
              <span className="text-[#777777]">
                {' '}&mdash; {tDatasets(source.datasetKey)}. {t('publishedOn', { date: source.published })}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
