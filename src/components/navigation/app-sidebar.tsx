"use client"

import * as React from "react"
import { useRouter } from "@/i18n/routing"
import { useSafePathname } from "@/hooks/use-safe-pathname"
import { useTranslations } from "next-intl"
import Image from "next/image"
import {
  Settings,
  Calendar,
  ChartColumn,
  FileText,
  Image as ImageIcon,
  Crown,
  PenSquare,
  Share2,
  ChevronsUpDown,
  Check,
  Plus,
} from "lucide-react"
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
import { WorkspaceIdentityModal } from "@/components/workspace/workspace-identity-modal"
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
}

function NavLink({
  item,
  isActive,
  label,
  onClick,
}: {
  item: NavItem
  isActive: boolean
  label: string
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className={[
        "relative flex items-center gap-3 w-full px-3 py-2.5 transition-colors text-left",
        isActive
          ? "bg-flame-tint text-ink font-semibold"
          : "text-[#1A1A1A] hover:bg-[#1A1A1A]/[0.04]",
      ].join(" ")}
    >
      {isActive && (
        <span className="absolute left-0 top-1 bottom-1 w-[2px] bg-flame" />
      )}
      <item.icon
        className={`h-[18px] w-[18px] shrink-0 ${isActive ? "text-[#FF6D1F]" : ""}`}
        strokeWidth={isActive ? 2.25 : 1.75}
      />
      <span className="font-sans text-[14px] font-medium tracking-tight">{label}</span>
    </button>
  )
}

function UpgradeBanner() {
  const { getCurrentPlan } = useSubscription()
  const router = useRouter()
  const t = useTranslations("sidebar")

  const plan = getCurrentPlan()
  const justPaid =
    typeof window !== "undefined" &&
    localStorage.getItem("antwork_payment_completed") === "true"
  if (justPaid && plan === "free") localStorage.removeItem("antwork_payment_completed")
  if (plan !== "free") return null

  return (
    <button
      onClick={() => router.push("/pricing")}
      className="w-full flex items-center gap-2 px-3 py-2.5 bg-[#FFF7F2] hover:bg-[#FFE8D9] border border-[#F7D6C1] transition-colors"
    >
      <Crown className="h-3 w-3 flex-shrink-0 text-[#FF6D1F]" />
      <span className="font-sans text-[12px] font-medium truncate text-[#1A1A1A]">
        {t("freePlan")}
      </span>
      <span className="ml-auto font-sans text-[11px] font-semibold text-[#FF6D1F]">
        {t("upgrade")}
      </span>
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
        "flex items-center justify-center shrink-0 bg-flame text-[13px] font-bold text-ink",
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
function WorkspaceSwitcher({ onOpenSettings }: { onOpenSettings: () => void }) {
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
        <button
          type="button"
          className="flex items-center gap-2.5 min-w-0 flex-1 px-1.5 py-1 -mx-1.5 hover:bg-[#1A1A1A]/[0.04] transition-colors text-left"
        >
          <WorkspaceMark
            name={currentWorkspace.name}
            logoUrl={currentWorkspace.logoUrl}
            className="w-7 h-7"
          />
          <span className="min-w-0 flex-1 font-sans text-[15px] font-bold text-ink tracking-[-0.01em] truncate">
            {currentWorkspace.name}
          </span>
          <ChevronsUpDown className="w-3.5 h-3.5 shrink-0 text-ink-muted" strokeWidth={2} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={6}
        className="w-64 rounded-none border-[1.5px] border-ink bg-paper p-0 shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden"
      >
        <div aria-hidden className="h-[2px] w-full bg-flame" />
        <div className="py-1.5 max-h-[320px] overflow-y-auto">
          {ordered.map((ws) => (
            <DropdownMenuItem
              key={ws.id}
              onClick={() => void handleSwitch(ws)}
              className="cursor-pointer rounded-none px-3 py-2 gap-2.5 font-sans text-[13px] text-ink focus:bg-band hover:bg-band transition-colors"
            >
              <WorkspaceMark name={ws.name} logoUrl={ws.logoUrl} className="w-5 h-5 text-[10px]" />
              <span className="flex-1 min-w-0 truncate">{ws.name}</span>
              {ws.id === currentWorkspace.id && (
                <Check className="w-3.5 h-3.5 shrink-0 text-flame" strokeWidth={2.5} />
              )}
            </DropdownMenuItem>
          ))}
        </div>
        <DropdownMenuSeparator className="bg-rule my-0" />
        <DropdownMenuItem
          onClick={() => router.push("/workspace/new" as never)}
          className="cursor-pointer rounded-none px-3 py-2.5 gap-2.5 font-sans text-[13px] text-ink focus:bg-band hover:bg-band transition-colors [&_svg]:size-3.5 [&_svg]:text-ink-muted"
        >
          <Plus />
          {t("createWorkspace")}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={onOpenSettings}
          className="cursor-pointer rounded-none px-3 py-2.5 gap-2.5 font-sans text-[13px] text-ink focus:bg-band hover:bg-band transition-colors [&_svg]:size-3.5 [&_svg]:text-ink-muted"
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
  const { currentWorkspace } = useWorkspace()
  const { user, userProfile } = useAuth()
  const [workspaceModalOpen, setWorkspaceModalOpen] = React.useState(false)
  const isMobile = useIsMobile()

  if (!currentWorkspace) return null

  const wsId = currentWorkspace.id
  const inspectorItems: NavItem[] = [
    // Connections leads: it is where a new account lands after signup, and
    // nothing else in here does anything until an AI and an account are wired
    // up. `match` stays "/connections" — the old "/socials" path only ever
    // renders a redirect now, so it never needs to light a nav item.
    { key: "connections", labelKey: "connections", href: `/workspace/${wsId}/connections`, match: "/connections", icon: Share2 },
    { key: "compose", labelKey: "compose", href: `/workspace/${wsId}/compose`, match: "/compose", icon: PenSquare },
    { key: "posts", labelKey: "posts", href: `/workspace/${wsId}/posts`, match: "/posts", icon: FileText },
    { key: "calendar", labelKey: "calendar", href: `/workspace/${wsId}/calendar`, match: "/calendar", icon: Calendar },
    { key: "media", labelKey: "media", href: `/workspace/${wsId}/media`, match: "/media", icon: ImageIcon },
    // Analytics last, for the mirror of the reason Connections is first: it
    // reads what everything above it produced, so it says nothing at all until
    // there are published posts to measure.
    { key: "analytics", labelKey: "analytics", href: `/workspace/${wsId}/analytics`, match: "/analytics", icon: ChartColumn },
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
      <SidebarHeader className="relative flex flex-row items-center px-4 py-4 h-14 border-b border-rule bg-band shrink-0">
        <WorkspaceSwitcher onOpenSettings={() => setWorkspaceModalOpen(true)} />
      </SidebarHeader>

      <SidebarContent className="px-2 pt-4 pb-4 bg-[#FAF7F1] scrollbar-hide flex-1">
        <div className="flex flex-col gap-1">
          {inspectorItems.map((item) => (
            <NavLink
              key={item.key}
              item={item}
              isActive={pathname?.includes(item.match) || false}
              label={t(item.labelKey)}
              onClick={() => router.push(item.href)}
            />
          ))}
        </div>
      </SidebarContent>

      <SidebarFooter className="p-2 bg-band border-t border-rule shrink-0 flex flex-col gap-2">
        <UpgradeBanner />
        {/* The account menu used to sit at the foot of the rail. Same job, same
            place in the layout — one column further right. */}
        <div className="flex items-center gap-2.5 px-1">
          <UserMenu />
          <span className="min-w-0 flex-1 font-sans text-[12px] text-ink-muted truncate">
            {userProfile?.displayName || user?.email || ""}
          </span>
        </div>
      </SidebarFooter>
      <WorkspaceIdentityModal open={workspaceModalOpen} onOpenChange={setWorkspaceModalOpen} />
    </Sidebar>
  )
}
