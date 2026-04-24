'use client'

import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSubscription } from '@/hooks/use-subscription'
import { useRouter } from '@/i18n/routing'
import { useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { DatabaseService } from '@/services/database-service'
import { doc, setDoc, Timestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { WorkspaceSetupForm, WorkspaceSetupResult } from '@/components/onboarding/workspace-setup-form'

export default function NewWorkspacePage() {
  const { user } = useAuth()
  const { workspaces } = useWorkspace()
  const { subscription } = useSubscription()
  const router = useRouter()
  const params = useParams()
  const locale = (params.locale as string) || 'en'
  const t = useTranslations('workspaceNew')
  const isFirstWorkspace = workspaces.length === 0
  const needsFreeTrial = isFirstWorkspace && (!subscription || subscription.plan === 'free')

  const handleSubmit = async (result: WorkspaceSetupResult) => {
    if (!user?.uid) {
      toast.error('You must be logged in')
      return
    }

    try {
      // 1. Create workspace
      const workspaceId = await DatabaseService.createWorkspace(user.uid, {
        name: result.workspaceName,
        description: '',
      })

      // 2. Save brand_dna with website + language
      const brandDnaRef = doc(db, 'brand_dna', workspaceId)
      const brandDnaData: Record<string, unknown> = {
        workspaceId,
        updatedAt: Timestamp.now(),
        contentGuidelines: { language: result.language },
      }
      if (result.website) {
        brandDnaData.brandIdentity = { website: result.website }
      }
      await setDoc(brandDnaRef, brandDnaData, { merge: true })

      // 3. Trigger brand extraction if website provided (fire-and-forget)
      if (result.website) {
        try {
          const token = await user.getIdToken()
          fetch(`/api/workspace/${workspaceId}/setup`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ locale, brandingOnly: true }),
          }).catch(() => {})
        } catch { /* fire and forget */ }
      }

      // 4. Activate free trial for first-time users
      if (needsFreeTrial) {
        try {
          const token = await user.getIdToken()
          await fetch('/api/user/activate-free-plan', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          })
        } catch (e) {
          console.error('Free trial activation failed:', e)
        }
      }

      // 5. Redirect — first-time users go through the AI connect step before
      // landing in the dashboard. Returning users (already have a workspace)
      // jump straight to the dashboard.
      toast.success(t('created'))
      if (needsFreeTrial) {
        window.location.href = `/workspace/${workspaceId}/connect-ai`
      } else {
        window.location.href = `/workspace/${workspaceId}/dashboard`
      }
    } catch (error) {
      console.error('Error creating workspace:', error)
      toast.error(t('createError'))
    }
  }

  return (
    <div className="min-h-svh bg-[#FDFCF9] flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-md flex flex-col gap-8">
        {/* Editorial header */}
        <div className="flex flex-col items-center gap-5 text-center">
          <span className="flex items-center justify-center w-10 h-10 bg-[#FF6D1F] font-playfair italic font-bold text-[20px] text-[#FDFCF9]">
            A
          </span>
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-center gap-2.5">
              <span className="w-6 h-px bg-[#FF6D1F]" />
              <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
                Set up Antwork
              </span>
              <span className="w-6 h-px bg-[#FF6D1F]" />
            </div>
            <h1 className="font-playfair text-[32px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.1]">
              {t('title')}
            </h1>
            <p className="font-sans text-[13px] text-[#777777] leading-[1.55]">
              {t('subtitle')}
            </p>
          </div>
        </div>

        {/* Form */}
        <div className="border border-[#E5E2DC] bg-[#FAF7F1] p-6">
          <WorkspaceSetupForm onSubmit={handleSubmit} submitLabel={t('create')} />
        </div>

        {/* Back link */}
        <button
          onClick={() => router.back()}
          className="w-full text-center font-sans text-[12px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
        >
          {t('back')}
        </button>
      </div>
    </div>
  )
}
