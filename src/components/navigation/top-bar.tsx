'use client'

import * as React from 'react'
import Image from 'next/image'
import { useRouter } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { LogOut, CreditCard, Settings } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn, getInitials } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-context'
import { UserSettingsModal } from '@/components/settings/user-settings-modal'
import { useConnectedClientsPolling, InstallModal } from '@/components/onboarding/install-panel'
import { MCP_CLIENTS, McpClientMeta, matchMcpClient } from '@/lib/mcp-install'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'


export function UserMenu() {
  const router = useRouter()
  const tNav = useTranslations('navigation')
  const { user, userProfile, logout } = useAuth()
  const [logoutLoading, setLogoutLoading] = React.useState(false)
  const [settingsOpen, setSettingsOpen] = React.useState(false)

  if (!user) return null

  const displayName = userProfile?.displayName || user.displayName || 'User'
  const userEmail = user.email || ''
  const avatarUrl = userProfile?.photoURL || user.photoURL || ''

  const handleLogout = async () => {
    if (logoutLoading) return
    setLogoutLoading(true)
    try {
      await logout()
      router.push('/')
    } catch {
      // error-reporting: log-only — navigating home regardless; the session is
      // cleared server-side on the next request.
      router.push('/')
    } finally {
      setLogoutLoading(false)
    }
  }

  // Hover lands on #F0ECE3 rather than #FAF7F1 so items still read as distinct
  // from the identity block above them, which now uses #FAF7F1 itself. The icon
  // picks up the orange accent on hover to match the rest of the app.
  const itemClasses =
    'cursor-pointer rounded-none px-3 py-2.5 gap-2.5 font-sans text-[13px] text-[#1A1A1A] focus:bg-[#F0ECE3] hover:bg-[#F0ECE3] transition-colors [&_svg]:size-3.5 [&_svg]:text-[#6B6B6B] [&_svg]:transition-colors [&_svg]:hover:text-[#FF6D1F] [&_svg]:focus:text-[#FF6D1F]'

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={displayName}
            className="flex items-center justify-center w-9 h-9 rounded-full overflow-hidden border border-[#E5E2DC] hover:border-[#C4BFB6] transition-colors"
          >
            <Avatar className="w-full h-full rounded-full">
              {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
              <AvatarFallback className="rounded-full bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[11px] font-semibold">
                {getInitials(displayName)}
              </AvatarFallback>
            </Avatar>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={6}
          className="w-64 rounded-none border-[1.5px] border-[#1A1A1A] bg-[#FDFCF9] p-0 shadow-[0_3px_0_0_#525252] overflow-hidden"
        >
          {/* Accent strip — same device the destructive dialogs use, in brand
              orange. Gives the panel an edge instead of a plain rectangle. */}
          <div aria-hidden className="h-[2px] w-full bg-[#FF6D1F]" />
          <DropdownMenuLabel className="p-0 font-normal">
            <div className="flex items-center gap-2.5 px-3 py-3 border-b border-[#E5E2DC] bg-[#FAF7F1]">
              <Avatar className="h-9 w-9 border border-[#E5E2DC]">
                {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
                <AvatarFallback className="bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[10px] font-semibold">
                  {getInitials(displayName)}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0 leading-tight">
                <div className="truncate font-sans text-[13px] font-semibold text-[#1A1A1A]">
                  {displayName}
                </div>
                {userEmail && (
                  <div className="truncate font-sans text-[11px] text-[#777777]">{userEmail}</div>
                )}
              </div>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuGroup className="py-1.5">
            <DropdownMenuItem onClick={() => setSettingsOpen(true)} className={itemClasses}>
              <Settings />
              {tNav('settings')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => router.push('/billing')} className={itemClasses}>
              <CreditCard />
              {tNav('billing')}
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator className="bg-[#E5E2DC] my-0" />
          <DropdownMenuItem
            onClick={handleLogout}
            disabled={logoutLoading}
            className={cn(
              itemClasses,
              'my-1.5 hover:!text-[#B91C1C] focus:!text-[#B91C1C] [&_svg]:hover:!text-[#B91C1C] [&_svg]:focus:!text-[#B91C1C]'
            )}
          >
            <LogOut />
            {logoutLoading ? tNav('loggingOut') : tNav('signOut')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <UserSettingsModal open={settingsOpen} onOpenChange={setSettingsOpen} />
    </>
  )
}

function AiClientsTrail() {
  const connected = useConnectedClientsPolling('authenticated')
  const [openClient, setOpenClient] = React.useState<McpClientMeta | null>(null)

  // Build a Set of connected client ids (deduped by id — multiple sessions
  // on the same host collapse to one entry).
  const connectedIds = React.useMemo(() => {
    const ids = new Set<string>()
    if (!connected) return ids
    for (const c of connected) {
      if (c.clientName?.toLowerCase() === 'mcp cli proxy') continue
      const meta = matchMcpClient(c.clientName)
      if (meta) ids.add(meta.id)
    }
    return ids
  }, [connected])

  return (
    <>
      <div className="hidden md:flex items-center gap-2">
        {MCP_CLIENTS.map((client) => {
          const isConnected = connectedIds.has(client.id)
          return (
            <Tooltip key={client.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => setOpenClient(client)}
                  aria-label={`${client.name} — ${isConnected ? 'connected' : 'install'}`}
                  className={cn(
                    'relative flex items-center justify-center w-8 h-8 rounded-full cursor-pointer transition-all',
                    isConnected
                      ? 'bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#1A1A1A]'
                      : 'bg-[#FAF7F1] border border-[#E5E2DC] hover:border-[#1A1A1A] hover:bg-[#FDFCF9]'
                  )}
                >
                  <Image
                    src={client.logo}
                    alt={client.name}
                    width={18}
                    height={18}
                    className={cn(
                      'object-contain transition-all',
                      client.invert && 'brightness-0',
                      isConnected ? '' : 'grayscale opacity-40'
                    )}
                    unoptimized
                  />
                  {isConnected && (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#16A34A] border-2 border-[#FDFCF9]"
                    />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent
                side="bottom"
                className="bg-[#1A1A1A] text-[#FDFCF9] border-[#1A1A1A] font-sans text-[11px]"
              >
                {client.name} {isConnected ? '· connected' : '· click to install'}
              </TooltipContent>
            </Tooltip>
          )
        })}
      </div>
      {openClient && (
        <InstallModal client={openClient} onClose={() => setOpenClient(null)} />
      )}
    </>
  )
}

export function TopBar() {
  return (
    // Hidden below md: on a phone this bar was a ~56px empty strip, since the
    // MCP client trail inside it is already `hidden md:flex`. The account menu
    // it carried moves into the workspace layout's mobile bar, so nothing is
    // lost — see workspace/[workspaceId]/layout.tsx.
    <header className="hidden md:flex items-center justify-end gap-4 px-4 md:px-6 h-14 bg-[#F0ECE3]">
      <AiClientsTrail />
    </header>
  )
}
