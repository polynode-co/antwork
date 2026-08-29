'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useTranslations } from 'next-intl';

interface TocHeading {
  text: string;
  id: string;
}

export function BlogTableOfContents() {
  const t = useTranslations('blogPost');
  const [headings, setHeadings] = useState<TocHeading[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const observerRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    // Read headings from the actual DOM so IDs always match rehype-slug
    const els = Array.from(document.querySelectorAll('article h2[id]'));
    const found = els.map((el) => ({
      text: el.textContent || '',
      id: el.id,
    }));
    setHeadings(found);

    if (found.length === 0) return;

    observerRef.current = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (visible.length > 0) {
          setActiveId(visible[0].target.id);
        }
      },
      { rootMargin: '-80px 0px -60% 0px', threshold: 0 }
    );

    els.forEach((el) => observerRef.current!.observe(el));

    return () => observerRef.current?.disconnect();
  }, []);

  const handleClick = useCallback((e: React.MouseEvent, id: string) => {
    e.preventDefault();
    const el = document.getElementById(id);
    if (el) {
      const top = el.getBoundingClientRect().top + window.scrollY - 100;
      window.scrollTo({ top, behavior: 'smooth' });
      setActiveId(id);
    }
  }, []);

  if (headings.length === 0) return null;

  return (
    <nav aria-label={t('tableOfContents')}>
      <div className="flex items-center gap-3 mb-4">
        <span className="w-6 h-px bg-flame" aria-hidden />
        <h2 className="font-sans text-[11px] font-bold tracking-[0.25em] text-flame uppercase">
          {t('tableOfContents')}
        </h2>
      </div>
      <ul className="flex flex-col border-l border-rule">
        {headings.map((heading) => (
          <li key={heading.id}>
            <a
              href={`#${heading.id}`}
              onClick={(e) => handleClick(e, heading.id)}
              className={`block -ml-px border-l-2 px-3 py-2 font-sans text-[13px] leading-[1.4] transition-colors ${
                activeId === heading.id
                  ? 'border-flame bg-flame-tint text-flame font-semibold'
                  : 'border-transparent text-ink-muted font-medium hover:text-ink hover:bg-band'
              }`}
            >
              {heading.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
