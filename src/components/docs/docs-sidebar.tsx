'use client'

import { useState } from 'react'
import { ChevronDown, Menu, X } from 'lucide-react'
import { Link, usePathname } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import type { DocsNavGroup } from '@/lib/docs-surfaces'

/**
 * The section's navigation, on every page beneath `/docs`.
 *
 * It replaces a four-item list that lived inside the page component, which
 * meant it unmounted and remounted on every navigation and was absent from
 * `/docs` itself — the section's own home page was the one page that could not
 * show you the section.
 *
 * Two behaviours worth keeping:
 *
 * The group for the page you are on stays open and cannot be collapsed shut by
 * a stale toggle, because `openGroups` is seeded from `current` on mount. A
 * reader on `/docs/mcp/tools` never has to expand anything to see where they
 * are.
 *
 * Below `lg` this is a drawer, not a hidden element. The rail used to be
 * `hidden lg:flex`, which left a phone with no navigation between docs pages at
 * all — only the breadcrumb and the chips at the foot of the article. A
 * docs reader is often
 * holding a phone next to an open laptop.
 */
export interface DocsSidebarProps {
  groups: DocsNavGroup[]
  label: string
  /** Page name by href, for the mobile bar. Built on the server. */
  pageNames: Record<string, string>
  menuLabel: string
}

/**
 * The tree itself. Two placements render it, never both at once.
 *
 * They are separate exports rather than one component switching on a
 * breakpoint, because the drawer belongs full-bleed under the header and the
 * rail belongs inside the article's column — two DOM positions, so one
 * component would have to be mounted twice and hide itself once. It was, and
 * the drawer button existed twice in the document.
 */
function NavTree({
  groups,
  label,
  pathname,
  onNavigate,
}: {
  groups: DocsNavGroup[]
  label: string
  pathname: string
  onNavigate: () => void
}) {
  return (
    <nav className="flex flex-col gap-px">
      <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D] px-2.5 pb-2">
        {label}
      </span>
      {groups.map((group) => (
        <DocsNavEntry key={group.href} group={group} pathname={pathname} onNavigate={onNavigate} />
      ))}
    </nav>
  )
}

/**
 * The rail, beside the article. Pinned while the article scrolls.
 *
 * It returns the sticky element itself and nothing around it, deliberately.
 * `position: sticky` only travels inside its containing block, so the parent
 * has to be the full-height flex item — the layout's column. Wrapping this in
 * a `w-[232px]` div of its own put a content-height box between the two, and
 * the rail unpinned after 367px of a 4,300px page: exactly the height of the
 * nav it was holding.
 *
 * `max-h` plus its own scroll so a tree taller than the viewport scrolls inside
 * the rail rather than dragging the article with it.
 */
export function DocsSidebarRail(props: DocsSidebarProps) {
  const pathname = usePathname()
  return (
    <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pr-2">
      <NavTree
        groups={props.groups}
        label={props.label}
        pathname={pathname}
        onNavigate={() => {}}
      />
    </div>
  )
}

/**
 * The drawer, under the header on small screens.
 *
 * The rail used to be `hidden lg:flex`, which left a phone with no navigation
 * between docs pages at all — only the breadcrumb and the chips at the foot of
 * the article. A docs reader is often holding a phone next
 * to an open laptop.
 */
export function DocsSidebarDrawer({ groups, label, pageNames, menuLabel }: DocsSidebarProps) {
  const [open, setOpen] = useState(false)
  // next-intl's `usePathname` returns the path WITHOUT the locale prefix, which
  // is the form DOCS_SURFACES stores.
  const pathname = usePathname()
  const currentLabel = pageNames[pathname] ?? ''

  return (
    <div className="border-b border-[#D8D3C9] bg-band">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="w-full flex items-center gap-2.5 px-4 py-3 text-left"
        >
          {open ? (
            <X aria-hidden="true" className="w-4 h-4 shrink-0 text-ink-soft" strokeWidth={2} />
          ) : (
            <Menu aria-hidden="true" className="w-4 h-4 shrink-0 text-ink-soft" strokeWidth={2} />
          )}
          <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
            {menuLabel}
          </span>
          <span className="font-sans text-[13px] font-semibold text-ink truncate">
            {currentLabel}
          </span>
        </button>
        <div
          className={cn(
            'overflow-hidden transition-[max-height] duration-200 ease-out',
            open ? 'max-h-[70vh] overflow-y-auto' : 'max-h-0'
          )}
        >
        <div className="px-4 pb-4">
          <NavTree
            groups={groups}
            label={label}
            pathname={pathname}
            onNavigate={() => setOpen(false)}
          />
        </div>
      </div>
    </div>
  )
}

function DocsNavEntry({
  group,
  pathname,
  onNavigate,
}: {
  group: DocsNavGroup
  pathname: string
  onNavigate: () => void
}) {
  // A GROUP counts as current when the reader is anywhere inside it, so it
  // stays open on `/docs/mcp/tools` as well as on `/docs/mcp`. A leaf matches
  // exactly: `/docs` is a prefix of every other row, so prefix-matching it lit
  // the index up on every page in the section.
  const hasChildren = Boolean(group.children?.length)
  const groupCurrent = hasChildren
    ? pathname === group.href || pathname.startsWith(`${group.href}/`)
    : pathname === group.href
  // Open by default, everywhere. It opened only for the group you were already
  // inside, which meant the four MCP pages were invisible from `/docs`, the CLI
  // page, and everywhere else — a reader had to know they existed to find the
  // control that reveals them. One group and four children is not a tree that
  // needs hiding; the toggle stays for anyone who wants the rail shorter.
  const [expanded, setExpanded] = useState(true)
  const rowClass = (current: boolean) =>
    cn(
      'flex-1 min-w-0 px-2.5 py-[7px] rounded-[3px] font-sans text-[13px] leading-[18px] transition-colors',
      current ? 'bg-band font-semibold text-ink' : 'text-ink-soft hover:bg-band hover:text-ink'
    )

  if (!hasChildren) {
    return (
      <Link
        href={group.href}
        onClick={onNavigate}
        aria-current={groupCurrent ? 'page' : undefined}
        className={rowClass(groupCurrent)}
      >
        {group.label}
      </Link>
    )
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center">
        {/* The group's own label is not a link: its href is the first child, and
            two rows leading to one URL reads as a bug. */}
        <span
          className={cn(
            'flex-1 px-2.5 py-[7px] font-mono text-[10px] font-semibold tracking-[0.11em] uppercase',
            groupCurrent ? 'text-ink' : 'text-[#8C857D]'
          )}
        >
          {group.label}
        </span>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-label={group.label}
          className="p-1.5 rounded-[3px] hover:bg-band transition-colors"
        >
          <ChevronDown
            aria-hidden="true"
            className={cn(
              'w-3.5 h-3.5 text-[#8C857D] transition-transform',
              expanded ? '' : '-rotate-90'
            )}
            strokeWidth={2}
          />
        </button>
      </div>
      {expanded && (
        <div className="flex flex-col gap-px pl-2.5 border-l border-rule ml-2.5">
          {group.children?.map((child) => (
            <Link
              key={child.href}
              href={child.href}
              onClick={onNavigate}
              aria-current={pathname === child.href ? 'page' : undefined}
              className={rowClass(pathname === child.href)}
            >
              {child.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
