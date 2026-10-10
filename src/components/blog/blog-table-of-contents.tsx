'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

interface TocHeading {
  text: string;
  id: string;
}

/** Headings come from the rendered DOM so ids always match rehype-slug. A
 *  section the page renders itself (the FAQ) opts in with `data-toc-label`. */
const HEADING_SELECTOR = 'article h2[id], article [data-toc-label][id]';

function useHeadings() {
  const [headings, setHeadings] = useState<TocHeading[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const observerRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(HEADING_SELECTOR));
    setHeadings(els.map((el) => ({ text: el.dataset.tocLabel || el.textContent || '', id: el.id })));
    if (els.length === 0) return;

    observerRef.current = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) setActiveId(visible[0].target.id);
      },
      { rootMargin: '-80px 0px -60% 0px', threshold: 0 }
    );
    els.forEach((el) => observerRef.current!.observe(el));
    return () => observerRef.current?.disconnect();
  }, []);

  const go = useCallback((e: React.MouseEvent, id: string) => {
    e.preventDefault();
    const el = document.getElementById(id);
    if (!el) return;
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 100, behavior: 'smooth' });
    setActiveId(id);
    history.replaceState(null, '', `#${id}`);
  }, []);

  return { headings, activeId, go };
}

/** Share of `[data-article-body]` scrolled past, 0-100. */
function useReadProgress(enabled: boolean) {
  const [percent, setPercent] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const body = document.querySelector<HTMLElement>('[data-article-body]');
    if (!body) return;
    const update = () => {
      const rect = body.getBoundingClientRect();
      const total = rect.height - window.innerHeight * 0.5;
      const read = -rect.top + window.innerHeight * 0.3;
      setPercent(Math.round(Math.min(100, Math.max(0, (read / Math.max(total, 1)) * 100))));
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [enabled]);
  return percent;
}

/**
 * The article's table of contents (Pencil `TOC (sticky)` in `X7gD6` / `cqnnu`,
 * and the collapsed `On this page · N sections` row on mobile).
 *
 * - `rail`: the sticky left column, active item marked with a flame rule;
 *   `progress` adds the "18% read" bar the blog template carries under it.
 * - `dropdown`: a closed `<details>` for narrow screens.
 */
export function BlogTableOfContents({
  label,
  variant = 'rail',
  progress = false,
}: {
  label?: string;
  variant?: 'rail' | 'dropdown';
  progress?: boolean;
}) {
  const t = useTranslations('blogPost');
  const { headings, activeId, go } = useHeadings();
  const percent = useReadProgress(progress);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const title = label ?? t('tableOfContents');

  if (headings.length === 0) return null;

  if (variant === 'dropdown') {
    return (
      <details ref={detailsRef} className="group border border-rule-strong rounded-[4px] bg-white">
        <summary className="flex items-center justify-between gap-3 px-3.5 py-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden font-sans text-[14px] font-semibold text-ink">
          {t('tocSummary', { label: title, count: headings.length })}
          <ChevronDown className="w-4 h-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <ul className="flex flex-col border-t border-rule px-3.5 py-2">
          {headings.map((h) => (
            <li key={h.id}>
              <a
                href={`#${h.id}`}
                onClick={(e) => {
                  go(e, h.id);
                  if (detailsRef.current) detailsRef.current.open = false;
                }}
                className={cn(
                  'block py-2 font-sans text-[14px] leading-[1.35]',
                  activeId === h.id ? 'text-ink font-semibold' : 'text-ink-muted'
                )}
              >
                {h.text}
              </a>
            </li>
          ))}
        </ul>
      </details>
    );
  }

  return (
    <nav aria-label={title} className="flex flex-col gap-1">
      <h2 className="mb-3 font-mono text-[11px] font-semibold tracking-[1.4px] uppercase text-ink-warm">{title}</h2>
      <ul className="flex flex-col">
        {headings.map((h) => (
          <li key={h.id}>
            <a
              href={`#${h.id}`}
              onClick={(e) => go(e, h.id)}
              className={cn(
                'block border-l-2 py-[7px] pl-3 font-sans text-[13.5px] leading-[1.35] transition-colors',
                activeId === h.id
                  ? 'border-flame text-ink font-semibold'
                  : 'border-rule text-ink-muted hover:text-ink'
              )}
            >
              {h.text}
            </a>
          </li>
        ))}
      </ul>
      {progress && (
        <div className="flex flex-col gap-1.5 pt-5" aria-hidden>
          <span className="font-mono text-[11px] text-ink-warm">{t('percentRead', { percent })}</span>
          <div className="h-[3px] rounded-full bg-rule overflow-hidden">
            <div className="h-full bg-flame rounded-full transition-[width] duration-150" style={{ width: `${percent}%` }} />
          </div>
        </div>
      )}
    </nav>
  );
}

/** Thin progress line pinned under the site header, phones only (`o7JIt`). */
export function ReadingProgressBar() {
  const percent = useReadProgress(true);
  const [top, setTop] = useState(0);
  useEffect(() => {
    const measure = () => setTop(document.querySelector('header')?.getBoundingClientRect().bottom ?? 0);
    measure();
    window.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, []);
  return (
    <div className="lg:hidden fixed left-0 right-0 z-40 h-[3px] bg-rule" style={{ top }} aria-hidden>
      <div className="h-full bg-flame transition-[width] duration-150" style={{ width: `${percent}%` }} />
    </div>
  );
}
