'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

interface TableOfContentsProps {
  headings: Array<{ id: string; text: string; level: number }>;
}

export function TableOfContents({ headings }: TableOfContentsProps) {
  const [activeId, setActiveId] = useState<string>('');
  const pathname = usePathname();

  useEffect(() => {
    setActiveId(''); // Reset on route change
    
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveId(entry.target.id);
          }
        });
      },
      {
        rootMargin: '-20% 0% -35% 0%',
        threshold: 0,
      }
    );

    headings.forEach((heading) => {
      const element = document.getElementById(heading.id);
      if (element) {
        observer.observe(element);
      }
    });

    return () => {
      headings.forEach((heading) => {
        const element = document.getElementById(heading.id);
        if (element) {
          observer.unobserve(element);
        }
      });
    };
  }, [headings, pathname]);

  if (headings.length === 0) {
    return null;
  }

  const scrollToHeading = (id: string) => {
    const element = document.getElementById(id);
    if (element) {
      const offset = 80; // Account for header
      const elementPosition = element.getBoundingClientRect().top;
      const offsetPosition = elementPosition + window.pageYOffset - offset;

      window.scrollTo({
        top: offsetPosition,
        behavior: 'smooth',
      });
    }
  };

  return (
    <nav className="sticky top-20 hidden xl:block w-64 h-[calc(100vh-5rem)] overflow-y-auto flex-shrink-0">
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-palette-cream/70 uppercase tracking-wider mb-4">
          On this page
        </h3>
        <ul className="space-y-1">
          {headings.map((heading) => (
            <li key={heading.id}>
              <a
                href={`#${heading.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  scrollToHeading(heading.id);
                }}
                className={`
                  block text-sm py-1 px-2 rounded transition-colors
                  ${
                    activeId === heading.id
                      ? 'text-primary font-medium bg-primary/10'
                      : 'text-palette-cream/70 hover:text-palette-cream hover:bg-palette-dark-lighter/50'
                  }
                  ${heading.level === 2 ? 'pl-2' : heading.level === 3 ? 'pl-4' : 'pl-6'}
                `}
              >
                {heading.text}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
