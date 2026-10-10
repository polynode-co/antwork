import { Check } from 'lucide-react';

/** "How we checked" (Pencil `Fact Card` in the right rail of `X7gD6`), from
 *  the post's optional `methodology` front matter. */
export function MethodologyCard({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <aside className="flex flex-col gap-2.5 border border-rule rounded-[4px] px-[18px] py-4">
      <h2 className="font-mono text-[11px] font-semibold tracking-[1.4px] uppercase text-ink-warm">{label}</h2>
      <ul className="flex flex-col gap-2">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-2 font-sans text-[13.5px] leading-[1.4] text-ink-soft">
            <Check className="w-3.5 h-3.5 mt-[3px] shrink-0 text-ok" strokeWidth={2.25} aria-hidden />
            {item}
          </li>
        ))}
      </ul>
    </aside>
  );
}
