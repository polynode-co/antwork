import React from 'react';
import { ChevronRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { breadcrumbStructuredData, localizedPath } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';

export interface Crumb {
  name: string;
  /** Locale-less app path, e.g. `/tools`. The locale prefix is added here. */
  href: string;
}

/**
 * The tool tree's breadcrumb: the visible trail and its BreadcrumbList JSON-LD,
 * built from one array.
 *
 * Both halves come from the same `items` on purpose. Google asks that
 * breadcrumb markup describe a trail the page actually shows, and the usual way
 * that stops being true is a page emitting a trail it never renders — or
 * rendering one and quietly changing it while the JSON-LD stays behind. Passing
 * the array once makes that impossible rather than merely discouraged.
 *
 * The last item is the current page: rendered as text, not a link, and included
 * in the markup, which is what `BreadcrumbList` expects.
 *
 * NOT marked `'use client'`. Like `StructuredData`, it has to be in the HTML the
 * server sends — a breadcrumb injected after hydration is a breadcrumb most
 * consumers never see.
 */
export default function ToolBreadcrumb({
  locale,
  items,
  className = '',
}: {
  locale: string;
  items: Crumb[];
  className?: string;
}) {
  return (
    <>
      <StructuredData
        data={breadcrumbStructuredData(
          items.map((item) => ({ name: item.name, url: localizedPath(locale, item.href) })),
        )}
      />
      <nav aria-label="Breadcrumb" className={className}>
        <ol className="flex flex-wrap items-center gap-1.5">
          {items.map((item, i) => {
            const isLast = i === items.length - 1;
            return (
              <li key={item.href} className="flex items-center gap-1.5">
                {i > 0 && (
                  <ChevronRight className="w-3 h-3 text-[#D8D3C9] shrink-0" aria-hidden />
                )}
                {isLast ? (
                  <span
                    aria-current="page"
                    className="font-mono text-[11px] font-semibold tracking-[0.6px] text-[#1A1A1A]"
                  >
                    {item.name}
                  </span>
                ) : (
                  <Link
                    href={item.href}
                    className="font-mono text-[11px] font-semibold tracking-[0.6px] text-[#8C857D] hover:text-[#FF6D1F] transition-colors"
                  >
                    {item.name}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
    </>
  );
}
