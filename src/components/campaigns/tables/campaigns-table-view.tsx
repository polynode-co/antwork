'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { 
  Megaphone,
  CalendarDays,
  Repeat,
  FileText,
  Edit,
  Trash2,
  Eye,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Filter,
  Check,
  RefreshCw,
  Lightbulb,
  Clock,
  CheckCircle2,
  PlayCircle,
  PauseCircle
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Campaign, ScheduledPost, SocialAccount } from '@/types/database'
import { getCampaignStatus } from '@/lib/campaign-status'
import { cn } from '@/lib/utils'

interface CampaignsTableViewProps {
  campaigns: Campaign[]
  scheduledPosts: ScheduledPost[]
  socialAccounts: SocialAccount[]
  loading?: boolean
  sortBy: 'name' | 'date' | 'status' | 'created'
  sortOrder: 'asc' | 'desc'
  onSortChange: (column: 'name' | 'date' | 'status' | 'created') => void
  onCampaignClick?: (campaign: Campaign) => void
  onEditCampaign?: (campaign: Campaign) => void
  onDeleteCampaign?: (campaign: Campaign) => void
  platformFilter?: string[]
  statusFilter?: string[]
  statusTab?: 'planning' | 'in_review' | 'scheduled' | 'running' | 'published' | 'paused' | 'all'
  stats?: { planning: number; in_review: number; scheduled: number; running: number; published: number; paused: number }
  onPlatformFilterChange?: (selected: string[]) => void
  onStatusTabChange?: (tab: 'planning' | 'in_review' | 'scheduled' | 'running' | 'published' | 'paused' | 'all') => void
  onRefresh?: () => void
  isRefreshing?: boolean
}

const getStatusIcon = (campaign: Campaign) => {
  const status = getCampaignStatus(campaign)
  
  switch (status.status) {
    case 'planning':
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-yellow-100 group-hover:bg-yellow-200 transition-colors">
          <Lightbulb className="h-5 w-5 text-yellow-600" />
        </div>
      )
    case 'in_review':
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-purple-100 group-hover:bg-purple-200 transition-colors">
          <Eye className="h-5 w-5 text-purple-600" />
        </div>
      )
    case 'scheduled':
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-blue-100 group-hover:bg-blue-200 transition-colors">
          <Clock className="h-5 w-5 text-blue-600" />
        </div>
      )
    case 'running':
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-orange-100 group-hover:bg-orange-200 transition-colors">
          <PlayCircle className="h-5 w-5 text-orange-600" />
        </div>
      )
    case 'published':
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-green-100 group-hover:bg-green-200 transition-colors">
          <CheckCircle2 className="h-5 w-5 text-green-600" />
        </div>
      )
    case 'paused':
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-red-100 group-hover:bg-red-200 transition-colors">
          <PauseCircle className="h-5 w-5 text-red-600" />
        </div>
      )
    default:
      return <div className="h-8 w-8" />
  }
}

const getSortIcon = (column: 'name' | 'date' | 'status' | 'created', sortBy: 'name' | 'date' | 'status' | 'created', sortOrder: 'asc' | 'desc') => {
  if (sortBy !== column) {
    return <ArrowUpDown className="h-4 w-4 text-gray-400" />
  }
  return sortOrder === 'asc' 
    ? <ArrowUp className="h-4 w-4 text-palette-navy" />
    : <ArrowDown className="h-4 w-4 text-palette-navy" />
}

const getPlatformLogo = (platform: string): string | null => {
  switch (platform) {
    case 'linkedin':
      return '/linkedin-logo.svg'
    case 'x':
      return '/x-logo.svg'
    case 'facebook':
      return '/facebook-logo.svg'
    case 'threads':
      return '/threads-logo.webp'
    case 'youtube':
      return '/youtube-logo.svg'
    case 'instagram':
      return '/instagram-logo.png'
    case 'reddit':
      return '/reddit-logo.svg'
    case 'tiktok':
      return '/tiktok-logo.svg'
    case 'pinterest':
      return '/pinterest-logo.svg'
    default:
      return null
  }
}

const getPlatformDisplayName = (platform: string): string => {
  const platformNames: Record<string, string> = {
    x: 'X (Twitter)',
    linkedin: 'LinkedIn',
    facebook: 'Facebook',
    threads: 'Threads',
    youtube: 'YouTube',
    instagram: 'Instagram',
    reddit: 'Reddit',
    tiktok: 'TikTok',
    pinterest: 'Pinterest'
  }
  return platformNames[platform] || platform.charAt(0).toUpperCase() + platform.slice(1)
}

export function CampaignsTableView({
  campaigns,
  scheduledPosts,
  socialAccounts,
  loading = false,
  sortBy,
  sortOrder,
  onSortChange,
  onCampaignClick,
  onEditCampaign,
  onDeleteCampaign,
  platformFilter = [],
  statusTab = 'all',
  stats = { planning: 0, in_review: 0, scheduled: 0, running: 0, published: 0, paused: 0 },
  onPlatformFilterChange,
  onStatusTabChange,
  onRefresh,
  isRefreshing = false
}: CampaignsTableViewProps) {
  const t = useTranslations('campaigns')
  const tTable = useTranslations('campaigns.table')
  const tStatus = useTranslations('campaigns.status')
  
  const handleHeaderClick = (column: 'name' | 'date' | 'status' | 'created') => {
    onSortChange(column)
  }

  // Get unique platforms from campaign posts
  const getUniquePlatforms = (campaignId: string) => {
    const platformSet = new Set<string>()
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
    const campaignPosts = scheduledPosts.filter(post => post.campaignId === campaignId)
    
    campaignPosts.forEach(post => {
      post.platforms.forEach(platformOrId => {
        if (supportedPlatforms.includes(platformOrId)) {
          platformSet.add(platformOrId)
        } else {
          const account = socialAccounts.find(acc => acc.id === platformOrId)
          if (account && account.platform) {
            platformSet.add(account.platform)
          }
        }
      })
    })
    
    return Array.from(platformSet)
  }

  // Get posts count for a campaign
  const getCampaignPostsCount = (campaignId: string) => {
    return scheduledPosts.filter(post => post.campaignId === campaignId).length
  }

  const tableContent = (
    <Table>
      <TableHeader>
        {/* Status Tabs Row */}
        <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
          <TableHead colSpan={8} className="px-5 py-3">
            <div className="flex items-center justify-between gap-4">
              <Tabs value={statusTab} onValueChange={(value) => onStatusTabChange?.(value as 'planning' | 'in_review' | 'scheduled' | 'running' | 'published' | 'paused' | 'all')}>
                <TabsList className="bg-transparent border-0 w-full md:w-auto h-auto p-1">
                  <TabsTrigger 
                    value="all" 
                    className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                  >
                    {tStatus('all')} ({stats.planning + stats.in_review + stats.scheduled + stats.running + stats.published + stats.paused})
                  </TabsTrigger>
                  <TabsTrigger 
                    value="planning" 
                    className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <Lightbulb className="h-4 w-4 text-yellow-600" />
                      <span>{tStatus('planning')} ({stats.planning})</span>
                    </div>
                  </TabsTrigger>
                  <TabsTrigger 
                    value="in_review" 
                    className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <Eye className="h-4 w-4 text-purple-600" />
                      <span>{tStatus('inReview')} ({stats.in_review})</span>
                    </div>
                  </TabsTrigger>
                  <TabsTrigger 
                    value="scheduled" 
                    className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-blue-600" />
                      <span>{tStatus('scheduled')} ({stats.scheduled})</span>
                    </div>
                  </TabsTrigger>
                  <TabsTrigger 
                    value="running" 
                    className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <PlayCircle className="h-4 w-4 text-orange-600" />
                      <span>{tStatus('running')} ({stats.running})</span>
                    </div>
                  </TabsTrigger>
                  <TabsTrigger 
                    value="published" 
                    className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-green-600" />
                      <span>{tStatus('published')} ({stats.published})</span>
                    </div>
                  </TabsTrigger>
                  <TabsTrigger 
                    value="paused" 
                    className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <PauseCircle className="h-4 w-4 text-red-600" />
                      <span>{tStatus('paused')} ({stats.paused})</span>
                    </div>
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              {onRefresh && (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={onRefresh}
                        disabled={isRefreshing}
                        className="h-8 w-8 p-0 hover:bg-gray-200/70 text-gray-600 hover:text-gray-800"
                      >
                        <RefreshCw className={cn("h-4 w-4", isRefreshing && "animate-spin")} />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>{tTable('refresh')}</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}
            </div>
          </TableHead>
        </TableRow>

        {/* Column Headers Row */}
        <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
          <TableHead 
            className="w-[120px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
            onClick={() => handleHeaderClick('status')}
          >
            <div className="flex items-center gap-2">
              <span>{tTable('status')}</span>
              {getSortIcon('status', sortBy, sortOrder)}
            </div>
          </TableHead>
          <TableHead 
            className="px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
            onClick={() => handleHeaderClick('name')}
          >
            <div className="flex items-center gap-2">
              <span>{tTable('name')}</span>
              {getSortIcon('name', sortBy, sortOrder)}
            </div>
          </TableHead>
          <TableHead 
            className="w-[150px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider"
          >
            <div className="flex items-center justify-between">
              <span>{tTable('platforms')}</span>
              {onPlatformFilterChange && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0 hover:bg-gray-200"
                    >
                      <Filter className={cn("h-3.5 w-3.5", platformFilter.length > 0 && "text-palette-navy")} />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent 
                    align="end" 
                    className={cn(
                      "bg-white border-gray-300 min-w-[200px]",
                      "shadow-lg shadow-palette-navy/5"
                    )}
                  >
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.preventDefault()
                        onPlatformFilterChange([])
                      }}
                      className={cn(
                        "cursor-pointer flex items-center justify-between px-3 py-2",
                        "hover:bg-white/50 transition-colors",
                        platformFilter.length === 0 && "bg-palette-gold/10"
                      )}
                    >
                      <span className="text-sm font-medium">{tTable('allPlatforms')}</span>
                      {platformFilter.length === 0 && (
                        <Check className="h-4 w-4 text-palette-navy" />
                      )}
                    </DropdownMenuItem>
                    {[
                      { value: 'x', label: 'X (Twitter)' },
                      { value: 'linkedin', label: 'LinkedIn' },
                      { value: 'facebook', label: 'Facebook' },
                      { value: 'threads', label: 'Threads' },
                      { value: 'youtube', label: 'YouTube' },
                      { value: 'instagram', label: 'Instagram' },
                      { value: 'reddit', label: 'Reddit' },
                      { value: 'tiktok', label: 'TikTok' },
                      { value: 'pinterest', label: 'Pinterest' },
                    ].map((platform) => {
                      const isSelected = platformFilter.includes(platform.value)
                      const logoPath = getPlatformLogo(platform.value)
                      return (
                        <DropdownMenuItem
                          key={platform.value}
                          onClick={(e) => {
                            e.preventDefault()
                            if (isSelected) {
                              onPlatformFilterChange(platformFilter.filter(p => p !== platform.value))
                            } else {
                              onPlatformFilterChange([...platformFilter, platform.value])
                            }
                          }}
                          className={cn(
                            "cursor-pointer flex items-center justify-between px-3 py-2",
                            "hover:bg-white/50 transition-colors",
                            isSelected && "bg-palette-gold/10"
                          )}
                        >
                          <div className="flex items-center gap-2">
                            {logoPath && (
                              <div className="w-4 h-4 flex items-center justify-center flex-shrink-0">
                                <Image
                                  src={logoPath}
                                  alt={platform.label}
                                  width={16}
                                  height={16}
                                  className="object-contain w-full h-full"
                                />
                              </div>
                            )}
                            <span className="text-sm font-medium">{platform.label}</span>
                          </div>
                          {isSelected && (
                            <Check className="h-4 w-4 text-palette-navy" />
                          )}
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </TableHead>
          <TableHead 
            className="w-[180px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
            onClick={() => handleHeaderClick('date')}
          >
            <div className="flex items-center gap-2">
              <span>{tTable('dateRange')}</span>
              {getSortIcon('date', sortBy, sortOrder)}
            </div>
          </TableHead>
          <TableHead className="w-[120px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">{tTable('frequency')}</TableHead>
          <TableHead className="w-[100px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">{tTable('posts')}</TableHead>
          <TableHead 
            className="w-[180px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
            onClick={() => handleHeaderClick('created')}
          >
            <div className="flex items-center gap-2">
              <span>{tTable('created')}</span>
              {getSortIcon('created', sortBy, sortOrder)}
            </div>
          </TableHead>
          <TableHead className="w-[200px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider text-right">{tTable('actions')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {loading ? (
          // Skeleton loading rows
          Array.from({ length: 5 }).map((_, idx) => (
            <TableRow key={`skeleton-${idx}`} className="border-b border-gray-100">
              <TableCell className="pl-2 pr-2 py-2.5">
                <div className="flex items-center justify-center">
                  <Skeleton className="h-8 w-8 rounded-full" />
                </div>
              </TableCell>
              <TableCell className="px-5 py-2.5">
                <Skeleton className="h-4 w-48" />
              </TableCell>
              <TableCell className="px-5 py-2.5">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-6 w-6 rounded" />
                  <Skeleton className="h-6 w-6 rounded" />
                </div>
              </TableCell>
              <TableCell className="px-5 py-2.5">
                <Skeleton className="h-4 w-32" />
              </TableCell>
              <TableCell className="px-5 py-2.5">
                <Skeleton className="h-4 w-24" />
              </TableCell>
              <TableCell className="px-5 py-2.5">
                <Skeleton className="h-4 w-16" />
              </TableCell>
              <TableCell className="px-5 py-2.5">
                <Skeleton className="h-4 w-32" />
              </TableCell>
              <TableCell className="px-5 py-2.5">
                <div className="flex items-center justify-end gap-1.5">
                  <Skeleton className="h-8 w-8 rounded-md" />
                  <Skeleton className="h-8 w-8 rounded-md" />
                  <Skeleton className="h-8 w-8 rounded-md" />
                </div>
              </TableCell>
            </TableRow>
          ))
        ) : campaigns.length === 0 ? (
          // Empty state when no campaigns match filters
          <TableRow>
            <TableCell colSpan={8} className="px-5 py-12 text-center">
              <div className="flex flex-col items-center justify-center gap-2">
                <Megaphone className="h-12 w-12 text-gray-300" />
                <p className="text-sm font-medium text-gray-700">No campaigns match your filters</p>
                <p className="text-xs text-gray-500">Try adjusting your filters to find what you&apos;re looking for</p>
              </div>
            </TableCell>
          </TableRow>
        ) : (
          campaigns.map((campaign) => {
            const uniquePlatforms = getUniquePlatforms(campaign.id)
            const postsCount = getCampaignPostsCount(campaign.id)
            
            return (
              <TableRow 
                key={campaign.id}
                className={cn(
                  "border-b border-gray-100 hover:bg-gradient-to-r hover:from-blue-50/30 hover:to-purple-50/20 transition-all duration-200 group",
                  onCampaignClick && "cursor-pointer"
                )}
                onClick={onCampaignClick ? () => onCampaignClick(campaign) : undefined}
              >
                <TableCell className="pl-2 pr-2 py-2.5">
                  <div className="flex items-center justify-center">
                    {getStatusIcon(campaign)}
                  </div>
                </TableCell>
                <TableCell className="px-5 py-2.5">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-gradient-to-br from-palette-gold/20 via-blue-400/20 to-purple-400/20 rounded-lg flex items-center justify-center border border-gray-200 flex-shrink-0">
                      <Megaphone className="h-4 w-4 text-palette-navy" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-gray-900 hover:text-blue-600 transition-colors">
                        {campaign.name}
                      </div>
                      {campaign.description && (
                        <div className="text-xs text-gray-500 line-clamp-1 max-w-[300px]">
                          {campaign.description}
                        </div>
                      )}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="px-5 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {uniquePlatforms.length > 0 ? (
                      uniquePlatforms.map((platform) => {
                        const logoPath = getPlatformLogo(platform)
                        return (
                          <TooltipProvider key={platform} delayDuration={200}>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <div className="relative inline-flex items-center justify-center cursor-help">
                                  {logoPath && (
                                    <Image
                                      src={logoPath}
                                      alt={getPlatformDisplayName(platform)}
                                      width={24}
                                      height={24}
                                      className="object-contain"
                                    />
                                  )}
                                </div>
                              </TooltipTrigger>
                              <TooltipContent className="bg-gray-800 text-white text-xs">
                                <p className="font-medium">{getPlatformDisplayName(platform)}</p>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        )
                      })
                    ) : (
                      <span className="text-xs text-gray-400 italic">No platforms</span>
                    )}
                  </div>
                </TableCell>
                <TableCell className="px-5 py-2.5">
                  <div className="text-sm text-gray-700">
                    {campaign.startDate && campaign.endDate ? (
                      <div className="flex items-center gap-1.5">
                        <CalendarDays className="h-3.5 w-3.5 text-blue-600" />
                        <span>
                          {new Date(campaign.startDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} - {new Date(campaign.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        </span>
                      </div>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </div>
                </TableCell>
                <TableCell className="px-5 py-2.5">
                  <div className="flex items-center gap-1.5 text-sm text-gray-700">
                    <Repeat className="h-3.5 w-3.5 text-green-600" />
                    <span className="capitalize">{campaign.postFrequency?.replace('-', ' ') || 'N/A'}</span>
                  </div>
                </TableCell>
                <TableCell className="px-5 py-2.5">
                  <div className="flex items-center gap-1.5 text-sm text-gray-700">
                    <FileText className="h-3.5 w-3.5 text-blue-600" />
                    <span>{postsCount}</span>
                  </div>
                </TableCell>
                <TableCell className="px-5 py-2.5">
                  <div className="text-sm text-gray-600">
                    {campaign.createdAt ? (
                      new Date(campaign.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </div>
                </TableCell>
                <TableCell className="px-5 py-2.5" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-end gap-1.5">
                    {/* View Campaign */}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-blue-50 hover:text-blue-600 rounded-md"
                          onClick={(e) => {
                            e.stopPropagation()
                            onCampaignClick?.(campaign)
                          }}
                          title={tTable('view')}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>{tTable('view')}</p>
                      </TooltipContent>
                    </Tooltip>

                    {/* Edit Campaign */}
                    {onEditCampaign && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-purple-50 hover:text-purple-600 rounded-md"
                            onClick={(e) => {
                              e.stopPropagation()
                              onEditCampaign(campaign)
                            }}
                            title={tTable('edit')}
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p>{tTable('edit')}</p>
                        </TooltipContent>
                      </Tooltip>
                    )}

                    {/* Delete Campaign */}
                    {onDeleteCampaign && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-50 hover:text-red-600 rounded-md"
                            onClick={(e) => {
                              e.stopPropagation()
                              onDeleteCampaign(campaign)
                            }}
                            title={tTable('delete')}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p>{tTable('delete')}</p>
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            )
          })
        )}
      </TableBody>
    </Table>
  )

  return (
    <>
      <Card className="border-gray-200 bg-white shadow-sm overflow-hidden">
        <CardContent className="p-0">
          {tableContent}
        </CardContent>
      </Card>
    </>
  )
}
