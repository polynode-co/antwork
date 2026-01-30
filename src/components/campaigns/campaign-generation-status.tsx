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
  Calendar,
  Target,
  MessageSquare
} from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'
import { useAICreditToast } from '@/hooks/use-ai-credit-toast'
import { Campaign } from '@/types/database'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'

interface PlannedPost {
  scheduledFor: string
  suggestedTime: string
  platforms: string[]
  targetAudience?: string[]
  goal?: string
  voice?: string
  postFocus?: string
  topics?: string[]
}

interface PlanData {
  description?: string
  estimatedPosts?: number
  posts?: PlannedPost[]
}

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
  const [isRetryingPlan, setIsRetryingPlan] = React.useState(false)
  const [planData, setPlanData] = React.useState<PlanData | null>(null)
  const [showPlanModal, setShowPlanModal] = React.useState(false)
  const [isLoadingPlanData, setIsLoadingPlanData] = React.useState(false)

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
    return status === 'in_review' || status === 'scheduled' || status === 'running' || status === 'published'
  }, [campaign?.status, postGenerationStatus])

  // Check if review has been completed (campaign has reviewCompletedAt)
  const isReviewCompleted = React.useMemo(() => {
    return !!campaign?.reviewCompletedAt
  }, [campaign?.reviewCompletedAt])

  // Fetch plan data for the modal (only when needed)
  React.useEffect(() => {
    const fetchPlanData = async () => {
      if (!campaign?.id || !isPlanApproved || planData) return

      try {
        setIsLoadingPlanData(true)
        const token = user ? await user.getIdToken() : null
        const headers: HeadersInit = {}
        if (token) {
          headers['Authorization'] = `Bearer ${token}`
        }

        const response = await fetch(`/api/ai/campaigns/${campaign.id}/plan`, {
          headers
        })

        const data = await response.json()
        setPlanData(data.plan || null)
      } catch (error) {
        console.error('Error fetching plan data:', error)
      } finally {
        setIsLoadingPlanData(false)
      }
    }

    fetchPlanData()
  }, [campaign?.id, isPlanApproved, planData, user])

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
    <>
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
              ) : planState === 'approved' ? (
                <Button
                  onClick={() => setShowPlanModal(true)}
                  disabled={isLoadingPlanData}
                  size="sm"
                  variant="ghost"
                  className="bg-emerald-600 dark:bg-emerald-600 text-white dark:text-white hover:bg-emerald-700 dark:hover:bg-emerald-700"
                >
                  <Sparkles className="h-4 w-4 mr-1.5" />
                  {t('viewPlanSummary')}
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

    {/* Plan Summary Modal */}
    <Dialog open={showPlanModal} onOpenChange={setShowPlanModal}>
      <DialogContent className="max-w-2xl max-h-[80vh] bg-white dark:bg-palette-dark-lighter border border-gray-200 dark:border-palette-cream/10">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-semibold text-palette-navy dark:text-palette-cream">
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
            {t('planSummaryModal.title')}
          </DialogTitle>
        </DialogHeader>
        <ScrollArea className="max-h-[60vh] pr-4">
          <div className="space-y-6">
            {/* Campaign Description */}
            {planData?.description && (
              <div>
                <h4 className="text-sm font-medium text-palette-navy dark:text-palette-cream mb-2 flex items-center gap-2">
                  <Target className="h-4 w-4 text-palette-orange" />
                  {t('planSummaryModal.description')}
                </h4>
                <p className="text-sm text-gray-600 dark:text-palette-cream/70">
                  {planData.description}
                </p>
              </div>
            )}

            {/* Posts Summary */}
            {planData?.posts && planData.posts.length > 0 && (
              <div>
                <h4 className="text-sm font-medium text-palette-navy dark:text-palette-cream mb-3 flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-palette-orange" />
                  {t('planSummaryModal.plannedPosts', { count: planData.posts.length })}
                </h4>
                <div className="space-y-3">
                  {planData.posts.map((post, index) => (
                    <div
                      key={index}
                      className="p-3 rounded-lg bg-gray-50 dark:bg-palette-dark border border-gray-200 dark:border-palette-cream/10"
                    >
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium px-2 py-0.5 rounded bg-palette-orange/10 text-palette-orange">
                            #{index + 1}
                          </span>
                          <span className="text-sm font-medium text-palette-navy dark:text-palette-cream">
                            {new Date(post.scheduledFor).toLocaleDateString('en-US', {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric'
                            })}
                          </span>
                          {post.suggestedTime && (
                            <span className="text-xs text-gray-500 dark:text-palette-cream/60">
                              {post.suggestedTime}
                            </span>
                          )}
                        </div>
                        {post.platforms && post.platforms.length > 0 && (
                          <div className="flex items-center gap-1">
                            {post.platforms.map((platform) => (
                              <span
                                key={platform}
                                className="text-xs px-1.5 py-0.5 rounded bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-palette-cream/70"
                              >
                                {platform}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      {post.postFocus && (
                        <p className="text-sm text-gray-600 dark:text-palette-cream/70 flex items-start gap-2">
                          <MessageSquare className="h-3.5 w-3.5 mt-0.5 flex-shrink-0 text-gray-400" />
                          {post.postFocus}
                        </p>
                      )}
                      {post.goal && (
                        <div className="mt-2 flex items-center gap-2">
                          <span className="text-xs text-gray-500 dark:text-palette-cream/50">Goal:</span>
                          <span className="text-xs font-medium text-palette-navy dark:text-palette-cream">{post.goal}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Empty state */}
            {(!planData?.posts || planData.posts.length === 0) && !planData?.description && (
              <div className="text-center py-8">
                <FileText className="h-12 w-12 text-gray-300 dark:text-palette-cream/30 mx-auto mb-2" />
                <p className="text-sm text-gray-500 dark:text-palette-cream/60">
                  {t('planSummaryModal.noData')}
                </p>
              </div>
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
    </>
  )
}
