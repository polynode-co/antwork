'use client'

import React from 'react'
import { Card, CardContent } from '@/components/ui/card'
import {
  Target,
  FileText,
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
  const brief = campaign.settings?.brief

  if (!brief || !brief.trim()) {
    return null
  }

  return (
    <div className="mb-6">
      <Card className="border-l-4 border-l-emerald-500 border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
        <CardContent className="p-6">
          <div className="flex items-center gap-2 mb-3">
            <Target className="h-5 w-5 text-emerald-500" />
            <h3 className="font-semibold text-palette-navy dark:text-palette-cream">{t('campaignFocus')}</h3>
          </div>
          <div className="flex items-start gap-2">
            <FileText className="h-4 w-4 text-gray-400 dark:text-palette-cream/40 mt-0.5 flex-shrink-0" />
            <p className="text-sm text-gray-700 dark:text-palette-cream/80 whitespace-pre-line">{brief}</p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
