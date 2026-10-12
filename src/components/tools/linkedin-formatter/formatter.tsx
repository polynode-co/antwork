'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import {
  Bold,
  Check,
  Code,
  Copy,
  Globe,
  Italic,
  List,
  ListOrdered,
  MessageSquare,
  RemoveFormatting,
  Repeat2,
  Scissors,
  Send,
  Strikethrough,
  ThumbsUp,
  Underline,
} from 'lucide-react';
import { trackResultCopy, trackToolUsage, trackToolView } from '@/lib/tool-analytics';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { ResultCta } from '@/components/tools/result-cta';
import { cn } from '@/lib/utils';
import {
  LINKEDIN_POST_LIMIT,
  countChars,
  foldPost,
  toPlain,
  toggleInline,
  toggleList,
  type InlineStyle,
} from './format';

type Device = 'desktop' | 'mobile';

const INLINE: Array<{ style: InlineStyle; icon?: React.ElementType; glyph?: string }> = [
  { style: 'bold', icon: Bold },
  { style: 'italic', icon: Italic },
  { style: 'boldItalic', glyph: '𝘽𝙄' },
  { style: 'mono', icon: Code },
  { style: 'strike', icon: Strikethrough },
  { style: 'underline', icon: Underline },
];

/** Past this share of the limit the counter turns amber. */
const WARN_AT = 0.9;

/**
 * Write, style a selection, see the post as the feed shows it, copy it.
 *
 * A plain textarea on purpose. Styling is a text transform (see `format.ts`),
 * so what is in the box is exactly what lands on the clipboard and in LinkedIn;
 * a rich editor would show formatting the paste could not keep.
 */
export default function LinkedInFormatter() {
  const t = useTranslations('tools.linkedinFormatter.component');
  const [text, setText] = useState('');
  const [device, setDevice] = useState<Device>('desktop');
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const pendingSelection = useRef<[number, number] | null>(null);

  useEffect(() => {
    trackToolView('linkedin-text-formatter');
  }, []);

  // Put the selection back around the text that was just restyled, so a second
  // click (bold, then italic) acts on the same words.
  useEffect(() => {
    const el = ref.current;
    const sel = pendingSelection.current;
    if (el && sel) {
      el.focus();
      el.setSelectionRange(sel[0], sel[1]);
      pendingSelection.current = null;
    }
  }, [text]);

  const transform = (fn: (selected: string) => string, wholeLines: boolean, detail: string) => {
    const el = ref.current;
    if (!el) return;
    let start = el.selectionStart;
    let end = el.selectionEnd;
    if (wholeLines) {
      start = text.lastIndexOf('\n', start - 1) + 1;
      const nl = text.indexOf('\n', end);
      end = nl === -1 ? text.length : nl;
    }
    // Nothing selected: style the whole post, which is what people expect when
    // they paste and press Bold.
    if (start === end) {
      start = 0;
      end = text.length;
    }
    const next = fn(text.slice(start, end));
    pendingSelection.current = [start, start + next.length];
    setText(text.slice(0, start) + next + text.slice(end));
    trackToolUsage('linkedin-text-formatter', { action: detail });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      trackResultCopy('linkedin-text-formatter');
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // error-reporting: log-only — clipboard is permission-gated and the text
      // is in the box to select by hand.
    }
  };

  const shown = text || t('sample');
  const chars = countChars(text);
  const { visible, folded } = foldPost(shown, device);
  const nearLimit = chars >= LINKEDIN_POST_LIMIT * WARN_AT;
  const overLimit = chars > LINKEDIN_POST_LIMIT;

  const toolButton =
    'inline-flex items-center justify-center gap-1.5 h-8 min-w-8 px-2 rounded-[3px] border border-[#D8D3C9] bg-[#FDFCF9] text-[#1A1A1A] hover:border-[#FF6D1F] hover:text-[#FF6D1F] transition-colors';

  return (
    <section className="px-4 pb-14">
      <div className="container mx-auto">
        <div className="bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden flex flex-col lg:flex-row">
          {/* ------------------------------------------------------- editor */}
          <div className="lg:w-[54%] shrink-0 flex flex-col border-b-[1.5px] lg:border-b-0 lg:border-r-[1.5px] border-[#1A1A1A]">
            <div
              role="toolbar"
              aria-label={t('toolbar')}
              className="flex flex-wrap items-center gap-1.5 px-3.5 py-2.5 bg-[#FAF7F1] border-b border-[#D8D3C9]"
            >
              {INLINE.map(({ style, icon: Icon, glyph }) => (
                <button
                  key={style}
                  type="button"
                  title={t(`styles.${style}`)}
                  aria-label={t(`styles.${style}`)}
                  // Keep the textarea's selection: a click would otherwise blur it first.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => transform((s) => toggleInline(style, s), false, style)}
                  className={toolButton}
                >
                  {Icon ? <Icon className="w-3.5 h-3.5" aria-hidden /> : <span className="text-[13px] font-semibold">{glyph}</span>}
                </button>
              ))}
              <span className="w-px h-5 bg-[#D8D3C9] mx-1" aria-hidden />
              <button
                type="button"
                title={t('styles.bullets')}
                aria-label={t('styles.bullets')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => transform((s) => toggleList('bullet', s), true, 'bullets')}
                className={toolButton}
              >
                <List className="w-3.5 h-3.5" aria-hidden />
              </button>
              <button
                type="button"
                title={t('styles.numbers')}
                aria-label={t('styles.numbers')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => transform((s) => toggleList('number', s), true, 'numbers')}
                className={toolButton}
              >
                <ListOrdered className="w-3.5 h-3.5" aria-hidden />
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => transform(toPlain, false, 'clear')}
                className="ml-auto inline-flex items-center gap-1.5 h-8 px-2 text-[12px] text-[#8C857D] hover:text-[#1A1A1A] transition-colors"
              >
                <RemoveFormatting className="w-3.5 h-3.5" aria-hidden />
                {t('clear')}
              </button>
            </div>

            <label htmlFor="lf-text" className="sr-only">
              {t('label')}
            </label>
            <textarea
              id="lf-text"
              ref={ref}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('placeholder')}
              rows={12}
              className="flex-1 w-full min-h-[280px] resize-y px-6 py-5 bg-[#FDFCF9] text-[15px] leading-[24px] text-[#1A1A1A] focus:outline-none placeholder:text-[#B9B2A8]"
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 py-3 border-t border-[#D8D3C9]">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span
                  className={cn(
                    'font-mono text-[12px] font-semibold tabular-nums',
                    overLimit ? 'text-[#C2410C]' : nearLimit ? 'text-[#B76E00]' : 'text-[#1A1A1A]',
                  )}
                >
                  {t('count', { count: chars.toLocaleString(), limit: LINKEDIN_POST_LIMIT.toLocaleString() })}
                </span>
                {text && (
                  <span className="inline-flex items-center gap-1.5 text-[12px] text-[#555555]">
                    <Scissors className="w-3 h-3 text-[#FF6D1F]" aria-hidden />
                    {folded ? t('foldHook') : t('foldAll')}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={copy}
                disabled={!text}
                className="inline-flex items-center justify-center gap-2 bg-[#FF6D1F] text-white border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_2px_0px_0px_#1A1A1A] px-3.5 py-2 text-[13px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed hover:brightness-105 transition"
              >
                {copied ? <Check className="w-3.5 h-3.5" aria-hidden /> : <Copy className="w-3.5 h-3.5" aria-hidden />}
                {copied ? t('copied') : t('copy')}
              </button>
            </div>
          </div>

          {/* ------------------------------------------------------ preview */}
          <div className="flex-1 bg-[#F4F2EE] px-4 sm:px-[22px] py-[18px] flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2">
                <Image src={PLATFORM_BRAND.linkedin.logo} alt="" width={16} height={16} className="w-4 h-4" unoptimized />
                <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                  {t('preview.label')}
                </span>
              </span>
              <span className="inline-flex p-0.5 gap-0.5 bg-[#FDFCF9] border border-[#D8D3C9] rounded" role="group" aria-label={t('preview.device')}>
                {(['desktop', 'mobile'] as Device[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={device === d}
                    onClick={() => setDevice(d)}
                    className={cn(
                      'px-2.5 py-1 rounded-[3px] text-[12px] font-semibold transition-colors',
                      device === d ? 'bg-[#1A1A1A] text-white' : 'text-[#555555] hover:text-[#1A1A1A]',
                    )}
                  >
                    {t(`preview.${d}`)}
                  </button>
                ))}
              </span>
            </div>

            <div className={cn('bg-white border border-[#E0DFDC] rounded-lg px-4 pt-3.5 pb-1.5 w-full', device === 'mobile' && 'max-w-[360px] self-center')}>
              <div className="flex items-center gap-2.5 mb-3">
                <span className="w-11 h-11 rounded-full bg-[#E9E5DE] flex items-center justify-center font-semibold text-[#8C857D]" aria-hidden>
                  {t('preview.initial')}
                </span>
                <span className="flex flex-col">
                  <span className="text-[14px] font-semibold text-[#191919]">{t('preview.name')}</span>
                  <span className="text-[12px] text-[#666666]">{t('preview.headline')}</span>
                  <span className="inline-flex items-center gap-1 text-[12px] text-[#666666]">
                    {t('preview.now')} · <Globe className="w-3 h-3" aria-hidden />
                  </span>
                </span>
              </div>
              <p className={cn('text-[14px] leading-[20px] whitespace-pre-wrap break-words', text ? 'text-[#191919]' : 'text-[#8C857D]')}>
                {visible}
                {folded && <span className="text-[#666666] font-semibold"> {t('preview.seeMore')}</span>}
              </p>
              <div className="flex items-center justify-around border-t border-[#E0DFDC] mt-3 pt-1">
                {[
                  { Icon: ThumbsUp, k: 'like' },
                  { Icon: MessageSquare, k: 'comment' },
                  { Icon: Repeat2, k: 'repost' },
                  { Icon: Send, k: 'send' },
                ].map(({ Icon, k }) => (
                  <span key={k} className="inline-flex items-center gap-1.5 px-1.5 py-2 text-[13px] font-semibold text-[#666666]">
                    <Icon className="w-4 h-4" aria-hidden />
                    {/* Labels only where four fit: LinkedIn's own mobile bar is icons too. */}
                    <span className={cn('hidden', device === 'desktop' && 'sm:inline')}>{t(`preview.${k}`)}</span>
                  </span>
                ))}
              </div>
            </div>

            <p className="text-[12px] leading-[18px] text-[#555555]">{t('preview.note')}</p>
          </div>
        </div>

        {text.trim() && (
          <ResultCta
            tool="linkedin-text-formatter"
            className="mt-4"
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
