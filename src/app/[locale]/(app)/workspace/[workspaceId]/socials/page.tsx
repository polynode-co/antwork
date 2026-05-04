'use client'

import { useEffect } from 'react'
import { useParams, useSearchParams, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { useWorkspace } from '@/contexts/workspace-context'
import { SocialsTab } from '@/components/brand-hub/socials-tab'
import { BrandedLoading } from '@/components/ui/branded-loading'

const PLATFORM_LABELS: Record<string, string> = {
  linkedin: 'LinkedIn',
  x: 'X',
  facebook: 'Facebook',
  threads: 'Threads',
  youtube: 'YouTube',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  pinterest: 'Pinterest',
}

function platformName(platform: string | undefined): string {
  if (!platform) return 'Account'
  return PLATFORM_LABELS[platform] || platform.charAt(0).toUpperCase() + platform.slice(1)
}

export default function SocialsPage() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const workspaceId = params.workspaceId as string
  const { currentWorkspace, loading } = useWorkspace()

  // Surface success/error toasts from OAuth redirects (?success=linkedin_connected, ?error=...).
  useEffect(() => {
    const success = searchParams.get('success')
    const error = searchParams.get('error')
    if (!success && !error) return

    if (success) {
      const platform = success.replace(/_connected$/, '')
      toast.success(`${platformName(platform)} connected`)
    } else if (error) {
      const platform = error.replace(/_connection_failed$/, '').replace(/_(?:account_limit_reached|auth_failed)$/, '')
      toast.error(`Failed to connect ${platformName(platform)}. Please try again.`)
    }

    // Strip the params so they don't re-fire on refresh.
    const url = new URL(window.location.href)
    url.searchParams.delete('success')
    url.searchParams.delete('error')
    router.replace(`${url.pathname}${url.search}${url.hash}`)
  }, [searchParams, router])

  if (loading || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full w-full bg-[#FDFCF9]">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-[#FDFCF9] text-[#1A1A1A]">
      <div className="max-w-[1280px] mx-auto px-6 md:px-10 py-5 md:py-6 flex flex-col gap-5">
        {/* Header */}
        <header className="flex items-baseline justify-between gap-4 flex-wrap">
          <h1 className="font-sans font-semibold text-[#1A1A1A] text-[18px] tracking-[-0.005em]">
            Socials
          </h1>
        </header>

        <SocialsTab workspaceId={workspaceId} hideHeader />
      </div>
    </div>
  )
}
