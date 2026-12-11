"use client"

import * as React from "react"
import { useTranslations } from "next-intl"
import { BookOpen, Bug, LifeBuoy, Lightbulb } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { Link } from "@/i18n/routing"
import { trackEvent } from "@/lib/analytics"
import { EVENTS } from "@/lib/events"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

/**
 * The one Help row's menu, as antwork.pen "Sidebar footer · one Help row
 * (2026-12-10)": Docs & prompts, Support, Report a problem, Request a feature,
 * each an icon, a label and a one-line hint. It replaced four footer rows that
 * were each opened about as rarely as each other, while Settings stays a row.
 *
 * Each entry opens what its old row opened: the Docs and Support pages, and
 * the issue-report and feature-request modals (the caller owns those, so a
 * modal outlives the menu that opened it). Radix gives it the rest: Escape,
 * an outside click and picking an entry close it, and arrows move through it.
 */

export type HelpMenuSurface = "sidebar" | "sidebar_rail" | "mobile"

type Entry = {
  key: "docs" | "support" | "report" | "request"
  icon: LucideIcon
} & ({ href: string } | { onSelect: () => void })

export function HelpMenu({
  workspaceId,
  surface,
  onReport,
  onRequest,
  onNavigate,
  side = "top",
  align = "start",
  children,
}: {
  workspaceId: string
  /** Where the trigger sits, for `help_menu_opened`. */
  surface: HelpMenuSurface
  onReport: () => void
  onRequest: () => void
  /** Docs or Support was picked (the phone's More sheet closes on it). */
  onNavigate?: () => void
  side?: "top" | "right" | "bottom" | "left"
  align?: "start" | "center" | "end"
  /** The trigger: one element that takes a ref (it is rendered `asChild`). */
  children: React.ReactElement
}) {
  const t = useTranslations("sidebar.help")
  const entries: Entry[] = [
    { key: "docs", icon: BookOpen, href: "/docs/mcp" },
    { key: "support", icon: LifeBuoy, href: `/workspace/${workspaceId}/support` },
    { key: "report", icon: Bug, onSelect: onReport },
    { key: "request", icon: Lightbulb, onSelect: onRequest },
  ]

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) trackEvent(EVENTS.HELP_MENU_OPENED, { surface })
      }}
    >
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        side={side}
        align={align}
        sideOffset={6}
        collisionPadding={8}
        className="w-[250px] p-1.5 flex flex-col gap-0.5 bg-white border-rule rounded-[10px] shadow-[0_6px_20px_rgba(0,0,0,0.13)]"
      >
        {entries.map((entry) => {
          const body = (
            <>
              <entry.icon aria-hidden className="h-4 w-4 shrink-0 mt-px !text-ink-soft" strokeWidth={1.75} />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-sans text-[13px] font-medium leading-4 text-ink">{t(entry.key)}</span>
                <span className="font-sans text-[11px] leading-[14px] text-ink-soft">{t(`${entry.key}Hint`)}</span>
              </span>
            </>
          )
          const className =
            "items-start gap-2.5 px-2.5 py-2 rounded-[6px] cursor-pointer focus:bg-ink/[0.04]"
          // `data-ph-capture-attribute-*` puts the entry on its $autocapture
          // click, so the old rows' clicks and these compare by name.
          const tag = { "data-ph-capture-attribute-help-item": entry.key }
          return "href" in entry ? (
            <DropdownMenuItem key={entry.key} asChild onSelect={onNavigate} className={className}>
              <Link href={entry.href as never} {...tag}>
                {body}
              </Link>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem key={entry.key} onSelect={entry.onSelect} className={className} {...tag}>
              {body}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
