'use client'

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PostDetailsModal } from '@/components/posts/dialogs/post-details-modal'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import {
  FileText, 
  Megaphone, 
  CheckCircle2,
  Clock,
  XCircle,
  Loader2
} from 'lucide-react'
import { db } from '@/lib/firebase'
import { collection, query, where, orderBy, limit, getDocs } from 'firebase/firestore'
import { Campaign, ScheduledPost } from '@/types/database'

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
  const router = useRouter()
  const t = useTranslations('commandPalette')
  const { currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const [loading, setLoading] = useState(false)
  const [triggerWidth, setTriggerWidth] = useState<number | undefined>(undefined)
  const triggerRef = useRef<HTMLDivElement>(null)
  const [posts, setPosts] = useState<ScheduledPost[]>([])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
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

  const loadCampaigns = useCallback(async () => {
    if (!currentWorkspace || !user?.uid) return

    try {
      const campaignsRef = collection(db, 'campaigns')
      const q = query(
        campaignsRef,
        where('workspaceId', '==', currentWorkspace.id),
        where('members', 'array-contains', user.uid),
        orderBy('createdAt', 'desc'),
        limit(50)
      )
      const snapshot = await getDocs(q)
      const campaignsList = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
      })) as Campaign[]
      setCampaigns(campaignsList)
    } catch (error) {
      console.error('Error loading campaigns:', error)
      setCampaigns([])
    }
  }, [currentWorkspace, user?.uid])


  // Load data when palette opens
  useEffect(() => {
    if (open && currentWorkspace) {
      setLoading(true)
      Promise.all([
        loadPosts(),
        loadCampaigns()
      ]).finally(() => {
        setLoading(false)
      })
    }
  }, [open, currentWorkspace, loadPosts, loadCampaigns])

  // Filter results based on search query
  const filteredCampaigns = useMemo(() => {
    const result = !searchQuery.trim() ? campaigns.slice(0, 10) : campaigns.filter(campaign => 
      campaign.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      campaign.description?.toLowerCase().includes(searchQuery.toLowerCase())
    );
    return result;
  }, [campaigns, searchQuery])

  const filteredPosts = useMemo(() => {
    const result = !searchQuery.trim() ? posts.slice(0, 10) : posts.filter(post => 
      post.content?.text?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      post.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      post.campaignId?.toLowerCase().includes(searchQuery.toLowerCase())
    );
    return result;
  }, [posts, searchQuery])

  const handleSelect = useCallback((callback: () => void) => {
    onOpenChange(false)
    onSearchQueryChange('')
    callback()
  }, [onOpenChange, onSearchQueryChange])

  const handlePostClick = useCallback((post: ScheduledPost) => {
    setSelectedPost(post)
    setPostDetailsOpen(true)
    onOpenChange(false)
  }, [onOpenChange])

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

  const getCampaignPreview = (campaign: Campaign) => {
    return campaign.description && campaign.description.length > 60
      ? campaign.description.substring(0, 60) + '...'
      : campaign.description || t('noDescription')
  }

  const hasResults = filteredCampaigns.length > 0 || 
                     filteredPosts.length > 0
  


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

                {/* Campaigns */}
                {filteredCampaigns.length > 0 && (
                  <>
                    <CommandGroup heading={t('campaigns')}>
                      {filteredCampaigns.map((campaign) => (
                        <CommandItem
                          key={campaign.id}
                          value={`campaign-${campaign.name}-${campaign.description || ''}`}
                          onSelect={() =>
                            handleSelect(() =>
                              router.push(`/workspace/${currentWorkspace?.id}/campaigns/${campaign.id}`)
                            )
                          }
                        >
                          <Megaphone className="mr-2 h-4 w-4 text-purple-600 dark:text-purple-400" />
                          <div className="flex flex-col flex-1 overflow-hidden">
                            <span className="font-medium truncate text-gray-900 dark:text-palette-cream">{campaign.name}</span>
                            <span className="text-xs text-gray-500 dark:text-palette-cream/70 truncate">
                              {getCampaignPreview(campaign)}
                            </span>
                          </div>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                    {hasResults && filteredPosts.length > 0 && (
                      <CommandSeparator />
                    )}
                  </>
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
                            <span className="text-xs text-gray-500 dark:text-palette-cream/70">
                              {post.status === 'scheduled' && post.scheduledFor
                                ? t('scheduledFor', { date: new Date(post.scheduledFor).toLocaleDateString() })
                                : t(`status.${post.status}`)}
                            </span>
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
      campaign={campaigns.find(c => c.id === selectedPost?.campaignId)}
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
