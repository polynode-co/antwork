'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ResultCta } from '@/components/tools/result-cta';
import { Check, Copy } from 'lucide-react';
import { trackToolView, trackToolUsage, trackResultCopy } from '@/lib/tool-analytics';
import { GUIDE_PLATFORMS, Platform, platformIcons, platformSizesData } from './size-data';

const platformKeys = GUIDE_PLATFORMS;

/** Longest edge of a preview box, in px. Ratios are drawn to scale within it. */
const PREVIEW = 84;

/**
 * The sizes, drawn to scale.
 *
 * A table of numbers makes 1080x1350 and 1080x1920 look like near-neighbours;
 * they are a portrait post and a full-screen story, and the difference is the
 * whole point. Each row now renders a box in its actual aspect ratio, so the
 * shape is readable before the digits are.
 *
 * The dimensions themselves are unchanged and still come from `size-data.tsx`,
 * which documents where each one is sourced and why the file exists.
 */
export default function ImageSizeGuide() {
  const t = useTranslations('tools.imageSizeGuide.component');
  const tTypes = useTranslations('tools.imageSizeGuide.component.imageTypes');
  const tNotes = useTranslations('tools.imageSizeGuide.component.notes');
  const [platform, setPlatform] = useState<Platform>('instagram');
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    trackToolView('image-size-guide');
  }, []);

  const sizes = platformSizesData[platform];

  /** Scale each box so the longer edge is PREVIEW px. */
  const box = useMemo(
    () => (width: number, height: number) => {
      const scale = PREVIEW / Math.max(width, height);
      return { width: Math.round(width * scale), height: Math.round(height * scale) };
    },
    [],
  );

  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      trackResultCopy('image-size-guide');
      setTimeout(() => setCopied(null), 1600);
    } catch {
      // error-reporting: log-only — clipboard is permission-gated and the
      // dimensions are on screen to read.
    }
  };

  return (
    <section className="px-4 pb-14">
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

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {sizes.map((size) => {
            const dims = `${size.width} × ${size.height}`;
            const preview = box(size.width, size.height);
            const key = `${platform}-${size.nameKey}`;
            const note = size.noteKey ? tNotes(size.noteKey, size.noteParams) : '';
            return (
              <div
                key={key}
                className="flex gap-4 bg-[#FDFCF9] border border-[#D8D3C9] rounded p-4"
              >
                {/* Drawn to scale — the shape is the information. */}
                <div
                  className="shrink-0 flex items-center justify-center"
                  style={{ width: PREVIEW, height: PREVIEW }}
                  aria-hidden
                >
                  <span
                    className="bg-[#FFF1E8] border border-[#F7D6C1] rounded-sm"
                    style={{ width: preview.width, height: preview.height }}
                  />
                </div>

                <div className="min-w-0 flex-1 flex flex-col">
                  <p className="font-ibm-plex text-[15px] font-semibold tracking-[-0.2px] text-[#1A1A1A]">
                    {tTypes(size.nameKey)}
                  </p>
                  <p className="font-mono text-[15px] text-[#1A1A1A] mt-1">{dims}</p>
                  <p className="font-mono text-[10.5px] tracking-[0.6px] text-[#8C857D] mt-0.5">
                    {size.aspectRatio}
                  </p>
                  {note && (
                    <p className="text-[12px] leading-[17px] text-[#777777] mt-1.5">{note}</p>
                  )}
                  <button
                    type="button"
                    onClick={() => copy(`${size.width}x${size.height}`, key)}
                    className="mt-auto pt-2 inline-flex items-center gap-1.5 self-start font-mono text-[9.5px] font-semibold tracking-[1px] uppercase text-[#8C857D] hover:text-[#FF6D1F] transition-colors"
                  >
                    {copied === key ? (
                      <>
                        <Check className="w-3 h-3 text-[#FF6D1F]" aria-hidden />
                        {t('copied')}
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" aria-hidden />
                        {t('copy')}
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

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
