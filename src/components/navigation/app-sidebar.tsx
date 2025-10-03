"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  HelpCircleIcon,
  Zap,
  Bug,
} from "lucide-react"
import Image from "next/image"

import { NavMain } from "./nav-main"
import { NavUser } from "./nav-user"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { FeatureRequestDialog, SupportDialog, BugReportDialog } from "@/components/forms/action-forms"
import { FeedbackService } from "@/services/feedback-service"
import { useAuth } from "@/components/auth/auth-context"
import { toast } from "sonner"

const data = {
  navMain: [
    // Add your main navigation items here
  ],
  navSecondary: [],
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const router = useRouter()
  const { user } = useAuth()

  // Handlers for dialogs
  const handleFeatureRequest = async (formData: Record<string, string>) => {
    if (!user?.uid || !user?.email) {
      toast.error("You must be logged in to submit a feature request.")
      return
    }
    try {
      const id = await FeedbackService.submitFeatureRequest(formData, user.uid, user.email)
      toast.success("Feature request submitted. Thank you!")
      return id
    } catch {
      toast.error("Failed to submit feature request.")
    }
  }

  const handleSupport = async (formData: Record<string, string>) => {
    if (!user?.uid || !user?.email) {
      toast.error("You must be logged in to request support.")
      return
    }
    try {
      const id = await FeedbackService.submitSupportRequest(formData, user.uid, user.email)
      toast.success("Support request sent. We'll get back to you soon.")
      return id
    } catch {
      toast.error("Failed to submit support request.")
    }
  }

  const handleBugReport = async (formData: Record<string, string>) => {
    if (!user?.uid || !user?.email) {
      toast.error("You must be logged in to report a bug.")
      return
    }
    try {
      const id = await FeedbackService.submitBugReport(formData, user.uid, user.email)
      toast.success("Bug report submitted. Thanks for the heads-up!")
      return id
    } catch {
      toast.error("Failed to submit bug report.")
    }
  }



  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={() => router.push('/home')}
              className="data-[slot=sidebar-menu-button]:!p-1.5"
              title="Launchpad Dashboard"
            >
              <div className="flex items-center justify-center w-6 h-6 flex-shrink-0">
                <Image 
                  src="/logo.png" 
                  alt="Launchpad Logo" 
                  width={24} 
                  height={24} 
                  className="h-6 w-6"
                />
              </div>
              <span className="text-base font-semibold group-data-[collapsible=icon]:hidden">Launchpad</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain items={data.navMain} />
        <SidebarGroup className="mt-auto">
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <FeatureRequestDialog 
                  onSubmit={handleFeatureRequest}
                  className="w-full"
                  trigger={
                    <SidebarMenuButton className="w-full" asChild>
                      <button type="button">
                        <Zap className="h-4 w-4" />
                        <span>Feature Request</span>
                      </button>
                    </SidebarMenuButton>
                  }
                />
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SupportDialog 
                  onSubmit={handleSupport}
                  className="w-full"
                  trigger={
                    <SidebarMenuButton className="w-full" asChild>
                      <button type="button">
                        <HelpCircleIcon className="h-4 w-4" />
                        <span>Get Support</span>
                      </button>
                    </SidebarMenuButton>
                  }
                />
              </SidebarMenuItem>
              <SidebarMenuItem>
                <BugReportDialog 
                  onSubmit={handleBugReport}
                  className="w-full"
                  trigger={
                    <SidebarMenuButton className="w-full" asChild>
                      <button type="button">
                        <Bug className="h-4 w-4" />
                        <span>Report a Bug</span>
                      </button>
                    </SidebarMenuButton>
                  }
                />
              </SidebarMenuItem>

            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
    </Sidebar>
  )
}
