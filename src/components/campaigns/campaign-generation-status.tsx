'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import {
  Sparkles,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Clock,
} from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'
import { useAICreditToast } from '@/hooks/use-ai-credit-toast'
import { Campaign } from '@/types/database'
import { useLocale } from 'next-intl'

interface CampaignGenerationStatusProps {
  campaign: Campaign
  workspaceId: string
  // Plan status
  planGenerationStatus?: 'pending' | 'generating' | 'completed' | 'failed'
  planGenerationError?: string
  isPlanGenerating: boolean
  hasPlanFailed: boolean
  isPlanCompleted: boolean
  // Post status
  postGenerationStatus?: 'idle' | 'pending' | 'generating' | 'completed' | 'failed'
  postGenerationError?: string
  postGenerationProgress?: { current: number; total: number }
  isPostGenerating: boolean
  hasPostFailed: boolean
  isPostCompleted: boolean
  // Callbacks
  onRetryPlan?: () => void
  onRetryPosts?: () => void
  // Translations
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  t: (key: string, values?: Record<string, any>) => string
}

export function CampaignGenerationStatus({
  campaign,
  workspaceId,
  planGenerationStatus,
  planGenerationError,
  isPlanGenerating,
  hasPlanFailed,
  isPlanCompleted,
  postGenerationStatus,
  postGenerationError,
  postGenerationProgress,
  isPostGenerating,
  hasPostFailed,
  isPostCompleted,
  onRetryPlan,
  onRetryPosts,
  t,
}: CampaignGenerationStatusProps) {
  const router = useRouter()
  const { user } = useAuth()
  const { showCreditErrorToast } = useAICreditToast()
  const locale = useLocale()
  const [isRetryingPlan, setIsRetryingPlan] = React.useState(false)

  // Track previous failure states to show toast only on transition to failed
  const prevPlanFailedRef = React.useRef(hasPlanFailed)
  const prevPostFailedRef = React.useRef(hasPostFailed)

  // Helper to check if error is credits-related
  const isCreditsError = (error: string | undefined) => {
    return error?.toLowerCase().includes('credit') || false
  }

  // Get display message for error (translated for credits errors)
  const getErrorDisplayMessage = React.useCallback(
    (error: string | undefined) => {
      if (!error) return ''
      if (isCreditsError(error)) {
        return t('creditsError')
      }
      return error
    },
    [t]
  )

  // Show toast when plan generation fails
  React.useEffect(() => {
    if (hasPlanFailed && !prevPlanFailedRef.current && planGenerationError) {
      if (isCreditsError(planGenerationError)) {
        const isTrialing = planGenerationError.toLowerCase().includes('trial')
        showCreditErrorToast({ isTrialing })
      } else {
        const errorMessage = getErrorDisplayMessage(planGenerationError)
        toast.error(errorMessage)
      }
    }
    prevPlanFailedRef.current = hasPlanFailed
  }, [hasPlanFailed, planGenerationError, t, showCreditErrorToast, getErrorDisplayMessage])

  // Show toast when post generation fails
  React.useEffect(() => {
    if (hasPostFailed && !prevPostFailedRef.current && postGenerationError) {
      if (isCreditsError(postGenerationError)) {
        const isTrialing = postGenerationError.toLowerCase().includes('trial')
        showCreditErrorToast({ isTrialing })
      } else {
        const errorMessage = getErrorDisplayMessage(postGenerationError)
        toast.error(errorMessage)
      }
    }
    prevPostFailedRef.current = hasPostFailed
  }, [hasPostFailed, postGenerationError, t, showCreditErrorToast, getErrorDisplayMessage])

  // Check if plan has been approved by looking at campaign status OR post generation status
  // Plan is approved when:
  // 1. Campaign status has moved past 'planning' to 'in_review' or later
  // 2. OR post generation has started (meaning plan was approved to trigger post generation)
  const isPlanApproved = React.useMemo(() => {
    const status = campaign?.status
    // If post generation has started, plan must have been approved
    if (postGenerationStatus === 'pending' || postGenerationStatus === 'generating' || postGenerationStatus === 'completed') {
      return true
    }
    return status === 'in_review' || status === 'scheduled' || status === 'running' || status === 'completed'
  }, [campaign?.status, postGenerationStatus])

  // Check if review has been completed (campaign has reviewCompletedAt)
  const isReviewCompleted = React.useMemo(() => {
    return !!campaign?.reviewCompletedAt
  }, [campaign?.reviewCompletedAt])

  // Default retry plan handler
  const handleRetryPlan = async () => {
    if (onRetryPlan) {
      onRetryPlan()
      return
    }

    if (!user?.uid || !campaign) return

    setIsRetryingPlan(true)

    try {
      const token = await user.getIdToken()
      const platforms = campaign.settings?.platforms || []

      const response = await fetch(`/api/ai/campaigns/${campaign.id}/plan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
          platforms,
          userLocale: locale,
        }),
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Unknown error' }))
        throw new Error(errorData.error || 'Failed to generate plan')
      }

      toast.success(t('planGenerationStarted'))
    } catch (error) {
      console.error('Error retrying plan generation:', error)
      const errorMessage = error instanceof Error ? error.message : t('planGenerationFailed')
      const errorIsCreditsError = isCreditsError(errorMessage)

      if (errorIsCreditsError) {
        const isTrialing = errorMessage.toLowerCase().includes('trial')
        showCreditErrorToast({ isTrialing })
      } else {
        toast.error(errorMessage)
      }
    } finally {
      setIsRetryingPlan(false)
    }
  }

  // Default retry posts handler (redirects to topics page)
  const handleRetryPosts = () => {
    if (onRetryPosts) {
      onRetryPosts()
      return
    }
    router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}/topics`)
  }

  // Navigate to topics page
  const goToPlan = () => {
    router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}/topics`)
  }

  // Navigate to review
  const goToReview = () => {
    router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}/review`)
  }

  // Determine plan card state
  const getPlanCardState = () => {
    if (isPlanGenerating) return 'generating'
    if (hasPlanFailed) return 'failed'
    if (isPlanCompleted) {
      if (isPlanApproved) return 'approved'
      return 'completed'
    }
    if (planGenerationStatus === undefined) return 'idle'
    return 'idle'
  }

  // Determine post card state
  const getPostCardState = () => {
    if (isPostGenerating) return 'generating'
    if (hasPostFailed) return 'failed'
    if (isPostCompleted) {
      if (isReviewCompleted) return 'reviewed'
      return 'completed'
    }
    if (postGenerationStatus === undefined || postGenerationStatus === 'idle') return 'idle'
    return 'idle'
  }

  const planState = getPlanCardState()
  const postState = getPostCardState()

  // Progress percentage for post generation
  const postProgressPercent = postGenerationProgress
    ? Math.round((postGenerationProgress.current / postGenerationProgress.total) * 100)
    : 0

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
      {/* Plan Generation Card */}
      <div
        className={`relative overflow-hidden rounded-xl border transition-all ${
          planState === 'generating' ? 'border-blue-200 dark:border-blue-700/50 shadow-sm shadow-blue-100 dark:shadow-blue-900/20' :
          planState === 'failed' ? 'border-red-200 dark:border-red-700/50 shadow-sm shadow-red-100 dark:shadow-red-900/20' :
          planState === 'approved' ? 'border-emerald-200 dark:border-emerald-700/50' :
          'border-gray-200 dark:border-palette-cream/10'
        }`}
      >
        {/* Accent top border */}
        <div className={`h-1 w-full ${
          planState === 'generating' ? 'bg-gradient-to-r from-blue-400 to-blue-600' :
          planState === 'failed' ? 'bg-gradient-to-r from-red-400 to-red-600' :
          planState === 'approved' ? 'bg-gradient-to-r from-emerald-400 to-emerald-600' :
          planState === 'completed' ? 'bg-gradient-to-r from-amber-400 to-amber-600' :
          'bg-gradient-to-r from-gray-200 to-gray-300 dark:from-palette-cream/10 dark:to-palette-cream/20'
        }`} />

        <div className={`p-5 ${
          planState === 'generating' ? 'bg-blue-50/50 dark:bg-blue-950/20' :
          planState === 'failed' ? 'bg-red-50/50 dark:bg-red-950/20' :
          'bg-white dark:bg-palette-dark-lighter'
        }`}>
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-4">
              {/* Icon */}
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                planState === 'generating' ? 'bg-blue-100 dark:bg-blue-900/40' :
                planState === 'failed' ? 'bg-red-100 dark:bg-red-900/40' :
                planState === 'approved' ? 'bg-emerald-100 dark:bg-emerald-900/40' :
                planState === 'completed' ? 'bg-amber-100 dark:bg-amber-900/40' :
                'bg-gray-100 dark:bg-palette-cream/5'
              }`}>
                {planState === 'generating' ? (
                  <RefreshCw className="h-5 w-5 text-blue-600 dark:text-blue-400 animate-spin" />
                ) : planState === 'failed' ? (
                  <AlertTriangle className="h-5 w-5 text-red-500 dark:text-red-400" />
                ) : planState === 'approved' ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-500 dark:text-emerald-400" />
                ) : planState === 'completed' ? (
                  <Clock className="h-5 w-5 text-amber-500 dark:text-amber-400" />
                ) : (
                  <Sparkles className="h-5 w-5 text-gray-400 dark:text-gray-500" />
                )}
              </div>

              {/* Content */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-palette-navy dark:text-palette-cream">
                    {t('planCard.title')}
                  </h3>
                  <span className={`inline-flex items-center text-[11px] font-medium px-2 py-0.5 rounded-full ${
                    planState === 'generating' ? 'bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300' :
                    planState === 'failed' ? 'bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300' :
                    planState === 'approved' ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300' :
                    planState === 'completed' ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300' :
                    'bg-gray-100 dark:bg-palette-cream/10 text-gray-500 dark:text-palette-cream/50'
                  }`}>
                    {planState === 'generating' ? t('planCard.generating') :
                     planState === 'failed' ? t('planCard.failed') :
                     planState === 'approved' ? t('planCard.approved') :
                     planState === 'completed' ? t('planCard.pendingReview') :
                     t('planCard.idle')}
                  </span>
                </div>
                {planState === 'failed' && planGenerationError && (
                  <p className="text-xs text-red-500 dark:text-red-400 mt-1.5 break-words">
                    {getErrorDisplayMessage(planGenerationError)}
                  </p>
                )}
              </div>
            </div>

            {/* Action Button */}
            <div className="flex-shrink-0 ml-3">
              {planState === 'failed' ? (
                <Button
                  onClick={handleRetryPlan}
                  disabled={isRetryingPlan}
                  size="sm"
                  variant="outline"
                  className="border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                >
                  {isRetryingPlan ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="h-4 w-4" />
                  )}
                  <span className="ml-1.5">{t('retry')}</span>
                </Button>
              ) : planState === 'completed' ? (
                <Button
                  onClick={goToPlan}
                  size="sm"
                  className="bg-palette-navy dark:bg-palette-orange text-white hover:bg-palette-navy/90 dark:hover:bg-palette-orange/90"
                >
                  <Sparkles className="h-4 w-4 mr-1.5" />
                  {t('reviewPlan')}
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Post Generation Card */}
      <div
        className={`relative overflow-hidden rounded-xl border transition-all ${
          postState === 'generating' ? 'border-purple-200 dark:border-purple-700/50 shadow-sm shadow-purple-100 dark:shadow-purple-900/20' :
          postState === 'failed' ? 'border-red-200 dark:border-red-700/50 shadow-sm shadow-red-100 dark:shadow-red-900/20' :
          postState === 'reviewed' ? 'border-emerald-200 dark:border-emerald-700/50' :
          'border-gray-200 dark:border-palette-cream/10'
        }`}
      >
        {/* Accent top border / progress bar */}
        {postState === 'generating' && postGenerationProgress ? (
          <div className="h-1 w-full bg-purple-100 dark:bg-purple-900/30">
            <div
              className="h-full bg-gradient-to-r from-purple-400 to-purple-600 transition-all duration-500 ease-out"
              style={{ width: `${postProgressPercent}%` }}
            />
          </div>
        ) : (
          <div className={`h-1 w-full ${
            postState === 'generating' ? 'bg-gradient-to-r from-purple-400 to-purple-600' :
            postState === 'failed' ? 'bg-gradient-to-r from-red-400 to-red-600' :
            postState === 'reviewed' ? 'bg-gradient-to-r from-emerald-400 to-emerald-600' :
            postState === 'completed' ? 'bg-gradient-to-r from-amber-400 to-amber-600' :
            'bg-gradient-to-r from-gray-200 to-gray-300 dark:from-palette-cream/10 dark:to-palette-cream/20'
          }`} />
        )}

        <div className={`p-5 ${
          postState === 'generating' ? 'bg-purple-50/50 dark:bg-purple-950/20' :
          postState === 'failed' ? 'bg-red-50/50 dark:bg-red-950/20' :
          'bg-white dark:bg-palette-dark-lighter'
        }`}>
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-4">
              {/* Icon */}
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                postState === 'generating' ? 'bg-purple-100 dark:bg-purple-900/40' :
                postState === 'failed' ? 'bg-red-100 dark:bg-red-900/40' :
                postState === 'reviewed' ? 'bg-emerald-100 dark:bg-emerald-900/40' :
                postState === 'completed' ? 'bg-amber-100 dark:bg-amber-900/40' :
                'bg-gray-100 dark:bg-palette-cream/5'
              }`}>
                {postState === 'generating' ? (
                  <RefreshCw className="h-5 w-5 text-purple-600 dark:text-purple-400 animate-spin" />
                ) : postState === 'failed' ? (
                  <AlertTriangle className="h-5 w-5 text-red-500 dark:text-red-400" />
                ) : postState === 'reviewed' ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-500 dark:text-emerald-400" />
                ) : postState === 'completed' ? (
                  <Clock className="h-5 w-5 text-amber-500 dark:text-amber-400" />
                ) : (
                  <FileText className="h-5 w-5 text-gray-400 dark:text-gray-500" />
                )}
              </div>

              {/* Content */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-palette-navy dark:text-palette-cream">
                    {t('postCard.title')}
                  </h3>
                  <span className={`inline-flex items-center text-[11px] font-medium px-2 py-0.5 rounded-full ${
                    postState === 'generating' ? 'bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300' :
                    postState === 'failed' ? 'bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300' :
                    postState === 'reviewed' ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300' :
                    postState === 'completed' ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300' :
                    'bg-gray-100 dark:bg-palette-cream/10 text-gray-500 dark:text-palette-cream/50'
                  }`}>
                    {postState === 'generating' ? (
                      postGenerationProgress
                        ? t('postCard.generatingProgress', { current: postGenerationProgress.current, total: postGenerationProgress.total })
                        : t('postCard.generating')
                    ) :
                     postState === 'failed' ? t('postCard.failed') :
                     postState === 'reviewed' ? t('postCard.reviewed') :
                     postState === 'completed' ? t('postCard.pendingReview') :
                     t('postCard.idle')}
                  </span>
                </div>
                {postState === 'failed' && postGenerationError && (
                  <p className="text-xs text-red-500 dark:text-red-400 mt-1.5 break-words">
                    {getErrorDisplayMessage(postGenerationError)}
                  </p>
                )}
              </div>
            </div>

            {/* Action Button */}
            <div className="flex-shrink-0 ml-3">
              {postState === 'failed' ? (
                <Button
                  onClick={handleRetryPosts}
                  size="sm"
                  variant="outline"
                  className="border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                >
                  <RefreshCw className="h-4 w-4 mr-1.5" />
                  {t('retry')}
                </Button>
              ) : postState === 'completed' ? (
                <Button
                  onClick={goToReview}
                  size="sm"
                  className="bg-palette-navy dark:bg-palette-orange text-white hover:bg-palette-navy/90 dark:hover:bg-palette-orange/90"
                >
                  <FileText className="h-4 w-4 mr-1.5" />
                  {t('reviewPosts')}
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
