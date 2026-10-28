'use client'

import { useEffect } from 'react'
import { useRouter } from '@/i18n/routing'
import { BrandedLoading } from '@/components/ui/branded-loading'

/**
 * `/agency` is a hop, like `/home`: the all-clients view lives inside the
 * workspace layout (`/workspace/[id]/agency`) so it gets the sidebar, and
 * `/home?to=agency` picks the workspace to frame it in.
 */
export default function AgencyRedirect() {
  const router = useRouter()
  useEffect(() => {
    router.replace('/home?to=agency' as never)
  }, [router])
  return <BrandedLoading />
}
