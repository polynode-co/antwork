'use client';

import { Zap, CheckCircle2 } from 'lucide-react';
import { useTranslations } from 'next-intl';

export function BlogTldr({ items }: { items: string[] }) {
  const t = useTranslations('blogPost');

  if (!items || items.length === 0) return null;

  return (
    <div className="mb-10 rounded-2xl bg-gradient-to-br from-palette-orange/10 via-palette-orange/5 to-transparent border border-palette-orange/20 overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 px-6 py-4 bg-palette-orange/10 border-b border-palette-orange/15">
        <div className="w-8 h-8 rounded-lg bg-palette-orange/20 flex items-center justify-center">
          <Zap className="w-4 h-4 text-palette-orange" />
        </div>
        <h2 className="text-base font-bold text-palette-orange uppercase tracking-wider">{t('keyTakeaways')}</h2>
      </div>

      {/* Items */}
      <div className="px-6 py-5 space-y-3">
        {items.map((item, i) => (
          <div key={i} className="flex items-start gap-3 group">
            <CheckCircle2 className="w-5 h-5 text-palette-orange/70 mt-0.5 shrink-0" />
            <p className="text-[15px] leading-relaxed text-palette-cream/85">{item}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
