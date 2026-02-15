'use client'

import React from 'react'
import dynamic from 'next/dynamic'
import { BrandedLoading } from '@/components/ui/branded-loading'

const CampaignDetailsContent = dynamic(
  () => import('./campaign-details-content'),
  {
    ssr: false,
    loading: () => (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    ),
  }
)

export default function CampaignDetailsPage() {
  return <CampaignDetailsContent />
}
