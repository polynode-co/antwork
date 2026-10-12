'use client';

import React, { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Copy } from 'lucide-react';
import { ResultCta } from '@/components/tools/result-cta';
import { trackResultCopy, trackToolView } from '@/lib/tool-analytics';
import { Platform, platformSizesData } from './size-data';

/** Longest edge of a preview box, in px. Ratios are drawn to scale within it. */
const PREVIEW = 84;

/** Scale a size so its longer edge is PREVIEW px. */
const box = (width: number, height: number) => {
  const scale = PREVIEW / Math.max(width, height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
};

/**
 * One platform's sizes, drawn to scale, each with a copy button.
 *
 * A table of numbers makes 1080x1350 and 1080x1920 look like near-neighbours;
 * they are a portrait post and a full-screen story, and the difference is the
 * whole point. Each card renders a box in its actual aspect ratio, so the
 * shape is readable before the digits are.
 *
 * Shared by the hub's tabbed guide and the per-platform leaves. The
 * dimensions come from `size-data.tsx` and nowhere else.
 */
export default function SizeCards({ platform }: { platform: Platform }) {
  const t = useTranslations('tools.imageSizeGuide.component');
  const tTypes = useTranslations('tools.imageSizeGuide.component.imageTypes');
  const tNotes = useTranslations('tools.imageSizeGuide.component.notes');
  const [copied, setCopied] = useState<string | null>(null);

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
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
      {platformSizesData[platform].map((size) => {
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
  );
}

/**
 * A leaf's interactive half: its platform's cards and the next step under
 * them. The page around it is server-rendered; this is the part that copies,
 * and the part that records the view.
 */
export function LeafSizes({
  platform,
  cta,
}: {
  platform: Platform;
  cta: { title: string; prompt: string; button: string };
}) {
  useEffect(() => {
    trackToolView('image-size-guide');
  }, []);

  return (
    <>
      <SizeCards platform={platform} />
      <ResultCta
        tool="image-size-guide"
        className="mt-8"
        title={cta.title}
        prompt={cta.prompt}
        buttonLabel={cta.button}
      />
    </>
  );
}
