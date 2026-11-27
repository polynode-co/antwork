'use client';

import React, { useMemo, useState, useEffect } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { ResultCta } from '@/components/tools/result-cta';
import { Check, Copy } from 'lucide-react';
import { trackToolView, trackToolUsage, trackResultCopy } from '@/lib/tool-analytics';
import { PLATFORM_TEXT_LIMITS, DERIVED_TITLE_LIMITS } from '@/lib/platforms/common/text-validations';
import { weightedLength } from '@/lib/platforms/common/weighted-count';
import { splitThread } from '@/components/tools/thread-maker/split';
import { HASHTAG_RULES } from '@/components/tools/hashtag-generator/hashtag-rules';
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';

type Platform = keyof typeof PLATFORM_TEXT_LIMITS;

/** Display order, tightest limit first — the binding constraint is the answer. */
const PLATFORMS = (PUBLIC_PLATFORMS as Platform[]).sort(
  (a, b) => PLATFORM_TEXT_LIMITS[a] - PLATFORM_TEXT_LIMITS[b],
);

/**
 * One box, every platform's verdict at once.
 *
 * The old version made you pick a platform from four and told you about that
 * one. The question people actually have when writing a cross-posted caption is
 * "which network does this break first", which a picker can only answer by
 * being clicked four times.
 *
 * Counts come from the publisher's own code, not a re-implementation:
 * `PLATFORM_TEXT_LIMITS` is read straight out of `platform-rules.json`, and X
 * goes through `weightedLength`, which is what the publisher enforces. Most
 * counters get X wrong — it weights most non-Latin characters as 2 and counts
 * any URL as 23 regardless of length.
 */
/** Hashtags as Instagram links them: `#` then letters, digits or underscores. */
const countHashtags = (text: string) => (text.match(/(^|[^\p{L}\p{N}_&])#[\p{L}\p{N}_]+/gu) ?? []).length;

/**
 * `focus` is the platform a per-platform page is about
 * (`/tools/character-counter/twitter`): its row leads the list and is marked,
 * and on Instagram the second stat counts hashtags against Instagram's cap.
 */
export default function CharacterCounter({ focus }: { focus?: Platform } = {}) {
  const t = useTranslations('tools.characterCounter.component');
  const tp = useTranslations('tools.bestTimeToPost.component');
  // The page's locale, not the browser's: a bare `toLocaleString()` showed
  // "1,500" on /es (#3263) and could differ between server and client.
  const locale = useLocale();
  const [text, setText] = useState('');
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    trackToolView('character-counter');
  }, []);

  const stats = useMemo(() => {
    const chars = [...text].length;
    // "Con y sin espacios" is how Word and Google Docs report it, and what an
    // editor or a form usually asks for (#3508).
    const noSpaces = [...text.replace(/\s/g, '')].length;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const lines = text ? text.split('\n').length : 0;
    return { chars, noSpaces, words, lines, weighted: weightedLength('x', text), hashtags: countHashtags(text) };
  }, [text]);

  const rows = useMemo(
    () =>
      (focus ? [focus, ...PLATFORMS.filter((p) => p !== focus)] : PLATFORMS).map((platform) => {
        const limit = PLATFORM_TEXT_LIMITS[platform];
        // The publisher's own count: weighted on X, graphemes on Bluesky, code
        // points everywhere else.
        const count = weightedLength(platform, text);
        return { platform, limit, count, over: count > limit, pct: Math.min((count / limit) * 100, 100) };
      }),
    [text, focus],
  );

  const hashtagMax = HASHTAG_RULES.instagram.max;
  const secondStat =
    focus === 'instagram' && hashtagMax !== undefined
      ? {
          k: t('stats.hashtags'),
          v: `${stats.hashtags.toLocaleString(locale)} / ${hashtagMax}`,
          over: stats.hashtags > hashtagMax,
        }
      : { k: t('stats.weighted'), v: stats.weighted.toLocaleString(locale), over: false };

  /** YouTube silently uses the first N characters of the body as the video title. */
  const derivedTitle = useMemo(() => {
    const limit = DERIVED_TITLE_LIMITS.youtube;
    if (!limit || !text.trim()) return null;
    const flat = text.replace(/\s+/g, ' ').trim();
    return { limit, title: flat.slice(0, limit), truncated: [...flat].length > limit };
  }, [text]);

  /** X threads, split on whitespace so words never break mid-token. */
  const thread = useMemo(() => {
    if (weightedLength('x', text) <= PLATFORM_TEXT_LIMITS.x || !text.trim()) return null;
    return splitThread(text);
  }, [text]);

  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      trackResultCopy('character-counter');
      setTimeout(() => setCopied(null), 1600);
    } catch {
      // error-reporting: log-only — clipboard is permission-gated and the text
      // is on screen to select by hand.
    }
  };

  return (
    <section data-md-skip className="px-4 pb-14">
      <div className="container mx-auto">
        <div className="border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden flex flex-col lg:flex-row">
          {/* ------------------------------------------------------ the box */}
          <div className="lg:w-[56%] shrink-0 bg-[#FDFCF9] border-b-[1.5px] lg:border-b-0 lg:border-r-[1.5px] border-[#1A1A1A] flex flex-col">
            <label
              htmlFor="cc-text"
              className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase px-6 pt-6 pb-3"
            >
              {t('label')}
            </label>
            <textarea
              id="cc-text"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (e.target.value.length === 1) trackToolUsage('character-counter', { started: true });
              }}
              placeholder={t('placeholder')}
              rows={12}
              className="flex-1 w-full px-6 pb-5 bg-[#FDFCF9] text-[15px] leading-[24px] text-[#1A1A1A] resize-none focus:outline-none placeholder:text-[#B9B2A8]"
            />
            <dl className="grid grid-cols-4 border-t border-[#E5E2DC]">
              {[
                {
                  k: t('stats.characters'),
                  v: stats.chars.toLocaleString(locale),
                  over: false,
                  sub: t('stats.noSpaces', { n: stats.noSpaces.toLocaleString(locale) }),
                },
                secondStat,
                { k: t('stats.words'), v: stats.words.toLocaleString(locale), over: false },
                { k: t('stats.lines'), v: stats.lines.toLocaleString(locale), over: false },
              ].map((stat: { k: string; v: string; over: boolean; sub?: string }, i) => (
                <div key={stat.k} className={`px-4 py-3.5 ${i > 0 ? 'border-l border-[#E5E2DC]' : ''}`}>
                  <dt className="font-mono text-[9px] font-semibold tracking-[1px] text-[#8C857D] uppercase">
                    {stat.k}
                  </dt>
                  <dd
                    className={`font-ibm-plex text-[22px] font-semibold mt-0.5 ${stat.over ? 'text-[#C2410C]' : 'text-[#1A1A1A]'}`}
                  >
                    {stat.v}
                  </dd>
                  {stat.sub && <dd className="font-mono text-[10px] text-[#8C857D] mt-0.5">{stat.sub}</dd>}
                </div>
              ))}
            </dl>
          </div>

          {/* -------------------------------------------- every platform */}
          <div className="flex-1 bg-[#FFF1E8]">
            <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#FF6D1F] uppercase px-6 pt-6 pb-1">
              {t('fitsIn')}
            </p>
            <ul className="px-6 pb-5">
              {rows.map((row) => (
                <li
                  key={row.platform}
                  className={`py-2.5 border-b border-[#F7D6C1] last:border-0 ${
                    row.platform === focus ? '-mx-3 px-3 bg-[#FDFCF9] rounded-sm' : ''
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-3 mb-1.5">
                    <span className="text-[13.5px] font-medium text-[#1A1A1A]">
                      {tp(`platforms.${row.platform === 'x' ? 'twitter' : row.platform}`)}
                    </span>
                    <span
                      className={`font-mono text-[12px] whitespace-nowrap ${
                        row.over ? 'text-[#C2410C] font-semibold' : 'text-[#555555]'
                      }`}
                    >
                      {row.count.toLocaleString(locale)} / {row.limit.toLocaleString(locale)}
                      {row.over && ` · ${t('over', { n: (row.count - row.limit).toLocaleString(locale) })}`}
                    </span>
                  </div>
                  <span className="block h-1.5 bg-[#F7D6C1] rounded-sm overflow-hidden">
                    <span
                      className={`block h-full rounded-sm ${row.over ? 'bg-[#C2410C]' : 'bg-[#FF6D1F]'}`}
                      style={{ width: `${row.pct}%` }}
                    />
                  </span>
                </li>
              ))}
            </ul>
            <p className="px-6 pb-6 text-xs leading-[18px] text-[#777777]">{t('xNote')}</p>
          </div>
        </div>

        {/* ------------------------------- what YouTube will do to the title */}
        {derivedTitle && (
          <div className="mt-5 bg-[#FDFCF9] border border-l-[3px] border-[#FF6D1F] rounded px-5 py-4">
            <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#1A1A1A] uppercase mb-2">
              {t('youtubeTitle.key', { limit: derivedTitle.limit })}
            </p>
            <p className="font-mono text-[13px] leading-[20px] text-[#1A1A1A] bg-[#FAF7F1] border border-[#E5E2DC] rounded px-3 py-2 break-words">
              {derivedTitle.title}
              {derivedTitle.truncated && <span className="text-[#C2410C]">…</span>}
            </p>
            <p className="text-[13px] leading-5 text-[#555555] mt-2">{t('youtubeTitle.body')}</p>
          </div>
        )}

        {/* --------------------------------------------------- thread split */}
        {thread && (
          <div className="mt-8">
            <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
              <div>
                <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-1.5">
                  {t('thread.eyebrow')}
                </p>
                <h2 className="font-ibm-plex text-[24px] font-semibold tracking-[-0.5px] text-[#1A1A1A]">
                  {t('thread.title', { count: thread.length })}
                </h2>
                <Link
                  href="/tools/thread-maker"
                  className="inline-block mt-1 text-[13px] font-semibold text-[#FF6D1F] underline underline-offset-2 hover:text-[#C2410C]"
                >
                  {t('thread.openMaker')}
                </Link>
              </div>
              <button
                type="button"
                onClick={() => copy(thread.join('\n\n'), 'all')}
                className="inline-flex items-center gap-2 bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_2px_0px_0px_#525252] px-4 py-2 text-[13px] font-semibold hover:bg-[#FAF7F1] transition-colors"
              >
                {copied === 'all' ? <Check className="w-3.5 h-3.5 text-[#FF6D1F]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'all' ? t('thread.copied') : t('thread.copyAll')}
              </button>
            </div>
            <ol className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {thread.map((part, i) => (
                <li
                  key={i}
                  className="bg-[#FDFCF9] border border-[#D8D3C9] rounded p-4 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold tracking-[1px] text-[#8C857D]">
                      {i + 1} / {thread.length}
                    </span>
                    <span className="font-mono text-[10px] text-[#777777]">
                      {weightedLength('x', part)} / {PLATFORM_TEXT_LIMITS.x}
                    </span>
                  </div>
                  <p className="text-[14px] leading-[21px] text-[#1A1A1A] whitespace-pre-wrap break-words">
                    {part}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        )}

        <ResultCta
          tool="character-counter"
          className="mt-8"
          idle={!text.trim()}
          title={t('resultCta.title')}
          prompt={t('resultCta.prompt')}
          copyText={`${t('resultCta.prompt')}\n\n${text}`}
          buttonLabel={t('resultCta.button')}
        />
      </div>
    </section>
  );
}
