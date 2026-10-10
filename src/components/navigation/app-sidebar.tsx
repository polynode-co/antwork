"use client"

import * as React from "react"
import { useRouter } from "@/i18n/routing"
import { useSafePathname } from "@/hooks/use-safe-pathname"
import { useTranslations } from "next-intl"
import Image from "next/image"
import { Calendar, ChartColumn, Check, ChevronsUpDown, FileText, House, Image as ImageIcon, LifeBuoy, PenSquare, Plus, Settings, Share2 } from 'lucide-react'
import type { LucideIcon } from "lucide-react"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar"
import { useIsMobile } from "@/hooks/use-mobile"
import { useWorkspace } from "@/contexts/workspace-context"
import { useAuth } from "@/components/auth/auth-context"
import { useSubscription } from "@/hooks/use-subscription"
import { useSocialAccounts } from "@/components/forms/shared/platform-selector"
import { useOwnerAccountCount } from "@/hooks/use-owner-account-count"
import { useWorkspaceAccountCounts } from "@/hooks/use-workspace-account-counts"
import { normalizeAccountAllowance } from "@/lib/billing/account-allowance"
import { ACCOUNT_PRICE_USD } from "@/components/pricing/plan-data"
import { WorkspaceIdentityModal } from "@/components/workspace/workspace-identity-modal"
import { CreateWorkspaceModal } from "@/components/workspace/create-workspace-modal"
import { UserMenu } from "@/components/navigation/user-menu"
import { getImageUrl } from "@/lib/image-utils"
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

type NavItem = {
  key: string
  labelKey: string
  href: string
  match: string
  icon: LucideIcon
  /** Which labelled block the item sits under. */
  group: "create" | "setup"
}

function NavLink({
  item,
  isActive,
  label,
  count,
  onClick,
}: {
  item: NavItem
  isActive: boolean
  label: string
  /** Suppressed at zero: "Posts 0" is noise, and the page says it better. */
  count?: number
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "relative flex items-center justify-between gap-3 w-full rounded-[4px] px-2.5 py-2.5 text-left transition-colors",
        isActive
          ? "bg-flame-tint border-l-2 border-flame pl-2"
          : "hover:bg-ink/[0.04]",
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
      {count !== undefined && count > 0 && (
        <span className="font-mono text-[11px] text-[#8C857D] shrink-0 tabular-nums">
          {count}
        </span>
      )}
    </button>
  )
}

/** Mono block label. Two groups is enough to stop the list reading as one run. */
function NavGroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-2.5 pb-2 pt-[22px] first:pt-0">
      <span className="font-mono text-[9px] font-semibold tracking-[0.14em] uppercase text-[#8C857D]">
        {children}
      </span>
    </div>
  )
}

/**
 * What the free allowance has left, and what the next account costs.
 *
 * This replaced an "upgrade" banner that named a plan nobody is on any more:
 * pricing is per connected account now, so the question is not "which tier"
 * but "how many of the free two are gone". The meter is one segment per free
 * slot plus one for the next account, because at an allowance of two a
 * percentage bar is a worse way of saying "one left".
 *
 * Hidden once billing has started. Past the allowance there is no allowance to
 * report, and the accounts page is where a bill belongs.
 *
 * `accountCount` is owner-wide, and has to be: the allowance is per user, not
 * per workspace. Fed the focused workspace's list instead, this card sat in
 * front of someone paying for five accounts reading "1 of 2" — the hide-past-
 * the-allowance rule below can never fire on a count that resets per workspace.
 *
 * The line under the meter reads off `remaining` rather than naming a position
 * in the sequence. It used to say "a third account adds $5" at every count the
 * card renders at, which is true only at the last of them — on an empty
 * workspace it priced an account two connections away.
 */
function UsageCard({ accountCount }: { accountCount: number | null }) {
  const { getCurrentPlan, subscription } = useSubscription()
  const router = useRouter()
  const t = useTranslations("sidebar")
  const { currentWorkspace } = useWorkspace()

  // Null while the count is in flight. Nothing beats a meter drawn from a
  // stand-in, which is what the workspace-scoped number was.
  if (accountCount === null) return null

  // This user's allowance, not the default. An unlimited one has nothing to
  // meter — a bar that can never fill is noise, and "0 of ∞" is worse — so the
  // whole card goes.
  const allowance = normalizeAccountAllowance(subscription?.accountAllowance)
  if (allowance === null) return null
  if (getCurrentPlan() !== "free" || accountCount > allowance) return null

  const used = Math.min(accountCount, allowance)
  const remaining = allowance - used
  const segments = allowance + 1

  return (
    <div className="w-full flex flex-col gap-2.5 p-[13px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[9px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
          {t("freePlan")}
        </span>
        <span className="font-mono text-[11px] font-semibold text-ink tabular-nums">
          {t("usageOf", { used, total: allowance })}
        </span>
      </div>

      <div className="flex items-center gap-1" aria-hidden>
        {Array.from({ length: segments }, (_, i) => (
          <span
            key={i}
            className={cn("flex-1 h-[5px] rounded-[3px]", i < used ? "bg-flame" : "bg-rule")}
          />
        ))}
      </div>

      <p className="font-sans text-[11px] leading-[16px] text-ink-muted">
        {remaining > 0
          ? t("allowanceLeft", { remaining, price: ACCOUNT_PRICE_USD })
          : t("allowanceUsed", { free: allowance, price: ACCOUNT_PRICE_USD })}
      </p>

      <button
        type="button"
        onClick={() =>
          // `?addAccount=1` and not a bare push: this button is reachable from the
          // connections page itself (the sidebar persists across routes), where a
          // push to the same path is a no-op — nothing visibly happens and the
          // click reads as broken. The param makes the page notice even when the
          // route doesn't change.
          router.push(`/workspace/${currentWorkspace?.id}/connections?addAccount=1` as never)
        }
        className="w-full inline-flex items-center justify-center gap-[7px] px-2.5 py-2.5 bg-flame-tint border-[1.5px] border-ink rounded-[3px] hover:bg-flame hover:text-white transition-colors group"
      >
        <Plus className="w-3 h-3 shrink-0 text-flame group-hover:text-white" strokeWidth={2.5} />
        <span className="font-sans text-[12px] font-semibold text-ink group-hover:text-white">
          {t("addAccount")}
        </span>
      </button>
    </div>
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
        "flex items-center justify-center shrink-0 bg-flame text-[13px] font-bold text-white",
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
  accountCount,
  accountCounts,
}: {
  onOpenSettings: () => void
  onCreateWorkspace: () => void
  accountCount: number
  /** Publish targets per workspace id. Null while the first read is in flight. */
  accountCounts: Record<string, number> | null
}) {
  const router = useRouter()
  const pathname = useSafePathname()
  const t = useTranslations("navigation")
  const { userProfile } = useAuth()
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
        {/* A raised card rather than a bare row: it is the one control in here
            that changes what every other item points at, and it was reading as
            a heading. */}
        <button
          type="button"
          className="flex items-center gap-2.5 w-full min-w-0 px-[11px] py-2.5 bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] hover:bg-band transition-colors text-left"
        >
          <WorkspaceMark
            name={currentWorkspace.name}
            logoUrl={currentWorkspace.logoUrl}
            className="w-7 h-7 rounded-[4px] text-white"
          />
          <span className="min-w-0 flex-1 flex flex-col gap-[1px]">
            <span className="font-sans text-[14px] font-semibold text-ink truncate">
              {currentWorkspace.name}
            </span>
            <span className="font-mono text-[10px] text-ink-muted truncate">
              {t("accountCount", { count: accountCount })}
            </span>
          </span>
          <ChevronsUpDown className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" strokeWidth={2} />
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
              {accountCounts && (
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

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const router = useRouter()
  const pathname = useSafePathname()
  const t = useTranslations("navigation")
  const { currentWorkspace, scheduledPosts } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const { count: ownerAccountCount, refresh: refreshOwnerAccountCount } =
    useOwnerAccountCount()
  const { counts: workspaceAccountCounts, refresh: refreshWorkspaceAccountCounts } =
    useWorkspaceAccountCounts()
  const [workspaceModalOpen, setWorkspaceModalOpen] = React.useState(false)
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = React.useState(false)
  const isMobile = useIsMobile()

  // Both counts are snapshots, and the sidebar outlives the pages that change
  // them — connect an account and this rail is not remounted. The live
  // workspace subscription is the cheapest signal that something happened, so
  // re-count when it moves. It fires once more than strictly needed on load.
  //
  // Only the current workspace's list is live, so this signal misses an account
  // connected into a DIFFERENT workspace in another tab. That number is stale
  // until the next mount, which is the right trade: a second live subscription
  // across every workspace costs a document read per account per session to
  // keep a switcher row honest between tabs.
  React.useEffect(() => {
    refreshOwnerAccountCount()
    refreshWorkspaceAccountCounts()
  }, [socialAccounts.length, refreshOwnerAccountCount, refreshWorkspaceAccountCounts])

  if (!currentWorkspace) return null

  const wsId = currentWorkspace.id

  // Grouped, because the six were one undifferentiated run and four of them are
  // things you DO while two are things you SET UP once. Connections still leads
  // its group — it is where a new account lands after signup and nothing works
  // until it is done — and Analytics still trails, because it only reports what
  // the others produced.
  const inspectorItems: NavItem[] = [
    { key: "home", labelKey: "home", href: `/workspace/${wsId}/home`, match: "/home", icon: House, group: "create" },
    { key: "compose", labelKey: "compose", href: `/workspace/${wsId}/compose`, match: "/compose", icon: PenSquare, group: "create" },
    { key: "calendar", labelKey: "calendar", href: `/workspace/${wsId}/calendar`, match: "/calendar", icon: Calendar, group: "create" },
    { key: "posts", labelKey: "posts", href: `/workspace/${wsId}/posts`, match: "/posts", icon: FileText, group: "create" },
    { key: "media", labelKey: "media", href: `/workspace/${wsId}/media`, match: "/media", icon: ImageIcon, group: "create" },
    // `match` stays "/connections" — the old "/socials" path only ever renders
    // a redirect now, so it never needs to light a nav item.
    { key: "connections", labelKey: "connections", href: `/workspace/${wsId}/connections`, match: "/connections", icon: Share2, group: "setup" },
    // No "API keys" row. The REST API is for developers,
    // and a key in the main nav
    // read as a step every user has to take — the product's pitch is connecting
    // your AI with no key at all. The page is reached from Settings → Developer.
    { key: "analytics", labelKey: "analytics", href: `/workspace/${wsId}/analytics`, match: "/analytics", icon: ChartColumn, group: "setup" },
    { key: "support", labelKey: "support", href: `/workspace/${wsId}/support`, match: "/support", icon: LifeBuoy, group: "setup" },
  ]

  // Counts come from context the sidebar already has — no request is added for
  // a number in a nav row. Scheduled-only for the calendar: a calendar counts
  // what is still coming, and published posts are the Posts page's business.
  const counts: Record<string, number | undefined> = {
    posts: scheduledPosts.length,
    calendar: scheduledPosts.filter((p) => p.status === "scheduled").length,
    connections: socialAccounts.length,
  }

  const groups: Array<{ key: "create" | "setup"; items: NavItem[] }> = [
    { key: "create", items: inspectorItems.filter((i) => i.group === "create") },
    { key: "setup", items: inspectorItems.filter((i) => i.group === "setup") },
  ]

  return (
    // `collapsible="none"` renders a bare 16rem div at every width, which left
    // ~119px for content on a 375px phone. Only mobile switches to "offcanvas"
    // (a Sheet driven by `openMobile`); desktop keeps the always-open panel it
    // has today, so nothing changes above 768px.
    <Sidebar
      collapsible={isMobile ? "offcanvas" : "none"}
      className="bg-[#FAF7F1] border-r border-[#E5E2DC] h-full flex flex-col overflow-hidden"
      {...props}
    >
      <SidebarHeader className="px-3.5 pt-4 pb-0 bg-band shrink-0">
        <WorkspaceSwitcher
          onOpenSettings={() => setWorkspaceModalOpen(true)}
          onCreateWorkspace={() => setCreateWorkspaceOpen(true)}
          accountCount={socialAccounts.length}
          accountCounts={workspaceAccountCounts}
        />
      </SidebarHeader>

      <SidebarContent className="px-3.5 pt-[22px] pb-4 bg-band scrollbar-hide flex-1">
        {groups.map((group) => (
          <div key={group.key} className="flex flex-col">
            <NavGroupLabel>{t(`groups.${group.key}`)}</NavGroupLabel>
            <div className="flex flex-col gap-0.5">
              {group.items.map((item) => (
                <NavLink
                  key={item.key}
                  item={item}
                  isActive={pathname?.includes(item.match) || false}
                  label={t(item.labelKey)}
                  count={counts[item.key]}
                  onClick={() => router.push(item.href)}
                />
              ))}
            </div>
          </div>
        ))}
      </SidebarContent>

      <SidebarFooter className="px-3.5 pt-0 pb-3.5 bg-band shrink-0 flex flex-col gap-3">
        <UsageCard accountCount={ownerAccountCount} />
        {/* The account menu used to sit at the foot of the rail. Same job, same
            place in the layout — one column further right, and in the raised
            card the switcher at the top of this sidebar is drawn in, so the two
            ends of the rail match instead of one being a bare row. */}
        <UserMenu variant="card" />
      </SidebarFooter>
      <WorkspaceIdentityModal open={workspaceModalOpen} onOpenChange={setWorkspaceModalOpen} />
      <CreateWorkspaceModal open={createWorkspaceOpen} onOpenChange={setCreateWorkspaceOpen} />
    </Sidebar>
  )
}
