'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import { Card, CardContent } from '@/components/ui/card'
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
          userLocale: locale, // Pass user's application language for plan content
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

  // Default retry posts handler (redirects to plan page)
  const handleRetryPosts = () => {
    if (onRetryPosts) {
      onRetryPosts()
      return
    }
    router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}/plan`)
  }

  // Navigate to plan
  const goToPlan = () => {
    router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}/plan`)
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

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
      {/* Plan Generation Card */}
      <Card className={`border transition-colors ${
        planState === 'generating' ? 'border-blue-200 dark:border-blue-800 bg-blue-50/30 dark:bg-blue-900/10' :
        planState === 'failed' ? 'border-red-200 dark:border-red-800 bg-red-50/30 dark:bg-red-900/10' :
        'border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter'
      }`}>
        <CardContent className="p-4">
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-3">
              {/* Icon */}
              <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-gray-100 dark:bg-gray-800">
                {planState === 'generating' ? (
                  <RefreshCw className="h-4 w-4 text-blue-500 dark:text-blue-400 animate-spin" />
                ) : planState === 'failed' ? (
                  <AlertTriangle className="h-4 w-4 text-red-500 dark:text-red-400" />
                ) : planState === 'approved' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                ) : planState === 'completed' ? (
                  <Clock className="h-4 w-4 text-amber-500 dark:text-amber-400" />
                ) : (
                  <Sparkles className="h-4 w-4 text-gray-400 dark:text-gray-500" />
                )}
              </div>

              {/* Content */}
              <div className="flex-1 min-w-0">
                <h3 className="font-medium text-palette-navy dark:text-palette-cream">
                  {t('planCard.title')}
                </h3>
                <p className={`text-sm mt-0.5 ${
                  planState === 'generating' ? 'text-blue-600 dark:text-blue-400' :
                  planState === 'failed' ? 'text-red-600 dark:text-red-400' :
                  planState === 'approved' ? 'text-emerald-600 dark:text-emerald-400' :
                  planState === 'completed' ? 'text-amber-600 dark:text-amber-400' :
                  'text-gray-500 dark:text-palette-cream/60'
                }`}>
                  {planState === 'generating' ? t('planCard.generating') :
                   planState === 'failed' ? t('planCard.failed') :
                   planState === 'approved' ? t('planCard.approved') :
                   planState === 'completed' ? t('planCard.pendingReview') :
                   t('planCard.idle')}
                </p>
                {planState === 'failed' && planGenerationError && (
                  <p className="text-xs text-red-500 dark:text-red-400 mt-1 break-words">
                    {getErrorDisplayMessage(planGenerationError)}
                  </p>
                )}
              </div>
            </div>

            {/* Action Button */}
            <div className="flex-shrink-0 ml-2">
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
                  className="bg-gray-900 dark:bg-palette-orange text-white hover:bg-gray-800 dark:hover:bg-palette-orange/90"
                >
                  <Sparkles className="h-4 w-4 mr-1.5" />
                  {t('reviewPlan')}
                </Button>
              ) : planState === 'generating' ? (
                <div className="flex items-center text-sm text-blue-600 dark:text-blue-400">
                  <Clock className="h-4 w-4 mr-1" />
                  {t('processing')}
                </div>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Post Generation Card */}
      <Card className={`border transition-colors ${
        postState === 'generating' ? 'border-purple-200 dark:border-purple-800 bg-purple-50/30 dark:bg-purple-900/10' :
        postState === 'failed' ? 'border-red-200 dark:border-red-800 bg-red-50/30 dark:bg-red-900/10' :
        'border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter'
      }`}>
        <CardContent className="p-4">
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-3">
              {/* Icon */}
              <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-gray-100 dark:bg-gray-800">
                {postState === 'generating' ? (
                  <RefreshCw className="h-4 w-4 text-purple-500 dark:text-purple-400 animate-spin" />
                ) : postState === 'failed' ? (
                  <AlertTriangle className="h-4 w-4 text-red-500 dark:text-red-400" />
                ) : postState === 'reviewed' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                ) : postState === 'completed' ? (
                  <Clock className="h-4 w-4 text-amber-500 dark:text-amber-400" />
                ) : (
                  <FileText className="h-4 w-4 text-gray-400 dark:text-gray-500" />
                )}
              </div>

              {/* Content */}
              <div className="flex-1 min-w-0">
                <h3 className="font-medium text-palette-navy dark:text-palette-cream">
                  {t('postCard.title')}
                </h3>
                <p className={`text-sm mt-0.5 ${
                  postState === 'generating' ? 'text-purple-600 dark:text-purple-400' :
                  postState === 'failed' ? 'text-red-600 dark:text-red-400' :
                  postState === 'reviewed' ? 'text-emerald-600 dark:text-emerald-400' :
                  postState === 'completed' ? 'text-amber-600 dark:text-amber-400' :
                  'text-gray-500 dark:text-palette-cream/60'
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
                </p>
                {postState === 'failed' && postGenerationError && (
                  <p className="text-xs text-red-500 dark:text-red-400 mt-1 break-words">
                    {getErrorDisplayMessage(postGenerationError)}
                  </p>
                )}
              </div>
            </div>

            {/* Action Button */}
            <div className="flex-shrink-0 ml-2">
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
                  variant="ghost"
                  className="bg-gray-900 dark:bg-palette-orange text-white dark:text-white hover:bg-black dark:hover:bg-palette-orange/90"
                >
                  <FileText className="h-4 w-4 mr-1.5" />
                  {t('reviewPosts')}
                </Button>
              ) : postState === 'generating' ? (
                <div className="flex items-center text-sm text-purple-600 dark:text-purple-400">
                  <Clock className="h-4 w-4 mr-1" />
                  {postGenerationProgress
                    ? `${postGenerationProgress.current}/${postGenerationProgress.total}`
                    : t('processing')}
                </div>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
