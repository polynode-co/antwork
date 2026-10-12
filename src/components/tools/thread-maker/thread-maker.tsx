'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import { Check, Copy } from 'lucide-react';
import { ResultCta } from '@/components/tools/result-cta';
import { trackToolView, trackToolUsage, trackResultCopy } from '@/lib/tool-analytics';
import { X_LIMIT, splitThread, xLength } from './split';

/**
 * Paste a draft, get an X thread.
 *
 * The split itself is `split.ts`, shared with the character counter. This page
 * adds what a thread needs that a counter does not: blank lines as deliberate
 * breaks, numbering you can turn off, and a copy button per post, because a
 * thread is posted one reply at a time.
 */
export default function ThreadMaker() {
  const t = useTranslations('tools.threadMaker.component');
  const [text, setText] = useState('');
  const [numbered, setNumbered] = useState(true);
  const [paragraphs, setParagraphs] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    trackToolView('thread-maker');
  }, []);

  const parts = useMemo(
    () => splitThread(text, { numbered, paragraphs }),
    [text, numbered, paragraphs],
  );

  const stats = useMemo(
    () => ({
      posts: parts.length,
      chars: [...text].length,
      weighted: xLength(text),
      words: text.trim() ? text.trim().split(/\s+/).length : 0,
    }),
    [text, parts.length],
  );

  const all = parts.join('\n\n');

  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      trackResultCopy('thread-maker');
      setTimeout(() => setCopied(null), 1600);
    } catch {
      // error-reporting: log-only — clipboard is permission-gated and the text
      // is on screen to select by hand.
    }
  };

  const toggle = (label: string, on: boolean, set: (v: boolean) => void, option: string) => (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => {
        set(!on);
        trackToolUsage('thread-maker', { option, enabled: !on });
      }}
      className={`inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-1 font-mono text-[9.5px] font-semibold tracking-[0.8px] uppercase transition-colors ${
        on
          ? 'bg-[#FFF1E8] border-[#FF6D1F] text-[#FF6D1F]'
          : 'bg-[#FDFCF9] border-[#D8D3C9] text-[#8C857D] hover:border-[#FF6D1F]'
      }`}
    >
      <Check className={`w-3 h-3 ${on ? '' : 'opacity-0'}`} aria-hidden />
      {label}
    </button>
  );

  return (
    <section className="px-4 pb-14">
      <div className="container mx-auto">
        <div className="border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden flex flex-col lg:flex-row">
          {/* ------------------------------------------------------ the draft */}
          <div className="lg:w-[46%] shrink-0 bg-[#FDFCF9] border-b-[1.5px] lg:border-b-0 lg:border-r-[1.5px] border-[#1A1A1A] flex flex-col">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-4 sm:px-5 py-3 bg-[#FAF7F1] border-b border-[#E5E2DC]">
              <label
                htmlFor="tm-text"
                className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase"
              >
                {t('label')}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {toggle(t('numbered', { example: `1/${Math.max(parts.length, 1)}` }), numbered, setNumbered, 'numbered')}
                {toggle(t('paragraphs'), paragraphs, setParagraphs, 'paragraphs')}
              </div>
            </div>
            <textarea
              id="tm-text"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (e.target.value.length === 1) trackToolUsage('thread-maker', { started: true });
              }}
              placeholder={t('placeholder')}
              rows={16}
              className="flex-1 w-full min-h-[18rem] px-5 py-5 bg-[#FDFCF9] text-[15px] leading-[24px] text-[#1A1A1A] resize-none focus:outline-none placeholder:text-[#B9B2A8]"
            />
            <dl className="grid grid-cols-2 sm:grid-cols-4 border-t border-[#E5E2DC]">
              {[
                { k: t('stats.posts'), v: stats.posts },
                { k: t('stats.characters'), v: stats.chars },
                { k: t('stats.weighted'), v: stats.weighted },
                { k: t('stats.words'), v: stats.words },
              ].map((stat, i) => (
                <div
                  key={stat.k}
                  className={`px-4 py-3.5 min-w-0 border-[#E5E2DC] ${i % 2 === 1 ? 'border-l' : ''} ${
                    i >= 2 ? 'border-t sm:border-t-0' : ''
                  } ${i === 2 ? 'sm:border-l' : ''}`}
                >
                  <dt className="font-mono text-[9px] font-semibold tracking-[1px] text-[#8C857D] uppercase truncate">
                    {stat.k}
                  </dt>
                  <dd className="font-ibm-plex text-[20px] sm:text-[22px] font-semibold text-[#1A1A1A] mt-0.5">
                    {stat.v.toLocaleString()}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {/* ------------------------------------------------------ the thread */}
          <div className="flex-1 min-w-0 bg-[#FFF1E8] px-3 sm:px-5 py-4 sm:py-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <p className="flex items-center gap-2 font-mono text-[10px] font-semibold tracking-[1.4px] text-[#FF6D1F] uppercase">
                <Image src="/x-logo.svg" alt="" width={14} height={14} className="w-3.5 h-3.5" unoptimized />
                {parts.length > 0
                  ? t('count', { count: parts.length, limit: X_LIMIT })
                  : t('emptyEyebrow')}
              </p>
              {parts.length > 0 && (
                <button
                  type="button"
                  onClick={() => copy(all, 'all')}
                  className="shrink-0 inline-flex items-center gap-2 bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_2px_0px_0px_#525252] px-3 py-1.5 text-[13px] font-semibold hover:bg-[#FAF7F1] transition-colors"
                >
                  {copied === 'all' ? <Check className="w-3.5 h-3.5 text-[#FF6D1F]" aria-hidden /> : <Copy className="w-3.5 h-3.5" aria-hidden />}
                  {copied === 'all' ? t('copied') : t('copyAll')}
                </button>
              )}
            </div>

            {parts.length === 0 ? (
              <p className="text-[13.5px] leading-[21px] text-[#555555] bg-[#FDFCF9] border border-dashed border-[#F7D6C1] rounded px-4 py-6">
                {t('empty')}
              </p>
            ) : (
              <ol className="flex flex-col gap-2.5 lg:max-h-[34rem] lg:overflow-y-auto">
                {parts.map((part, i) => {
                  const weight = xLength(part);
                  return (
                    <li key={i} className="bg-[#FDFCF9] border border-[#D8D3C9] rounded px-3.5 py-3 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-semibold tracking-[1px] text-[#1A1A1A]">
                          {i + 1}/{parts.length}
                        </span>
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-[10px] text-[#8C857D]">
                            {weight} / {X_LIMIT}
                          </span>
                          <button
                            type="button"
                            onClick={() => copy(part, `p${i}`)}
                            aria-label={t('copyOneLabel', { n: i + 1 })}
                            className="inline-flex items-center gap-1 bg-[#FDFCF9] border border-[#D8D3C9] rounded-[3px] px-2 py-0.5 font-mono text-[9px] font-semibold tracking-[0.8px] uppercase text-[#555555] hover:border-[#FF6D1F] hover:text-[#FF6D1F] transition-colors"
                          >
                            {copied === `p${i}` ? <Check className="w-2.5 h-2.5 text-[#FF6D1F]" aria-hidden /> : <Copy className="w-2.5 h-2.5" aria-hidden />}
                            {copied === `p${i}` ? t('copied') : t('copy')}
                          </button>
                        </div>
                      </div>
                      <p className="text-[13.5px] leading-[20px] text-[#1A1A1A] whitespace-pre-wrap break-words">
                        {part}
                      </p>
                      <span className="block h-1 bg-[#F7D6C1] rounded-sm overflow-hidden">
                        <span
                          className="block h-full bg-[#FF6D1F] rounded-sm"
                          style={{ width: `${Math.min((weight / X_LIMIT) * 100, 100)}%` }}
                        />
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
            <p className="text-xs leading-[18px] text-[#777777]">{t('xNote')}</p>
          </div>
        </div>

        {parts.length > 0 && (
          <ResultCta
            tool="thread-maker"
            className="mt-6"
            title={t('resultCta.title')}
            prompt={t('resultCta.prompt')}
            copyText={`${t('resultCta.prompt')}\n\n${all}`}
            buttonLabel={t('resultCta.button')}
          />
        )}
      </div>
    </section>
  );
}
