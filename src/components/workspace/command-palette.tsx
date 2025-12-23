'use client'

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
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
  Image as ImageIcon, 
  BookOpen,
  CheckCircle2,
  Clock,
  XCircle,
  Loader2
} from 'lucide-react'
import { db } from '@/lib/firebase'
import { collection, query, where, orderBy, limit, getDocs } from 'firebase/firestore'
import { Campaign, ScheduledPost } from '@/types/database'

interface Media {
  id: string
  filename: string
  type: string
  url: string
  uploadedAt: unknown
}

interface KnowledgeBase {
  id: string
  title: string
  type: 'product' | 'case_study'
  createdAt: unknown
}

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
  const { currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const [loading, setLoading] = useState(false)
  const [triggerWidth, setTriggerWidth] = useState<number | undefined>(undefined)
  const triggerRef = useRef<HTMLDivElement>(null)
  const [posts, setPosts] = useState<ScheduledPost[]>([])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [media, setMedia] = useState<Media[]>([])
  const [knowledgeBase, setKnowledgeBase] = useState<KnowledgeBase[]>([])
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
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'command-palette.tsx:115',message:'loadPosts query executing',data:{workspaceId:currentWorkspace.id},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6',runId:'post-fix'})}).catch(()=>{});
      // #endregion
      const snapshot = await getDocs(q)
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'command-palette.tsx:121',message:'loadPosts snapshot received',data:{docsCount:snapshot.docs.length,empty:snapshot.empty},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6',runId:'post-fix'})}).catch(()=>{});
      // #endregion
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
      
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'command-palette.tsx:133',message:'loadPosts result',data:{count:postsList.length,firstPost:postsList[0]?.content?.text?.substring(0,30),firstPostDate:postsList[0]?.scheduledFor},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6',runId:'post-fix'})}).catch(()=>{});
      // #endregion
      setPosts(postsList)
    } catch (error) {
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'command-palette.tsx:138',message:'loadPosts ERROR',data:{error:String(error),errorMessage:error instanceof Error ? error.message : 'Unknown'},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6',runId:'post-fix'})}).catch(()=>{});
      // #endregion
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

  const loadMedia = useCallback(async () => {
    if (!currentWorkspace) return

    try {
      const mediaRef = collection(db, 'media')
      const q = query(
        mediaRef,
        where('workspaceId', '==', currentWorkspace.id),
        orderBy('uploadedAt', 'desc'),
        limit(50)
      )
      const snapshot = await getDocs(q)
      const mediaList = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
      })) as Media[]
      setMedia(mediaList)
    } catch (error) {
      console.error('Error loading media:', error)
      setMedia([])
    }
  }, [currentWorkspace])

  const loadKnowledgeBase = useCallback(async () => {
    if (!currentWorkspace) return

    try {
      // Load products
      const productsRef = collection(db, 'products')
      const productsQuery = query(
        productsRef,
        where('workspaceId', '==', currentWorkspace.id),
        orderBy('createdAt', 'desc'),
        limit(25)
      )
      const productsSnapshot = await getDocs(productsQuery)
      const products = productsSnapshot.docs.map(doc => ({
        id: doc.id,
        title: doc.data().name || 'Untitled Product',
        type: 'product' as const,
        createdAt: doc.data().createdAt,
      }))

      // Load case studies
      const caseStudiesRef = collection(db, 'case_studies')
      const caseStudiesQuery = query(
        caseStudiesRef,
        where('workspaceId', '==', currentWorkspace.id),
        orderBy('createdAt', 'desc'),
        limit(25)
      )
      const caseStudiesSnapshot = await getDocs(caseStudiesQuery)
      const caseStudies = caseStudiesSnapshot.docs.map(doc => ({
        id: doc.id,
        title: doc.data().title || 'Untitled Case Study',
        type: 'case_study' as const,
        createdAt: doc.data().createdAt,
      }))

      setKnowledgeBase([...products, ...caseStudies])
    } catch (error) {
      console.error('Error loading knowledge base:', error)
      setKnowledgeBase([])
    }
  }, [currentWorkspace])

  const loadAllData = useCallback(async () => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'command-palette.tsx:88',message:'loadAllData START',data:{hasWorkspace:!!currentWorkspace},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
    // #endregion
    if (!currentWorkspace) return

    setLoading(true)
    try {
      await Promise.all([
        loadPosts(),
        loadCampaigns(),
        loadMedia(),
        loadKnowledgeBase(),
      ])
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'command-palette.tsx:98',message:'loadAllData SUCCESS',timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
      // #endregion
    } catch (error) {
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'command-palette.tsx:102',message:'loadAllData ERROR',data:{error:String(error)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
      // #endregion
      console.error('Error loading search data:', error)
    } finally {
      setLoading(false)
    }
  }, [currentWorkspace, loadPosts, loadCampaigns, loadMedia, loadKnowledgeBase])

  // Load data when popover opens
  useEffect(() => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'command-palette.tsx:81',message:'useEffect triggered',data:{open,hasWorkspace:!!currentWorkspace,workspaceId:currentWorkspace?.id},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
    // #endregion
    if (open && currentWorkspace) {
      loadAllData()
    }
  }, [open, currentWorkspace, loadAllData])


  // Filter results based on search query
  const filteredCampaigns = useMemo(() => {
    const result = !searchQuery.trim() ? campaigns.slice(0, 10) : campaigns.filter(campaign => 
      campaign.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      campaign.description?.toLowerCase().includes(searchQuery.toLowerCase())
    );
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'command-palette.tsx:212',message:'filteredCampaigns',data:{searchQuery,totalCampaigns:campaigns.length,filteredCount:result.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H2'})}).catch(()=>{});
    // #endregion
    return result;
  }, [campaigns, searchQuery])

  const filteredPosts = useMemo(() => {
    const result = !searchQuery.trim() ? posts.slice(0, 10) : posts.filter(post => 
      post.content?.text?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      post.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      post.campaignId?.toLowerCase().includes(searchQuery.toLowerCase())
    );
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'command-palette.tsx:221',message:'filteredPosts',data:{searchQuery,totalPosts:posts.length,filteredCount:result.length,firstFiltered:result[0]?.content?.text?.substring(0,30)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H2'})}).catch(()=>{});
    // #endregion
    return result;
  }, [posts, searchQuery])

  const filteredMedia = useMemo(() => {
    if (!searchQuery.trim()) return media.slice(0, 10) // Show first 10 when no search
    const query = searchQuery.toLowerCase()
    return media.filter(item => 
      item.filename?.toLowerCase().includes(query) ||
      item.type?.toLowerCase().includes(query)
    )
  }, [media, searchQuery])

  const filteredKnowledgeBase = useMemo(() => {
    if (!searchQuery.trim()) return knowledgeBase.slice(0, 10) // Show first 10 when no search
    const query = searchQuery.toLowerCase()
    return knowledgeBase.filter(item => 
      item.title?.toLowerCase().includes(query) ||
      item.type?.toLowerCase().includes(query)
    )
  }, [knowledgeBase, searchQuery])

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
      return <CheckCircle2 className="h-4 w-4 text-green-600" />
    } else if (post.status === 'scheduled') {
      return <Clock className="h-4 w-4 text-blue-600" />
    } else if (post.status === 'failed') {
      return <XCircle className="h-4 w-4 text-red-600" />
    }
    return <FileText className="h-4 w-4 text-gray-400" />
  }

  const getPostPreview = (post: ScheduledPost) => {
    const text = post.content?.text || ''
    return text.length > 60 ? text.substring(0, 60) + '...' : text || 'No content'
  }

  const getCampaignPreview = (campaign: Campaign) => {
    return campaign.description && campaign.description.length > 60
      ? campaign.description.substring(0, 60) + '...'
      : campaign.description || 'No description'
  }

  const hasResults = filteredCampaigns.length > 0 || 
                     filteredPosts.length > 0 || 
                     filteredMedia.length > 0 || 
                     filteredKnowledgeBase.length > 0
  
  // #region agent log
  useEffect(() => {
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'command-palette.tsx:295',message:'Render state',data:{open,loading,hasResults,searchQuery,filteredPostsCount:filteredPosts.length,filteredCampaignsCount:filteredCampaigns.length,filteredMediaCount:filteredMedia.length,filteredKBCount:filteredKnowledgeBase.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H3'})}).catch(()=>{});
  }, [open, loading, hasResults, searchQuery, filteredPosts.length, filteredCampaigns.length, filteredMedia.length, filteredKnowledgeBase.length]);
  // #endregion

  // #region agent log
  useEffect(() => {
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'command-palette.tsx:303',message:'Popover open state changed',data:{open},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H5'})}).catch(()=>{});
  }, [open]);
  // #endregion

  return (
    <>
      <Popover open={open} onOpenChange={(newOpen) => {
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'command-palette.tsx:310',message:'Popover onOpenChange',data:{oldOpen:open,newOpen},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H5'})}).catch(()=>{});
        // #endregion
        onOpenChange(newOpen);
      }}>
      <PopoverTrigger asChild>
        <div ref={triggerRef} className="w-full">
          {trigger}
        </div>
      </PopoverTrigger>
      <PopoverContent 
        className="p-0" 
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
        <Command className="rounded-lg border-none" shouldFilter={false}>
          <CommandList className="max-h-[400px]">
            {loading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
              </div>
            ) : (
              <>
                {!loading && !hasResults && (
                  <CommandEmpty>
                    {searchQuery.trim() ? 'No results found.' : 'Start typing to search...'}
                  </CommandEmpty>
                )}

                {/* Campaigns */}
                {filteredCampaigns.length > 0 && (
                  <>
                    <CommandGroup heading="Campaigns">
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
                          <Megaphone className="mr-2 h-4 w-4 text-purple-600" />
                          <div className="flex flex-col flex-1 overflow-hidden">
                            <span className="font-medium truncate">{campaign.name}</span>
                            <span className="text-xs text-gray-500 truncate">
                              {getCampaignPreview(campaign)}
                            </span>
                          </div>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                    {hasResults && (filteredPosts.length > 0 || filteredMedia.length > 0 || filteredKnowledgeBase.length > 0) && (
                      <CommandSeparator />
                    )}
                  </>
                )}

                {/* Posts */}
                {filteredPosts.length > 0 && (
                  <>
                    <CommandGroup heading="Posts">
                      {filteredPosts.map((post) => (
                        <CommandItem
                          key={post.id}
                          value={`post-${post.content?.text || ''}-${post.id}`}
                          onSelect={() => handlePostClick(post)}
                        >
                          {getPostStatusIcon(post)}
                          <div className="ml-2 flex flex-col flex-1 overflow-hidden">
                            <span className="text-sm truncate">{getPostPreview(post)}</span>
                            <span className="text-xs text-gray-500">
                              {post.status === 'scheduled' && post.scheduledFor
                                ? `Scheduled for ${new Date(post.scheduledFor).toLocaleDateString()}`
                                : post.status}
                            </span>
                          </div>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                    {(filteredMedia.length > 0 || filteredKnowledgeBase.length > 0) && (
                      <CommandSeparator />
                    )}
                  </>
                )}

                {/* Media */}
                {filteredMedia.length > 0 && (
                  <>
                    <CommandGroup heading="Media">
                      {filteredMedia.map((item) => (
                        <CommandItem
                          key={item.id}
                          value={`media-${item.filename}-${item.type}`}
                          onSelect={() =>
                            handleSelect(() =>
                              router.push(`/workspace/${currentWorkspace?.id}/media`)
                            )
                          }
                        >
                          <ImageIcon className="mr-2 h-4 w-4 text-blue-600" />
                          <div className="flex flex-col flex-1 overflow-hidden">
                            <span className="text-sm truncate">{item.filename}</span>
                            <span className="text-xs text-gray-500">{item.type}</span>
                          </div>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                    {filteredKnowledgeBase.length > 0 && (
                      <CommandSeparator />
                    )}
                  </>
                )}

                {/* Knowledge Base */}
                {filteredKnowledgeBase.length > 0 && (
                  <CommandGroup heading="Knowledge Base">
                    {filteredKnowledgeBase.map((item) => (
                      <CommandItem
                        key={item.id}
                        value={`kb-${item.title}-${item.type}`}
                        onSelect={() =>
                          handleSelect(() =>
                            router.push(`/workspace/${currentWorkspace?.id}/knowledge-base`)
                          )
                        }
                      >
                        <BookOpen className="mr-2 h-4 w-4 text-green-600" />
                        <div className="flex flex-col flex-1 overflow-hidden">
                          <span className="text-sm truncate">{item.title}</span>
                          <span className="text-xs text-gray-500 capitalize">
                            {item.type.replace('_', ' ')}
                          </span>
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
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
