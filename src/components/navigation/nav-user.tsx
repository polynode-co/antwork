"use client"

import {
  BellIcon,
  CreditCardIcon,
  LogOutIcon,
  MoreVerticalIcon,
  UserCircleIcon,
} from "lucide-react"

import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar"
import { useAuth } from "@/components/auth/auth-context"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"
import { AccountSettingsDialogTemplate } from "@/components/forms/action-forms"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"

export function NavUser() {
  const { isMobile } = useSidebar()
  const { user: authUser, userProfile, logout, updateUserProfile } = useAuth()
  const router = useRouter()
  const [logoutLoading, setLogoutLoading] = useState(false)
  const [accountDialogOpen, setAccountDialogOpen] = useState(false)


  const handleLogout = async () => {
    if (logoutLoading) return
    setLogoutLoading(true)
    try {
      await logout()
      router.push("/")
    } catch (error) {
      console.error("Logout error:", error)
      router.push("/")
    } finally {
      setLogoutLoading(false)
    }
  }

  // Don't render if user is not authenticated
  if (!authUser) {
    return null;
  }

  // Get user display info with fallbacks
  const displayName = userProfile?.displayName || authUser.displayName || 'User';
  const userEmail = authUser.email || 'No email';
  
  // Handle avatar with fallbacks
  let userAvatar = userProfile?.photoURL || authUser.photoURL || '';
  
  // If no custom avatar, show initials
  if (!userAvatar) {
    userAvatar = '';
  }
  
  // Generate initials for avatar fallback
  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(word => word.charAt(0))
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <Avatar className="h-8 w-8 rounded-lg">
                {userAvatar ? (
                  <AvatarImage 
                    src={userAvatar} 
                    alt={displayName}
                  />
                ) : null}
                <AvatarFallback className="rounded-lg">{getInitials(displayName)}</AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{displayName}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {userEmail}
                </span>
              </div>
              <MoreVerticalIcon className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-lg bg-white border border-gray-200 shadow-lg"
            side={isMobile ? "bottom" : "right"}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                <Avatar className="h-8 w-8 rounded-lg">
                  {userAvatar ? (
                    <AvatarImage 
                      src={userAvatar} 
                      alt={displayName}
                    />
                  ) : null}
                  <AvatarFallback className="rounded-lg">{getInitials(displayName)}</AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">{displayName}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {userEmail}
                  </span>
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => setAccountDialogOpen(true)}>
                <UserCircleIcon />
                Account
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => router.push('/billing')}>
                <CreditCardIcon />
                Manage Billing
              </DropdownMenuItem>
              <DropdownMenuItem>
                <BellIcon />
                Notifications
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleLogout} disabled={logoutLoading}>
              <LogOutIcon />
              {logoutLoading ? "Logging out..." : "Log out"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
      
      <AccountSettingsDialogTemplate 
        open={accountDialogOpen} 
        onOpenChange={setAccountDialogOpen}
        userEmail={authUser?.email || ''}
        initialData={{
          displayName: userProfile?.displayName || '',
          firstName: userProfile?.firstName || '',
          lastName: userProfile?.lastName || '',
          company: userProfile?.company || '',
          role: userProfile?.role || ''
        }}
        onSubmit={async (data) => {
          try {
            await updateUserProfile(data);
            toast.success('Profile updated successfully!');
            setAccountDialogOpen(false);
          } catch (error) {
            console.error('Error updating profile:', error);
            toast.error('Failed to update profile. Please try again.');
          }
        }}
      />
    </SidebarMenu>
  )
}
