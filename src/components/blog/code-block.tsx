'use client';

import { useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslations } from 'next-intl';

/**
 * Fenced code in an article, drawn as a terminal (Pencil `Code Block` in
 * `cqnnu`): ink ground, a label bar, a Copy button. `label` is set by the MDX
 * `pre` mapping from the fence's language.
 */
export function CodeBlock({ label, children }: { label: string; children: React.ReactNode }) {
  const t = useTranslations('blogPost');
  const ref = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ref.current?.textContent ?? '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // error-reporting: log-only — clipboard blocked; the code is on screen
      // to select by hand, so there is nothing for our code to fix.
    }
  };

  return (
    <div className="my-7 bg-ink rounded-[4px] overflow-hidden">
      <div className="flex items-center justify-between px-3.5 py-[9px] border-b border-white/10">
        <span className="font-mono text-[10.5px] tracking-[1.2px] uppercase text-ink-faint">{label}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1.5 font-sans text-[12px] text-ink-faint hover:text-paper transition-colors"
        >
          {copied ? <Check className="w-[13px] h-[13px]" aria-hidden /> : <Copy className="w-[13px] h-[13px]" aria-hidden />}
          {copied ? t('copied') : t('copy')}
        </button>
      </div>
      <pre ref={ref} className="m-0 p-4 overflow-x-auto font-mono text-[14px] leading-[1.6] text-paper">
        {children}
      </pre>
    </div>
  );
}
