'use client';

import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';

export function BlogTldr({ items }: { items: string[] }) {
  const t = useTranslations('blogPost');

  if (!items || items.length === 0) return null;

  return (
    <aside className="mb-12 bg-[#FAF7F1] border border-[#E5E2DC] rounded-[10px] p-6 md:p-7 flex flex-col gap-5">
      <ul className="flex flex-col gap-3.5">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-3">
            <Check className="w-4 h-4 text-[#FF6D1F] mt-1 shrink-0" strokeWidth={2.5} />
            <p className="font-sans text-[15px] leading-[1.65] text-[#1A1A1A]">
              {item}
            </p>
          </li>
        ))}
      </ul>
    </aside>
  );
}
