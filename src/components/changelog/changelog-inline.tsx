import { parseInline } from '@/lib/changelog-shared';

/**
 * One changelog item's text, with its bold, code and links.
 *
 * Links are plain anchors on purpose: entries are written per locale and carry
 * the locale in the path already (`/es/docs/api`), and the next-intl `Link`
 * would prefix it a second time.
 */
export function ChangelogInline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((s, i) => {
        if (s.kind === 'bold') return <strong key={i} className="font-semibold">{s.value}</strong>;
        if (s.kind === 'code') {
          return (
            <code key={i} className="font-mono text-[0.9em] bg-shell px-1 py-0.5 border border-rule">
              {s.value}
            </code>
          );
        }
        if (s.kind === 'link') {
          const external = /^https?:\/\//.test(s.href);
          return (
            <a
              key={i}
              href={s.href}
              {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              className="underline decoration-flame underline-offset-[3px] hover:text-flame transition-colors"
            >
              {s.value}
            </a>
          );
        }
        return <span key={i}>{s.value}</span>;
      })}
    </>
  );
}
