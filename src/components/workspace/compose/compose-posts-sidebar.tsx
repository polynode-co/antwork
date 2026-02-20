'use client'

import React, { useState, useMemo, useCallback } from 'react'
import Image from 'next/image'
import { useTranslations, useLocale } from 'next-intl'
import { FileEdit, Clock, ChevronDown, ChevronRight, Plus, MoreHorizontal, Copy, Trash2 } from 'lucide-react'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { getPlatformLogo } from '@/lib/platform-utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

interface ComposePostsSidebarProps {
  posts: ScheduledPost[]
  selectedPostId: string | null
  onPostSelect: (postId: string) => void
  onNewPost?: () => void
  onClose?: () => void
  onClonePost?: (postId: string) => void
  onDeletePost?: (postId: string) => void
  socialAccounts?: SocialAccount[]
  selectedPostPlatforms?: string[] // Live platform account IDs for the selected post
  currentPostContent?: string // Live content of the current editor (for unsaved new post display)
}

function StatusGroup({
  label,
  icon: Icon,
  iconClassName,
  posts,
  selectedPostId,
  onPostSelect,
  onClonePost,
  onDeletePost,
  t,
  defaultOpen = true,
  resolvePlatforms,
  selectedPostPlatforms,
}: {
  label: string
  icon: React.ElementType
  iconClassName: string
  posts: ScheduledPost[]
  selectedPostId: string | null
  onPostSelect: (postId: string) => void
  onClonePost?: (postId: string) => void
  onDeletePost?: (postId: string) => void
  t: ReturnType<typeof useTranslations>
  defaultOpen?: boolean
  resolvePlatforms: (platformsOrIds: string[]) => string[]
  selectedPostPlatforms?: string[]
}) {
  const [open, setOpen] = useState(defaultOpen)
  const locale = useLocale()

  if (posts.length === 0) return null

  const formatDate = (date: Date) => {
    return date.toLocaleDateString(locale, { month: 'short', day: 'numeric' })
  }

  const hasActions = !!onClonePost || !!onDeletePost

  return (
    <div>
      <button
        onClick={() => setOpen(prev => !prev)}
        className="flex items-center gap-2 w-full px-2 py-1.5 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/50 hover:text-sidebar-foreground/70 transition-colors"
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        <Icon className={`h-3.5 w-3.5 ${iconClassName}`} />
        <span>{label}</span>
        <span className="ml-auto text-[10px] font-medium tabular-nums bg-black/5 dark:bg-white/5 rounded-full px-1.5 py-0.5">
          {posts.length}
        </span>
      </button>
      {open && (
        <div className="mt-1 space-y-0.5 pl-1">
          {posts.map(post => {
            const isSelected = selectedPostId === post.id
            const displayText = post.postFocus || post.content?.text || 'No content'
            const truncated = displayText.length > 72 ? displayText.slice(0, 72) + '...' : displayText

            return (
              <div
                key={post.id}
                onClick={() => onPostSelect(post.id)}
                className={`group flex items-start gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer transition-all duration-150 ${isSelected
                  ? 'bg-palette-navy/10 dark:bg-palette-orange/10'
                  : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.04]'
                  }`}
              >
                {/* Selection indicator */}
                <div
                  className={`mt-1 w-1 h-4 rounded-full flex-shrink-0 transition-all duration-150 ${isSelected
                    ? 'bg-palette-navy dark:bg-palette-orange'
                    : 'bg-transparent group-hover:bg-black/10 dark:group-hover:bg-white/10'
                    }`}
                />
                <div className="flex-1 min-w-0">
                  <p
                    className={`text-xs leading-relaxed transition-colors ${isSelected
                      ? 'text-sidebar-foreground font-medium'
                      : 'text-sidebar-foreground/75 group-hover:text-sidebar-foreground'
                      }`}
                  >
                    {truncated}
                  </p>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="text-[10px] text-sidebar-foreground/40">
                      {formatDate(post.scheduledFor)}
                    </span>
                    {(() => {
                      // For the selected post, use live platforms; otherwise resolve from stored data
                      const rawPlatforms = isSelected && selectedPostPlatforms
                        ? selectedPostPlatforms
                        : post.platforms || []
                      const platformNames = resolvePlatforms(rawPlatforms)
                      if (platformNames.length === 0) return null
                      return (
                        <div className="flex items-center gap-0.5">
                          {platformNames.map(platform => {
                            const logo = getPlatformLogo(platform)
                            if (!logo) return null
                            return (
                              <Image
                                key={platform}
                                src={logo}
                                alt={platform}
                                width={12}
                                height={12}
                                className="opacity-40 group-hover:opacity-60 transition-opacity"
                              />
                            )
                          })}
                        </div>
                      )
                    })()}
                  </div>
                </div>
                {hasActions && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        onClick={(e) => e.stopPropagation()}
                        className="opacity-0 group-hover:opacity-100 transition-opacity duration-150 p-1 rounded-md hover:bg-black/10 dark:hover:bg-white/10 flex-shrink-0 mt-0.5"
                      >
                        <MoreHorizontal className="h-3.5 w-3.5 text-sidebar-foreground/60" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="bottom" align="start" sideOffset={4} className="z-[60] w-36">
                      {onClonePost && (
                        <DropdownMenuItem
                          onClick={(e) => {
                            e.stopPropagation()
                            onClonePost(post.id)
                          }}
                        >
                          <Copy className="h-3.5 w-3.5 mr-2" />
                          {t('clonePost')}
                        </DropdownMenuItem>
                      )}
                      {onDeletePost && (
                        <DropdownMenuItem
                          onClick={(e) => {
                            e.stopPropagation()
                            onDeletePost(post.id)
                          }}
                          className="text-red-600 dark:text-red-400 focus:text-red-600 dark:focus:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5 mr-2" />
                          {t('deletePost')}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function ComposePostsSidebar({ posts, selectedPostId, onPostSelect, onNewPost, onClose, onClonePost, onDeletePost, socialAccounts = [], selectedPostPlatforms, currentPostContent }: ComposePostsSidebarProps) {
  const t = useTranslations('compose.postsPanel')

  // Build a lookup map from account ID -> platform name
  const accountIdToPlatform = useMemo(() => {
    const map = new Map<string, string>()
    socialAccounts.forEach(acc => map.set(acc.id, acc.platform.toLowerCase()))
    return map
  }, [socialAccounts])

  // Resolve an array of platform names or account IDs to unique platform names
  const resolvePlatforms = useCallback((platformsOrIds: string[]): string[] => {
    const seen = new Set<string>()
    const result: string[] = []
    for (const entry of platformsOrIds) {
      // Check if it's an account ID first
      const resolved = accountIdToPlatform.get(entry) || entry.toLowerCase()
      if (!seen.has(resolved)) {
        seen.add(resolved)
        result.push(resolved)
      }
    }
    return result
  }, [accountIdToPlatform])

  // Drafts: most recently edited first
  const drafts = useMemo(() =>
    posts
      .filter(p => p.status === 'draft')
      .sort((a, b) => {
        const aTime = a.updatedAt instanceof Date ? a.updatedAt.getTime() : a.scheduledFor.getTime()
        const bTime = b.updatedAt instanceof Date ? b.updatedAt.getTime() : b.scheduledFor.getTime()
        return bTime - aTime
      }),
    [posts]
  )
  // Scheduled: next upcoming first
  const scheduled = useMemo(() =>
    posts
      .filter(p => p.status === 'scheduled')
      .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime()),
    [posts]
  )

  return (
    <div className="hidden md:flex fixed top-[3.5rem] left-0 z-30 w-[20rem] h-[calc(100vh-3.5rem)] bg-sidebar border-r border-gray-200 dark:border-palette-cream/10 text-sidebar-foreground flex-col overflow-hidden">
      {/* Rail toggle on right edge */}
      {onClose && (
        <button
          onClick={onClose}
          aria-label="Toggle Sidebar"
          className="absolute top-0 right-0 z-20 w-4 h-full translate-x-1/2 cursor-w-resize transition-all after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] hover:after:bg-gray-400 dark:hover:after:bg-palette-cream/30 after:transition-colors"
        />
      )}

      <div className="relative z-10 flex flex-col h-full min-h-0 pl-5 pt-5 pb-5 pr-1">
        {/* Header */}
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-bold text-sidebar-foreground">{t('title')}</h2>
          <div className="flex items-center gap-2">
            <span className="text-xs text-sidebar-foreground/40 tabular-nums">{posts.length + (selectedPostId ? 0 : 1)}</span>
          </div>
        </div>

        {/* New Post button */}
        {onNewPost && (
          <button
            onClick={onNewPost}
            className="mb-3 flex items-center gap-2 w-full px-3 py-2 rounded-lg text-sm font-medium bg-palette-navy dark:bg-palette-orange text-white hover:bg-palette-navy/90 dark:hover:bg-palette-orange/90 transition-colors"
          >
            <Plus className="h-4 w-4" />
            {t('newPost')}
          </button>
        )}

        {/* Posts grouped by status */}
        <div className="flex-1 overflow-y-auto min-h-0 space-y-4 compose-sidebar-scrollbar">
          {/* Current unsaved post entry — always visible when editing a new post */}
          {!selectedPostId && (
            <div>
              <button
                className="flex items-center gap-2 w-full px-2 py-1.5 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/50"
              >
                <ChevronDown className="h-3 w-3" />
                <FileEdit className="h-3.5 w-3.5 text-blue-500 dark:text-blue-400" />
                <span>{t('currentPost')}</span>
              </button>
              <div className="mt-1 space-y-0.5 pl-1">
                <div
                  className="group flex items-start gap-2.5 rounded-lg px-2.5 py-2 transition-all duration-150 bg-palette-navy/10 dark:bg-palette-orange/10"
                >
                  <div className="mt-1 w-1 h-4 rounded-full flex-shrink-0 bg-palette-navy dark:bg-palette-orange" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs leading-relaxed text-sidebar-foreground font-medium">
                      {currentPostContent && currentPostContent.length > 0
                        ? currentPostContent.length > 72
                          ? currentPostContent.slice(0, 72) + '...'
                          : currentPostContent
                        : t('newPost')}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
          <StatusGroup
            label={t('drafts')}
            icon={FileEdit}
            iconClassName="text-blue-500 dark:text-blue-400"
            posts={drafts}
            selectedPostId={selectedPostId}
            onPostSelect={onPostSelect}
            onClonePost={onClonePost}
            onDeletePost={onDeletePost}
            t={t}
            defaultOpen={true}
            resolvePlatforms={resolvePlatforms}
            selectedPostPlatforms={selectedPostPlatforms}
          />
          <StatusGroup
            label={t('scheduled')}
            icon={Clock}
            iconClassName="text-amber-500 dark:text-amber-400"
            posts={scheduled}
            selectedPostId={selectedPostId}
            onPostSelect={onPostSelect}
            onClonePost={onClonePost}
            onDeletePost={onDeletePost}
            t={t}
            defaultOpen={scheduled.length <= 8}
            resolvePlatforms={resolvePlatforms}
            selectedPostPlatforms={selectedPostPlatforms}
          />
        </div>

        {/* Footer summary */}
        <div className="mt-auto pt-3 border-t border-gray-200/60 dark:border-sidebar-border/60 flex-shrink-0">
          <div className="flex items-center gap-4 text-[11px] text-sidebar-foreground/45">
            <span className="flex items-center gap-1">
              <FileEdit className="h-3 w-3 text-blue-500/60" />
              {drafts.length} {t('drafts').toLowerCase()}
            </span>
            <span className="flex items-center gap-1">
              <Clock className="h-3 w-3 text-amber-500/60" />
              {scheduled.length} {t('scheduled').toLowerCase()}
            </span>
          </div>
        </div>
      </div>

      <style dangerouslySetInnerHTML={{
        __html: `
        .compose-sidebar-scrollbar {
          scrollbar-width: thin;
          scrollbar-color: rgba(0, 0, 0, 0.1) transparent;
        }
        .dark .compose-sidebar-scrollbar {
          scrollbar-color: rgba(255, 255, 255, 0.1) transparent;
        }
        .compose-sidebar-scrollbar::-webkit-scrollbar { width: 3px; }
        .compose-sidebar-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .compose-sidebar-scrollbar::-webkit-scrollbar-thumb {
          background-color: rgba(0, 0, 0, 0.1);
          border-radius: 2px;
        }
        .compose-sidebar-scrollbar::-webkit-scrollbar-thumb:hover {
          background-color: rgba(0, 0, 0, 0.2);
        }
        .dark .compose-sidebar-scrollbar::-webkit-scrollbar-thumb {
          background-color: rgba(255, 255, 255, 0.1);
        }
        .dark .compose-sidebar-scrollbar::-webkit-scrollbar-thumb:hover {
          background-color: rgba(255, 255, 255, 0.2);
        }
      `}} />
    </div>
  )
}
