import React from 'react'
import { Link } from '@/i18n/routing'
import { Mark, type MarkAsset } from '@/components/automate/automate-chrome'

export interface SourceGroupItem {
  name: string
  href: string
  mark: MarkAsset | null
}

export interface SourceGroup {
  key: string
  title: string
  blurb?: string
  items: SourceGroupItem[]
}

/**
 * Rows of logo links, one row per group: the group's name and one line on the
 * left, its links on the right. `/automate` groups its sources by kind with it,
 * and `/integrations` lists sources, destinations and developer surfaces.
 */
export function SourceGroups({ groups }: { groups: SourceGroup[] }) {
  return (
    <div className="flex flex-col">
      {groups.map((group) => (
        <section
          key={group.key}
          aria-label={group.title}
          className="grid grid-cols-1 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)] gap-3 md:gap-8 py-6 border-b border-rule last:border-b-0"
        >
          <div className="flex flex-col gap-1.5">
            <h3 className="font-ibm-plex text-[17px] font-bold leading-snug text-ink">{group.title}</h3>
            {group.blurb ? (
              <p className="font-sans text-[13.5px] leading-[20px] text-ink-soft">{group.blurb}</p>
            ) : null}
          </div>
          <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 content-start">
            {group.items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href as never}
                  className="group flex items-center gap-2.5 h-full px-3 py-2.5 bg-paper border border-rule rounded-[4px] hover:border-ink transition-colors"
                >
                  <Mark mark={item.mark} label={item.name} size="sm" />
                  <span className="min-w-0 font-sans text-[14px] font-semibold leading-tight text-ink group-hover:text-flame transition-colors">
                    {item.name}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
