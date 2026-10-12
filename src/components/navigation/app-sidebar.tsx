"use client"

import * as React from "react"
import { useLocale, useTranslations } from "next-intl"
import Image from "next/image"
import { Link, useRouter } from "@/i18n/routing"
import { useSafePathname } from "@/hooks/use-safe-pathname"
import { ArrowRight, BookOpen, Bot, Calendar, ChartColumn, Check, ChevronsUpDown, FileText, House, Image as ImageIcon, LifeBuoy, Plus, Settings, TriangleAlert } from 'lucide-react'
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
import { useConnectedClientsPolling, type ConnectedClient } from "@/components/onboarding/install-panel"
import { useOwnerAccountCount } from "@/hooks/use-owner-account-count"
import { useWorkspaceAccountCounts } from "@/hooks/use-workspace-account-counts"
import { normalizeAccountAllowance } from "@/lib/billing/account-allowance"
import { activationProgress, type ActivationStep } from "@/lib/activation-checklist"
import { activation } from "@/lib/analytics"
import { matchMcpClient } from "@/lib/mcp-install"
import { PLATFORM_BRAND, PLATFORM_ORDER, type SocialPlatform } from "@/components/socials/platform-brand"
import { ACCOUNT_PRICE_USD } from "@/components/pricing/plan-data"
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
        "relative flex items-center justify-between gap-3 w-full rounded-[4px] px-2.5 py-2 text-left transition-colors",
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

/** Mono section label, with an optional count and a "+" that goes to the connect flow. */
function SectionHead({
  label,
  count,
  addHref,
  addLabel,
}: {
  label: string
  count?: number
  addHref?: string
  addLabel?: string
}) {
  return (
    <div className="flex items-center justify-between px-2.5 pb-1.5 pt-[22px]">
      <span className="flex items-center gap-1.5 font-mono text-[9px] font-semibold tracking-[0.14em] uppercase text-[#8C857D]">
        {label}
        {count !== undefined && <span className="font-normal tabular-nums">{count}</span>}
      </span>
      {addHref && (
        <Link
          href={addHref as never}
          aria-label={addLabel}
          className="text-[#8C857D] hover:text-ink transition-colors"
        >
          <Plus className="w-3.5 h-3.5" strokeWidth={2} />
        </Link>
      )}
    </div>
  )
}

/** A real logo, never a stand-in glyph. `invert` is for marks drawn white-on-transparent, darkened the way the install grid does it. */
function Logo({ src, invert }: { src: string; invert?: boolean }) {
  return (
    <Image
      src={src}
      alt=""
      width={16}
      height={16}
      className={cn("w-4 h-4 object-contain shrink-0", invert && "brightness-0")}
      unoptimized
    />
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
  aiCount,
  accountCounts,
}: {
  onOpenSettings: () => void
  onCreateWorkspace: () => void
  accountCount: number
  /** Distinct AI clients connected; null while unknown, and then not shown. */
  aiCount: number | null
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
              {aiCount !== null && aiCount > 0 && ` · ${t("aiCount", { count: aiCount })}`}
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
        "flex items-center justify-between w-full px-3 py-2.5 rounded-[4px] border-[1.5px] transition-colors",
        muted
          ? "bg-paper border-rule-strong text-[#8C857D] hover:text-ink"
          : "bg-flame border-ink text-white shadow-[0_2px_0_0_theme(colors.ink.DEFAULT)] hover:brightness-105",
      )}
    >
      <span className="flex items-center gap-[9px]">
        <Plus className="w-[15px] h-[15px]" strokeWidth={2.5} />
        <span className="font-sans text-[14px] font-semibold">{t("newPost")}</span>
      </span>
      <kbd
        className={cn(
          "font-mono text-[10px] font-semibold px-1.5 py-[1px] rounded-[3px]",
          muted ? "bg-rule" : "bg-white/20",
        )}
      >
        C
      </kbd>
    </Link>
  )
}

/** The first three activation steps: the ones that stand between a signup and a first draft. */
const SETUP_STEPS = ["ai", "account", "draft"] as const satisfies readonly ActivationStep[]

const SETUP_HREF: Record<(typeof SETUP_STEPS)[number], string> = {
  ai: "connections",
  account: "connections?addAccount=1",
  draft: "compose",
}

/**
 * Setup, on every page, until there is a first draft.
 *
 * A new account can stall before its first draft at three
 * different places (no AI, no account, connected but never asked for a post),
 * and Home's strip only reaches the ones who go back to Home. Same derived
 * steps as that strip (`activationProgress`), so the two can never disagree;
 * it stops at the draft because past that the strip's later steps take over.
 *
 * Shown on every workspace page, Home included: it is the rail's constant
 * reminder, and hiding it on one route made it look like setup had finished.
 */
function SetupCard({
  workspaceId,
  aiSettled,
  aiKnown,
  accountCount,
}: {
  workspaceId: string
  aiSettled: boolean
  /** False until the first client poll lands; the card waits rather than guess. */
  aiKnown: boolean
  accountCount: number
}) {
  const t = useTranslations("sidebar.setup")
  const { scheduledPosts, loading, postsLoading } = useWorkspace()

  if (!aiKnown || loading || postsLoading) return null

  const progress = activationProgress({ aiSettled, accountCount, posts: scheduledPosts })
  const doneCount = SETUP_STEPS.filter((s) => progress.done[s]).length
  if (doneCount === SETUP_STEPS.length) return null
  const next = SETUP_STEPS.find((s) => !progress.done[s])!

  return (
    <div className="mt-3 w-full flex flex-col gap-2.5 p-[13px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[9px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
          {t("label")}
        </span>
        <span className="font-mono text-[11px] font-semibold text-ink tabular-nums">
          {t("progress", { done: doneCount, total: SETUP_STEPS.length })}
        </span>
      </div>
      <div className="flex items-center gap-1" aria-hidden>
        {SETUP_STEPS.map((s) => (
          <span key={s} className={cn("flex-1 h-[5px] rounded-[3px]", progress.done[s] ? "bg-flame" : "bg-rule")} />
        ))}
      </div>
      <ol className="flex flex-col gap-[7px]">
        {SETUP_STEPS.map((s) => {
          const done = progress.done[s]
          const current = s === next
          return (
            <li key={s} className="flex items-center gap-[9px]">
              {done ? (
                <span className="flex items-center justify-center w-4 h-4 rounded-full bg-ok shrink-0">
                  <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />
                </span>
              ) : (
                <span
                  className={cn(
                    "w-4 h-4 rounded-full border-[1.5px] shrink-0",
                    current ? "bg-flame-tint border-flame" : "bg-paper border-rule-strong",
                  )}
                />
              )}
              <span
                className={cn(
                  "font-sans text-[12px]",
                  done ? "text-[#8C857D] line-through" : current ? "font-semibold text-ink" : "text-ink-soft",
                )}
              >
                {t(`steps.${s}`)}
              </span>
            </li>
          )
        })}
      </ol>
      <Link
        href={`/workspace/${workspaceId}/${SETUP_HREF[next]}` as never}
        onClick={() => activation.activationChecklistOpened(next, doneCount, "sidebar")}
        className="w-full inline-flex items-center justify-center gap-[7px] px-2.5 py-2.5 bg-flame border-[1.5px] border-ink rounded-[3px] hover:brightness-105 transition"
      >
        <span className="font-sans text-[12px] font-semibold text-white">{t(`cta.${next}`)}</span>
        <ArrowRight className="w-3 h-3 text-white" strokeWidth={2.5} />
      </Link>
    </div>
  )
}

type Health = "ok" | "warn" | "broken"

function healthOf(a: SocialAccount): Health {
  if (a.tokenHealthStatus === "needs_reconnection" || a.tokenHealthStatus === "expired") return "broken"
  if (a.tokenHealthStatus === "expiring_soon") return "warn"
  return "ok"
}

const HEALTH_DOT: Record<Health, string> = {
  ok: "bg-ok",
  warn: "bg-[#E8A33D]",
  broken: "bg-danger",
}

/**
 * Connected accounts, one row per platform, with their health.
 *
 * The old rail said "Connections 9" and nothing else, so an account whose token
 * had lapsed was invisible until a post failed on it. Grouped by platform
 * rather than listed: a workspace with three LinkedIn pages would otherwise
 * push everything below off the screen, and the warning above the list is
 * where an individual account gets named.
 */
function AccountsSection({ workspaceId, accounts }: { workspaceId: string; accounts: SocialAccount[] }) {
  const t = useTranslations("sidebar.accounts")
  const connectionsHref = `/workspace/${workspaceId}/connections`

  const rows = PLATFORM_ORDER.map((platform) => {
    const mine = accounts.filter((a) => a.platform === platform)
    const worst: Health = mine.some((a) => healthOf(a) === "broken")
      ? "broken"
      : mine.some((a) => healthOf(a) === "warn")
        ? "warn"
        : "ok"
    return { platform, count: mine.length, health: worst }
  }).filter((r) => r.count > 0)

  const broken = accounts.filter((a) => healthOf(a) === "broken")
  const expiring = accounts.filter((a) => healthOf(a) === "warn")
  const flagged = broken.length > 0 ? broken : expiring
  const flaggedPlatforms = new Set(flagged.map((a) => a.platform))
  const singlePlatform =
    flaggedPlatforms.size === 1 ? PLATFORM_BRAND[[...flaggedPlatforms][0] as SocialPlatform]?.name : undefined

  return (
    <div className="flex flex-col">
      <SectionHead
        label={t("label")}
        count={accounts.length}
        addHref={`${connectionsHref}?addAccount=1`}
        addLabel={t("add")}
      />

      {flagged.length > 0 && (
        <Link
          href={connectionsHref as never}
          className={cn(
            "mb-1.5 flex items-start gap-[9px] px-2.5 py-2 rounded-[4px] border",
            broken.length > 0 ? "bg-danger/5 border-danger/40" : "bg-[#FFF4E0] border-[#E8A33D]",
          )}
        >
          <TriangleAlert
            className={cn("w-3.5 h-3.5 mt-[1px] shrink-0", broken.length > 0 ? "text-danger" : "text-[#B76E00]")}
            strokeWidth={2}
          />
          <span className="flex flex-col gap-[1px] min-w-0">
            <span className="font-sans text-[12px] font-semibold text-ink leading-[16px]">
              {broken.length > 0
                ? t("needReconnect", { count: broken.length, platform: singlePlatform ?? "none" })
                : t("expiringSoon", { count: expiring.length, platform: singlePlatform ?? "none" })}
            </span>
            <span className={cn("font-sans text-[12px] font-semibold", broken.length > 0 ? "text-danger" : "text-[#B76E00]")}>
              {t("reconnect")} →
            </span>
          </span>
        </Link>
      )}

      {rows.length === 0 ? (
        <Link
          href={`${connectionsHref}?addAccount=1` as never}
          className="flex items-center gap-[9px] px-2.5 py-2.5 bg-paper border border-rule-strong rounded-[4px] hover:border-ink transition-colors"
        >
          <Plus className="w-3.5 h-3.5 text-flame shrink-0" strokeWidth={2.5} />
          <span className="flex flex-col gap-[1px] min-w-0">
            <span className="font-sans text-[12px] font-semibold text-ink">{t("emptyTitle")}</span>
            <span className="flex items-center gap-1 pt-0.5" aria-hidden>
              {PLATFORM_ORDER.map((p) => (
                <Image key={p} src={PLATFORM_BRAND[p].logo} alt="" width={12} height={12} className="w-3 h-3 object-contain" unoptimized />
              ))}
            </span>
          </span>
        </Link>
      ) : (
        <div className="flex flex-col">
          {rows.map((r) => (
            <Link
              key={r.platform}
              href={connectionsHref as never}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[4px] hover:bg-ink/[0.04] transition-colors"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Logo src={PLATFORM_BRAND[r.platform].logo} />
                <span className="font-sans text-[13px] text-ink-soft truncate">{PLATFORM_BRAND[r.platform].name}</span>
              </span>
              <span className="flex items-center gap-[7px] shrink-0">
                {r.count > 1 && (
                  <span className="font-mono text-[11px] text-[#8C857D] tabular-nums">{r.count}</span>
                )}
                <span
                  className={cn("w-1.5 h-1.5 rounded-full", HEALTH_DOT[r.health])}
                  aria-label={t(`health.${r.health}`)}
                />
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

/** "2d ago" in the viewer's locale. Coarse on purpose: this is "is it still in use", not an audit log. */
function useAgo() {
  const locale = useLocale()
  return React.useCallback(
    (iso: string | null) => {
      if (!iso) return null
      const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
      const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "narrow" })
      if (mins < 60) return rtf.format(-Math.max(mins, 0), "minute")
      const hours = Math.round(mins / 60)
      if (hours < 24) return rtf.format(-hours, "hour")
      return rtf.format(-Math.round(hours / 24), "day")
    },
    [locale],
  )
}

/**
 * Which AI clients can post to this account, and when each last did.
 *
 * When the AI is how someone posts, "is my Claude still hooked up?"
 * deserves an answer without opening Connections. Clients are per user, not per
 * workspace, the same as the grant itself. Two registrations of one client
 * (a reinstall) collapse to the most recent.
 */
function AiClientsSection({
  workspaceId,
  clients,
}: {
  workspaceId: string
  clients: ConnectedClient[]
}) {
  const t = useTranslations("sidebar.ai")
  const ago = useAgo()
  const connectionsHref = `/workspace/${workspaceId}/connections`

  const rows = React.useMemo(() => {
    const byKey = new Map<string, { name: string; logo?: string; invert?: boolean; lastActiveAt: string | null }>()
    for (const c of clients) {
      const meta = matchMcpClient(c.clientName)
      const key = meta?.id ?? c.clientName
      const prev = byKey.get(key)
      if (prev && (prev.lastActiveAt ?? "") >= (c.lastActiveAt ?? "")) continue
      byKey.set(key, { name: meta?.name ?? c.clientName, logo: meta?.logo, invert: meta?.invert, lastActiveAt: c.lastActiveAt })
    }
    return [...byKey.values()].sort((a, b) => (b.lastActiveAt ?? "").localeCompare(a.lastActiveAt ?? ""))
  }, [clients])

  return (
    <div className="flex flex-col">
      <SectionHead label={t("label")} count={rows.length} addHref={connectionsHref} addLabel={t("add")} />
      {rows.length === 0 ? (
        <Link
          href={connectionsHref as never}
          className="flex items-center gap-[9px] px-2.5 py-2.5 bg-paper border border-rule-strong rounded-[4px] hover:border-ink transition-colors"
        >
          <Plus className="w-3.5 h-3.5 text-flame shrink-0" strokeWidth={2.5} />
          <span className="font-sans text-[12px] font-semibold text-ink">{t("emptyTitle")}</span>
        </Link>
      ) : (
        <div className="flex flex-col">
          {rows.map((r) => (
            <Link
              key={r.name}
              href={connectionsHref as never}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[4px] hover:bg-ink/[0.04] transition-colors"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                {r.logo ? (
                  <Logo src={r.logo} invert={r.invert} />
                ) : (
                  // A client we have no logo for (a custom MCP host). Naming a
                  // brand we cannot show is better than borrowing another's mark.
                  <Bot className="w-4 h-4 shrink-0 text-ink-muted" strokeWidth={1.75} />
                )}
                <span className="font-sans text-[13px] text-ink-soft truncate">{r.name}</span>
              </span>
              {r.lastActiveAt && (
                <span className="font-mono text-[10px] text-[#8C857D] shrink-0">{ago(r.lastActiveAt)}</span>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const router = useRouter()
  const pathname = useSafePathname()
  const t = useTranslations("navigation")
  const ts = useTranslations("sidebar")
  const { userProfile } = useAuth()
  const { currentWorkspace, scheduledPosts } = useWorkspace()
  const { socialAccounts, allAccounts } = useSocialAccounts()
  const { count: ownerAccountCount, refresh: refreshOwnerAccountCount } =
    useOwnerAccountCount()
  const { counts: workspaceAccountCounts, refresh: refreshWorkspaceAccountCounts } =
    useWorkspaceAccountCounts()
  const [workspaceModalOpen, setWorkspaceModalOpen] = React.useState(false)
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = React.useState(false)
  const isMobile = useIsMobile()

  // The shared, refcounted poller Connections and Home already use, so the rail
  // adds no loop of its own. It backs off to 5 minutes once a client is
  // connected and stops in a hidden tab. Off for anyone who said they will not
  // use an AI: there is nothing for the section to show them.
  const aiOptedOut = Boolean(userProfile?.aiOptOutAt)
  const connectedClients = useConnectedClientsPolling("authenticated", !aiOptedOut)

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

  // One short list. The CREATE / SETUP split put Analytics and Support under
  // "setup", which neither is. Compose became the New post button; Connections
  // is the two sections below, which link there; Support moved to the footer.
  const navItems: NavItem[] = [
    { key: "home", labelKey: "home", href: `/workspace/${wsId}/home`, match: "/home", icon: House },
    { key: "calendar", labelKey: "calendar", href: `/workspace/${wsId}/calendar`, match: "/calendar", icon: Calendar },
    { key: "posts", labelKey: "posts", href: `/workspace/${wsId}/posts`, match: "/posts", icon: FileText },
    { key: "media", labelKey: "media", href: `/workspace/${wsId}/media`, match: "/media", icon: ImageIcon },
    // No "API keys" row. The REST API is for developers,
    // and a key in the main nav
    // read as a step every user has to take — the product's pitch is connecting
    // your AI with no key at all. The page is reached from Settings → Developer.
    { key: "analytics", labelKey: "analytics", href: `/workspace/${wsId}/analytics`, match: "/analytics", icon: ChartColumn },
  ]

  // Counts come from context the sidebar already has — no request is added for
  // a number in a nav row. Scheduled-only for the calendar: a calendar counts
  // what is still coming, and published posts are the Posts page's business.
  const counts: Record<string, number | undefined> = {
    posts: scheduledPosts.length,
    calendar: scheduledPosts.filter((p) => p.status === "scheduled").length,
  }

  const aiCount = connectedClients
    ? new Set(connectedClients.map((c) => matchMcpClient(c.clientName)?.id ?? c.clientName)).size
    : null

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
      <SidebarHeader className="px-3.5 pt-4 pb-2 bg-band shrink-0">
        <WorkspaceSwitcher
          onOpenSettings={() => setWorkspaceModalOpen(true)}
          onCreateWorkspace={() => setCreateWorkspaceOpen(true)}
          accountCount={socialAccounts.length}
          aiCount={aiCount}
          accountCounts={workspaceAccountCounts}
        />
        <SetupCard
          workspaceId={wsId}
          aiSettled={aiOptedOut || (connectedClients?.length ?? 0) > 0}
          aiKnown={aiOptedOut || connectedClients !== null}
          accountCount={socialAccounts.length}
        />
        <div className="pt-3.5">
          <NewPostButton href={`/workspace/${wsId}/compose`} muted={socialAccounts.length === 0} />
        </div>
      </SidebarHeader>

      <SidebarContent className="px-3.5 pt-1.5 pb-4 bg-band scrollbar-hide flex-1">
        <div className="flex flex-col gap-0.5">
          {navItems.map((item) => (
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

        <AccountsSection workspaceId={wsId} accounts={allAccounts} />
        {!aiOptedOut && connectedClients !== null && (
          <AiClientsSection workspaceId={wsId} clients={connectedClients} />
        )}
      </SidebarContent>

      <SidebarFooter className="px-3.5 pt-0 pb-3.5 bg-band shrink-0 flex flex-col gap-3">
        {/* Not on an empty workspace: the setup card above already asks for the
            first account, and two cards saying it pushed AI clients off a
            1000px screen. */}
        {socialAccounts.length > 0 && <UsageCard accountCount={ownerAccountCount} />}
        <div className="flex flex-col">
          <Link
            href={`/workspace/${wsId}/support` as never}
            className={cn(
              "flex items-center gap-2.5 px-2.5 py-1.5 rounded-[4px] hover:bg-ink/[0.04] transition-colors",
              pathname?.includes("/support") && "bg-flame-tint",
            )}
          >
            <LifeBuoy className="w-[15px] h-[15px] text-[#8C857D]" strokeWidth={1.75} />
            <span className="font-sans text-[13px] text-ink-muted">{t("support")}</span>
          </Link>
          <Link
            href={"/docs/mcp" as never}
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-[4px] hover:bg-ink/[0.04] transition-colors"
          >
            <BookOpen className="w-[15px] h-[15px] text-[#8C857D]" strokeWidth={1.75} />
            <span className="font-sans text-[13px] text-ink-muted">{ts("docs")}</span>
          </Link>
        </div>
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
