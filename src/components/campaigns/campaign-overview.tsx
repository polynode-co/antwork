'use client'

import React from 'react'
import Image from 'next/image'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import {
  CalendarDays,
  Clock,
  Target,
  Users,
  Repeat,
  Globe,
  Hash,
} from 'lucide-react'
import { Campaign, SocialAccount } from '@/types/database'

// Platform icon helper
const getPlatformIconInfo = (platform: string) => {
  switch (platform.toLowerCase()) {
    case 'linkedin':
      return { icon: 'in', isImage: false }
    case 'x':
      return { icon: '𝕏', isImage: false }
    case 'facebook':
      return { icon: 'f', isImage: false }
    case 'threads':
      return { icon: '/threads-logo.webp', isImage: true }
    case 'youtube':
      return { icon: '/youtube-logo.svg', isImage: true }
    case 'instagram':
      return { icon: '/instagram-logo.png', isImage: true }
    case 'tiktok':
      return { icon: '/tiktok-logo.svg', isImage: true }
    case 'pinterest':
      return { icon: '/pinterest-logo.svg', isImage: true }
    default:
      return { icon: platform.charAt(0).toUpperCase(), isImage: false }
  }
}

const getPlatformName = (platform: string) => {
  switch (platform.toLowerCase()) {
    case 'x':
      return 'X'
    case 'linkedin':
      return 'LinkedIn'
    case 'facebook':
      return 'Facebook'
    case 'threads':
      return 'Threads'
    case 'youtube':
      return 'YouTube'
    case 'instagram':
      return 'Instagram'
    case 'tiktok':
      return 'TikTok'
    case 'pinterest':
      return 'Pinterest'
    default:
      return platform.charAt(0).toUpperCase() + platform.slice(1)
  }
}

interface CampaignOverviewProps {
  campaign: Campaign
  socialAccounts: SocialAccount[]
  locale: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  t: (key: string, values?: Record<string, any>) => string
}

export function CampaignOverview({
  campaign,
  socialAccounts,
  locale,
  t,
}: CampaignOverviewProps) {
  // Calculate campaign duration
  const startDate = campaign.startDate ? new Date(campaign.startDate) : null
  const endDate = campaign.endDate ? new Date(campaign.endDate) : null
  const durationDays = startDate && endDate
    ? Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)) + 1
    : null

  // Get unique platforms from campaign settings
  const campaignPlatforms = campaign.settings?.platforms || []

  // Get connected accounts for these platforms
  const connectedAccounts = socialAccounts.filter(account =>
    campaignPlatforms.some(p =>
      typeof p === 'string'
        ? p.toLowerCase() === account.platform.toLowerCase() || p === account.id
        : false
    )
  )

  // Get unique platform names
  const uniquePlatforms = Array.from(new Set(connectedAccounts.map(a => a.platform.toLowerCase())))

  // Parse target audience (could be string or array)
  const targetAudienceList = React.useMemo((): string[] => {
    const audience = campaign.settings?.targetAudience
    if (!audience) return []
    if (Array.isArray(audience)) return audience as string[]
    // Try to split by common delimiters if it's a string
    if (typeof audience === 'string') {
      // Check if it's comma-separated or has line breaks
      if (audience.includes(',')) {
        return audience.split(',').map((s: string) => s.trim()).filter(Boolean)
      }
      if (audience.includes('\n')) {
        return audience.split('\n').map((s: string) => s.trim()).filter(Boolean)
      }
      // Return as single item
      return [audience]
    }
    return []
  }, [campaign.settings?.targetAudience])

  // Parse goals from contentPurpose in settings
  const goalsList = React.useMemo((): string[] => {
    const goals = campaign.settings?.contentPurpose
    if (!goals) return []
    if (Array.isArray(goals)) return goals
    return []
  }, [campaign.settings?.contentPurpose])

  // Format date nicely
  const formatDate = (date: Date) => {
    return date.toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }

  // Format frequency nicely
  const formatFrequency = (frequency: string | undefined) => {
    if (!frequency) return t('notSet')
    // Convert snake-case or kebab-case to readable text
    return frequency
      .replace(/[-_]/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .split(' ')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ')
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
      {/* Date Range Card */}
      <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
        <CardContent className="p-5">
          <div className="flex items-center gap-2 mb-4">
            <CalendarDays className="h-4 w-4 text-blue-500 dark:text-blue-400" />
            <h3 className="font-medium text-palette-navy dark:text-palette-cream">
              {t('dateRange')}
            </h3>
          </div>

          <div className="space-y-3">
            {/* Timeline visualization */}
            <div className="flex items-center gap-3">
              <div className="flex-1">
                <p className="text-xs text-gray-500 dark:text-palette-cream/60 mb-1">{t('startDate')}</p>
                <p className="text-sm font-medium text-palette-navy dark:text-palette-cream">
                  {startDate ? formatDate(startDate) : t('notSet')}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <div className="w-1.5 h-1.5 rounded-full bg-blue-400" />
                <div className="w-10 h-px bg-gray-300 dark:bg-palette-cream/30" />
                <div className="w-1.5 h-1.5 rounded-full bg-gray-300 dark:bg-palette-cream/30" />
              </div>
              <div className="flex-1 text-right">
                <p className="text-xs text-gray-500 dark:text-palette-cream/60 mb-1">{t('endDate')}</p>
                <p className="text-sm font-medium text-palette-navy dark:text-palette-cream">
                  {endDate ? formatDate(endDate) : t('notSet')}
                </p>
              </div>
            </div>

            {/* Duration badge */}
            {durationDays && (
              <div className="flex items-center justify-center">
                <span className="inline-flex items-center text-xs text-gray-500 dark:text-palette-cream/60 bg-gray-100 dark:bg-palette-dark px-2 py-0.5 rounded-full">
                  <Clock className="h-3 w-3 mr-1" />
                  {durationDays} {durationDays === 1 ? t('day') : t('days')}
                </span>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Platforms & Frequency Card */}
      <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
        <CardContent className="p-5">
          <div className="flex items-center gap-2 mb-4">
            <Globe className="h-4 w-4 text-purple-500 dark:text-purple-400" />
            <h3 className="font-medium text-palette-navy dark:text-palette-cream">
              {t('platformsAndSchedule')}
            </h3>
          </div>

          <div className="space-y-4">
            {/* Platforms */}
            <div>
              <p className="text-xs text-gray-500 dark:text-palette-cream/60 mb-2">{t('platforms')}</p>
              <div className="flex flex-wrap gap-1.5">
                {uniquePlatforms.length > 0 ? (
                  uniquePlatforms.map(platform => {
                    const iconInfo = getPlatformIconInfo(platform)
                    return (
                      <Badge
                        key={platform}
                        variant="outline"
                        className="bg-gray-50 dark:bg-palette-dark border-gray-200 dark:border-palette-cream/15 text-palette-navy dark:text-palette-cream py-1 px-2 font-normal"
                      >
                        {iconInfo.isImage ? (
                          <Image
                            src={iconInfo.icon}
                            alt={platform}
                            width={14}
                            height={14}
                            className="mr-1.5"
                          />
                        ) : (
                          <span className="w-3.5 h-3.5 mr-1.5 flex items-center justify-center text-xs font-medium">
                            {iconInfo.icon}
                          </span>
                        )}
                        <span>{getPlatformName(platform)}</span>
                      </Badge>
                    )
                  })
                ) : (
                  <span className="text-sm text-gray-400 dark:text-palette-cream/50">{t('notSet')}</span>
                )}
              </div>
            </div>

            {/* Frequency */}
            <div>
              <p className="text-xs text-gray-500 dark:text-palette-cream/60 mb-2">{t('postFrequency')}</p>
              <span className="inline-flex items-center text-sm text-palette-navy dark:text-palette-cream">
                <Repeat className="h-3.5 w-3.5 mr-1.5 text-purple-400 dark:text-purple-400" />
                {formatFrequency(campaign.postFrequency)}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Audience & Goals Card */}
      <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
        <CardContent className="p-5">
          <div className="flex items-center gap-2 mb-4">
            <Target className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
            <h3 className="font-medium text-palette-navy dark:text-palette-cream">
              {t('audienceAndGoals')}
            </h3>
          </div>

          <div className="space-y-4">
            {/* Target Audience */}
            {targetAudienceList.length > 0 && (
              <div>
                <p className="text-xs text-gray-500 dark:text-palette-cream/60 mb-2 flex items-center gap-1">
                  <Users className="h-3 w-3" />
                  {t('targetAudience')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {targetAudienceList.slice(0, 4).map((audience: string, idx: number) => (
                    <Badge
                      key={idx}
                      variant="outline"
                      className="bg-gray-50 dark:bg-palette-dark border-gray-200 dark:border-palette-cream/15 text-palette-navy dark:text-palette-cream text-xs py-0.5 font-normal"
                    >
                      {audience}
                    </Badge>
                  ))}
                  {targetAudienceList.length > 4 && (
                    <Badge
                      variant="outline"
                      className="bg-gray-50 dark:bg-palette-dark border-gray-200 dark:border-palette-cream/15 text-gray-500 dark:text-palette-cream/60 text-xs py-0.5 font-normal"
                    >
                      +{targetAudienceList.length - 4} {t('more')}
                    </Badge>
                  )}
                </div>
              </div>
            )}

            {/* Goals */}
            {goalsList.length > 0 && (
              <div>
                <p className="text-xs text-gray-500 dark:text-palette-cream/60 mb-2 flex items-center gap-1">
                  <Hash className="h-3 w-3" />
                  {t('goals')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {goalsList.slice(0, 3).map((goal: string, idx: number) => (
                    <Badge
                      key={idx}
                      variant="outline"
                      className="bg-gray-50 dark:bg-palette-dark border-gray-200 dark:border-palette-cream/15 text-palette-navy dark:text-palette-cream text-xs py-0.5 font-normal"
                    >
                      {goal}
                    </Badge>
                  ))}
                  {goalsList.length > 3 && (
                    <Badge
                      variant="outline"
                      className="bg-gray-50 dark:bg-palette-dark border-gray-200 dark:border-palette-cream/15 text-gray-500 dark:text-palette-cream/60 text-xs py-0.5 font-normal"
                    >
                      +{goalsList.length - 3} {t('more')}
                    </Badge>
                  )}
                </div>
              </div>
            )}

            {/* Empty state */}
            {targetAudienceList.length === 0 && goalsList.length === 0 && (
              <p className="text-sm text-gray-400 dark:text-palette-cream/50">{t('noAudienceOrGoals')}</p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
