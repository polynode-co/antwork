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
    <div className="rounded-xl border border-palette-cream/10 bg-palette-dark-lighter p-5">
      <h4 className="text-sm font-bold text-palette-cream tracking-wide uppercase mb-4">
        {t('tableOfContents')}
      </h4>
      <nav>
        <ul className="space-y-2">
          {headings.map((heading) => (
            <li key={heading.id}>
              <a
                href={`#${heading.id}`}
                onClick={(e) => handleClick(e, heading.id)}
                className={`block text-sm leading-snug transition-colors ${
                  activeId === heading.id
                    ? 'text-palette-orange'
                    : 'text-palette-cream/60 hover:text-palette-orange'
                }`}
              >
                {heading.text}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
