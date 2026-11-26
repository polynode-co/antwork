'use client';

import { useEffect } from 'react';

/**
 * Opens the FAQ answer a link points at (`/blog/<slug>#faq-<question>`, from
 * the blog home's "Questions people ask"): the answers are `<details>`, and a
 * closed one would leave the reader at a bare question.
 */
export function FaqHashOpener() {
  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id.startsWith('faq-')) return;
      const el = document.getElementById(id);
      if (el instanceof HTMLDetailsElement) {
        el.open = true;
        el.scrollIntoView({ block: 'start' });
      }
    };
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);
  return null;
}
