'use client'

import { useEffect } from 'react'
import { useParams } from 'next/navigation'
import { useRouter } from '@/i18n/routing'
import { BrandedLoading } from '@/components/ui/branded-loading'

/**
 * `/socials` moved to `/connections`, which now covers both halves of setup —
 * the AI that drafts and the accounts that publish.
 *
 * This stays as a redirect rather than being deleted: the route is in users'
 * bookmarks and history, and an OAuth authorization started before the deploy
 * can still come back to the old path. The query string is carried across
 * verbatim so a late `?success=linkedin_connected` still reaches `SocialsTab`
 * and toasts.
 *
 * Read from `window.location` rather than `useSearchParams` so this page needs
 * no Suspense boundary to prerender.
 */
export default function SocialsRedirectPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string

  useEffect(() => {
    if (!workspaceId) return
    const search = typeof window === 'undefined' ? '' : window.location.search
    router.replace(`/workspace/${workspaceId}/connections${search}` as never)
  }, [router, workspaceId])

  return (
    <div className="flex items-center justify-center h-full w-full bg-[#FDFCF9]">
      <BrandedLoading />
    </div>
  )
}
