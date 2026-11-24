'use client';

import React, { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ResultCta } from '@/components/tools/result-cta';
import { trackToolView, trackToolUsage } from '@/lib/tool-analytics';
import { GUIDE_PLATFORMS, Platform, platformIcons } from './size-data';
import SizeCards from './size-cards';

const platformKeys = GUIDE_PLATFORMS;

/**
 * The hub's tabbed guide: every platform behind one switch. Each platform also
 * has its own leaf, `/tools/image-size-guide/<slug>`, which renders the same
 * `SizeCards` without the tabs.
 */
export default function ImageSizeGuide() {
  const t = useTranslations('tools.imageSizeGuide.component');
  const [platform, setPlatform] = useState<Platform>('instagram');

  useEffect(() => {
    trackToolView('image-size-guide');
  }, []);

  return (
    <section data-md-skip className="px-4 pb-14">
      <div className="container mx-auto">
        <div
          className="flex flex-wrap gap-2 mb-6"
          role="tablist"
          aria-label={t('selectPlatform')}
        >
          {platformKeys.map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={platform === p}
              onClick={() => {
                setPlatform(p);
                trackToolUsage('image-size-guide', { platform: p });
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded border text-[13px] transition-colors ${
                platform === p
                  ? 'bg-[#1A1A1A] border-[#1A1A1A] text-[#FDFCF9] font-semibold'
                  : 'bg-[#FDFCF9] border-[#D8D3C9] text-[#555555] hover:border-[#FF6D1F]'
              }`}
            >
              <span className={platform === p ? 'brightness-0 invert' : ''} aria-hidden>
                {platformIcons[p]}
              </span>
              {t(`platforms.${p}`)}
            </button>
          ))}
        </div>

        <SizeCards platform={platform} />

        <ResultCta
          tool="image-size-guide"
          className="mt-8"
          title={t('resultCta.title', { platform: t(`platforms.${platform}`) })}
          prompt={t('resultCta.prompt', { platform: t(`platforms.${platform}`) })}
          buttonLabel={t('resultCta.button')}
        />
      </div>
    </section>
  );
}
