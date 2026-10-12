import React from 'react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { getMessages, createTranslator } from '@/lib/translations';
import {
  GUIDE_PLATFORMS,
  PLATFORM_LOGO,
  type Platform,
  formatDims,
  headlineSize,
  sizeGuideHref,
} from './size-data';

/**
 * Links to the per-platform leaves, each carrying the size its page leads
 * with. On a leaf it is the "other six" (`current` set, plus a way back to the
 * hub); on the hub it is all seven.
 *
 * Server-rendered for the same reason `OtherPlatforms` is on the best-time
 * leaves: these are internal links and the dimension is text a crawler reads.
 */
export default function LeafLinks({
  locale,
  current,
}: {
  locale: string;
  current?: Platform;
}) {
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.imageSizeGuide.leaf');
  const tc = createTranslator(messages, 'tools.imageSizeGuide.component');
  const platforms = GUIDE_PLATFORMS.filter((p) => p !== current);

  return (
    <section className="py-14 px-4 bg-[#FAF7F1] border-y border-[#E5E2DC]">
      <div className="container mx-auto">
        <div className="flex flex-wrap gap-6 items-end justify-between mb-6">
          <div>
            <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
              {current ? t('others.eyebrow') : t('hubLinks.eyebrow')}
            </p>
            <h2 className="font-ibm-plex text-[26px] font-semibold tracking-[-0.5px] text-[#1A1A1A]">
              {current ? t('others.title', { count: platforms.length }) : t('hubLinks.title')}
            </h2>
          </div>
          {current && (
            <Link
              href="/tools/image-size-guide"
              className="inline-flex items-center gap-2 text-[#FF6D1F] font-semibold text-sm hover:gap-3 transition-all"
            >
              {t('others.all')}
              <ArrowRight className="w-4 h-4" aria-hidden />
            </Link>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {platforms.map((p) => {
            const size = headlineSize(p);
            const Logo = PLATFORM_LOGO[p];
            return (
              <Link
                key={p}
                href={sizeGuideHref(p)}
                className="group flex items-center gap-3 bg-[#FDFCF9] border border-[#D8D3C9] rounded px-4 py-3 hover:border-[#FF6D1F] transition-colors"
              >
                <Logo className="w-5 h-5 shrink-0" size={20} />
                <span className="min-w-0 flex-1">
                  <span className="block font-ibm-plex text-[14.5px] font-semibold tracking-[-0.15px] text-[#1A1A1A]">
                    {tc(`platforms.${p}`)}
                  </span>
                  <span className="block font-mono text-[10.5px] tracking-[0.2px] text-[#777777] mt-0.5">
                    {tc(`imageTypes.${size.nameKey}`)} · {formatDims(size)}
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
