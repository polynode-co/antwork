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
  icon?: React.ElementType
  iconClassName?: string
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
        className="flex items-center gap-2 w-full px-4 py-1.5 text-[11px] font-medium uppercase tracking-wider text-gray-400 dark:text-palette-cream/40 hover:text-gray-600 dark:hover:text-palette-cream/60 transition-colors"
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        <span>{label}</span>
        <span className="ml-auto text-[10px] tabular-nums">{posts.length}</span>
      </button>
      {open && (
        <div className="space-y-px px-1">
          {posts.map(post => {
            const isSelected = selectedPostId === post.id
            const displayText = post.postFocus || post.content?.text || 'No content'
            const truncated = displayText.length > 40 ? displayText.slice(0, 40) + '...' : displayText

            return (
              <div
                key={post.id}
                onClick={() => onPostSelect(post.id)}
                className={`group flex items-center gap-2 px-3 py-2 cursor-pointer transition-all ${isSelected
                  ? 'bg-gray-50 dark:bg-palette-cream/5'
                  : 'hover:bg-gray-50 dark:hover:bg-palette-cream/5'
                  }`}
              >
                <div
                  className={`w-[3px] h-5 rounded-full flex-shrink-0 transition-all ${isSelected
                    ? 'bg-palette-orange'
                    : 'bg-transparent'
                    }`}
                />
                <div className="flex-1 min-w-0">
                  <p className={`text-[13px] truncate ${isSelected ? 'text-gray-900 dark:text-palette-cream font-medium' : 'text-gray-500 dark:text-palette-cream/60'}`}>
                    {truncated}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-gray-400 dark:text-palette-cream/30">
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
    <div className="hidden md:flex fixed top-[3.5rem] left-0 z-30 w-[13rem] h-[calc(100vh-3.5rem)] bg-white dark:bg-palette-dark border-r border-gray-200 dark:border-palette-cream/10 text-gray-900 dark:text-palette-cream flex-col overflow-hidden">
      {/* Rail toggle on right edge */}
      {onClose && (
        <button
          onClick={onClose}
          aria-label="Toggle Sidebar"
          className="absolute top-0 right-0 z-20 w-4 h-full translate-x-1/2 cursor-w-resize transition-all after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] hover:after:bg-gray-400 dark:hover:after:bg-palette-cream/30 after:transition-colors"
        />
      )}

      <div className="relative z-10 flex flex-col h-full min-h-0 px-0 pt-4 pb-4">
        {/* Header */}
        <div className="mb-3 px-4 flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-gray-900 dark:text-palette-cream">{t('title')}</h2>
          <span className="text-[11px] text-gray-400 dark:text-palette-cream/40 tabular-nums">{posts.length + (selectedPostId ? 0 : 1)}</span>
        </div>

        {/* New Post button */}
        {onNewPost && (
          <button
            onClick={onNewPost}
            className="mb-3 mx-3 flex items-center justify-center gap-1.5 w-[calc(100%-1.5rem)] px-3 py-2 text-[13px] font-medium bg-palette-orange text-white hover:bg-palette-orange/90 transition-colors"
          >
            <Plus className="h-4 w-4" />
            {t('newPost')}
          </button>
        )}

        {/* Posts grouped by status */}
        <div className="flex-1 overflow-y-auto min-h-0 space-y-2 compose-sidebar-scrollbar">
          {/* Current unsaved post entry — always visible when editing a new post */}
          {!selectedPostId && (
            <div className="px-1">
              <div className="flex items-center gap-2 px-3 py-2.5 bg-gray-50 dark:bg-palette-cream/5 transition-all">
                <div className="w-[3px] h-5 rounded-full flex-shrink-0 bg-palette-orange" />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium text-gray-900 dark:text-palette-cream truncate">
                    {currentPostContent && currentPostContent.length > 0
                      ? currentPostContent.length > 40
                        ? currentPostContent.slice(0, 40) + '...'
                        : currentPostContent
                      : t('newPost')}
                  </p>
                  <p className="text-[11px] text-gray-400 dark:text-palette-cream/40">{t('currentPost')}</p>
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
        <div className="mt-auto pt-2 border-t border-gray-200 dark:border-palette-cream/10 flex-shrink-0 px-4">
          <div className="flex items-center gap-3 text-[11px] text-gray-400 dark:text-palette-cream/40">
            <span>{drafts.length} {t('drafts').toLowerCase()}</span>
            <span>{scheduled.length} {t('scheduled').toLowerCase()}</span>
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
