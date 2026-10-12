'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ResultCta } from '@/components/tools/result-cta';
import { Copy, Check } from 'lucide-react';
import { trackToolView, trackToolUsage, trackResultCopy } from '@/lib/tool-analytics';
import { applyStyle, fonts, type FontKey } from './fonts';

export default function FontGenerator() {
  const t = useTranslations('tools.fontGenerator.component');
  const [text, setText] = useState('');
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    trackToolView('font-generator');
  }, []);

  const sample = text || t('sample');
  const styles = useMemo(
    () =>
      (Object.keys(fonts) as FontKey[]).map((key) => ({
        key,
        // The label is the style's own name rendered in that style, so a card
        // demonstrates itself and the two can never disagree.
        label: applyStyle(fonts[key], fonts[key].label),
        output: applyStyle(fonts[key], sample),
      })),
    [sample],
  );

  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      trackResultCopy('font-generator');
      trackToolUsage('font-generator', { style: key });
      setTimeout(() => setCopied(null), 1600);
    } catch {
      // error-reporting: log-only — clipboard is permission-gated and the text
      // is on screen to select by hand.
    }
  };

  return (
    <section className="px-4 pb-14">
      <div className="container mx-auto">
        <div className="bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden">
          <label
            htmlFor="fg-text"
            className="block font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase px-6 pt-5 pb-2"
          >
            {t('label')}
          </label>
          <input
            id="fg-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('placeholder')}
            className="w-full px-6 pb-5 bg-[#FDFCF9] font-ibm-plex text-[26px] text-[#1A1A1A] focus:outline-none placeholder:text-[#B9B2A8]"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-6">
          {styles.map((style) => (
            <button
              key={style.key}
              type="button"
              onClick={() => copy(style.output, style.key)}
              className="group min-w-0 text-left bg-[#FDFCF9] border border-[#D8D3C9] rounded px-4 py-3.5 hover:border-[#FF6D1F] transition-colors overflow-hidden"
            >
              <span className="flex items-center justify-between gap-3 mb-1.5 min-w-0">
                <span className="font-mono text-[9.5px] font-semibold tracking-[1.2px] text-[#8C857D] uppercase truncate">
                  {style.label}
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-semibold tracking-[1px] text-[#8C857D] group-hover:text-[#FF6D1F] transition-colors">
                  {copied === style.key ? (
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
                </span>
              </span>
              <span
                className={`block text-[19px] leading-[28px] break-all ${
                  text ? 'text-[#1A1A1A]' : 'text-[#8C857D]'
                }`}
              >
                {style.output}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-6 bg-[#FFF1E8] border border-l-[3px] border-[#FF6D1F] rounded px-5 py-4">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#1A1A1A] uppercase mb-2">
            {t('caveat.key')}
          </p>
          <p className="text-[13.5px] leading-[21px] text-[#555555]">{t('caveat.body')}</p>
        </div>

        {text.trim() && (
          <ResultCta
            tool="font-generator"
            className="mt-6"
            title={t('resultCta.title')}
            prompt={t('resultCta.prompt')}
            copyText={`${t('resultCta.prompt')}\n\n${text}`}
            buttonLabel={t('resultCta.button')}
          />
        )}
      </div>
    </section>
  );
}
