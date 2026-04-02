'use client'

import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSubscription } from '@/hooks/use-subscription'
import { useRouter } from '@/i18n/routing'
import { useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { doc, setDoc, Timestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { AntworkLogo } from '@/components/ui/antwork-logo'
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

      // 2b. Upload logo if provided
      if (result.logoFile) {
        try {
          const logoUrl = await StorageService.uploadWorkspaceLogo(workspaceId, result.logoFile)
          await setDoc(brandDnaRef, {
            brandIdentity: { branding: { logo: logoUrl } },
          }, { merge: true })
        } catch (e) {
          console.error('Logo upload failed:', e)
        }
      }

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

      // 5. Redirect to new workspace (hard redirect to ensure auth guard picks up new subscription)
      toast.success(t('created'))
      const showTour = needsFreeTrial ? '?showTour=true' : ''
      window.location.href = `/workspace/${workspaceId}/dashboard${showTour}`
    } catch (error) {
      console.error('Error creating workspace:', error)
      toast.error(t('createError'))
    }
  }

  return (
    <div className="min-h-svh bg-[#0A0A0A] flex flex-col items-center justify-center px-4">
      <div className="w-full max-w-md space-y-8">
        {/* Header */}
        <div className="flex flex-col items-center gap-4">
          <AntworkLogo className="h-8" />
          <div className="text-center space-y-2">
            <h1 className="font-jetbrains text-xl font-bold text-[#FAFAFA]">
              {t('title')}
            </h1>
            <p className="font-jetbrains text-xs text-[#6B7280]">
              {t('subtitle')}
            </p>
          </div>
        </div>

        {/* Form */}
        <div className="border border-[#1a1a1a] bg-[#0F0F0F] p-6">
          <WorkspaceSetupForm
            onSubmit={handleSubmit}
            submitLabel={t('create')}
          />
        </div>

        {/* Back link */}
        <button
          onClick={() => router.back()}
          className="w-full text-center font-jetbrains text-xs text-[#4B5563] hover:text-[#9CA3AF] transition-colors"
        >
          {t('back')}
        </button>
      </div>
    </div>
  )
}
