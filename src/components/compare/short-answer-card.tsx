import { ArrowDownRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ShortAnswerPick {
  job: string;
  pick: string;
  ours?: boolean;
}

/**
 * "Short answer · pick by job" (Pencil `Short Answer Card` in `ABBLr`). One
 * row per job from the post's `shortAnswer` front matter; a pick with its own
 * `<Vendor>` block on the page links down to it.
 */
export function ShortAnswerCard({
  label,
  picks,
  disclosure,
  anchors,
}: {
  label: string;
  picks: ShortAnswerPick[];
  disclosure?: string;
  /** pick name → in-page anchor id */
  anchors: Record<string, string>;
}) {
  return (
    <aside className="w-full lg:w-[440px] shrink-0 self-start flex flex-col gap-1 border-[1.5px] border-ink rounded-[4px] bg-white px-4 pt-5 pb-4 md:px-6 md:pt-6 md:pb-5 shadow-[0_4px_0_0_theme(colors.lift)]">
      <h2 className="mb-2.5 font-mono text-[11px] font-semibold tracking-[1.4px] uppercase text-ink-warm">{label}</h2>
      <ul className="flex flex-col">
        {picks.map((p, i) => {
          const anchor = anchors[p.pick];
          const winner = (
            <>
              <span className={cn('font-ibm-plex text-[15px] font-semibold', p.ours ? 'text-flame' : 'text-ink')}>
                {p.pick}
              </span>
              <ArrowDownRight className={cn('w-3.5 h-3.5 shrink-0', p.ours ? 'text-flame' : 'text-ink-warm')} aria-hidden />
            </>
          );
          // `min-w-0`, not `shrink-0`: a long pick (the developers page's list
          // of 14 networks) wraps inside the card instead of widening the
          // whole page (#3261). Short picks still sit on one line.
          const winnerClass = cn(
            'inline-flex items-center gap-1.5 min-w-0 text-right rounded-[3px]',
            p.ours && 'bg-flame-tint px-2 py-[3px]'
          );
          return (
            <li key={i} className="flex items-center justify-between gap-3 py-[11px] border-b border-rule">
              <span className="font-sans text-[14px] leading-[1.35] text-ink-soft">{p.job}</span>
              {anchor ? (
                <a href={`#${anchor}`} className={cn(winnerClass, 'hover:opacity-80 transition-opacity')}>
                  {winner}
                </a>
              ) : (
                <span className={winnerClass}>{winner}</span>
              )}
            </li>
          );
        })}
      </ul>
      {disclosure && (
        <p className="pt-2.5 font-sans text-[12.5px] leading-[1.45] text-ink-muted">{disclosure}</p>
      )}
    </aside>
  );
}
