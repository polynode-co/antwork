"use client"

import * as React from "react"
import Image from "next/image"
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
  PenSquare,
  Share2,
  LogOut,
  CreditCard,
  ChevronsUpDown,
} from "lucide-react"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { useWorkspace } from "@/contexts/workspace-context"
import { useSubscription } from "@/hooks/use-subscription"
import { useAuth } from "@/components/auth/auth-context"

const getInitials = (name: string) =>
  name
    .split(" ")
    .map((word) => word.charAt(0))
    .join("")
    .toUpperCase()
    .slice(0, 2)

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

function ProfileMenu() {
  const router = useRouter()
  const tNav = useTranslations("navigation")
  const { user, userProfile, logout } = useAuth()

  if (!user) return null

  const displayName = userProfile?.displayName || user.displayName || "User"
  const userEmail = user.email || ""
  const avatarUrl = userProfile?.photoURL || user.photoURL || ""

  const handleLogout = async () => {
    try {
      await logout()
      router.push("/")
    } catch (error) {
      console.error("Logout error:", error)
      router.push("/")
    }
  }

  const dropdownItemClasses =
    "cursor-pointer font-sans text-[13px] rounded-none text-[#1A1A1A] dark:text-[#1A1A1A] focus:bg-[#FAF7F1] focus:text-[#1A1A1A] hover:bg-[#FAF7F1] dark:focus:bg-[#FAF7F1] dark:focus:text-[#1A1A1A] dark:hover:bg-[#FAF7F1] py-2.5 px-3.5 gap-2.5 [&_svg]:size-3.5 [&_svg]:text-[#6B6B6B] dark:[&_svg]:text-[#6B6B6B]"

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={displayName}
          className="w-full flex items-center gap-2.5 px-2 py-2 hover:bg-[#1A1A1A]/[0.04] transition-colors text-left"
        >
          <Avatar className="h-7 w-7 border border-[#E5E2DC] shrink-0">
            {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
            <AvatarFallback className="bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[10px] font-semibold">
              {getInitials(displayName)}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0 leading-tight">
            <div className="truncate font-sans text-[12.5px] font-semibold text-[#1A1A1A]">
              {displayName}
            </div>
            {userEmail && (
              <div className="truncate font-sans text-[11px] text-[#777777]">
                {userEmail}
              </div>
            )}
          </div>
          <ChevronsUpDown className="w-3.5 h-3.5 text-[#777777] shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="end"
        sideOffset={8}
        className="w-64 rounded-none border border-[#E5E2DC] dark:border-[#E5E2DC] bg-[#FDFCF9] dark:bg-[#FDFCF9] text-[#1A1A1A] dark:text-[#1A1A1A] p-0 shadow-[0_18px_50px_-12px_rgba(26,26,26,0.18)]"
      >
        <DropdownMenuLabel className="p-0 font-normal">
          <div className="flex flex-col gap-2.5 px-3.5 pt-3.5 pb-3 border-b border-[#E5E2DC] bg-[#FAF7F1]">
            <div className="flex items-center gap-2">
              <span className="w-5 h-px bg-[#FF6D1F]" />
              <span className="font-sans text-[10px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
                Account
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <Avatar className="h-9 w-9 border border-[#E5E2DC]">
                {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
                <AvatarFallback className="bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[11px] font-semibold">
                  {getInitials(displayName)}
                </AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left leading-tight min-w-0">
                <span className="truncate font-playfair text-[15px] font-semibold text-[#1A1A1A] tracking-[-0.012em]">
                  {displayName}
                </span>
                {userEmail && (
                  <span className="truncate font-sans text-[11.5px] text-[#777777]">
                    {userEmail}
                  </span>
                )}
              </div>
            </div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuGroup className="py-1.5">
          <DropdownMenuItem
            onClick={() => router.push("/settings")}
            className={dropdownItemClasses}
          >
            <Settings />
            {tNav("settings")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => router.push("/billing")}
            className={dropdownItemClasses}
          >
            <CreditCard />
            {tNav("billing")}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator className="bg-[#E5E2DC] dark:bg-[#E5E2DC] my-0" />
        <DropdownMenuItem
          onClick={handleLogout}
          className={cn(
            dropdownItemClasses,
            "my-1.5 hover:!text-[#B91C1C] focus:!text-[#B91C1C] dark:hover:!text-[#B91C1C] dark:focus:!text-[#B91C1C] [&_svg]:hover:!text-[#B91C1C] [&_svg]:focus:!text-[#B91C1C]"
          )}
        >
          <LogOut />
          {tNav("signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
    { key: "compose", labelKey: "compose", href: `/workspace/${wsId}/compose`, match: "/compose", icon: PenSquare },
    { key: "posts", labelKey: "posts", href: `/workspace/${wsId}/posts`, match: "/posts", icon: FileText },
    { key: "calendar", labelKey: "calendar", href: `/workspace/${wsId}/calendar`, match: "/calendar", icon: Calendar },
    { key: "media", labelKey: "media", href: `/workspace/${wsId}/media`, match: "/media", icon: ImageIcon },
    { key: "socials", labelKey: "socials", href: `/workspace/${wsId}/socials`, match: "/socials", icon: Share2 },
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
          <Image
            src="/logo.svg"
            alt="Antwork"
            width={36}
            height={36}
            className="w-9 h-9"
            priority
          />
          <span className="font-playfair text-[22px] font-bold text-[#1A1A1A] tracking-tight">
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

      <SidebarFooter className="p-2 bg-[#FAF7F1] border-t border-[#E5E2DC] shrink-0 flex flex-col gap-1.5">
        <UpgradeBanner />
        <ProfileMenu />
      </SidebarFooter>
    </Sidebar>
  )
}
