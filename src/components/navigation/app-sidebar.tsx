"use client"

import * as React from "react"
import Image from "next/image"
import { useRouter } from "@/i18n/routing"
import { useSafePathname } from "@/hooks/use-safe-pathname"
import { useTranslations } from "next-intl"
import { getImageUrl } from "@/lib/image-utils"
import {
  Settings,
  Calendar,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  Crown,
  PenSquare,
  Share2,
} from "lucide-react"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar"
import { useIsMobile } from "@/hooks/use-mobile"
import { useWorkspace } from "@/contexts/workspace-context"
import { useSubscription } from "@/hooks/use-subscription"
import { WorkspaceIdentityModal } from "@/components/workspace/workspace-identity-modal"

type NavItem = {
  key: string
  labelKey: string
  href: string
  match: string
  icon: typeof LayoutGrid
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
        "relative flex items-center gap-3 w-full pl-3 pr-3 py-2 transition-colors text-left rounded-md",
        isActive
          ? "bg-[#FFF1E6] text-[#1A1A1A] font-semibold"
          : "text-[#1A1A1A] hover:bg-[#1A1A1A]/[0.04]",
      ].join(" ")}
    >
      {isActive && (
        <span className="absolute left-0 top-1 bottom-1 w-[2px] bg-[#FF6D1F] rounded-r" />
      )}
      <item.icon
        className={`h-4 w-4 shrink-0 ${isActive ? "text-[#FF6D1F]" : ""}`}
        strokeWidth={isActive ? 2.25 : 1.75}
      />
      <span className="font-sans text-[13px] font-medium tracking-tight">{label}</span>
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

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const router = useRouter()
  const pathname = useSafePathname()
  const t = useTranslations("navigation")
  const { currentWorkspace } = useWorkspace()
  const [workspaceModalOpen, setWorkspaceModalOpen] = React.useState(false)
  const isMobile = useIsMobile()

  if (!currentWorkspace) return null

  // Logo lives directly on the workspace doc — no separate fetch needed.
  const workspaceLogo = currentWorkspace.logoUrl ?? null

  const wsId = currentWorkspace.id
  const workspaceInitial = currentWorkspace.name.charAt(0).toUpperCase()
  const proxiedLogo = getImageUrl(workspaceLogo || undefined)
  const inspectorItems: NavItem[] = [
    // Connections leads: it is where a new account lands after signup, and
    // nothing else in here does anything until an AI and an account are wired
    // up. `match` stays "/connections" — the old "/socials" path only ever
    // renders a redirect now, so it never needs to light a nav item.
    { key: "connections", labelKey: "connections", href: `/workspace/${wsId}/connections`, match: "/connections", icon: Share2 },
    { key: "today", labelKey: "dashboard", href: `/workspace/${wsId}/dashboard`, match: "/dashboard", icon: LayoutGrid },
    { key: "compose", labelKey: "compose", href: `/workspace/${wsId}/compose`, match: "/compose", icon: PenSquare },
    { key: "posts", labelKey: "posts", href: `/workspace/${wsId}/posts`, match: "/posts", icon: FileText },
    { key: "calendar", labelKey: "calendar", href: `/workspace/${wsId}/calendar`, match: "/calendar", icon: Calendar },
    { key: "media", labelKey: "media", href: `/workspace/${wsId}/media`, match: "/media", icon: ImageIcon },
  ]

  return (
    // `collapsible="none"` renders a bare 16rem div at every width, which left
    // ~119px for content on a 375px phone. Only mobile switches to "offcanvas"
    // (a Sheet driven by `openMobile`); desktop keeps the always-open panel it
    // has today, so nothing changes above 768px.
    <Sidebar
      collapsible={isMobile ? "offcanvas" : "none"}
      className="bg-[#FAF7F1] border-r border-[#E5E2DC] h-full flex flex-col rounded-tl-2xl overflow-hidden"
      {...props}
    >
      <SidebarHeader className="relative flex flex-row items-center gap-2 px-4 py-4 h-14 border-b border-[#E5E2DC] bg-[#FAF7F1] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {proxiedLogo ? (
            <Image
              src={proxiedLogo}
              alt={currentWorkspace.name}
              width={36}
              height={36}
              className="w-9 h-9 object-contain rounded"
              unoptimized
            />
          ) : (
            <div className="flex items-center justify-center w-9 h-9 rounded bg-[#FF6D1F] text-[16px] font-bold text-[#1A1A1A]">
              {workspaceInitial}
            </div>
          )}
          <span className="text-[18px] font-bold text-[#1A1A1A] tracking-tight truncate">
            {currentWorkspace.name}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setWorkspaceModalOpen(true)}
          aria-label={t("workspaceSettings")}
          className="shrink-0 flex items-center justify-center w-7 h-7 hover:bg-[#1A1A1A]/[0.04] transition-colors"
        >
          <Settings className="h-4 w-4 text-[#777777]" strokeWidth={1.75} />
        </button>
      </SidebarHeader>

      <SidebarContent className="px-2 pt-4 pb-4 bg-[#FAF7F1] scrollbar-hide flex-1">
        <div className="flex flex-col gap-0.5">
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

      <SidebarFooter className="p-2 bg-[#FAF7F1] border-t border-[#E5E2DC] shrink-0 flex flex-col gap-1.5">
        <UpgradeBanner />
      </SidebarFooter>
      <WorkspaceIdentityModal open={workspaceModalOpen} onOpenChange={setWorkspaceModalOpen} />
    </Sidebar>
  )
}
