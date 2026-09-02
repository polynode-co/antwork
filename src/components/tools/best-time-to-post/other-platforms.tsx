import React from 'react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { getMessages, createTranslator } from '@/lib/translations';
import { PLATFORM_DATA, PLATFORM_ORDER, PLATFORM_SLUG, type Platform } from './platform-data';

/**
 * The other seven networks, each with the window its own study names.
 *
 * Server-rendered on purpose: these are the leaf pages' outbound links, and
 * they carry the peak window as text, which is the part a crawler reads.
 */
export default function OtherPlatforms({
  locale,
  current,
}: {
  locale: string;
  current: Platform;
}) {
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.bestTimeToPost.platformPage.others');
  const tc = createTranslator(messages, 'tools.bestTimeToPost.component');
  const weekdays = tc.raw('weekdays') as string[];

  return (
    <section className="py-14 px-4 bg-[#FAF7F1] border-y border-[#E5E2DC]">
      <div className="container mx-auto">
        <div className="flex flex-wrap gap-6 items-end justify-between mb-6">
          <div>
            <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
              {t('eyebrow')}
            </p>
            <h2 className="font-ibm-plex text-[26px] font-semibold tracking-[-0.5px] text-[#1A1A1A]">
              {t('title')}
            </h2>
          </div>
          <Link
            href="/tools/best-time-to-post"
            className="inline-flex items-center gap-2 text-[#FF6D1F] font-semibold text-sm hover:gap-3 transition-all"
          >
            {t('compareAll')}
            <ArrowRight className="w-4 h-4" aria-hidden />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {PLATFORM_ORDER.filter((p) => p !== current).map((p) => {
            const entry = PLATFORM_DATA[p];
            return (
              <Link
                key={p}
                href={`/tools/best-time-to-post/${PLATFORM_SLUG[p]}`}
                className="group flex items-center justify-between gap-3 bg-[#FDFCF9] border border-[#D8D3C9] rounded px-4 py-3 hover:border-[#FF6D1F] transition-colors"
              >
                <span className="min-w-0">
                  <span className="block font-ibm-plex text-[14.5px] font-semibold tracking-[-0.15px] text-[#1A1A1A]">
                    {tc(`platforms.${p}`)}
                  </span>
                  <span className="block font-mono text-[10.5px] tracking-[0.2px] text-[#777777] mt-0.5">
                    {entry.headline.hours} · {weekdays[entry.bestDay].slice(0, 3)}
                  </span>
                </span>
                <ArrowUpRight
                  className="w-3.5 h-3.5 text-[#8C857D] group-hover:text-[#FF6D1F] transition-colors shrink-0"
                  aria-hidden
                />
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
