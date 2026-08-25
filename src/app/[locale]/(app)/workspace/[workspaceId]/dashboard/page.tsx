'use client'

import { useEffect } from 'react'
import { useParams } from 'next/navigation'
import { useRouter } from '@/i18n/routing'
import { BrandedLoading } from '@/components/ui/branded-loading'

/**
 * `/dashboard` was renamed to `/analytics`, which is what the page has always
 * actually been — engagement totals, trends, top posts, best posting times.
 *
 * Kept as a redirect rather than deleted. This path is linked from outside the
 * app: it is in bookmarks and browser history, it is the error
 * destination for several OAuth callbacks, and an authorization that started
 * before the deploy still comes back to it. The query string carries across so
 * a late `?error=threads_auth_invalid` still surfaces.
 *
 * Read from `window.location` rather than `useSearchParams` so this page needs
 * no Suspense boundary to prerender.
 */
export default function DashboardRedirectPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string

  useEffect(() => {
    if (!workspaceId) return
    const search = typeof window === 'undefined' ? '' : window.location.search
    router.replace(`/workspace/${workspaceId}/analytics${search}` as never)
  }, [router, workspaceId])

  return (
    <div className="flex items-center justify-center h-full w-full bg-[#FDFCF9]">
      <BrandedLoading />
    </div>
  )
}
