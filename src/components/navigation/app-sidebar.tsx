"use client"

import * as React from "react"
import { useTranslations } from "next-intl"
import Image from "next/image"
import { Link, useRouter } from "@/i18n/routing"
import { useSafePathname } from "@/hooks/use-safe-pathname"
import { BookOpen, Bug, Calendar, ChartColumn, Check, ChevronDown, FileText, House, KeyRound, LayoutGrid, Image as ImageIcon, LifeBuoy, Lightbulb, Plug, Plane, Plus, Settings, TriangleAlert, Webhook } from 'lucide-react'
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
import { useSubscription } from "@/hooks/use-subscription"
import { useWorkspaceAccess } from "@/hooks/use-workspace-access"
import { PLATFORM_BRAND, type SocialPlatform } from "@/components/socials/platform-brand"
import { WorkspaceIdentityModal } from "@/components/workspace/workspace-identity-modal"
import { CreateWorkspaceModal } from "@/components/workspace/create-workspace-modal"
import { UserMenu } from "@/components/navigation/user-menu"
import { FeedbackModal, type FeedbackKind } from "@/components/navigation/feedback-modal"
import { getImageUrl } from "@/lib/image-utils"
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
 * The workspace rail, as antwork.pen "SIDEBAR (slim) — alt D": the workspace,
 * New post, the pages, and one Connections row. Flat and ruled like the
 * landing, no raised cards.
 *
 * The per-network account list and the AI clients section are gone. Neither is
 * daily navigation: connecting is setup, and the one thing about it worth a
 * permanent place is an account that stopped posting — so that is a badge on
 * Connections and a card at the foot that appears only when it is true. The
 * free-allowance meter went too; a price belongs to the moment an account
 * would cost one (the paid-account dialogs on Connections), not to every page.
 */

type NavItem = {
  key: string
  labelKey: string
  href: string
  match: string
  icon: LucideIcon
  /** A recently shipped page: a small "New" label beside it (a dot on the rail). */
  isNew?: boolean
}

function NavLink({
  item,
  isActive,
  label,
  count,
  badge,
  newLabel,
  onClick,
  compact = false,
}: {
  item: NavItem
  isActive: boolean
  label: string
  /** The collapsed rail: the icon alone, named by its tooltip. */
  compact?: boolean
  /** Suppressed at zero: "Posts 0" is noise, and the page says it better. */
  count?: number
  /** Something to fix, in red. Wins over `count`. */
  badge?: number
  /** The "New" label's text, shown when `item.isNew`. */
  newLabel?: string
  onClick: () => void
}) {
  if (compact) {
    return (
      <button
        onClick={onClick}
        aria-label={label}
        title={label}
        className={cn(
          "relative flex items-center justify-center w-full h-9 border transition-colors",
          isActive ? "bg-white border-rule" : "border-transparent hover:bg-ink/[0.04]",
        )}
      >
        <item.icon
          className={cn("h-4 w-4", isActive ? "text-flame" : "text-ink-muted")}
          strokeWidth={isActive ? 2.25 : 1.75}
        />
        {badge !== undefined && badge > 0 ? (
          <span aria-hidden className="absolute top-1.5 right-2.5 w-[7px] h-[7px] rounded-full bg-danger" />
        ) : (
          item.isNew && <span aria-hidden className="absolute top-1.5 right-2.5 w-[7px] h-[7px] rounded-full bg-flame" />
        )}
      </button>
    )
  }
  return (
    <button
      onClick={onClick}
      className={cn(
        "relative flex items-center justify-between gap-3 w-full px-2.5 py-2 text-left border transition-colors",
        isActive ? "bg-white border-rule" : "border-transparent hover:bg-ink/[0.04]",
      )}
    >
      <span className="flex items-center gap-[11px] min-w-0">
        <item.icon
          className={cn("h-4 w-4 shrink-0", isActive ? "text-flame" : "text-ink-muted")}
          strokeWidth={isActive ? 2.25 : 1.75}
        />
        <span
          className={cn(
            "font-sans text-[14px] truncate",
            isActive ? "font-semibold text-ink" : "text-ink-soft",
          )}
        >
          {label}
        </span>
      </span>
      {badge !== undefined && badge > 0 ? (
        <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-danger font-mono text-[10.5px] font-semibold leading-[18px] text-center text-white tabular-nums shrink-0">
          {badge}
        </span>
      ) : item.isNew && newLabel ? (
        <span className="px-1.5 py-[1px] rounded-[4px] bg-flame/10 border border-flame/30 font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-flame shrink-0">
          {newLabel}
        </span>
      ) : (
        count !== undefined && count > 0 && (
          <span className="font-mono text-[11px] text-[#8C857D] shrink-0 tabular-nums">{count}</span>
        )
      )}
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
        className={cn("object-contain shrink-0", className)}
        unoptimized
      />
    )
  }
  return (
    <span
      className={cn(
        "flex items-center justify-center shrink-0 bg-ink text-[13px] font-bold text-white",
        className
      )}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  )
}

/**
 * Workspace switcher.
 *
 * Switching used to live in a 56px rail pinned to the left of the sidebar — a
 * whole column of chrome whose only job was a list that may have only one entry
 * in. It is a dropdown on the thing it names now.
 *
 * Ordering follows `userProfile.workspaceOrder` where it exists so accounts that
 * arranged their rail keep that arrangement. Drag-to-reorder went with the rail;
 * a menu is not the place for it, and it can come back on a settings screen if
 * anyone misses it.
 */
function WorkspaceSwitcher({
  onOpenSettings,
  onCreateWorkspace,
  accountCounts,
  compact = false,
}: {
  onOpenSettings: () => void
  onCreateWorkspace: () => void
  /** The collapsed rail: the workspace mark alone. */
  compact?: boolean
  /** Publish targets per workspace id. Null while the first read is in flight. */
  accountCounts: Record<string, number> | null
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
  }

  if (!currentWorkspace) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={compact ? currentWorkspace.name : undefined}
          aria-label={compact ? currentWorkspace.name : undefined}
          className={cn(
            "flex items-center w-full min-w-0 py-1.5 rounded-[3px] hover:bg-ink/[0.04] transition-colors text-left",
            compact ? "justify-center px-0" : "gap-2.5 px-1.5",
          )}
        >
          <WorkspaceMark
            name={currentWorkspace.name}
            logoUrl={currentWorkspace.logoUrl}
            className="w-7 h-7 text-white"
          />
          {!compact && (
            <>
              <span className="min-w-0 flex-1 font-sans text-[14px] font-semibold text-ink truncate">
                {currentWorkspace.name}
              </span>
              <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" strokeWidth={2} />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={6}
        className="w-64 p-0 overflow-hidden"
      >
        <div aria-hidden className="h-[2px] w-full bg-flame" />
        <div className="py-1.5 max-h-[320px] overflow-y-auto">
          {ordered.map((ws) => (
            <DropdownMenuItem
              key={ws.id}
              onClick={() => void handleSwitch(ws)}
              className="py-2"
            >
              <WorkspaceMark name={ws.name} logoUrl={ws.logoUrl} className="w-5 h-5 text-[10px]" />
              <span className="flex-1 min-w-0 truncate">{ws.name}</span>
              {/* Shown at zero too, unlike the nav badges. This list is a
                  choice between workspaces, and "nothing is connected here"
                  is the most useful thing a row can say about one. */}
              {/* A workspace someone else owns says so instead: its accounts
                  are theirs, so the count (of accounts you pay for) reads 0. */}
              {user && ws.ownerId !== user.uid ? (
                <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8C857D] shrink-0">
                  {t("sharedWorkspace")}
                </span>
              ) : accountCounts && (
                <span className="font-mono text-[11px] text-[#8C857D] shrink-0 tabular-nums">
                  {accountCounts[ws.id] ?? 0}
                </span>
              )}
              {ws.id === currentWorkspace.id && (
                <Check className="w-3.5 h-3.5 shrink-0 !text-flame" strokeWidth={2.5} />
              )}
            </DropdownMenuItem>
          ))}
        </div>
        <DropdownMenuSeparator className="my-0" />
        <DropdownMenuItem
          onClick={onCreateWorkspace}
        >
          <Plus />
          {t("createWorkspace")}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={onOpenSettings}
        >
          <Settings />
          {t("workspaceSettings")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The one filled button in the rail.
 *
 * Compose was a nav row among eight, which is how the action the product exists
 * for read as one destination among many. `C` opens it from anywhere that is
 * not a text field. With nothing connected it stays reachable but muted: the
 * setup card above it is the thing to do first.
 */
function NewPostButton({ href, muted, compact = false }: { href: string; muted: boolean; compact?: boolean }) {
  const router = useRouter()
  const t = useTranslations("sidebar")

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "c" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || e.defaultPrevented) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return
      // An open dialog owns the keyboard, and so does any screen that answers
      // with letter keys (the onboarding questionnaire's "C" is an option).
      if (document.querySelector('[role="dialog"], [data-captures-keys]')) return
      e.preventDefault()
      router.push(href as never)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [href, router])

  if (compact) {
    return (
      <Link
        href={href as never}
        aria-keyshortcuts="c"
        aria-label={t("newPost")}
        title={`${t("newPost")} (C)`}
        className={cn(
          "flex items-center justify-center w-full h-9 transition-colors",
          muted
            ? "bg-white border border-rule text-[#8C857D] hover:text-ink"
            : "bg-flame text-ink hover:bg-[#FF8A4C]",
        )}
      >
        <Plus className="w-[15px] h-[15px]" strokeWidth={2.5} />
      </Link>
    )
  }

  return (
    <Link
      href={href as never}
      aria-keyshortcuts="c"
      className={cn(
        "flex items-center justify-between w-full px-3 py-2.5 transition-colors",
        muted
          ? "bg-white border border-rule text-[#8C857D] hover:text-ink"
          : "bg-flame text-ink hover:bg-[#FF8A4C]",
      )}
    >
      <span className="flex items-center gap-[9px]">
        <Plus className="w-[15px] h-[15px]" strokeWidth={2.5} />
        <span className="font-sans text-[14px] font-semibold">{t("newPost")}</span>
      </span>
      <kbd
        className={cn(
          "font-mono text-[10px] font-semibold px-1.5 py-[1px] border",
          muted ? "border-rule" : "border-ink/40",
        )}
      >
        C
      </kbd>
    </Link>
  )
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
          "flex items-center justify-center h-9 border",
          isBroken ? "bg-[#FCEDE9] border-[#E5A497]" : "bg-[#FFF4E0] border-[#E8A33D]",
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
        "flex items-start gap-[9px] px-3 py-2.5 border",
        isBroken ? "bg-[#FCEDE9] border-[#E5A497]" : "bg-[#FFF4E0] border-[#E8A33D]",
      )}
    >
      {only && PLATFORM_BRAND[only] ? (
        <Image src={PLATFORM_BRAND[only].logo} alt="" width={14} height={14} className="w-3.5 h-3.5 mt-[2px] object-contain shrink-0" unoptimized />
      ) : (
        <TriangleAlert className={cn("w-3.5 h-3.5 mt-[2px] shrink-0", isBroken ? "text-danger" : "text-[#B76E00]")} strokeWidth={2} />
      )}
      <span className="flex flex-col gap-0.5 min-w-0">
        <span className={cn("font-sans text-[12.5px] font-semibold leading-[16px]", isBroken ? "text-[#7A271A]" : "text-ink")}>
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
  const router = useRouter()
  const pathname = useSafePathname()
  const t = useTranslations("navigation")
  const ts = useTranslations("sidebar")
  const { currentWorkspace, scheduledPosts } = useWorkspace()
  const { socialAccounts, allAccounts } = useSocialAccounts()
  const { counts: workspaceAccountCounts, refresh: refreshWorkspaceAccountCounts } =
    useWorkspaceAccountCounts()
  const [workspaceModalOpen, setWorkspaceModalOpen] = React.useState(false)
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = React.useState(false)
  const [feedback, setFeedback] = React.useState<FeedbackKind | null>(null)
  const isMobile = useIsMobile()
  const { subscription } = useSubscription()
  // Desktop only: on a phone the sidebar is the off-canvas sheet, always full.
  // ⌘B / Ctrl+B toggles it too (SidebarProvider), and the choice is kept.
  const { state, setOpen } = useSidebar()
  const compact = !isMobile && state === "collapsed"
  // Drag the right edge to widen or narrow it; past half the minimum it
  // collapses to the icon rail, and dragging the rail out opens it again.
  // 219px is SIDEBAR_WIDTH (15.625rem at this app's 14px root).
  const { width, dragging, handleProps } = useEdgeResize({
    side: "left",
    storageKey: "antwork:sidebar-width",
    initial: 219,
    min: 180,
    max: 420,
    collapsed: compact,
    onCollapse: () => setOpen(false),
    onExpand: () => setOpen(true),
  })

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

  if (!currentWorkspace) return null

  const wsId = currentWorkspace.id

  const agencyItem: NavItem = {
    key: "allClients",
    labelKey: "allClients",
    href: `/workspace/${wsId}/agency`,
    match: "/agency",
    icon: LayoutGrid,
  }

  const navItems: NavItem[] = [
    ...(showAllClients ? [agencyItem] : []),
    { key: "home", labelKey: "home", href: `/workspace/${wsId}/home`, match: "/home", icon: House },
    { key: "calendar", labelKey: "calendar", href: `/workspace/${wsId}/calendar`, match: "/calendar", icon: Calendar },
    { key: "posts", labelKey: "posts", href: `/workspace/${wsId}/posts`, match: "/posts", icon: FileText },
    // Ideas (#2711): notes with no account yet, so not posts; beside Posts
    // rather than a tab inside it.
    { key: "ideas", labelKey: "ideas", href: `/workspace/${wsId}/ideas`, match: "/ideas", icon: Lightbulb },
    // Autopilot (`src/lib/routines/`): the plans the user's own AI runs on its
    // schedule. Under Posts, what it makes, and labelled New since its launch
    // (2026-11-09); drop `isNew` once it has settled.
    { key: "routines", labelKey: "routines", href: `/workspace/${wsId}/routines`, match: "/routines", icon: Plane, isNew: true },
    { key: "media", labelKey: "media", href: `/workspace/${wsId}/media`, match: "/media", icon: ImageIcon },
    { key: "analytics", labelKey: "analytics", href: `/workspace/${wsId}/analytics`, match: "/analytics", icon: ChartColumn },
    // Connections: your AI and your networks, both setup. One row instead of
    // two lists; the badge is the part of it that cannot wait.
    { key: "connections", labelKey: "connections", href: `/workspace/${wsId}/connections`, match: "/connections", icon: Plug },
  ]

  // Developer pages, in their own group under the daily pages: the REST API's
  // keys (account-wide) and this workspace's webhooks. Setup someone does once,
  // so they sit below everything a person posting uses every day. Slack
  // notifications are linked from Connections, not here.
  const developerItems: NavItem[] = [
    { key: "apiKeys", labelKey: "apiKeys", href: `/workspace/${wsId}/api-keys`, match: "/api-keys", icon: KeyRound },
    { key: "webhooks", labelKey: "webhooks", href: `/workspace/${wsId}/webhooks`, match: "/webhooks", icon: Webhook },
  ]

  const footerItems: (NavItem & { label: string })[] = [
    { key: "support", labelKey: "support", label: t("support"), href: `/workspace/${wsId}/support`, match: "/support", icon: LifeBuoy },
    { key: "docs", labelKey: "docs", label: ts("docs"), href: "/docs/mcp", match: "/docs", icon: BookOpen },
  ]

  // Counts come from context the sidebar already has — no request is added for
  // a number in a nav row. Scheduled-only for the calendar: a calendar counts
  // what is still coming, and published posts are the Posts page's business.
  const counts: Record<string, number | undefined> = {
    posts: scheduledPosts.length,
    calendar: scheduledPosts.filter((p) => p.status === "scheduled").length,
  }
  const needReconnect = allAccounts.filter((a) => healthOf(a) === "broken").length

  return (
    // `collapsible="none"` renders a bare 16rem div at every width, which left
    // ~119px for content on a 375px phone. Only mobile switches to "offcanvas"
    // (a Sheet driven by `openMobile`); desktop keeps the always-open panel.
    <Sidebar
      collapsible={isMobile ? "offcanvas" : "none"}
      data-collapsed={compact || undefined}
      className={cn(
        "relative bg-band border-r border-rule h-full flex flex-col overflow-hidden",
        !dragging && "transition-[width] duration-200",
        compact && "w-[3.75rem]",
      )}
      style={!isMobile && !compact ? { width } : undefined}
      {...props}
    >
      {!isMobile && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={ts("resize")}
          title={ts("resize")}
          {...handleProps}
          className={cn(
            "absolute inset-y-0 right-0 z-20 w-1.5 cursor-col-resize touch-none transition-colors hover:bg-flame/40",
            dragging && "bg-flame/60",
          )}
        />
      )}
      <SidebarHeader className={cn("pt-4 pb-2 bg-band shrink-0", compact ? "px-2" : "px-3")}>
        <WorkspaceSwitcher
          onOpenSettings={() => setWorkspaceModalOpen(true)}
          onCreateWorkspace={() => setCreateWorkspaceOpen(true)}
          accountCounts={workspaceAccountCounts}
          compact={compact}
        />
        <div className="pt-3">
          <NewPostButton href={`/workspace/${wsId}/compose`} muted={socialAccounts.length === 0} compact={compact} />
        </div>
      </SidebarHeader>

      <SidebarContent className={cn("pt-2.5 pb-4 bg-band scrollbar-hide flex-1", compact ? "px-2" : "px-3")}>
        <div className="flex flex-col gap-0.5">
          {navItems.map((item) => (
            <NavLink
              key={item.key}
              item={item}
              isActive={pathname?.includes(item.match) || false}
              label={t(item.labelKey)}
              count={counts[item.key]}
              badge={item.key === "connections" ? needReconnect : undefined}
              newLabel={ts("new")}
              onClick={() => router.push(item.href)}
              compact={compact}
            />
          ))}
        </div>
        <div className="mt-5 flex flex-col gap-0.5">
          {compact ? (
            <span aria-hidden className="mx-2 mb-1.5 border-t border-rule" />
          ) : (
            <span className="px-2.5 pb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]">
              {ts("developer")}
            </span>
          )}
          {developerItems.map((item) => (
            <NavLink
              key={item.key}
              item={item}
              isActive={pathname?.includes(item.match) || false}
              label={t(item.labelKey)}
              onClick={() => router.push(item.href)}
              compact={compact}
            />
          ))}
        </div>
      </SidebarContent>

      <SidebarFooter className={cn("pt-0 pb-3 bg-band shrink-0 flex flex-col gap-2.5", compact ? "px-2" : "px-3")}>
        <ReconnectAlert workspaceId={wsId} accounts={allAccounts} compact={compact} />
        {/* Support and Docs as labelled rows above the profile, like the pages
            above them. Collapsing is ⌘B or dragging the rail's edge. */}
        <div className="flex flex-col gap-0.5">
          {/* The tinted rows: invitations, not pages, so they open a modal
              instead of navigating (antwork.pen "Feature request"). */}
          {([
            { kind: "feature", key: "featureRequest", icon: Lightbulb },
            { kind: "issue", key: "issueReport", icon: Bug },
          ] as const).map(({ kind, key, icon: Icon }) =>
            compact ? (
              <NavLink
                key={key}
                item={{ key, labelKey: key, href: "", match: "", icon: Icon }}
                isActive={false}
                label={ts(`${key}.button`)}
                onClick={() => setFeedback(kind)}
                compact
              />
            ) : (
              <button
                key={key}
                type="button"
                onClick={() => setFeedback(kind)}
                className={cn("flex w-full items-center gap-3 border border-transparent bg-flame-tint px-2.5 py-2 text-left font-sans text-[14px] font-medium text-ink transition-colors hover:border-rule", kind === "issue" && "mb-1")}
              >
                <Icon className="h-4 w-4 shrink-0 text-flame" strokeWidth={1.75} />
                {ts(`${key}.button`)}
              </button>
            )
          )}
          {footerItems.map((item) => (
            <NavLink
              key={item.key}
              item={item}
              isActive={pathname?.includes(item.match) || false}
              label={item.label}
              onClick={() => router.push(item.href)}
              compact={compact}
            />
          ))}
        </div>
        <div className={cn("flex pt-2.5 border-t border-rule", compact ? "justify-center" : "items-center")}>
          <UserMenu variant={compact ? "avatar" : "row"} />
        </div>
      </SidebarFooter>
      <WorkspaceIdentityModal open={workspaceModalOpen} onOpenChange={setWorkspaceModalOpen} />
      <CreateWorkspaceModal open={createWorkspaceOpen} onOpenChange={setCreateWorkspaceOpen} />
      <FeedbackModal kind="feature" open={feedback === "feature"} onOpenChange={(o) => setFeedback(o ? "feature" : null)} workspaceId={wsId} />
      <FeedbackModal kind="issue" open={feedback === "issue"} onOpenChange={(o) => setFeedback(o ? "issue" : null)} workspaceId={wsId} />
    </Sidebar>
  )
}
