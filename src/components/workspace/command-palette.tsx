'use client'

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PostDetailsModal } from '@/components/posts/dialogs/post-details-modal'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import {
  FileText, 
  CheckCircle2,
  Clock,
  XCircle,
  Loader2
} from 'lucide-react'
import Image from 'next/image'
import { db } from '@/lib/firebase'
import { collection, query, where, limit, getDocs } from 'firebase/firestore'
import { ScheduledPost } from '@/types/database'
import { getPlatformLogo } from '@/lib/platform-utils'

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  searchQuery: string
  onSearchQueryChange: (query: string) => void
  trigger: React.ReactNode
}

export function CommandPalette({
  open,
  onOpenChange,
  searchQuery,
  onSearchQueryChange,
  trigger
}: CommandPaletteProps) {
  const t = useTranslations('commandPalette')
  const { currentWorkspace } = useWorkspace()
  const { user } = useAuth() // eslint-disable-line @typescript-eslint/no-unused-vars
  const { socialAccounts } = useSocialAccounts()
  const [loading, setLoading] = useState(false)
  const [triggerWidth, setTriggerWidth] = useState<number | undefined>(undefined)
  const triggerRef = useRef<HTMLDivElement>(null)
  const [posts, setPosts] = useState<ScheduledPost[]>([])
  const [selectedPost, setSelectedPost] = useState<ScheduledPost | null>(null)
  const [postDetailsOpen, setPostDetailsOpen] = useState(false)

  // Measure trigger width
  useEffect(() => {
    if (triggerRef.current) {
      const width = triggerRef.current.offsetWidth
      setTriggerWidth(width)
    }
  }, [open])

  const loadPosts = useCallback(async () => {
    if (!currentWorkspace) return

    try {
      const postsRef = collection(db, 'posts')
      // Query without orderBy to avoid index requirement - we'll sort client-side
      const q = query(
        postsRef,
        where('workspaceId', '==', currentWorkspace.id),
        limit(50)
      )
      const snapshot = await getDocs(q)
      const postsList = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
      })) as ScheduledPost[]
      
      // Sort by scheduledFor client-side (most recent first)
      postsList.sort((a, b) => {
        const dateA = a.scheduledFor ? new Date(a.scheduledFor).getTime() : 0
        const dateB = b.scheduledFor ? new Date(b.scheduledFor).getTime() : 0
        return dateB - dateA
      })
      
      setPosts(postsList)
    } catch (error) {
      console.error('Error loading posts:', error)
      setPosts([])
    }
  }, [currentWorkspace])

  // Load data when palette opens
  useEffect(() => {
    if (open && currentWorkspace) {
      setLoading(true)
      loadPosts().finally(() => {
        setLoading(false)
      })
    }
  }, [open, currentWorkspace, loadPosts])

  // Filter results based on search query
  const filteredPosts = useMemo(() => {
    const result = !searchQuery.trim() ? posts.slice(0, 10) : posts.filter(post => 
      post.content?.text?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      post.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      post.campaignId?.toLowerCase().includes(searchQuery.toLowerCase())
    );
    return result;
  }, [posts, searchQuery])

  const handlePostClick = useCallback((post: ScheduledPost) => {
    setSelectedPost(post)
    setPostDetailsOpen(true)
    onOpenChange(false)
    onSearchQueryChange('')
  }, [onOpenChange, onSearchQueryChange])

  const getPostStatusIcon = (post: ScheduledPost) => {
    if (post.status === 'published') {
      return <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400" />
    } else if (post.status === 'scheduled') {
      return <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400" />
    } else if (post.status === 'failed') {
      return <XCircle className="h-4 w-4 text-red-600 dark:text-red-400" />
    }
    return <FileText className="h-4 w-4 text-gray-400 dark:text-palette-cream/50" />
  }

  const getPostPreview = (post: ScheduledPost) => {
    const text = post.content?.text || ''
    return text.length > 60 ? text.substring(0, 60) + '...' : text || t('noContent')
  }

  const getPostPlatformNames = useCallback((post: ScheduledPost): string[] => {
    if (!post.platforms || post.platforms.length === 0) return []
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']
    const platforms = new Set<string>()
    for (const platformOrId of post.platforms) {
      if (supportedPlatforms.includes(platformOrId)) {
        platforms.add(platformOrId)
      } else {
        const account = socialAccounts.find(acc => acc.id === platformOrId)
        if (account) platforms.add(account.platform)
      }
    }
    return Array.from(platforms)
  }, [socialAccounts])

  const hasResults = filteredPosts.length > 0
  


  return (
    <>
      <Popover open={open} onOpenChange={(newOpen) => {
        onOpenChange(newOpen);
      }}>
      <PopoverTrigger asChild>
        <div ref={triggerRef} className="w-full">
          {trigger}
        </div>
      </PopoverTrigger>
      <PopoverContent 
        className="p-0 bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10" 
        style={{ width: triggerWidth ? `${triggerWidth}px` : '100%' }}
        align="start"
        side="bottom"
        sideOffset={8}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => {
          // Don't close if clicking on the search input
          const target = e.target as HTMLElement
          if (target.closest('input[type="search"]')) {
            e.preventDefault()
          }
        }}
      >
        <Command className="rounded-lg border-none bg-transparent" shouldFilter={false}>
          <CommandList className="max-h-[400px] mention-dropdown-scrollbar">
            {loading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="h-6 w-6 animate-spin text-gray-400 dark:text-palette-cream/50" />
              </div>
            ) : (
              <>
                {!loading && !hasResults && (
                  <CommandEmpty className="text-gray-600 dark:text-palette-cream/70">
                    {searchQuery.trim() ? t('noResults') : t('startTyping')}
                  </CommandEmpty>
                )}

                {/* Posts */}
                {filteredPosts.length > 0 && (
                  <>
                    <CommandGroup heading={t('posts')}>
                      {filteredPosts.map((post) => (
                        <CommandItem
                          key={post.id}
                          value={`post-${post.content?.text || ''}-${post.id}`}
                          onSelect={() => handlePostClick(post)}
                        >
                          {getPostStatusIcon(post)}
                          <div className="ml-2 flex flex-col flex-1 overflow-hidden">
                            <span className="text-sm truncate text-gray-900 dark:text-palette-cream">{getPostPreview(post)}</span>
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs text-gray-500 dark:text-palette-cream/70">
                                {post.status === 'scheduled' && post.scheduledFor
                                  ? t('scheduledFor', { date: new Date(post.scheduledFor).toLocaleDateString() })
                                  : t(`status.${post.status}`)}
                              </span>
                              {getPostPlatformNames(post).length > 0 && (
                                <div className="flex items-center gap-0.5 ml-1">
                                  {getPostPlatformNames(post).map(platform => {
                                    const logo = getPlatformLogo(platform)
                                    return logo ? (
                                      <Image
                                        key={platform}
                                        src={logo}
                                        alt={platform}
                                        width={12}
                                        height={12}
                                        className="object-contain opacity-60"
                                      />
                                    ) : null
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </>
                )}
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>

    <PostDetailsModal
      post={selectedPost}
      campaign={undefined}
      socialAccounts={socialAccounts}
      open={postDetailsOpen}
      onOpenChange={setPostDetailsOpen}
      onUpdate={async () => {
        // Reload posts after update
        await loadPosts()
      }}
    />
    </>
  )
}
