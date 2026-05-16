'use client'

import * as React from 'react'
import Image from 'next/image'
import { useRouter } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import {
  Check,
  ChevronDown,
  LogOut,
  CreditCard,
  Settings,
  Plus,
} from 'lucide-react'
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
import { cn } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { getImageUrl } from '@/lib/image-utils'
import { UserSettingsModal } from '@/components/settings/user-settings-modal'
import { useConnectedClientsPolling, InstallModal } from '@/components/onboarding/install-panel'
import { MCP_CLIENTS, McpClientMeta, matchMcpClient } from '@/lib/mcp-install'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

const getInitials = (name: string) =>
  name
    .split(' ')
    .map((w) => w.charAt(0))
    .join('')
    .toUpperCase()
    .slice(0, 2)

function WorkspaceSwitcher() {
  const router = useRouter()
  const { currentWorkspace, workspaces, setCurrentWorkspace } = useWorkspace()

  if (!currentWorkspace) return null

  // Solofounders with a single workspace never see a switcher — just the name.
  const hasMultiple = workspaces.length > 1
  const currentLogo = currentWorkspace.logoUrl ?? null
  const currentInitial = currentWorkspace.name.charAt(0).toUpperCase()

  if (!hasMultiple) {
    return (
      <div className="flex items-center gap-2 px-2 py-1">
        <WorkspaceAvatar logo={currentLogo} initial={currentInitial} size={26} />
        <span className="font-playfair text-[15px] font-semibold text-[#1A1A1A] truncate max-w-[180px]">
          {currentWorkspace.name}
        </span>
      </div>
    )
  }

  const handleSelect = async (ws: typeof workspaces[0]) => {
    await setCurrentWorkspace(ws)
    router.push(`/workspace/${ws.id}/dashboard`)
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-2 px-2 py-1 hover:bg-[#FAF7F1] transition-colors"
        >
          <WorkspaceAvatar logo={currentLogo} initial={currentInitial} size={26} />
          <span className="font-playfair text-[15px] font-semibold text-[#1A1A1A] truncate max-w-[180px]">
            {currentWorkspace.name}
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-[#777777]" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={6}
        className="w-72 rounded-none border border-[#E5E2DC] bg-[#FDFCF9] p-0 shadow-[0_18px_50px_-12px_rgba(26,26,26,0.18)]"
      >
        <DropdownMenuLabel className="font-sans text-[10px] font-bold tracking-[0.2em] uppercase text-[#777777] px-3 py-2.5 border-b border-[#E5E2DC]">
          Workspaces
        </DropdownMenuLabel>
        <DropdownMenuGroup className="py-1 max-h-[320px] overflow-y-auto">
          {workspaces.map((ws) => {
            const isActive = ws.id === currentWorkspace.id
            return (
              <DropdownMenuItem
                key={ws.id}
                onClick={() => handleSelect(ws)}
                className="cursor-pointer rounded-none px-3 py-2.5 gap-2.5 focus:bg-[#FAF7F1] hover:bg-[#FAF7F1]"
              >
                <WorkspaceAvatar
                  logo={ws.logoUrl ?? null}
                  initial={ws.name.charAt(0).toUpperCase()}
                  size={24}
                />
                <span className="flex-1 font-sans text-[13px] font-medium text-[#1A1A1A] truncate">
                  {ws.name}
                </span>
                {isActive && <Check className="w-3.5 h-3.5 text-[#FF6D1F]" strokeWidth={3} />}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuGroup>
        <DropdownMenuSeparator className="bg-[#E5E2DC] my-0" />
        <DropdownMenuItem
          onClick={() => router.push('/workspace/new')}
          className="cursor-pointer rounded-none px-3 py-2.5 gap-2 focus:bg-[#FAF7F1] hover:bg-[#FAF7F1]"
        >
          <Plus className="w-3.5 h-3.5 text-[#777777]" />
          <span className="font-sans text-[13px] font-medium text-[#1A1A1A]">
            Create workspace
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function WorkspaceAvatar({
  logo,
  initial,
  size,
}: {
  logo: string | null
  initial: string
  size: number
}) {
  const dim = `${size}px`
  return (
    <div
      className="flex items-center justify-center bg-[#FDFCF9] border border-[#E5E2DC] overflow-hidden shrink-0"
      style={{ width: dim, height: dim }}
    >
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={getImageUrl(logo)}
          alt={initial}
          className="w-full h-full object-contain p-0.5"
          referrerPolicy="no-referrer"
        />
      ) : (
        <span className="font-playfair font-bold text-[#FF6D1F]" style={{ fontSize: size * 0.5 }}>
          {initial}
        </span>
      )}
    </div>
  )
}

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
      router.push('/')
    } finally {
      setLogoutLoading(false)
    }
  }

  const itemClasses =
    'cursor-pointer rounded-none px-3 py-2.5 gap-2.5 font-sans text-[13px] text-[#1A1A1A] focus:bg-[#FAF7F1] hover:bg-[#FAF7F1] [&_svg]:size-3.5 [&_svg]:text-[#6B6B6B]'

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
          className="w-64 rounded-none border border-[#E5E2DC] bg-[#FDFCF9] p-0 shadow-[0_18px_50px_-12px_rgba(26,26,26,0.18)]"
        >
          <DropdownMenuLabel className="p-0 font-normal">
            <div className="flex items-center gap-2.5 px-3 py-3 border-b border-[#E5E2DC]">
              <Avatar className="h-8 w-8 border border-[#E5E2DC]">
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
    <header className="flex items-center justify-end gap-4 px-4 md:px-6 h-14 bg-[#F0ECE3]">
      <AiClientsTrail />
    </header>
  )
}
