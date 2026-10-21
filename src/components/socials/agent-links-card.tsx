import type React from 'react'
import Image from 'next/image'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { Link } from '@/i18n/routing'

export interface AgentLink {
  client: string
  name: string
  href: string
  logo?: string
}

/**
 * The AI apps that drive these platforms, as a card of logo chips.
 *
 * Kept on the socials pages on purpose: these are contextual links into the
 * /automate cluster, which a crawl found reachable only through the sitewide
 * footer (the weakest kind of internal link). It replaced a bare underlined
 * link strip (2026-10-09) whose other rows only repeated the footer, so the
 * page now ends FAQ → this card → footer. "All AI apps" keeps the in-page link
 * up to /automate that automation-linking.test.ts asserts.
 *
 * With an `orbit` (the landing's constellation, 2026-10-21) the drawing takes
 * the chips' place, and only the items whose link the orbit does not already
 * carry stay as chips, under `alsoLabel`, so no agent loses its link and none
 * is linked twice.
 */
export function AgentLinksCard({
  title,
  items,
  allLabel,
  orbit,
  alsoLabel,
}: {
  title: string
  items: AgentLink[]
  allLabel: string
  orbit?: { view: React.ReactNode; hrefs: readonly string[] }
  alsoLabel?: string
}) {
  if (items.length === 0) return null
  const chips = orbit ? items.filter((a) => !orbit.hrefs.includes(a.href)) : items
  return (
    <section className="px-[18px] md:px-10 lg:px-20 pb-20 md:pb-24">
      <div className="mx-auto max-w-[1000px] flex flex-col gap-5 bg-paper border-[1.5px] border-ink rounded-[6px] shadow-[0_3px_0_0_theme(colors.lift)] p-5 sm:p-7">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-ibm-plex text-[20px] md:text-[22px] font-bold text-ink">{title}</h2>
          <Link
            href="/automate"
            className="group inline-flex items-center gap-1.5 shrink-0 font-sans text-[14px] font-semibold text-flame"
          >
            {allLabel}
            <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
        </div>
        {orbit?.view}
        {orbit && chips.length > 0 && alsoLabel ? (
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">{alsoLabel}</span>
        ) : null}
        {chips.length > 0 ? (
          <ul className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {chips.map((a) => (
              <li key={a.client}>
                <Link
                  href={a.href as never}
                  className="group flex items-center gap-2.5 h-full px-3.5 py-3 bg-paper border border-[#D8D3C9] rounded-[6px] hover:border-ink transition-colors"
                >
                  {a.logo ? (
                    <Image src={a.logo} alt="" width={20} height={20} className="w-5 h-5 shrink-0 object-contain" />
                  ) : null}
                  <span className="flex-1 min-w-0 font-sans text-[14px] leading-tight font-semibold text-ink">{a.name}</span>
                  <ArrowUpRight className="w-[15px] h-[15px] shrink-0 text-ink-muted group-hover:text-flame transition-colors" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  )
}
