'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { raisedButtonClass } from '@/components/ui/raised-button';
import { cn } from '@/lib/utils';

/**
 * Below 640px the comparison table is a stack of cards (CSS `.cmp-table`), and
 * a stack of twelve is a wall. This shows the first two and a "Show the other
 * N" button (Pencil `Show All` in `ulQff`). Desktop never collapses: the class
 * only bites inside the mobile media query.
 */
export function CompareTableShell({
  rows,
  showLabel,
  hideLabel,
  children,
}: {
  rows: number;
  showLabel: string;
  hideLabel: string;
  children: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const collapsible = rows > 2;
  return (
    // On phones the button sits right under the cards, above the note that
    // follows the table in the MDX; `order` does that without moving markup.
    <div
      className={cn(
        'flex flex-col sm:block [&>*]:order-2 [&>.cmp-table-wrap]:order-none',
        collapsible && !expanded && 'cmp-collapsed'
      )}
    >
      {children}
      {collapsible && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className={raisedButtonClass('neutral', 'md', '!order-1 sm:hidden w-full justify-center -mt-1 mb-5 bg-white')}
        >
          {expanded ? hideLabel : showLabel}
          <ChevronDown className={cn('w-[15px] h-[15px] transition-transform', expanded && 'rotate-180')} aria-hidden />
        </button>
      )}
    </div>
  );
}
