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
    <div>
      <div className="flex items-center gap-2 mb-3 px-3">
        <span className="w-4 h-px bg-[#FF6D1F]" />
        <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#999999] uppercase">
          {t('tableOfContents')}
        </span>
      </div>
      <nav>
        <ul className="flex flex-col gap-0.5">
          {headings.map((heading) => (
            <li key={heading.id}>
              <a
                href={`#${heading.id}`}
                onClick={(e) => handleClick(e, heading.id)}
                className={`block rounded-md px-3 py-2 font-sans text-[13px] leading-[1.4] transition-colors ${
                  activeId === heading.id
                    ? 'bg-[#FFF1E8] text-[#FF6D1F] font-semibold'
                    : 'text-[#777777] font-medium hover:text-[#1A1A1A] hover:bg-[#FAF7F1]'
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
