"use client"

import * as React from "react"
import { useTranslations } from "next-intl"
import Image from "next/image"
import { Link, useRouter } from "@/i18n/routing"
import { useSafePathname } from "@/hooks/use-safe-pathname"
import { BookOpen, Calendar, ChartColumn, Check, ChevronDown, FileText, House, Image as ImageIcon, LifeBuoy, Plug, Plus, Settings, TriangleAlert } from 'lucide-react'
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
import { useSocialAccounts } from "@/components/forms/shared/platform-selector"
import { useWorkspaceAccountCounts } from "@/hooks/use-workspace-account-counts"
import { PLATFORM_BRAND, type SocialPlatform } from "@/components/socials/platform-brand"
import { PlanUpgradeDialog } from "@/components/billing/plan-upgrade-dialog"
import { useSubscription } from "@/hooks/use-subscription"
import type { PlansSummary } from "@/lib/billing/plans-summary"
import { WorkspaceIdentityModal } from "@/components/workspace/workspace-identity-modal"
import { CreateWorkspaceModal } from "@/components/workspace/create-workspace-modal"
import { UserMenu } from "@/components/navigation/user-menu"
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
}

function NavLink({
  item,
  isActive,
  label,
  count,
  badge,
  onClick,
}: {
  item: NavItem
  isActive: boolean
  label: string
  /** Suppressed at zero: "Posts 0" is noise, and the page says it better. */
  count?: number
  /** Something to fix, in red. Wins over `count`. */
  badge?: number
  onClick: () => void
}) {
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
      ) : (
        count !== undefined && count > 0 && (
          <span className="font-mono text-[11px] text-[#8C857D] shrink-0 tabular-nums">{count}</span>
        )
      )}
    </button>
  )
}

/**
 * The plans meter: the tier, accounts against its limit, posts against Free's
 * monthly limit, days left in the trial, and the way up. Business shows
 * nothing: there is no limit worth watching.
 *
 * The per-account allowance meter is gone (a price belongs to the moment an
 * account would cost one); this one stays because a plan's limits and the
 * trial's end are the state a Free or trial user needs in view.
 */
function PlansMeterSlot() {
  const { subscription } = useSubscription()
  if (subscription?.billingModel !== "plans" || !subscription.plans) return null
  return <PlansMeter plans={subscription.plans} />
}

function PlansMeter({ plans }: { plans: PlansSummary }) {
  const t = useTranslations("plans")
  const [upgradeOpen, setUpgradeOpen] = React.useState(false)
  if (plans.tier === "business" || plans.tier === "comped") return null

  const daysLeft = plans.trialEndsAt
    ? Math.max(0, Math.ceil((Date.parse(plans.trialEndsAt) - Date.now()) / 86_400_000))
    : null
  const meter = (used: number, limit: number) => (
    <div className="flex items-center gap-1" aria-hidden>
      {Array.from({ length: Math.min(limit, 10) }, (_, i) => (
        <span
          key={i}
          className={cn(
            "flex-1 h-[5px] rounded-[3px]",
            i < Math.round((Math.min(used, limit) / limit) * Math.min(limit, 10)) ? "bg-flame" : "bg-rule"
          )}
        />
      ))}
    </div>
  )

  return (
    <div className="w-full flex flex-col gap-2.5 p-[13px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[9px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
          {t(`meter.${plans.tier}`)}
        </span>
        {daysLeft !== null && (
          <span className="font-mono text-[11px] font-semibold text-ink tabular-nums">
            {t("meter.trialDaysLeft", { days: daysLeft })}
          </span>
        )}
      </div>

      <span className="font-sans text-[11px] text-ink-soft tabular-nums">
        {plans.accountLimit === null
          ? t("meter.accountsUnlimited", { used: plans.accountsUsed })
          : t("meter.accounts", { used: plans.accountsUsed, limit: plans.accountLimit })}
      </span>
      {plans.accountLimit !== null && meter(plans.accountsUsed, plans.accountLimit)}

      {plans.postsPerMonth !== null && (
        <>
          <span className="font-sans text-[11px] text-ink-soft tabular-nums">
            {t("meter.posts", { used: plans.postsUsed, limit: plans.postsPerMonth })}
          </span>
          {meter(plans.postsUsed, plans.postsPerMonth)}
        </>
      )}

      <button
        type="button"
        onClick={() => setUpgradeOpen(true)}
        className="w-full inline-flex items-center justify-center gap-[7px] px-2.5 py-2.5 bg-flame-tint border-[1.5px] border-ink rounded-[3px] hover:bg-flame hover:text-white transition-colors"
      >
        <span className="font-sans text-[12px] font-semibold">{t("meter.upgrade")}</span>
      </button>

      <PlanUpgradeDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        reason={
          plans.tier === "trial"
            ? "trial"
            : plans.tier === "builder"
              ? "builder_account_limit"
              : plans.postsPerMonth !== null && plans.postsUsed >= plans.postsPerMonth
                ? "post_limit"
                : "account_limit"
        }
        currentTier={plans.tier}
        accountsHeld={plans.accountsUsed + plans.accountsPaused}
      />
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
}: {
  onOpenSettings: () => void
  onCreateWorkspace: () => void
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
          className="flex items-center gap-2.5 w-full min-w-0 px-1.5 py-1.5 rounded-[3px] hover:bg-ink/[0.04] transition-colors text-left"
        >
          <WorkspaceMark
            name={currentWorkspace.name}
            logoUrl={currentWorkspace.logoUrl}
            className="w-7 h-7 text-white"
          />
          <span className="min-w-0 flex-1 font-sans text-[14px] font-semibold text-ink truncate">
            {currentWorkspace.name}
          </span>
          <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" strokeWidth={2} />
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
function NewPostButton({ href, muted }: { href: string; muted: boolean }) {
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
function ReconnectAlert({ workspaceId, accounts }: { workspaceId: string; accounts: SocialAccount[] }) {
  const t = useTranslations("sidebar.accounts")
  const broken = accounts.filter((a) => healthOf(a) === "broken")
  const expiring = accounts.filter((a) => healthOf(a) === "warn")
  const flagged = broken.length > 0 ? broken : expiring
  if (flagged.length === 0) return null
  const platforms = new Set(flagged.map((a) => a.platform))
  const only = platforms.size === 1 ? ([...platforms][0] as SocialPlatform) : undefined
  const isBroken = broken.length > 0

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
          {isBroken
            ? t("needReconnect", { count: broken.length, platform: only ? PLATFORM_BRAND[only].name : "none" })
            : t("expiringSoon", { count: expiring.length, platform: only ? PLATFORM_BRAND[only].name : "none" })}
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
  const isMobile = useIsMobile()

  // The switcher's per-workspace counts are a snapshot, and the sidebar
  // outlives the pages that change them. The live workspace subscription is the
  // cheapest signal that something happened, so re-count when it moves.
  React.useEffect(() => {
    refreshWorkspaceAccountCounts()
  }, [socialAccounts.length, refreshWorkspaceAccountCounts])

  if (!currentWorkspace) return null

  const wsId = currentWorkspace.id

  const navItems: NavItem[] = [
    { key: "home", labelKey: "home", href: `/workspace/${wsId}/home`, match: "/home", icon: House },
    { key: "calendar", labelKey: "calendar", href: `/workspace/${wsId}/calendar`, match: "/calendar", icon: Calendar },
    { key: "posts", labelKey: "posts", href: `/workspace/${wsId}/posts`, match: "/posts", icon: FileText },
    { key: "media", labelKey: "media", href: `/workspace/${wsId}/media`, match: "/media", icon: ImageIcon },
    // No "API keys" row: the page is reached from Settings → Developer.
    { key: "analytics", labelKey: "analytics", href: `/workspace/${wsId}/analytics`, match: "/analytics", icon: ChartColumn },
    // Connections: your AI and your networks, both setup. One row instead of
    // two lists; the badge is the part of it that cannot wait.
    { key: "connections", labelKey: "connections", href: `/workspace/${wsId}/connections`, match: "/connections", icon: Plug },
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
      className="bg-band border-r border-rule h-full flex flex-col overflow-hidden"
      {...props}
    >
      <SidebarHeader className="px-3 pt-4 pb-2 bg-band shrink-0">
        <WorkspaceSwitcher
          onOpenSettings={() => setWorkspaceModalOpen(true)}
          onCreateWorkspace={() => setCreateWorkspaceOpen(true)}
          accountCounts={workspaceAccountCounts}
        />
        <div className="pt-3">
          <NewPostButton href={`/workspace/${wsId}/compose`} muted={socialAccounts.length === 0} />
        </div>
      </SidebarHeader>

      <SidebarContent className="px-3 pt-2.5 pb-4 bg-band scrollbar-hide flex-1">
        <div className="flex flex-col gap-0.5">
          {navItems.map((item) => (
            <NavLink
              key={item.key}
              item={item}
              isActive={pathname?.includes(item.match) || false}
              label={t(item.labelKey)}
              count={counts[item.key]}
              badge={item.key === "connections" ? needReconnect : undefined}
              onClick={() => router.push(item.href)}
            />
          ))}
        </div>
      </SidebarContent>

      <SidebarFooter className="px-3 pt-0 pb-3 bg-band shrink-0 flex flex-col gap-2.5">
        <ReconnectAlert workspaceId={wsId} accounts={allAccounts} />
        <PlansMeterSlot />
        <div className="flex items-center gap-1 pt-2.5 border-t border-rule">
          <UserMenu variant="row" />
          <Link
            href={`/workspace/${wsId}/support` as never}
            aria-label={t("support")}
            title={t("support")}
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-[3px] text-[#8C857D] hover:bg-ink/[0.04] hover:text-ink transition-colors",
              pathname?.includes("/support") && "text-flame",
            )}
          >
            <LifeBuoy className="w-4 h-4" strokeWidth={1.75} />
          </Link>
          <Link
            href={"/docs/mcp" as never}
            aria-label={ts("docs")}
            title={ts("docs")}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[3px] text-[#8C857D] hover:bg-ink/[0.04] hover:text-ink transition-colors"
          >
            <BookOpen className="w-4 h-4" strokeWidth={1.75} />
          </Link>
        </div>
      </SidebarFooter>
      <WorkspaceIdentityModal open={workspaceModalOpen} onOpenChange={setWorkspaceModalOpen} />
      <CreateWorkspaceModal open={createWorkspaceOpen} onOpenChange={setCreateWorkspaceOpen} />
    </Sidebar>
  )
}
