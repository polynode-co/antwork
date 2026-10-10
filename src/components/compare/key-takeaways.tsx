import { splitTakeaway } from '@/lib/article-content';
import { ARTICLE_CONTAINER } from '@/components/blog/article-chrome';
import { cn } from '@/lib/utils';

/**
 * Key takeaways strip (Pencil `GFgjW`): the post's `tldr` in a full-width band,
 * numbered 01, 02, 03. Three columns as drawn; a post with more than three
 * items wraps onto a second row rather than dropping any, since `tldr` is the
 * part answer engines quote.
 *
 * Not drawn on phones (`NOeCq` goes from the short answer straight to the
 * table), so it is hidden there; it stays in the HTML.
 */
export function KeyTakeaways({ items, label }: { items: string[]; label: string }) {
  if (items.length === 0) return null;
  return (
    <section aria-label={label} className="hidden md:block bg-band border-y border-rule">
      <ol className={cn(ARTICLE_CONTAINER, 'grid gap-x-10 gap-y-8 py-9 grid-cols-3')}>
        {items.map((item, i) => {
          const { head, body } = splitTakeaway(item);
          return (
            <li key={i} className="flex flex-col gap-2">
              <span className="font-mono text-[12px] font-semibold tracking-[1px] text-flame">
                {String(i + 1).padStart(2, '0')}
              </span>
              {head && <span className="font-ibm-plex text-[17px] font-semibold leading-[1.3] text-ink">{head}</span>}
              <p className={cn('font-sans text-[14.5px] leading-[1.5]', head ? 'text-ink-soft' : 'text-ink')}>{body}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
