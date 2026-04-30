'use client'

import React from 'react'
import { useSearchParams } from 'next/navigation'
import { InstallPanel } from '@/components/onboarding/install-panel'

export function ConnectPageClient() {
  const searchParams = useSearchParams()
  const preselectedClientId = searchParams?.get('client') ?? null

  return <InstallPanel mode="public" preselectedClientId={preselectedClientId} />
}
