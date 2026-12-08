'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BlogStartLink } from '@/components/blog/post-conversion';
import type { BlogCtaContext } from '@/lib/analytics';
import { raisedButtonClass } from '@/components/ui/raised-button';

/**
 * A guide's progress rail (post template, `type: guide`): its `##` sections
 * as numbered steps, done / now / to do as the reader scrolls, with the
 * guide's try button under them. On a phone the rail is hidden and the same
 * button rides in a bottom bar that names the current step.
 */
export function GuideRail({
  steps,
  cta,
  ctaContext,
}: {
  steps: { id: string; text: string }[];
  cta: { label: string; href?: string };
  /** The post, for `blog_cta_clicked`. */
  ctaContext: BlogCtaContext;
}) {
  const t = useTranslations('blogPost');
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    const update = () => {
      let idx = 0;
      steps.forEach((s, i) => {
        const el = document.getElementById(s.id);
        if (el && el.getBoundingClientRect().top < window.innerHeight * 0.35) idx = i;
      });
      setCurrent(idx);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, [steps]);

  const button = raisedButtonClass('primary', 'md', 'text-ink justify-center');

  return (
    <>
      <nav aria-label={t('yourProgress')} className="hidden flex-col lg:flex">
        <span className="mb-4 font-mono text-[10.5px] font-semibold uppercase tracking-[1.4px] text-ink">{t('yourProgress')}</span>
        {steps.map((s, i) => {
          const state = i < current ? 'done' : i === current ? 'now' : 'todo';
          return (
            <a key={s.id} href={`#${s.id}`} className="flex gap-3.5" aria-current={state === 'now' ? 'step' : undefined}>
              <span className="flex w-[30px] shrink-0 flex-col items-center">
                <span
                  className={cn(
                    'flex h-[30px] w-[30px] items-center justify-center rounded-full border-[1.5px] border-ink font-ibm-plex text-[13px] font-bold',
                    state === 'done' && 'bg-ink text-white',
                    state === 'now' && 'bg-flame text-ink',
                    state === 'todo' && 'bg-paper text-ink'
                  )}
                >
                  {state === 'done' ? <Check className="h-4 w-4" aria-hidden /> : i + 1}
                </span>
                {i < steps.length - 1 && <span className={cn('h-7 w-0.5', i < current ? 'bg-ink' : 'bg-rule-strong')} />}
              </span>
              <span className={cn('pt-1 text-[14.5px] leading-[1.35]', state === 'now' ? 'font-bold text-ink' : state === 'done' ? 'text-ink' : 'text-ink-warm')}>
                {s.text}
              </span>
            </a>
          );
        })}
        <div className="mt-7">
          <BlogStartLink context={ctaContext} placement="guide_rail" startPlacement="blog_guide_rail" label={cta.label} href={cta.href} className={cn(button, 'w-full')} />
        </div>
      </nav>

      <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t-[1.5px] border-ink bg-paper px-4 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.13)] lg:hidden">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-mono text-[9px] font-semibold uppercase tracking-[1.4px] text-flame">
            {t('stepOf', { step: current + 1, total: steps.length })}
          </span>
          <span className="truncate text-[13px] font-semibold text-ink">{steps[current]?.text}</span>
        </span>
        <BlogStartLink context={ctaContext} placement="guide_rail" startPlacement="blog_guide_rail" label={cta.label} href={cta.href} className={cn(button, 'shrink-0')} />
      </div>
    </>
  );
}
