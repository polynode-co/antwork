'use client'

import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useTranslations } from 'next-intl'
import { ArrowRight, Crown, CreditCard, Settings, LogOut, Sparkles } from 'lucide-react'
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
import { CommandPalette } from '@/components/workspace/command-palette'
import { cn } from '@/components/ui/utils'

/**
 * Slim cream header for the AI-first workspace. The original (542 lines) carried
 * a horizontal nav, search bar, notifications, theme toggle, team modal, and
 * support modal. Sidebar now owns navigation; the rest were noise that diluted
 * the calm "inspector" tone. This header just frames the workspace: a free-trial
 * pill, the primary "Open your AI" CTA, and a user avatar dropdown.
 */
export function WorkspaceHeader() {
  const tNav = useTranslations('navigation')
  const router = useRouter()
  const { currentWorkspace } = useWorkspace()
  const { user, userProfile, logout } = useAuth()
  const [logoutLoading, setLogoutLoading] = useState(false)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  // Cmd/Ctrl+K opens the command palette — kept as a power-user shortcut now
  // that the visible search input is gone.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setCommandPaletteOpen((open) => !open)
      }
      if (e.key === 'Escape' && commandPaletteOpen) {
        setCommandPaletteOpen(false)
        setSearchQuery('')
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [commandPaletteOpen])

  const handleLogout = async () => {
    setLogoutLoading(true)
    try {
      await logout()
      router.push('/login')
    } finally {
      setLogoutLoading(false)
    }
  }

  const displayName = userProfile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'You'
  const userEmail = user?.email || ''
  const userAvatar = userProfile?.photoURL || user?.photoURL || undefined
  const getInitials = (name: string) => {
    const parts = name.trim().split(/\s+/)
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase()
    return name.slice(0, 2).toUpperCase()
  }

  return (
    <>
      <header className="sticky top-0 z-40 w-full bg-[#FDFCF9]/95 backdrop-blur-md border-b border-[#E5E2DC]">
        <div className="flex h-14 items-center justify-end gap-3 px-6 md:px-10">
          {/* Trial pill */}
          <TrialPill />

          {/* Primary CTA — pulls users back into the AI as the main verb */}
          <button
            onClick={() => router.push('/#install')}
            className="hidden sm:inline-flex items-center gap-2 px-4 py-2 bg-[#FF6D1F] text-[#1A1A1A] font-sans text-[13px] font-semibold hover:bg-[#FF6D1F]/90 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Open your AI
            <ArrowRight className="w-3 h-3" />
          </button>

          {/* User menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center justify-center h-8 w-8 hover:bg-[#1A1A1A]/[0.04] transition-colors">
                <Avatar className="h-7 w-7 rounded-full">
                  {userAvatar ? <AvatarImage src={userAvatar} alt={displayName} /> : null}
                  <AvatarFallback className="rounded-full text-xs bg-[#1A1A1A] text-[#FDFCF9]">
                    {getInitials(displayName)}
                  </AvatarFallback>
                </Avatar>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              className="w-56 bg-[#FDFCF9] border-[#E5E2DC]"
              align="end"
              sideOffset={8}
            >
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-2 py-2 text-left text-sm">
                  <Avatar className="h-8 w-8 rounded-full">
                    {userAvatar ? <AvatarImage src={userAvatar} alt={displayName} /> : null}
                    <AvatarFallback className="rounded-full bg-[#1A1A1A] text-[#FDFCF9]">
                      {getInitials(displayName)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="grid flex-1 text-left text-sm leading-tight min-w-0">
                    <span className="truncate font-sans font-semibold text-[#1A1A1A]">
                      {displayName}
                    </span>
                    <span className="truncate text-xs text-[#777777]">{userEmail}</span>
                  </div>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator className="bg-[#E5E2DC]" />
              <DropdownMenuGroup>
                <DropdownMenuItem
                  onClick={() => router.push('/billing')}
                  className="cursor-pointer font-sans text-[13px] text-[#1A1A1A] focus:bg-[#FAF7F1]"
                >
                  <CreditCard className="w-4 h-4 mr-2" />
                  {tNav('billing')}
                </DropdownMenuItem>
                {currentWorkspace && (
                  <DropdownMenuItem
                    onClick={() => router.push(`/workspace/${currentWorkspace.id}/settings`)}
                    className="cursor-pointer font-sans text-[13px] text-[#1A1A1A] focus:bg-[#FAF7F1]"
                  >
                    <Settings className="w-4 h-4 mr-2" />
                    {tNav('settings')}
                  </DropdownMenuItem>
                )}
              </DropdownMenuGroup>
              <DropdownMenuSeparator className="bg-[#E5E2DC]" />
              <DropdownMenuItem
                onClick={handleLogout}
                disabled={logoutLoading}
                className="cursor-pointer font-sans text-[13px] text-[#DC2626] focus:bg-[#FEE2E2] focus:text-[#DC2626]"
              >
                <LogOut className="w-4 h-4 mr-2" />
                {logoutLoading ? tNav('loggingOut') : tNav('signOut')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Command palette — mounted but only opens via Cmd+K. The visible search
          input was dropped; the palette doesn't need a visible trigger. */}
      <CommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        trigger={null}
      />
    </>
  )
}

/* ------------------------------- Trial pill ------------------------------ */

function TrialPill() {
  const { user } = useAuth()
  const router = useRouter()
  const [trialData, setTrialData] = useState<{ isTrialing: boolean; trialEnd: string | null } | null>(null)

  useEffect(() => {
    if (!user) return
    let cancelled = false
    const fetchTrial = async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch('/api/user/usage', {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok || cancelled) return
        const data = await res.json()
        if (cancelled) return
        setTrialData({
          isTrialing: data.subscriptionStatus === 'trialing',
          trialEnd: data.trialEnd || null,
        })
      } catch {
        /* silent — pill just doesn't render */
      }
    }
    fetchTrial()
    return () => {
      cancelled = true
    }
  }, [user])

  if (!trialData?.isTrialing || !trialData.trialEnd) return null

  const daysLeft = Math.max(
    0,
    Math.ceil((new Date(trialData.trialEnd).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
  )
  const isExpired = daysLeft === 0

  return (
    <button
      onClick={() => router.push('/billing')}
      className={cn(
        'hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 font-sans text-[12px] font-semibold transition-colors',
        isExpired
          ? 'bg-[#FEE2E2] text-[#DC2626] hover:bg-[#FCA5A5]/40 border border-[#FCA5A5]'
          : 'bg-[#FFF7F2] text-[#FF6D1F] hover:bg-[#FFE8D9] border border-[#F7D6C1]'
      )}
    >
      <Crown className="h-3 w-3" />
      <span>{isExpired ? 'Trial expired' : `${daysLeft}d left`}</span>
    </button>
  )
}
