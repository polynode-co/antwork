'use client'

import React from 'react'
import { Card, CardContent } from '@/components/ui/card'
import {
  Target,
  Users,
  Hash,
} from 'lucide-react'
import { Campaign, SocialAccount } from '@/types/database'

interface CampaignOverviewProps {
  campaign: Campaign
  socialAccounts: SocialAccount[]
  locale: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  t: (key: string, values?: Record<string, any>) => string
}

export function CampaignOverview({
  campaign,
  t,
}: CampaignOverviewProps) {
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

  // Don't render if no audience or goals
  if (targetAudienceList.length === 0 && goalsList.length === 0) {
    return null
  }

  return (
    <div className="mb-6">
      <Card className="border-l-4 border-l-emerald-500 border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
        <CardContent className="p-6">
          <div className="flex items-center gap-2 mb-4">
            <Target className="h-5 w-5 text-emerald-500" />
            <h3 className="font-semibold text-palette-navy dark:text-palette-cream">{t('campaignFocus')}</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Target Audience Section */}
            {targetAudienceList.length > 0 && (
              <div>
                <p className="text-xs uppercase tracking-wide text-gray-500 dark:text-palette-cream/60 mb-3 flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" />
                  {t('targetAudience')}
                </p>
                <ul className="space-y-2">
                  {targetAudienceList.slice(0, 3).map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-emerald-400 flex-shrink-0" />
                      <span className="text-sm text-gray-700 dark:text-palette-cream/80 line-clamp-2" title={item}>{item}</span>
                    </li>
                  ))}
                  {targetAudienceList.length > 3 && (
                    <li className="text-xs text-gray-500 dark:text-palette-cream/50 ml-3.5">+{targetAudienceList.length - 3} {t('more')}</li>
                  )}
                </ul>
              </div>
            )}

            {/* Goals Section */}
            {goalsList.length > 0 && (
              <div>
                <p className="text-xs uppercase tracking-wide text-gray-500 dark:text-palette-cream/60 mb-3 flex items-center gap-1">
                  <Hash className="h-3.5 w-3.5" />
                  {t('goals')}
                </p>
                <ul className="space-y-2">
                  {goalsList.slice(0, 3).map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-blue-400 flex-shrink-0" />
                      <span className="text-sm text-gray-700 dark:text-palette-cream/80 line-clamp-2" title={item}>{item}</span>
                    </li>
                  ))}
                  {goalsList.length > 3 && (
                    <li className="text-xs text-gray-500 dark:text-palette-cream/50 ml-3.5">+{goalsList.length - 3} {t('more')}</li>
                  )}
                </ul>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
