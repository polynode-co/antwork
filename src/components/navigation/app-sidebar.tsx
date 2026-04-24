"use client"

import * as React from "react"
import { useRouter } from "@/i18n/routing"
import { useSafePathname } from "@/hooks/use-safe-pathname"
import { useTranslations } from "next-intl"
import {
  Settings,
  BarChart3,
  Calendar,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  Crown,
} from "lucide-react"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar"
import { useWorkspace } from "@/contexts/workspace-context"
import { useSubscription } from "@/hooks/use-subscription"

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
        "flex items-center gap-3 w-full px-3 py-2 transition-colors text-left",
        isActive
          ? "bg-[#FF6D1F] text-[#1A1A1A] font-semibold"
          : "text-[#1A1A1A] hover:bg-[#1A1A1A]/[0.04]",
      ].join(" ")}
    >
      <item.icon className="h-4 w-4 shrink-0" strokeWidth={isActive ? 2.25 : 1.75} />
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

  if (!currentWorkspace) return null

  const wsId = currentWorkspace.id
  // Brand DNA was removed from the sidebar — it's a one-time setup, not a daily
  // destination. It's still reachable from the dashboard Quickstart card and
  // from inside Settings.
  const inspectorItems: NavItem[] = [
    { key: "today", labelKey: "dashboard", href: `/workspace/${wsId}/dashboard`, match: "/dashboard", icon: LayoutGrid },
    { key: "posts", labelKey: "posts", href: `/workspace/${wsId}/posts`, match: "/posts", icon: FileText },
    { key: "calendar", labelKey: "calendar", href: `/workspace/${wsId}/calendar`, match: "/calendar", icon: Calendar },
    { key: "media", labelKey: "media", href: `/workspace/${wsId}/media`, match: "/media", icon: ImageIcon },
    { key: "analytics", labelKey: "analytics", href: `/workspace/${wsId}/analytics`, match: "/analytics", icon: BarChart3 },
    { key: "settings", labelKey: "settings", href: `/workspace/${wsId}/settings`, match: "/settings", icon: Settings },
  ]

  return (
    <Sidebar
      collapsible="none"
      className="bg-[#FAF7F1] border-r border-[#E5E2DC] h-svh sticky top-0 flex flex-col"
      {...props}
    >
      <SidebarHeader className="relative flex flex-row items-center gap-2 px-4 py-4 h-14 border-b border-[#E5E2DC] bg-[#FAF7F1] shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="flex items-center justify-center w-7 h-7 bg-[#FF6D1F] font-playfair italic font-bold text-base text-[#FDFCF9]">
            A
          </span>
          <span className="font-playfair text-[18px] font-bold text-[#1A1A1A] tracking-tight">
            Antwork
          </span>
        </div>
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

      <SidebarFooter className="p-2 bg-[#FAF7F1] border-t border-[#E5E2DC] shrink-0">
        <UpgradeBanner />
      </SidebarFooter>
    </Sidebar>
  )
}
