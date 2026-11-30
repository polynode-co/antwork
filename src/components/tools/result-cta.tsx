'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { Check, Copy } from 'lucide-react';
import { StartLink } from '@/components/marketing/start-link';
import { raisedButtonClass } from '@/components/ui/raised-button';
import { INSTALL_GRID_CLIENTS } from '@/lib/mcp-install';
import { trackCTAClick, type ToolName } from '@/lib/tool-analytics';
import { cn } from '@/lib/utils';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';

/** How many client logos the strip shows before "+ N more". */
const SHOWN_CLIENTS = 4;

/**
 * The step after a tool's answer: do it from your AI, here is the prompt.
 *
 * Built because the only call to action sat in the footer, far from the result. The ask now
 * sits directly
 * under the result, phrased as the next thing to do with it, and carries a
 * prompt that works in the reader's AI as soon as Antwork is connected. That
 * is the product in one line, so the CTA explains it instead of naming it.
 *
 * Copying the prompt is tracked separately from the button: it is a strong
 * signal of intent from someone who may sign up later, from another device.
 *
 * #3241: most tools only rendered this once there was a result, so a visitor
 * who had not used the tool yet never saw it.
 * Those tools now render it from the first paint with `idle` (the shared
 * title and no prompt, which would carry nothing yet), and the button fires
 * `start_cta_clicked` with placement `tool_result` like the site's other
 * start buttons.
 */
export function ResultCta({
  tool,
  title,
  prompt,
  buttonLabel,
  copyText,
  idle = false,
  className,
}: {
  tool: ToolName;
  title: string;
  /** Plain text, without quotes; the component adds them for display only. */
  prompt: string;
  /** No result yet: show the shared title and hide the prompt. */
  idle?: boolean;
  buttonLabel: string;
  /** What the copy button puts on the clipboard, when it should carry more
   *  than the prompt shown (the reader's own text, appended). */
  copyText?: string;
  className?: string;
}) {
  const t = useTranslations('tools.resultCta');
  const [copied, setCopied] = useState(false);
  const shown = INSTALL_GRID_CLIENTS.slice(0, SHOWN_CLIENTS);
  const more = INSTALL_GRID_CLIENTS.length - shown.length;

  const copy = async () => {
    trackCTAClick(tool, 'prompt_copy');
    try {
      await navigator.clipboard.writeText(copyText ?? prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // error-reporting: log-only — clipboard is permission-gated and the
      // prompt is on screen to select by hand.
    }
  };

  return (
    <div
      className={cn(
        'bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] px-5 py-5 md:px-[26px] md:py-[22px] flex flex-col md:flex-row md:items-center gap-5 md:gap-8',
        className,
      )}
    >
      <div className="flex-1 min-w-0 flex flex-col gap-2.5">
        <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#FF6D1F] uppercase">
          {t('eyebrow')}
        </p>
        <p className="font-ibm-plex text-[19px] md:text-[22px] font-semibold tracking-[-0.4px] leading-[1.2] text-[#1A1A1A]">
          {idle ? t('idleTitle') : title}
        </p>
        <p className="text-[13.5px] leading-[21px] text-[#555555]">{t('explainer')}</p>
        {!idle && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 bg-[#FAF7F1] border border-[#D8D3C9] rounded px-3 py-2.5">
          <p className="flex-1 min-w-0 font-mono text-[12px] leading-[18px] text-[#555555] break-words">
            “{prompt}”
          </p>
          <button
            type="button"
            onClick={copy}
            className="self-start sm:self-auto shrink-0 inline-flex items-center gap-1.5 bg-[#FDFCF9] border border-[#D8D3C9] rounded-[3px] px-2.5 py-1 font-mono text-[10px] font-semibold tracking-[1px] uppercase text-[#555555] hover:border-[#FF6D1F] hover:text-[#FF6D1F] transition-colors"
          >
            {copied ? <Check className="w-3 h-3 text-[#FF6D1F]" aria-hidden /> : <Copy className="w-3 h-3" aria-hidden />}
            {copied ? t('copied') : t('copy')}
          </button>
        </div>
        )}
      </div>

      <div className="flex flex-col gap-3 md:items-end shrink-0">
        <div className="flex items-center gap-2" aria-label={t('worksIn')}>
          {shown.map((c) => (
            <Image
              key={c.id}
              src={c.logo}
              alt={c.name}
              width={18}
              height={18}
              className={cn('w-[18px] h-[18px] object-contain', c.invert && 'brightness-0')}
              unoptimized
            />
          ))}
          {more > 0 && (
            <span className="font-mono text-[10px] text-[#8C857D]">{t('more', { count: more })}</span>
          )}
        </div>
        <StartLink
          label={idle ? t('idleButton') : buttonLabel}
          placement="tool_result"
          onClick={() => trackCTAClick(tool, 'inline')}
          className={raisedButtonClass('primary', 'lg', 'justify-center w-full md:w-auto')}
        />
        <p className="font-mono text-[10px] text-[#8C857D]">{t('finePrint', PLAN_COPY_VARS)}</p>
      </div>
    </div>
  );
}
