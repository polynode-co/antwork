'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { Check, Copy } from 'lucide-react';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { ResultCta } from '@/components/tools/result-cta';
import { trackResultCopy, trackToolUsage, trackToolView } from '@/lib/tool-analytics';
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';
import { weightedLength } from '@/lib/platforms/common/weighted-count';
import { cn } from '@/lib/utils';
import { NICHES } from './niches';
import {
  capitalise,
  formatTags,
  generateTags,
  matchNiches,
  sourceWords,
  type GenerateInput,
} from './generate';
import { HASHTAG_PLATFORMS, HASHTAG_RULES, defaultTagCount, type HashtagPlatform } from './hashtag-rules';

/**
 * Topic in, hashtags out, sized to the platform's own rule.
 *
 * Nothing leaves the browser and nothing is written by a model: the tags come
 * from the reader's words and the hand-picked niche sets (`generate.ts`). The
 * caption, and tags written from the reader's past posts, are the step after,
 * in their own AI through Antwork, which is what the result CTA offers.
 */
export default function HashtagGenerator() {
  const t = useTranslations('tools.hashtagGenerator.component');
  const locale = useLocale() === 'es' ? 'es' : 'en';
  const [topic, setTopic] = useState('');
  const [place, setPlace] = useState('');
  const [brand, setBrand] = useState('');
  const [platform, setPlatform] = useState<HashtagPlatform>('instagram');
  const [pickedNiches, setPickedNiches] = useState<string[]>([]);
  const [capitalised, setCapitalised] = useState(false);
  const [override, setOverride] = useState<{ key: string; tags: Set<string> } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    trackToolView('hashtag-generator');
  }, []);

  const input: GenerateInput = useMemo(
    () => ({ topic, place, brand, niches: pickedNiches, locale }),
    [topic, place, brand, pickedNiches, locale],
  );
  const candidates = useMemo(() => generateTags(input), [input]);
  const matched = useMemo(() => new Set(matchNiches(topic).map((n) => n.id)), [topic]);

  const rule = HASHTAG_RULES[platform];
  const preselect = defaultTagCount(platform);
  const candidateKey = candidates.map((c) => c.tag).join(' ');

  // A new set of candidates, or a platform with a different rule, starts from
  // the platform's own count again: the reader's picks belong to the key they
  // were made under.
  const selectionKey = `${platform}|${candidateKey}`;
  const selected = useMemo(() => {
    if (override?.key === selectionKey) return override.tags;
    const tags = candidates.map((c) => c.tag);
    return new Set(preselect === undefined ? tags : tags.slice(0, preselect));
  }, [override, selectionKey, candidates, preselect]);

  const display = (tag: (typeof candidates)[number]) =>
    capitalised ? capitalise(tag, sourceWords(tag, input)) : tag.tag;

  const chosen = candidates.filter((c) => selected.has(c.tag)).map(display);
  const line = formatTags(chosen);
  const limit = PLATFORM_TEXT_LIMITS[platform];
  const used = weightedLength(platform, line);
  const atCap = rule.max !== undefined && selected.size >= rule.max;
  const name = PLATFORM_BRAND[platform].name;

  const toggle = (tag: string) => {
    const next = new Set(selected);
    if (next.has(tag)) next.delete(tag);
    else if (rule.max === undefined || next.size < rule.max) next.add(tag);
    setOverride({ key: selectionKey, tags: next });
  };

  const pickPlatform = (next: HashtagPlatform) => {
    setPlatform(next);
    trackToolUsage('hashtag-generator', { action: 'platform', platform: next });
  };

  const toggleNiche = (id: string) => {
    setPickedNiches((prev) => (prev.includes(id) ? prev.filter((n) => n !== id) : [...prev, id]));
    trackToolUsage('hashtag-generator', { action: 'niche', niche: id });
  };

  const copy = async () => {
    trackResultCopy('hashtag-generator', { platform, count: chosen.length });
    try {
      await navigator.clipboard.writeText(line);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // error-reporting: log-only — clipboard is permission-gated and the
      // tags are on screen to select by hand.
    }
  };

  const ruleNote = rule.max !== undefined
    ? t('rule.max', { platform: name, max: rule.max })
    : rule.recommended !== undefined
      ? t('rule.recommended', { platform: name, recommended: rule.recommended })
      : rule.shownByTitle !== undefined
        ? t('rule.youtube', { shown: rule.shownByTitle, ignored: rule.ignoredAbove ?? '' })
        : t('rule.none', { platform: name, limit: limit.toLocaleString() });

  const inputClass =
    'w-full bg-white border border-[#D8D3C9] rounded px-3.5 py-2.5 text-[15px] text-[#1A1A1A] focus:outline-none focus:border-[#1A1A1A] placeholder:text-[#B9B2A8]';
  const labelClass = 'font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase';

  return (
    <section className="px-4 pb-16">
      <div className="container mx-auto flex flex-col gap-5">
        <div className="border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden flex flex-col lg:flex-row">
          {/* ------------------------------------------------------ inputs */}
          <div className="lg:w-[46%] shrink-0 bg-[#FDFCF9] border-b-[1.5px] lg:border-b-0 lg:border-r-[1.5px] border-[#1A1A1A] p-6 flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <label htmlFor="hg-topic" className={labelClass}>{t('topicLabel')}</label>
              <input
                id="hg-topic"
                value={topic}
                onChange={(e) => {
                  setTopic(e.target.value);
                  if (e.target.value.length === 1) trackToolUsage('hashtag-generator', { started: true });
                }}
                placeholder={t('topicPlaceholder')}
                className={inputClass}
              />
              <p className="text-[12.5px] leading-[18px] text-[#777777]">{t('topicHint')}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-2">
                <label htmlFor="hg-place" className={labelClass}>{t('placeLabel')}</label>
                <input
                  id="hg-place"
                  value={place}
                  onChange={(e) => setPlace(e.target.value)}
                  placeholder={t('placePlaceholder')}
                  className={inputClass}
                />
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor="hg-brand" className={labelClass}>{t('brandLabel')}</label>
                <input
                  id="hg-brand"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder={t('brandPlaceholder')}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className={labelClass}>{t('platformLabel')}</span>
              <div className="flex flex-wrap gap-2">
                {HASHTAG_PLATFORMS.map((p) => (
                  <Chip key={p} active={platform === p} onClick={() => pickPlatform(p)}>
                    <Image
                      src={PLATFORM_BRAND[p].logo}
                      alt=""
                      width={14}
                      height={14}
                      unoptimized
                      className={cn('w-3.5 h-3.5 object-contain', platform === p && (p === 'x' || p === 'tiktok') && 'invert')}
                    />
                    {PLATFORM_BRAND[p].name}
                  </Chip>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className={labelClass}>{t('nicheLabel')}</span>
              <div className="flex flex-wrap gap-1.5">
                {NICHES.map((niche) => {
                  const active = matched.has(niche.id) || pickedNiches.includes(niche.id);
                  return (
                    <button
                      key={niche.id}
                      type="button"
                      aria-pressed={active}
                      // A niche the topic already matched stays on: it is in the
                      // output because of the words, not the chip.
                      disabled={matched.has(niche.id)}
                      onClick={() => toggleNiche(niche.id)}
                      className={cn(
                        'rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors',
                        active
                          ? 'bg-[#FFF1E8] border-[#FF6D1F] text-[#1A1A1A]'
                          : 'bg-white border-[#D8D3C9] text-[#555555] hover:border-[#1A1A1A]',
                      )}
                    >
                      {t(`niches.${niche.id}`)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* ------------------------------------------------------ output */}
          <div className="flex-1 bg-[#FFF1E8] p-6 flex flex-col gap-4 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#FF6D1F] uppercase">
                {t('resultLabel', { platform: name })}
              </p>
              <label className="inline-flex items-center gap-2 text-[12.5px] text-[#555555] cursor-pointer">
                <input
                  type="checkbox"
                  checked={capitalised}
                  onChange={(e) => setCapitalised(e.target.checked)}
                  className="accent-[#FF6D1F]"
                />
                {t('capitalise')}
              </label>
            </div>

            {candidates.length === 0 ? (
              <p className="text-[14px] leading-[22px] text-[#555555]">{t('empty')}</p>
            ) : (
              <>
                <ul className="flex flex-wrap gap-2" aria-label={t('candidatesLabel')}>
                  {candidates.map((c) => {
                    const on = selected.has(c.tag);
                    const blocked = !on && atCap;
                    return (
                      <li key={c.tag}>
                        <button
                          type="button"
                          aria-pressed={on}
                          disabled={blocked}
                          onClick={() => toggle(c.tag)}
                          className={cn(
                            'rounded-[3px] border px-2.5 py-1 font-mono text-[12.5px] transition-colors',
                            on
                              ? 'bg-[#1A1A1A] border-[#1A1A1A] text-white'
                              : 'bg-[#FDFCF9] border-[#D8D3C9] text-[#555555] hover:border-[#1A1A1A]',
                            blocked && 'opacity-40 cursor-not-allowed hover:border-[#D8D3C9]',
                          )}
                        >
                          #{display(c)}
                        </button>
                      </li>
                    );
                  })}
                </ul>

                <div className="bg-[#FDFCF9] border border-[#F7D6C1] rounded px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3">
                  <p className="flex-1 min-w-0 font-mono text-[13px] leading-[20px] text-[#1A1A1A] break-words">
                    {line || t('noneSelected')}
                  </p>
                  <button
                    type="button"
                    onClick={copy}
                    disabled={!line}
                    className="self-start sm:self-auto shrink-0 inline-flex items-center gap-1.5 bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_2px_0px_0px_#525252] px-3 py-1.5 text-[12.5px] font-semibold hover:bg-[#FAF7F1] transition-colors disabled:opacity-40"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-[#FF6D1F]" aria-hidden /> : <Copy className="w-3.5 h-3.5" aria-hidden />}
                    {copied ? t('copied') : t('copy')}
                  </button>
                </div>

                <p className="font-mono text-[11px] tracking-[0.4px] text-[#555555]" aria-live="polite">
                  {t('usage', { count: chosen.length, used: used.toLocaleString(), limit: limit.toLocaleString(), platform: name })}
                </p>
              </>
            )}

            <div className="mt-auto pt-3 border-t border-[#F7D6C1] text-[12.5px] leading-[19px] text-[#555555]">
              <p>{ruleNote}</p>
              {rule.source && (
                <a
                  href={rule.source.url}
                  target="_blank"
                  rel="noopener nofollow"
                  className="inline-block mt-1 font-semibold text-[#1A1A1A] underline decoration-[#D8D3C9] underline-offset-2 hover:decoration-[#FF6D1F]"
                >
                  {t('source', { publisher: rule.source.publisher })}
                </a>
              )}
            </div>
          </div>
        </div>

        {line && (
          <ResultCta
            tool="hashtag-generator"
            title={t('resultCta.title', { platform: name })}
            prompt={t('resultCta.prompt', { platform: name, tags: line })}
            buttonLabel={t('resultCta.button')}
          />
        )}
      </div>
    </section>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-[7px] text-[13px] font-semibold transition-colors',
        active
          ? 'bg-[#1A1A1A] border-[#1A1A1A] text-white'
          : 'bg-white border-[#D8D3C9] text-[#1A1A1A] hover:border-[#1A1A1A]',
      )}
    >
      {children}
    </button>
  );
}
