'use client'

import { useParams } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { SocialsTab } from '@/components/brand-hub/socials-tab'
import { BrandedLoading } from '@/components/ui/branded-loading'

export default function SocialsPage() {
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const { currentWorkspace, loading } = useWorkspace()

  if (loading || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full w-full bg-[#FDFCF9]">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-[#FDFCF9] text-[#1A1A1A]">
      <div className="max-w-[1280px] mx-auto px-6 md:px-12 py-10 md:py-14 flex flex-col gap-9">
        {/* Editorial header */}
        <header className="flex flex-col gap-3.5">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-px bg-[#FF6D1F]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
              Inspector  ·  Socials
            </span>
          </div>
          <h1 className="font-playfair font-semibold text-[#1A1A1A] text-[34px] md:text-[42px] leading-[1.08] tracking-[-0.02em] max-w-[1100px]">
            Where your AI<br className="hidden md:block" /> can publish.
          </h1>
          <p className="font-sans text-[#555555] text-[15px] leading-[1.6] max-w-[760px]">
            Connect a social account once. After that, your AI publishes there with a
            single sentence — no copy-paste, no tab switching.
          </p>
        </header>

        <SocialsTab workspaceId={workspaceId} hideHeader />
      </div>
    </div>
  )
}
