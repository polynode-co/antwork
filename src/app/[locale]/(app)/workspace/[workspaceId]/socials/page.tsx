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
      <div className="max-w-[1280px] mx-auto px-6 md:px-12 py-6 md:py-8 flex flex-col gap-7">
        {/* Editorial header */}
        <header className="flex flex-col gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-px bg-[#FF6D1F]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
              Inspector  ·  Socials
            </span>
          </div>
          <h1 className="font-playfair font-semibold text-[#1A1A1A] text-[22px] md:text-[26px] leading-[1.2] tracking-[-0.015em]">
            Socials
          </h1>
          <p className="font-sans text-[#555555] text-[13.5px] leading-[1.55] max-w-[640px]">
            Connect once. Your AI publishes from then on.
          </p>
        </header>

        <SocialsTab workspaceId={workspaceId} hideHeader />
      </div>
    </div>
  )
}
