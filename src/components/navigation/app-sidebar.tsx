"use client"

import * as React from "react"
import { useTranslations } from "next-intl"
import Image from "next/image"
import { Link, useRouter } from "@/i18n/routing"
import { useSafePathname } from "@/hooks/use-safe-pathname"
import { isCurrentPage, useReselectPage } from "@/hooks/use-reselect-page"
import { Calendar, ChartColumn, Check, ChevronDown, ChevronRight, ChevronsUpDown, CircleHelp, FileText, House, KeyRound, LayoutGrid, Image as ImageIcon, PanelLeft, PenLine, Plug, Plane, Plus, RectangleHorizontalPlay, Settings, TriangleAlert, UserPlus, Webhook } from 'lucide-react'
import type { LucideIcon } from "lucide-react"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  useSidebar,
} from "@/components/ui/sidebar"
import { useIsMobile } from "@/hooks/use-mobile"
import { useEdgeResize } from "@/hooks/use-edge-resize"
import { useWorkspace } from "@/contexts/workspace-context"
import { useAuth } from "@/components/auth/auth-context"
import { useSocialAccounts } from "@/components/forms/shared/platform-selector"
import { useWorkspaceAccountCounts } from "@/hooks/use-workspace-account-counts"
import { useYouTubeReadyCount } from "@/hooks/use-youtube-ready-count"
import { useSubscription } from "@/hooks/use-subscription"
import { useWorkspaceAccess } from "@/hooks/use-workspace-access"
import { PLATFORM_BRAND, type SocialPlatform } from "@/components/socials/platform-brand"
import { CreateWorkspaceModal } from "@/components/workspace/create-workspace-modal"
import { UserMenu } from "@/components/navigation/user-menu"
import { IssueReportModal } from "@/components/navigation/issue-report-modal"
import { RequestFeatureModal } from "@/components/navigation/request-feature-modal"
import { HelpMenu } from "@/components/navigation/help-menu"
import { scrollTopToReveal } from "@/components/navigation/reveal-in-scroller"
import { getImageUrl } from "@/lib/image-utils"
import { settingsHref } from "@/lib/settings/sections"
import { cn } from "@/lib/utils"
import type { SocialAccount } from "@/types/database"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

/**
 * The workspace rail, as antwork.pen "WS/Sidebar v3" (v2G9pX, collapsed
 * CxrO8, states uI2GZ): a 52px header lined up with the page top, two pinned
 * rows (Home, Compose), then foldable groups — Content, Workspace, Developer —
 * of 30px rows. Active is a soft grey fill, not colour: the accent is kept for
 * one action per page, and the rail is navigation.
 *
 * Compose is a row with its `C` shortcut rather than an orange button. The
 * per-network account list and the AI clients section stay gone: an account
 * that stopped posting is a red count on Connections and a card in the footer,
 * only while it is true. No plan or allowance meter either; a price belongs to
 * the moment an account would cost one (the paid-account dialogs on
 * Connections), not to every page.
 */

type NavItem = {
  key: string
  labelKey: string
  href: string
  match: string
  icon: LucideIcon
  /** A recently shipped page: a small "New" label beside it (a dot on the rail). */
  isNew?: boolean
  /** A single-key shortcut that opens it, shown as a key cap. */
  shortcut?: string
}

type GroupKey = "content" | "workspace" | "developer"

/**
 * One 30px row. A link for pages, a button (no `href`) for the footer's
 * modals. The trailing slot shows one thing, in order of urgency: something to
 * fix (red), "New", the shortcut, then the count.
 */
function NavRow({
  item,
  isActive,
  label,
  count,
  badge,
  newLabel,
  isCurrent = false,
  quiet = false,
  compact = false,
  ...buttonProps
}: Omit<React.ComponentPropsWithRef<"button">, "children"> & {
  item: NavItem
  isActive: boolean
  /** The page on screen itself (not a child of it): pressing it scrolls up and refreshes. */
  isCurrent?: boolean
  label: string
  /** Suppressed at zero: "Posts 0" is noise, and the page says it better. */
  count?: number
  /** Something to fix, in red. Wins over everything else. */
  badge?: number
  /** The "New" label's text, shown when `item.isNew`. */
  newLabel?: string
  /** The footer's rows: a step shorter and softer than the pages above. */
  quiet?: boolean
  /** The collapsed rail: the icon alone, named by its tooltip. */
  compact?: boolean
}) {
  const reselect = useReselectPage()
  const hasBadge = badge !== undefined && badge > 0
  const className = cn(
    "relative flex items-center w-full rounded-[6px] text-left transition-colors",
    quiet ? "h-7" : "h-[30px]",
    compact ? "justify-center" : "gap-[9px] px-2",
    isActive ? "bg-ink/[0.06]" : "hover:bg-ink/[0.03] data-[state=open]:bg-ink/[0.06]",
  )
  const icon = (
    <item.icon
      aria-hidden
      className={cn("h-4 w-4 shrink-0", isActive ? "text-ink" : "text-ink-muted")}
      strokeWidth={1.75}
    />
  )
  const body = compact ? (
    <>
      {icon}
      {hasBadge ? (
        <span aria-hidden className="absolute top-1 right-2 w-[7px] h-[7px] rounded-full bg-danger" />
      ) : (
        item.isNew && <span aria-hidden className="absolute top-1 right-2 w-[7px] h-[7px] rounded-full bg-flame" />
      )}
    </>
  ) : (
    <>
      {icon}
      <span
        className={cn(
          "flex-1 min-w-0 truncate font-sans",
          quiet ? "text-[13px] text-ink-soft" : "text-[13.5px] text-ink",
          isActive && "font-medium",
        )}
      >
        {label}
      </span>
      {hasBadge ? (
        <span className="min-w-4 h-4 px-[5px] rounded-full bg-danger font-mono text-[10px] font-semibold leading-4 text-center text-white tabular-nums shrink-0">
          {badge}
        </span>
      ) : item.isNew && newLabel ? (
        <span className="px-[5px] py-px rounded-[4px] bg-flame-tint font-mono text-[9.5px] font-semibold uppercase tracking-[0.06em] text-flame shrink-0">
          {newLabel}
        </span>
      ) : item.shortcut ? (
        <kbd className="px-[5px] py-px rounded-[4px] border border-rule font-mono text-[10px] uppercase text-ink-warm shrink-0">
          {item.shortcut}
        </kbd>
      ) : (
        count !== undefined && count > 0 && (
          <span className="font-mono text-[11px] text-ink-warm shrink-0 tabular-nums">{count}</span>
        )
      )}
    </>
  )
  const title = compact ? (item.shortcut ? `${label} (${item.shortcut.toUpperCase()})` : label) : undefined

  // No `href`: a button that opens something over the page (the Help menu,
  // which renders it as its trigger and so hands it a ref and its handlers).
  if (!item.href) {
    return (
      <button type="button" aria-label={compact ? label : undefined} title={title} {...buttonProps} className={className}>
        {body}
      </button>
    )
  }
  return (
    <Link
      href={item.href as never}
      aria-label={compact ? label : undefined}
      aria-current={isActive ? "page" : undefined}
      onClick={isCurrent ? reselect : undefined}
      aria-keyshortcuts={item.shortcut}
      title={title}
      className={className}
    >
      {body}
    </Link>
  )
}

/**
 * A group's mono label. The chevron folds it, and a folded group says how many
 * pages it holds (DEVELOPER › 2). On the rail it is a hairline between groups.
 */
function GroupLabel({
  label,
  count,
  open,
  onToggle,
  compact,
}: {
  label: string
  count: number
  open: boolean
  onToggle: () => void
  compact: boolean
}) {
  if (compact) return <span aria-hidden className="mx-2 my-1.5 border-t border-rule" />
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="flex items-center gap-[5px] w-full px-2 pt-3.5 pb-[5px] font-mono text-[10.5px] uppercase tracking-[0.09em] text-ink-warm hover:text-ink transition-colors text-left"
    >
      {label}
      <Chevron aria-hidden className="w-3 h-3 shrink-0" strokeWidth={2} />
      {!open && <span className="tabular-nums">{count}</span>}
    </button>
  )
}

/** The workspace mark, at whatever size the caller needs. */
function WorkspaceMark({
  name,
  logoUrl,
  className,
}: {
  name: string
  logoUrl?: string | null
  className?: string
}) {
  const proxied = getImageUrl(logoUrl || undefined)
  if (proxied) {
    return (
      <Image
        src={proxied}
        alt=""
        width={28}
        height={28}
        className={cn("object-contain shrink-0 rounded-[5px]", className)}
        unoptimized
      />
    )
  }
  return (
    <span
      className={cn(
        "flex items-center justify-center shrink-0 rounded-[5px] bg-[#1C1B19] text-[12.5px] font-semibold text-flame",
        className
      )}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  )
}

/** A menu row under the workspace list: icon, label, quiet hover. */
const MENU_ROW =
  "gap-2.5 h-8 px-2.5 mx-1.5 rounded-[6px] font-sans text-[13px] text-ink focus:bg-ink/[0.04] [&_svg]:text-ink-soft"

/**
 * Workspace switcher: the workspace's mark, name and account count, opening a
 * menu of every workspace (antwork.pen sPsCW), then the workspace's settings,
 * a shortcut to inviting members, and create.
 *
 * Ordering follows `userProfile.workspaceOrder` where it exists so accounts that
 * arranged their old rail keep that arrangement.
 *
 * Also the switcher at the top of the phone's More sheet (`mobile-nav.tsx`),
 * which passes `onSwitched` to close the sheet once the new workspace loads.
 */
export function WorkspaceSwitcher({
  onCreateWorkspace,
  accountCounts,
  compact = false,
  onSwitched,
}: {
  onCreateWorkspace: () => void
  /** The collapsed rail: the workspace mark alone. */
  compact?: boolean
  /** Publish targets per workspace id. Null while the first read is in flight. */
  accountCounts: Record<string, number> | null
  onSwitched?: () => void
}) {
  const router = useRouter()
  const pathname = useSafePathname()
  const t = useTranslations("navigation")
  const { user, userProfile } = useAuth()
  const { currentWorkspace, workspaces, setCurrentWorkspace } = useWorkspace()

  const ordered = React.useMemo(() => {
    const saved = userProfile?.workspaceOrder || []
    const byId = new Map(workspaces.map((w) => [w.id, w]))
    const first = saved.map((id) => byId.get(id)).filter(Boolean) as typeof workspaces
    const rest = workspaces.filter((w) => !saved.includes(w.id))
    return [...first, ...rest]
  }, [workspaces, userProfile?.workspaceOrder])

  // Stay on the same page across a switch — moving workspace should not also
  // move you from the calendar to the dashboard.
  const handleSwitch = async (workspace: (typeof workspaces)[number]) => {
    if (workspace.id === currentWorkspace?.id) return
    await setCurrentWorkspace(workspace)
    const parts = pathname ? pathname.split("/") : []
    const i = parts.indexOf("workspace")
    const page = i !== -1 && parts.length > i + 2 ? parts.slice(i + 2).join("/") : "dashboard"
    router.push(`/workspace/${workspace.id}/${page}` as never)
    onSwitched?.()
  }

  if (!currentWorkspace) return null

  // A workspace someone else owns says so instead of a count: its accounts are
  // theirs, so the count (of accounts you pay for) reads 0.
  const isShared = !!user && currentWorkspace.ownerId !== user.uid
  const ownCount = accountCounts?.[currentWorkspace.id]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={compact ? currentWorkspace.name : undefined}
          aria-label={compact ? currentWorkspace.name : undefined}
          className={cn(
            "flex items-center min-w-0 rounded-[6px] hover:bg-ink/[0.03] transition-colors text-left",
            compact ? "justify-center p-1.5" : "flex-1 gap-[9px] px-1.5 py-[5px]",
          )}
        >
          <WorkspaceMark
            name={currentWorkspace.name}
            logoUrl={currentWorkspace.logoUrl}
            className="w-6 h-6"
          />
          {!compact && (
            <>
              <span className="min-w-0 flex-1 flex flex-col gap-px">
                <span className="font-sans text-[13.5px] font-semibold leading-4 text-ink truncate">
                  {currentWorkspace.name}
                </span>
                {isShared ? (
                  <span className="font-mono text-[10.5px] leading-[14px] text-ink-warm truncate">{t("sharedWorkspace")}</span>
                ) : ownCount !== undefined && (
                  <span className="font-mono text-[10.5px] leading-[14px] text-ink-warm truncate">
                    {t("accountCount", { count: ownCount })}
                  </span>
                )}
              </span>
              <ChevronsUpDown aria-hidden className="w-3.5 h-3.5 shrink-0 text-ink-warm" strokeWidth={2} />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={6}
        className="w-[264px] p-0 overflow-hidden bg-white border-rule rounded-[8px]"
      >
        <div className="flex items-center justify-between px-3 pt-2.5 pb-1 font-mono text-[9.5px] uppercase tracking-[0.14em] text-ink-warm">
          <span>{t("workspacesHeading")}</span>
          <span className="tabular-nums">{ordered.length}</span>
        </div>
        <div className="pb-1.5 max-h-[320px] overflow-y-auto">
          {ordered.map((ws) => {
            const isCurrent = ws.id === currentWorkspace.id
            return (
              <DropdownMenuItem
                key={ws.id}
                onClick={() => void handleSwitch(ws)}
                className={cn(
                  "gap-2.5 h-8 px-2 mx-1.5 rounded-[6px] font-sans text-[13px] text-ink focus:bg-ink/[0.04]",
                  isCurrent && "bg-ink/[0.04]",
                )}
              >
                <WorkspaceMark name={ws.name} logoUrl={ws.logoUrl} className="w-[18px] h-[18px] text-[10px]" />
                <span className="flex-1 min-w-0 truncate">{ws.name}</span>
                {/* Shown at zero too, unlike the nav counts. This list is a
                    choice between workspaces, and "nothing is connected here"
                    is the most useful thing a row can say about one. */}
                {user && ws.ownerId !== user.uid ? (
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-warm shrink-0">
                    {t("sharedWorkspace")}
                  </span>
                ) : accountCounts && (
                  <span className="font-mono text-[11px] text-ink-warm shrink-0 tabular-nums">
                    {accountCounts[ws.id] ?? 0}
                  </span>
                )}
                {isCurrent && <Check className="w-3.5 h-3.5 shrink-0 !text-flame" strokeWidth={2.25} />}
              </DropdownMenuItem>
            )
          })}
        </div>
        <DropdownMenuSeparator className="my-0 bg-rule" />
        <div className="py-1.5">
          <DropdownMenuItem asChild className={MENU_ROW}>
            <Link href={settingsHref(currentWorkspace.id, "members", { invite: true }) as never}>
              <UserPlus />
              {t("inviteMembers")}
            </Link>
          </DropdownMenuItem>
        </div>
        <DropdownMenuSeparator className="my-0 bg-rule" />
        <div className="py-1.5">
          <DropdownMenuItem onClick={onCreateWorkspace} className={MENU_ROW}>
            <Plus />
            {t("createWorkspace")}
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * `C` opens Compose from anywhere that is not a text field, an open dialog, or
 * a screen that answers with letter keys (the onboarding questionnaire's "C"
 * is an option).
 */
function useComposeShortcut(href: string | null) {
  const router = useRouter()
  React.useEffect(() => {
    if (!href) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "c" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || e.defaultPrevented) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return
      if (document.querySelector('[role="dialog"], [data-captures-keys]')) return
      e.preventDefault()
      router.push(href as never)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [href, router])
}

/**
 * Which groups are folded, kept per browser. Developer starts folded: setup
 * someone does once sits below everything a person posting uses every day.
 */
const FOLDED_KEY = "antwork:sidebar-folded"
const DEFAULT_FOLDED: GroupKey[] = ["developer"]

function useFoldedGroups() {
  const [folded, setFolded] = React.useState<GroupKey[]>(() => {
    try {
      const saved = window.localStorage.getItem(FOLDED_KEY)
      return saved ? (JSON.parse(saved) as GroupKey[]) : DEFAULT_FOLDED
    } catch {
      // error-reporting: log-only — storage blocked or a bad value; the
      // default folding is a fine answer.
      return DEFAULT_FOLDED
    }
  })
  const toggle = React.useCallback((key: GroupKey) => {
    setFolded((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
      try {
        window.localStorage.setItem(FOLDED_KEY, JSON.stringify(next))
      } catch {
        // error-reporting: log-only — storage blocked; the fold holds for
        // this visit only.
      }
      return next
    })
  }, [])
  return { folded, toggle }
}

type Health = "ok" | "warn" | "broken"

function healthOf(a: SocialAccount): Health {
  if (a.tokenHealthStatus === "needs_reconnection" || a.tokenHealthStatus === "expired") return "broken"
  if (a.tokenHealthStatus === "expiring_soon") return "warn"
  return "ok"
}

/**
 * An account that stopped posting (or is about to), named, at the foot of the
 * rail — only while it is true. A disconnected token fails silently until a
 * post does, so this is the one piece of account state that earns a place on
 * every page.
 */
function ReconnectAlert({
  workspaceId,
  accounts,
  compact = false,
}: {
  workspaceId: string
  accounts: SocialAccount[]
  compact?: boolean
}) {
  const t = useTranslations("sidebar.accounts")
  const broken = accounts.filter((a) => healthOf(a) === "broken")
  const expiring = accounts.filter((a) => healthOf(a) === "warn")
  const flagged = broken.length > 0 ? broken : expiring
  if (flagged.length === 0) return null
  const platforms = new Set(flagged.map((a) => a.platform))
  const only = platforms.size === 1 ? ([...platforms][0] as SocialPlatform) : undefined
  const isBroken = broken.length > 0
  const message = isBroken
    ? t("needReconnect", { count: broken.length, platform: only ? PLATFORM_BRAND[only].name : "none" })
    : t("expiringSoon", { count: expiring.length, platform: only ? PLATFORM_BRAND[only].name : "none" })

  if (compact) {
    return (
      <Link
        href={`/workspace/${workspaceId}/connections` as never}
        aria-label={message}
        title={message}
        className={cn(
          "flex items-center justify-center h-[30px] mb-1.5 rounded-[6px]",
          isBroken ? "bg-[#FCEDE9]" : "bg-[#FFF4E0]",
        )}
      >
        <TriangleAlert className={cn("w-3.5 h-3.5", isBroken ? "text-danger" : "text-[#B76E00]")} strokeWidth={2} />
      </Link>
    )
  }

  return (
    <Link
      href={`/workspace/${workspaceId}/connections` as never}
      className={cn(
        "flex items-start gap-[9px] mb-1.5 px-2.5 py-2 rounded-[6px]",
        isBroken ? "bg-[#FCEDE9]" : "bg-[#FFF4E0]",
      )}
    >
      {only && PLATFORM_BRAND[only] ? (
        <Image src={PLATFORM_BRAND[only].logo} alt="" width={14} height={14} className="w-3.5 h-3.5 mt-[2px] object-contain shrink-0" unoptimized />
      ) : (
        <TriangleAlert className={cn("w-3.5 h-3.5 mt-[2px] shrink-0", isBroken ? "text-danger" : "text-[#B76E00]")} strokeWidth={2} />
      )}
      <span className="flex flex-col gap-0.5 min-w-0">
        <span className={cn("font-sans text-[12.5px] font-medium leading-[16px]", isBroken ? "text-[#7A271A]" : "text-ink")}>
          {message}
        </span>
        <span className={cn("font-mono text-[11px]", isBroken ? "text-danger" : "text-[#B76E00]")}>
          {t("reconnect")} →
        </span>
      </span>
    </Link>
  )
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const pathname = useSafePathname()
  const t = useTranslations("navigation")
  const ts = useTranslations("sidebar")
  const { currentWorkspace, scheduledPosts } = useWorkspace()
  const { socialAccounts, allAccounts } = useSocialAccounts()
  const { counts: workspaceAccountCounts, refresh: refreshWorkspaceAccountCounts } =
    useWorkspaceAccountCounts()
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = React.useState(false)
  const [reportOpen, setReportOpen] = React.useState(false)
  const [requestOpen, setRequestOpen] = React.useState(false)
  const { folded, toggle: toggleGroup } = useFoldedGroups()
  // Opening a group scrolls its pages into view. The last group sits at the
  // bottom of a scroller whose scrollbar is hidden, above a tall footer: on a
  // short window its pages opened below the fold and only the chevron moved.
  // An instant `scrollTop` on the scroller itself, not `scrollIntoView`
  // (which walks up into the page's own scrollers) nor a smooth scroll (which
  // a re-render cancels in flight).
  const navScrollerRef = React.useRef<HTMLDivElement | null>(null)
  const [revealGroup, setRevealGroup] = React.useState<GroupKey | null>(null)
  React.useLayoutEffect(() => {
    if (!revealGroup) return
    setRevealGroup(null)
    const scroller = navScrollerRef.current
    const block = scroller?.querySelector<HTMLElement>(`[data-nav-group="${revealGroup}"]`)
    if (!scroller || !block) return
    const top = block.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
    scroller.scrollTop = scrollTopToReveal({
      scrollTop: scroller.scrollTop,
      clientHeight: scroller.clientHeight,
      top,
      bottom: top + block.offsetHeight,
    })
  }, [revealGroup])
  const isMobile = useIsMobile()
  const { subscription } = useSubscription()
  const { youtubePage } = useAuth().access
  // The one count the sidebar asks for: only with a channel, and once per workspace.
  const youtubeReady = useYouTubeReadyCount(
    currentWorkspace?.id,
    youtubePage && !isMobile && socialAccounts.some((a) => a.platform === "youtube"),
  )
  // Desktop only: a phone gets no sidebar at all (see the early return).
  // ⌘B / Ctrl+B toggles it too (SidebarProvider), and the choice is kept.
  const { state, setOpen, toggleSidebar } = useSidebar()
  const compact = !isMobile && state === "collapsed"
  // Drag the right edge to widen or narrow it; past half the minimum it
  // collapses to the icon rail, and dragging the rail out opens it again.
  const { width, dragging, handleProps } = useEdgeResize({
    side: "left",
    storageKey: "antwork:sidebar-width",
    initial: 240,
    min: 180,
    max: 420,
    collapsed: compact,
    onCollapse: () => setOpen(false),
    onExpand: () => setOpen(true),
  })

  const composeHref = currentWorkspace ? `/workspace/${currentWorkspace.id}/compose` : null
  useComposeShortcut(composeHref)

  // The switcher's per-workspace counts are a snapshot, and the sidebar
  // outlives the pages that change them. The live workspace subscription is the
  // cheapest signal that something happened, so re-count when it moves.
  React.useEffect(() => {
    refreshWorkspaceAccountCounts()
  }, [socialAccounts.length, refreshWorkspaceAccountCounts])

  // "All clients" (Agency) shows for anyone the view would let in: the
  // owner's own plan has it, or they run this workspace (owner or admin) on
  // someone else's Agency plan (`rolesOn` is that plan's flag set). The
  // second asks only when the first is no, from the members answer the
  // approvals UI already caches. A shortcut, never the gate: the page's
  // route decides.
  const ownAgency = subscription?.plans?.features?.allClients === true
  const { access } = useWorkspaceAccess(!ownAgency)
  const showAllClients =
    ownAgency || (!!access && access.rolesOn && (access.role === "owner" || access.role === "admin"))

  // On a phone the bottom tab bar and its More sheet (`mobile-nav.tsx`) are the
  // whole navigation, workspace switcher included, so the sidebar is not
  // rendered there at all: no off-canvas panel for anything to open.
  if (!currentWorkspace || isMobile) return null

  const wsId = currentWorkspace.id

  const agencyItem: NavItem = {
    key: "allClients",
    labelKey: "allClients",
    href: `/workspace/${wsId}/agency`,
    match: "/agency",
    icon: LayoutGrid,
  }

  // Above any group: where you start, and the thing the product exists for.
  // All clients (Agency) leads when the plan has it.
  const pinned: NavItem[] = [
    ...(showAllClients ? [agencyItem] : []),
    { key: "home", labelKey: "home", href: `/workspace/${wsId}/home`, match: "/home", icon: House },
    { key: "compose", labelKey: "compose", href: `/workspace/${wsId}/compose`, match: "/compose", icon: PenLine, shortcut: "c" },
  ]

  const groups: { key: GroupKey; label: string; items: NavItem[] }[] = [
    {
      key: "content",
      label: t("content"),
      items: [
        { key: "calendar", labelKey: "calendar", href: `/workspace/${wsId}/calendar`, match: "/calendar", icon: Calendar },
        { key: "posts", labelKey: "posts", href: `/workspace/${wsId}/posts`, match: "/posts", icon: FileText },
        // Autopilot (`src/lib/routines/`): the plans the user's own AI runs on
        // its schedule. Labelled New since its launch (2026-11-09); drop
        // `isNew` once it has settled.
        { key: "routines", labelKey: "routines", href: `/workspace/${wsId}/routines`, match: "/routines", icon: Plane, isNew: true },
        { key: "media", labelKey: "media", href: `/workspace/${wsId}/media`, match: "/media", icon: ImageIcon },
        ...(youtubePage
          ? [{ key: "youtube", labelKey: "youtube", href: `/workspace/${wsId}/youtube`, match: "/youtube", icon: RectangleHorizontalPlay }]
          : []),
      ],
    },
    {
      key: "workspace",
      label: t("workspace"),
      items: [
        { key: "analytics", labelKey: "analytics", href: `/workspace/${wsId}/analytics`, match: "/analytics", icon: ChartColumn },
        // Connections: your AI and your networks, both setup. The red count
        // is the part of it that cannot wait. Slack notifications are linked
        // from Connections, not here.
        { key: "connections", labelKey: "connections", href: `/workspace/${wsId}/connections`, match: "/connections", icon: Plug },
      ],
    },
    {
      // The REST API's keys (account-wide) and this workspace's webhooks.
      key: "developer",
      label: ts("developer"),
      items: [
        { key: "apiKeys", labelKey: "apiKeys", href: `/workspace/${wsId}/api-keys`, match: "/api-keys", icon: KeyRound },
        { key: "webhooks", labelKey: "webhooks", href: `/workspace/${wsId}/webhooks`, match: "/webhooks", icon: Webhook },
      ],
    },
  ]

  // Settings is always one click away here, so the user menu and the
  // workspace switcher no longer carry it. Docs, Support and the two feedback
  // modals sit behind the one Help row below it (`help-menu.tsx`).
  const settingsItem: NavItem = { key: "settings", labelKey: "settings", href: `/workspace/${wsId}/settings`, match: "/settings", icon: Settings }
  const helpItem: NavItem = { key: "help", labelKey: "help", href: "", match: "", icon: CircleHelp }

  // Counts come from context the sidebar already has — no request is added for
  // a number in a nav row, YouTube's aside. Scheduled-only for the calendar: a calendar counts
  // what is still coming, and published posts are the Posts page's business.
  const counts: Record<string, number | undefined> = {
    posts: scheduledPosts.length,
    calendar: scheduledPosts.filter((p) => p.status === "scheduled").length,
    connections: socialAccounts.length,
    youtube: youtubeReady,
  }
  const needReconnect = allAccounts.filter((a) => healthOf(a) === "broken").length
  const isActive = (item: NavItem) => pathname?.includes(item.match) || false

  const row = (item: NavItem) => (
    <NavRow
      key={item.key}
      item={item}
      isActive={isActive(item)}
      isCurrent={isCurrentPage(pathname, item.href)}
      label={t(item.labelKey)}
      count={counts[item.key]}
      badge={item.key === "connections" ? needReconnect : undefined}
      newLabel={ts("new")}
      compact={compact}
    />
  )

  return (
    // Desktop only (phones return above): the always-open panel, never the
    // off-canvas sheet.
    <Sidebar
      collapsible="none"
      data-collapsed={compact || undefined}
      className={cn(
        // `max-md:hidden` covers the first frame, before `useIsMobile` has
        // measured and the early return above can take over.
        "relative bg-band border-r border-rule h-full flex flex-col overflow-hidden max-md:hidden",
        !dragging && "transition-[width] duration-200",
        compact && "w-[3.75rem]",
      )}
      style={!compact ? { width } : undefined}
      {...props}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={ts("resize")}
        title={ts("resize")}
        {...handleProps}
        className={cn(
          "absolute inset-y-0 right-0 z-20 w-1.5 cursor-col-resize touch-none transition-colors hover:bg-ink/10",
          dragging && "bg-ink/20",
        )}
      />
      <SidebarHeader
        className={cn(
          "h-[52px] shrink-0 flex-row items-center gap-1.5 py-0 bg-band border-b border-rule",
          compact ? "justify-center px-0" : "pl-2 pr-2.5",
        )}
      >
        <WorkspaceSwitcher
          onCreateWorkspace={() => setCreateWorkspaceOpen(true)}
          accountCounts={workspaceAccountCounts}
          compact={compact}
        />
        {/* No collapse button (removed 2026-11-12): ⌘B or dragging the edge
            past half the minimum width still folds it to the rail. */}
      </SidebarHeader>

      <SidebarContent
        ref={navScrollerRef}
        className={cn("gap-0 pt-2.5 pb-2 bg-band scrollbar-hide flex-1", compact ? "px-1.5" : "px-2")}
      >
        <div className="flex flex-col gap-px">
          {pinned.map(row)}
          {groups.map((group) => {
            // A group holding the page you are on stays open, folded or not.
            const open = compact || !folded.includes(group.key) || group.items.some(isActive)
            return (
              <div key={group.key} data-nav-group={group.key} className="flex flex-col gap-px">
                <GroupLabel
                  label={group.label}
                  count={group.items.length}
                  open={open}
                  onToggle={() => {
                    if (!open) setRevealGroup(group.key)
                    toggleGroup(group.key)
                  }}
                  compact={compact}
                />
                {open && group.items.map(row)}
              </div>
            )
          })}
        </div>
      </SidebarContent>

      <SidebarFooter className={cn("gap-0 pt-2 pb-0 bg-band shrink-0", compact ? "px-1.5" : "px-2")}>
        <ReconnectAlert workspaceId={wsId} accounts={allAccounts} compact={compact} />
        <div className="flex flex-col gap-px pb-2">
          <NavRow item={settingsItem} isActive={isActive(settingsItem)} label={t("settings")} quiet compact={compact} />
          {/* The menu opens above the row (beside it on the rail). Its two
              modals open over the current page, so nobody loses their place;
              a report also keeps the page it came from. */}
          <HelpMenu
            workspaceId={wsId}
            surface={compact ? "sidebar_rail" : "sidebar"}
            side={compact ? "right" : "top"}
            align={compact ? "end" : "start"}
            onReport={() => setReportOpen(true)}
            onRequest={() => setRequestOpen(true)}
          >
            <NavRow
              item={helpItem}
              isActive={reportOpen || requestOpen || pathname?.includes("/support") || false}
              label={ts("help.button")}
              quiet
              compact={compact}
            />
          </HelpMenu>
          {/* The rail has no header button, so expanding lives at its foot. */}
          {compact && (
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={t("expandSidebar")}
              title={`${t("expandSidebar")} (⌘B)`}
              className="flex items-center justify-center w-full h-7 mt-1.5 pt-1.5 border-t border-rule text-ink-muted hover:text-ink transition-colors"
            >
              <PanelLeft className="w-4 h-4" strokeWidth={1.75} />
            </button>
          )}
        </div>
      </SidebarFooter>
      <div
        className={cn(
          "flex items-center h-12 shrink-0 bg-band border-t border-rule",
          compact ? "justify-center" : "pl-2 pr-2",
        )}
      >
        <UserMenu variant={compact ? "avatar" : "row"} />
      </div>
      <CreateWorkspaceModal open={createWorkspaceOpen} onOpenChange={setCreateWorkspaceOpen} />
      <IssueReportModal open={reportOpen} onOpenChange={setReportOpen} workspaceId={wsId} />
      <RequestFeatureModal open={requestOpen} onOpenChange={setRequestOpen} workspaceId={wsId} />
    </Sidebar>
  )
}
