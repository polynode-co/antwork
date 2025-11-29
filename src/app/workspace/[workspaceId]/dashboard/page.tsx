'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import Image from 'next/image'
import { useWorkspace } from '@/contexts/workspace-context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { UserInvitationsBanner } from '@/components/workspace/user-invitations-banner'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { getImageUrl } from '@/lib/image-utils'
import { BrandDNA, SocialAccount, ScheduledPost } from '@/types/database'
import { getDocFromServer, getDoc, doc, collection, query, where, getDocs } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { useAuth } from '@/components/auth/auth-context'
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { 
  Calendar, 
  CalendarDays,
  Repeat,
  Megaphone, 
  TrendingUp, 
  Clock,
  CheckCircle,
  AlertCircle,
  Share2,
  Info
} from 'lucide-react'

// Helper function to extract platforms and accounts from a post
const getPostPlatformAccounts = (
  post: ScheduledPost, 
  socialAccounts: SocialAccount[]
): Array<{ platform: string; account: SocialAccount | null }> => {
  const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
  const result: Array<{ platform: string; account: SocialAccount | null }> = []
  const seen = new Set<string>()
  
  if (!post.platforms || post.platforms.length === 0) return result
  
  for (const platformOrId of post.platforms) {
    // Check if it's already a platform name
    if (supportedPlatforms.includes(platformOrId)) {
      const key = `platform-${platformOrId}`
      if (!seen.has(key)) {
        seen.add(key)
        result.push({ platform: platformOrId, account: null })
      }
    } else {
      // Otherwise, treat it as an account ID and look it up
      const account = socialAccounts.find(acc => acc.id === platformOrId)
      if (account && account.platform) {
        const key = `account-${account.id}`
        if (!seen.has(key)) {
          seen.add(key)
          result.push({ platform: account.platform, account })
        }
      }
    }
  }
  
  return result
}

export default function WorkspaceDashboard() {
  const { 
    campaigns, 
    scheduledPosts, 
    currentWorkspace
  } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts: allSocialAccounts } = useSocialAccounts()
  const router = useRouter()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const [logoUrl, setLogoUrl] = useState<string | null>(null)
  const [connectedSocials, setConnectedSocials] = useState<number>(0)
  const [socialAccounts, setSocialAccounts] = useState<SocialAccount[]>([])
  
  // Get workspace-specific data
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)
  const workspacePosts = scheduledPosts.filter(p => p.workspaceId === workspaceId)

  // Calculate workspace metrics
  const totalCampaigns = workspaceCampaigns.length

  // Helper to get platform-specific status
  const getPlatformStatus = useCallback((post: ScheduledPost, platform: string): 'success' | 'failed' | 'scheduled' | 'draft' => {
    const status = post.platformStatus?.[platform as keyof typeof post.platformStatus]
    
    // If post is draft, all platforms are draft
    if (post.status === 'draft') return 'draft'
    
    // Check if scheduled time has passed
    const isPastScheduledTime = post.scheduledFor <= new Date()
    
    // If post is scheduled and not yet published, check if platform has status
    if (post.status === 'scheduled' && !isPastScheduledTime) {
      if (!status) return 'scheduled'
    }
    
    // Handle explicit string status
    if (status === 'success') return 'success'
    if (status === 'failed') return 'failed'
    
    // Handle explicit object status
    if (typeof status === 'object' && status !== null && 'status' in status) {
      if (status.status === 'success') return 'success'
      if (status.status === 'failed') return 'failed'
    }
    
    // If there's no explicit status recorded:
    // - If scheduled time has passed, it means publishing should have happened but didn't = failed
    // - If scheduled time hasn't passed, it's still scheduled
    if (isPastScheduledTime) {
      // Time has passed but no status recorded = failed (publishing should have happened)
      return 'failed'
    }
    
    // Still scheduled, no status yet
    return 'scheduled'
  }, [])

  // Expand posts into rows (one per platform/account)
  const expandedRows = useMemo(() => {
    const rows: Array<{
      post: ScheduledPost;
      platform: string;
      account: SocialAccount | null;
      platformStatus: 'success' | 'failed' | 'scheduled' | 'draft';
    }> = []
    workspacePosts.forEach(post => {
      const platformAccounts = getPostPlatformAccounts(post, allSocialAccounts)
      platformAccounts.forEach(({ platform, account }) => {
        const platformStatus = getPlatformStatus(post, platform)
        rows.push({
          post,
          platform,
          account,
          platformStatus
        })
      })
    })
    return rows
  }, [workspacePosts, allSocialAccounts, getPlatformStatus])

  // Get posts by status - counting platform-specific rows
  const publishedPosts = expandedRows.filter(row => row.platformStatus === 'success').length
  const scheduledPostsCount = expandedRows.filter(row => row.platformStatus === 'scheduled').length
  const draftPosts = expandedRows.filter(row => row.platformStatus === 'draft').length
  const failedPosts = expandedRows.filter(row => row.platformStatus === 'failed').length

  // Load social accounts from Firestore
  const loadSocialAccounts = useCallback(async () => {
    if (!user?.uid || !currentWorkspace?.id) {
      setConnectedSocials(0)
      setSocialAccounts([])
      return
    }

    try {
      const accountsRef = collection(db, 'social_accounts')
      const q = query(
        accountsRef,
        where('workspaceId', '==', currentWorkspace.id),
        where('ownerId', '==', user.uid),
        where('isActive', '==', true)
      )
      const snapshot = await getDocs(q)
      
      const accountsData: SocialAccount[] = []
      snapshot.docs.forEach((docSnap) => {
        const data = docSnap.data()
        const account = {
          id: docSnap.id,
          ...data,
          connectedAt: data.connectedAt?.toDate(),
          lastSyncAt: data.lastSyncAt?.toDate(),
          expiresAt: data.expiresAt?.toDate(),
        } as SocialAccount
        accountsData.push(account)
      })
      
      setSocialAccounts(accountsData)
      setConnectedSocials(accountsData.length)
    } catch (error) {
      console.error('Error loading social accounts:', error)
      setConnectedSocials(0)
      setSocialAccounts([])
    }
  }, [user?.uid, currentWorkspace?.id])

  useEffect(() => {
    loadSocialAccounts()
  }, [loadSocialAccounts])

  // Load logo from brand DNA
  useEffect(() => {
    // Clear logo immediately when workspace changes to prevent showing stale data
    setLogoUrl(null)
    
    const loadLogo = async () => {
      if (!workspaceId) return
      try {
        // Try getDocFromServer first to bypass cache, fallback to getDoc if it fails
        let brandDnaDoc
        try {
          brandDnaDoc = await getDocFromServer(doc(db, 'brand_dna', workspaceId))
        } catch (serverError) {
          // Fallback to regular getDoc if getDocFromServer fails (e.g., offline)
          console.warn('getDocFromServer failed, using getDoc:', serverError)
          brandDnaDoc = await getDoc(doc(db, 'brand_dna', workspaceId))
        }
        
        if (brandDnaDoc.exists()) {
          const brandDna = brandDnaDoc.data() as BrandDNA
          const logo = brandDna.brandIdentity?.branding?.logo
          setLogoUrl(logo || null)
        } else {
          setLogoUrl(null)
        }
      } catch (error) {
        console.error('Error loading logo:', error)
        setLogoUrl(null)
      }
    }
    loadLogo()
  }, [workspaceId])

  // Get upcoming posts (next 7 days)
  const now = new Date()
  const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
  const upcomingPosts = workspacePosts.filter(post => 
    post.scheduledFor > now && post.scheduledFor <= nextWeek
  ).length

  // Get recent activity (posts created in last 7 days)
  const recentActivity = workspacePosts.filter(post => {
    const createdAt = new Date(post.createdAt)
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
    return createdAt >= weekAgo
  }).length

  // Get icon from name
  const getIcon = (name: string) => {
    if (name.length <= 2) return name.toUpperCase()
    return name.substring(0, 1).toUpperCase()
  }

  // Get posts by campaign
  const getPostsByCampaign = (campaignId: string) => {
    return workspacePosts.filter(p => p.campaignId === campaignId)
  }

  if (!currentWorkspace) return null

  return (
    <div className="flex-1 overflow-auto p-4 sm:p-6 bg-[#f5f6f8] relative">
      {/* Decorative Background Elements */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {/* Scattered Ants Decoration - Hidden on mobile */}
        <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
          <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-15 transform -rotate-12" />
          <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-15 transform rotate-45" />
          <Image src="/logo.svg" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-25 transform rotate-12" />
          <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-15 transform -rotate-30" />
          <Image src="/logo.svg" alt="" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-15 transform rotate-20" />
          <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-15 transform -rotate-15" />
          <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[15%] left-[8%] opacity-15 transform rotate-60" />
          <Image src="/logo.svg" alt="" width={38} height={38} className="absolute bottom-[40%] right-[10%] opacity-15 transform -rotate-25" />
          <Image src="/logo.svg" alt="" width={36} height={36} className="absolute top-[70%] right-[30%] opacity-15 transform rotate-35" />
          <Image src="/logo.svg" alt="" width={22} height={22} className="absolute bottom-[25%] left-[30%] opacity-15 transform -rotate-45" />
        </div>

        {/* Top right circle */}
        <div className="absolute -top-24 -right-24 w-96 h-96 bg-gradient-to-br from-blue-100/30 to-purple-100/30 rounded-full blur-3xl" />
        {/* Bottom left circle */}
        <div className="absolute -bottom-32 -left-32 w-96 h-96 bg-gradient-to-tr from-orange-100/20 to-pink-100/20 rounded-full blur-3xl" />
        {/* Middle circle */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-gradient-to-br from-green-100/20 to-blue-100/20 rounded-full blur-3xl" />
        
        {/* Decorative shapes */}
        <div className="absolute top-20 right-1/4 w-4 h-4 bg-blue-400/20 rounded-full animate-pulse" />
        <div className="absolute top-40 left-1/4 w-3 h-3 bg-purple-400/20 rounded-full animate-pulse delay-75" />
        <div className="absolute bottom-40 right-1/3 w-5 h-5 bg-orange-400/20 rounded-full animate-pulse delay-150" />
        <div className="absolute top-60 right-1/2 w-2 h-2 bg-green-400/20 rounded-full animate-pulse delay-300" />
        
        {/* Decorative lines */}
        <svg className="absolute top-0 left-0 w-full h-full opacity-10" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="gradient1" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0.2" />
            </linearGradient>
          </defs>
          <path d="M 0 200 Q 400 100 800 200 T 1600 200" stroke="url(#gradient1)" strokeWidth="2" fill="none" />
          <path d="M 0 400 Q 400 300 800 400 T 1600 400" stroke="url(#gradient1)" strokeWidth="2" fill="none" />
        </svg>
      </div>

            <div className="max-w-[1600px] mx-auto space-y-4 sm:space-y-6 relative z-10">
              {/* Decorative Header */}
              <div className="relative">
                <div className="absolute inset-0 bg-gradient-to-r from-blue-500/5 via-purple-500/5 to-pink-500/5 rounded-2xl blur-xl" />
                <div className="relative bg-transparent backdrop-blur-0 border-transparent rounded-2xl p-4 sm:p-6 md:p-8 shadow-none">
                  <div className="flex items-center gap-3 sm:gap-4">
                    <div className="relative">
                      {logoUrl ? (
                        <div className="w-12 h-12 sm:w-14 sm:h-14 md:w-16 md:h-16 relative border border-gray-200 rounded-lg overflow-hidden bg-white shadow-sm">
                          <Image
                            src={getImageUrl(logoUrl) || logoUrl}
                            alt={`${currentWorkspace.name} logo`}
                            fill
                            className="object-contain p-1"
                            unoptimized
                          />
                        </div>
                      ) : (
                        <div className="w-12 h-12 sm:w-14 sm:h-14 md:w-16 md:h-16 relative border border-gray-200 rounded-lg bg-white shadow-sm flex items-center justify-center">
                          <span className="text-gray-400 font-bold text-2xl">
                            {getIcon(currentWorkspace.name)}
                          </span>
                        </div>
                      )}
                    </div>
                    <div>
                      <h1 className="text-xl sm:text-2xl md:text-3xl font-bold bg-gradient-to-r from-gray-900 to-gray-600 bg-clip-text text-transparent">
                        {currentWorkspace.name}
                      </h1>
                      <p className="text-gray-600 mt-1 text-sm sm:text-base">Dashboard Overview</p>
                    </div>
                  </div>
                  {/* Connected Social Accounts */}
                  {socialAccounts.length > 0 && (
                    <div className="mt-6 flex flex-wrap items-center gap-3 sm:gap-4">
                      {socialAccounts.map((account) => (
                        <div
                          key={account.id}
                          onClick={() => router.push(`/workspace/${workspaceId}/socials/account/${account.id}`)}
                          className="cursor-pointer transition-transform hover:scale-105"
                          title={`View ${account.accountName} details`}
                        >
                          <ConnectedSocialAccount
                            account={account}
                            size="sm"
                            hideAccountInfo={true}
                            showConnectedDate={false}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Overview Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
                <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300 hover:-translate-y-1">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium text-gray-600">Social Accounts</CardTitle>
                    <Share2 className="h-4 w-4 text-gray-600" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-gray-900">{connectedSocials}</div>
                    <p className="text-xs text-gray-500">Connected accounts</p>
                  </CardContent>
                </Card>

                <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300 hover:-translate-y-1">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium text-gray-600">Campaigns</CardTitle>
                    <Megaphone className="h-4 w-4 text-gray-600" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-gray-900">{totalCampaigns}</div>
                    <p className="text-xs text-gray-500">Active campaigns</p>
                  </CardContent>
                </Card>
              </div>

              {/* Activity Overview */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
                <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300">
                  <CardHeader>
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-lg font-semibold text-gray-900">Publication Status</CardTitle>
                      <TooltipProvider delayDuration={200}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Info className="h-4 w-4 text-gray-400 hover:text-gray-600 cursor-help" />
                          </TooltipTrigger>
                          <TooltipContent className="bg-gray-800 text-white max-w-xs">
                            <p>Platform-level publication tracking. One post can appear multiple times if published to multiple platforms.</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                    <CardDescription>Current status of all platform publications</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CheckCircle className="h-4 w-4 text-green-600" />
                        <span className="text-sm text-gray-600">Published</span>
                      </div>
                      <Badge variant="secondary" className="bg-green-100 text-green-800">
                        {publishedPosts}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-blue-600" />
                        <span className="text-sm text-gray-600">Scheduled</span>
                      </div>
                      <Badge variant="secondary" className="bg-blue-100 text-blue-800">
                        {scheduledPostsCount}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-yellow-600" />
                        <span className="text-sm text-gray-600">Drafts</span>
                      </div>
                      <Badge variant="secondary" className="bg-yellow-100 text-yellow-800">
                        {draftPosts}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-red-600" />
                        <span className="text-sm text-gray-600">Failed</span>
                      </div>
                      <Badge variant="secondary" className="bg-red-100 text-red-800">
                        {failedPosts}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>

                <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300">
                  <CardHeader>
                    <CardTitle className="text-lg font-semibold text-gray-900">Recent Activity</CardTitle>
                    <CardDescription>Activity in the last 7 days</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <TrendingUp className="h-4 w-4 text-purple-600" />
                        <span className="text-sm text-gray-600">Posts Created This Week</span>
                      </div>
                      <Badge variant="secondary" className="bg-purple-100 text-purple-800">
                        {recentActivity}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Calendar className="h-4 w-4 text-orange-600" />
                        <span className="text-sm text-gray-600">Upcoming Publications</span>
                      </div>
                      <Badge variant="secondary" className="bg-orange-100 text-orange-800">
                        {upcomingPosts}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>

                {/* Workspace Invitations Card */}
                <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300">
                  <CardHeader>
                    <CardTitle className="text-lg font-semibold text-gray-900">Pending Actions</CardTitle>
                    <CardDescription>Workspace invitations & tasks</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <UserInvitationsBanner />
                  </CardContent>
                </Card>
              </div>

              {/* Campaigns Overview */}
              <div>
                <div className="mb-3 sm:mb-4">
                  <h2 className="text-base sm:text-lg font-semibold text-gray-900">Campaigns Overview</h2>
                  <p className="text-xs sm:text-sm text-gray-500">Recent campaigns in this workspace</p>
                </div>
                {workspaceCampaigns.length === 0 ? (
                    <div className="text-center py-6 sm:py-8 text-gray-500">
                      <Megaphone className="h-8 w-8 sm:h-12 sm:w-12 mx-auto mb-3 sm:mb-4 text-gray-300" />
                      <p className="text-sm sm:text-base">No campaigns yet. Create your first campaign to get started.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                      {workspaceCampaigns.slice(0, 6).map((campaign) => {
                        const campaignPosts = getPostsByCampaign(campaign.id)
                        const publishedCount = campaignPosts.filter(p => p.status === 'published').length
                        const scheduledCount = campaignPosts.filter(p => p.status === 'scheduled' && p.scheduledFor > new Date()).length
                        
                        return (
                          <Link
                            key={campaign.id}
                            href={`/workspace/${workspaceId}/campaigns/${campaign.id}`}
                            className="block group"
                            aria-label={`Open campaign ${campaign.name}`}
                          >
                            <Card 
                              className="bg-white border-gray-300 hover:border-palette-gold/50 hover:shadow-xl hover:-translate-y-1 transition-all duration-300 cursor-pointer overflow-hidden relative"
                            >
                              {/* Gradient accent bar */}
                              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-palette-gold via-blue-400 to-purple-400 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                              
                              <CardContent className="p-3 sm:p-4 md:p-5">
                                <div className="flex items-start gap-3 sm:gap-4 mb-3 sm:mb-4">
                                  {/* Enhanced Avatar with gradient */}
                                  <div className="relative">
                                    <div className="absolute inset-0 bg-gradient-to-br from-palette-gold/20 to-blue-400/20 rounded-xl blur-sm group-hover:blur-md transition-all duration-300" />
                                    <Avatar className="w-12 h-12 sm:w-14 sm:h-14 relative border-2 border-white shadow-md group-hover:scale-110 transition-transform duration-300">
                                      <AvatarFallback className="bg-gradient-to-br from-palette-gold to-blue-400 text-white font-bold text-lg shadow-lg">
                                        {getIcon(campaign.name)}
                                      </AvatarFallback>
                                    </Avatar>
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <h3 className="font-bold text-gray-900 truncate text-base sm:text-lg mb-1 group-hover:text-palette-navy transition-colors">
                                      {campaign.name}
                                    </h3>
                                    <p className="text-xs sm:text-sm text-gray-600 line-clamp-2 leading-relaxed">
                                      {campaign.description || 'No description provided'}
                                    </p>
                                  </div>
                                </div>
                                
                                {/* Campaign Details with improved styling */}
                                <div className="mb-3 sm:mb-4 space-y-2 sm:space-y-2.5 p-2 sm:p-3 bg-gray-50 rounded-lg border border-gray-200">
                                  <div className="flex items-center gap-2 text-xs text-gray-700">
                                    <div className="p-1 bg-blue-100 rounded">
                                      <CalendarDays className="h-3.5 w-3.5 text-blue-600" />
                                    </div>
                                    <span className="font-medium">
                                      {campaign.startDate ? new Date(campaign.startDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No start'} - 
                                      {campaign.endDate ? new Date(campaign.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No end'}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2 text-xs text-gray-700">
                                    <div className="p-1 bg-green-100 rounded">
                                      <Repeat className="h-3.5 w-3.5 text-green-600" />
                                    </div>
                                    <span className="font-medium">{campaign.postFrequency?.replace('-', ' ') || 'No frequency'}</span>
                                  </div>
                                </div>
                                
                                {/* Enhanced Stats Grid */}
                                <div className="grid grid-cols-3 gap-2 sm:gap-3">
                                  <div className="text-center p-2 sm:p-3 bg-gradient-to-br from-blue-50 to-blue-100/50 rounded-lg border border-blue-200/50">
                                    <div className="text-xl sm:text-2xl font-bold text-blue-700 mb-0.5">{campaignPosts.length}</div>
                                    <div className="text-xs font-medium text-blue-600">Total Posts</div>
                                  </div>
                                  <div className="text-center p-2 sm:p-3 bg-gradient-to-br from-green-50 to-green-100/50 rounded-lg border border-green-200/50">
                                    <div className="text-xl sm:text-2xl font-bold text-green-700 mb-0.5">{publishedCount}</div>
                                    <div className="text-xs font-medium text-green-600">Published</div>
                                  </div>
                                  <div className="text-center p-2 sm:p-3 bg-gradient-to-br from-purple-50 to-purple-100/50 rounded-lg border border-purple-200/50">
                                    <div className="text-xl sm:text-2xl font-bold text-purple-700 mb-0.5">{scheduledCount}</div>
                                    <div className="text-xs font-medium text-purple-600">Scheduled</div>
                                  </div>
                                </div>
                                
                                {/* Status Badge */}
                                <div className="mt-4 flex justify-center">
                                  <Badge 
                                    variant={campaign.status === 'running' ? 'default' : 'secondary'} 
                                    className={`text-xs px-3 py-1 font-semibold ${
                                      campaign.status === 'running' 
                                        ? 'bg-gradient-to-r from-palette-gold to-yellow-400 text-palette-navy border-0 shadow-sm' 
                                        : 'bg-gray-200 text-gray-700 border-gray-300'
                                    }`}
                                  >
                                    {campaign.status.charAt(0).toUpperCase() + campaign.status.slice(1)}
                                  </Badge>
                                </div>
                              </CardContent>
                            </Card>
                          </Link>
                        )
                      })}
                    </div>
                  )}
              </div>
            </div>
    </div>
  )
}

