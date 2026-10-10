'use client';

import { useState } from 'react';
import { Check, ClipboardCopy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { activation } from '@/lib/analytics';
import { raisedButtonClass } from '@/components/ui/raised-button';

/**
 * "Try it in your AI" (Pencil: `Try It Callout` in `X7gD6` / `cqnnu`). A
 * prompt the reader can paste into Claude or ChatGPT, used from MDX as
 * `<TryPrompt prompt="…" />`. Copies count as `ai_first_prompt_copied` with
 * the article surface, so the callout is measured on the same event as the
 * in-app prompt cards.
 */
export function TryPrompt({
  prompt,
  label,
  hint,
  surface,
}: {
  prompt: string;
  label?: string;
  hint?: string;
  surface: 'blog' | 'compare';
}) {
  const t = useTranslations('blogPost');
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // error-reporting: log-only — clipboard blocked (insecure context,
      // permissions); the prompt is on screen to select by hand.
    }
    activation.aiFirstPromptCopied('any', { surface });
  };

  return (
    <aside className="my-8 flex flex-col gap-3 border-[1.5px] border-ink rounded-[4px] bg-white px-[22px] py-5 shadow-[0_3px_0_0_theme(colors.lift)]">
      <span className="font-mono text-[11px] font-semibold tracking-[1.4px] uppercase text-flame">
        {label ?? t('tryItLabel')}
      </span>
      <p className="m-0 border border-rule rounded-[3px] bg-band px-3.5 py-3 font-mono text-[13.5px] leading-[1.55] text-ink whitespace-pre-wrap">
        {prompt}
      </p>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <button type="button" onClick={copy} className={raisedButtonClass('primary', 'sm')}>
          {copied ? <Check className="w-3.5 h-3.5" aria-hidden /> : <ClipboardCopy className="w-3.5 h-3.5" aria-hidden />}
          {copied ? t('copied') : t('copyPrompt')}
        </button>
        <span className="font-sans text-[13px] text-ink-muted">{hint ?? t('tryItHint')}</span>
      </div>
    </aside>
  );
}
