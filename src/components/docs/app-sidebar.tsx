"use client"

import * as React from "react"
import { BookOpen } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useTranslations, useLocale } from "next-intl"

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
} from "@/components/ui/sidebar"

interface NavItem {
  title: string
  url: string
  items?: {
    title: string
    url: string
  }[]
}

export function DocsSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const t = useTranslations("docs")
  const locale = useLocale()
  const pathname = usePathname()
  
  const getLocalizedUrl = (url: string) => {
    if (locale === 'es') {
      return `/es${url}`
    }
    return url
  }
  
  const navMain: NavItem[] = React.useMemo(() => [
    {
      title: t("gettingStarted.title"),
      url: "/docs",
      items: [
        {
          title: t("gettingStarted.overview"),
          url: "/docs/overview",
        },
      ],
    },
    {
      title: t("technical.title"),
      url: "#",
      items: [
        {
          title: t("technical.domainVerification"),
          url: "/docs/domain-verification",
        },
      ],
    },
  ], [t])

  const isActive = (url: string) => {
    const localizedUrl = getLocalizedUrl(url)
    return pathname === localizedUrl || pathname === url
  }

  return (
    <Sidebar {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link href={getLocalizedUrl("/docs")}>
                <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                  <BookOpen className="size-4" />
                </div>
                <div className="flex flex-col gap-0.5 leading-none">
                  <span className="font-medium">{t("title")}</span>
                  <span className="text-xs">{t("version")}</span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            {navMain.map((item) => (
              <SidebarMenuItem key={item.title}>
                <SidebarMenuButton asChild>
                  <Link href={item.url === "#" ? "#" : getLocalizedUrl(item.url)} className="font-medium">
                    {item.title}
                  </Link>
                </SidebarMenuButton>
                {item.items?.length ? (
                  <SidebarMenuSub>
                    {item.items.map((subItem) => (
                      <SidebarMenuSubItem key={subItem.title}>
                        <SidebarMenuSubButton asChild isActive={isActive(subItem.url)}>
                          <Link href={getLocalizedUrl(subItem.url)}>{subItem.title}</Link>
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    ))}
                  </SidebarMenuSub>
                ) : null}
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
