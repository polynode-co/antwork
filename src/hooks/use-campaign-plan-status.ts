'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { doc, onSnapshot, Unsubscribe, getDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase'

export interface CampaignGenerationStatus {
  // Plan generation
  planGenerationStatus: 'pending' | 'generating' | 'completed' | 'failed' | undefined
  planGenerationError?: string
  // Post generation
  postGenerationStatus: 'idle' | 'pending' | 'generating' | 'completed' | 'failed' | undefined
  postGenerationError?: string
  postGenerationProgress?: { current: number; total: number }
}

// Keep backward compatibility alias
export type CampaignPlanStatus = CampaignGenerationStatus

/**
 * Hook to subscribe to campaign generation status in real-time
 * Tracks both plan generation and post generation status
 */
export function useCampaignPlanStatus(campaignId: string | null) {
  const [status, setStatus] = useState<CampaignGenerationStatus>({
    planGenerationStatus: undefined,
    planGenerationError: undefined,
    postGenerationStatus: undefined,
    postGenerationError: undefined,
    postGenerationProgress: undefined,
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const mountedRef = useRef(true)
  const retryCountRef = useRef(0)

  // Reset plan status function - call this when retrying plan generation
  const resetPlanStatus = useCallback(() => {
    setStatus(prev => ({
      ...prev,
      planGenerationStatus: 'pending',
      planGenerationError: undefined,
    }))
  }, [])

  // Reset post status function - call this when retrying post generation
  const resetPostStatus = useCallback(() => {
    setStatus(prev => ({
      ...prev,
      postGenerationStatus: 'pending',
      postGenerationError: undefined,
      postGenerationProgress: undefined,
    }))
  }, [])

  useEffect(() => {
    mountedRef.current = true

    if (!campaignId) {
      setLoading(false)
      setStatus({
        planGenerationStatus: undefined,
        planGenerationError: undefined,
        postGenerationStatus: undefined,
        postGenerationError: undefined,
        postGenerationProgress: undefined,
      })
      return
    }

    setLoading(true)
    let unsubscribe: Unsubscribe | null = null
    let retryTimeout: NodeJS.Timeout | null = null

    const setupListener = async () => {
      try {
        // First, check if document exists to avoid listener issues
        const campaignRef = doc(db, 'campaigns', campaignId)

        // Small delay to let any pending writes complete
        await new Promise(resolve => setTimeout(resolve, 100))

        if (!mountedRef.current) return

        // Check if document exists
        const docSnap = await getDoc(campaignRef)
        if (!mountedRef.current) return

        if (docSnap.exists()) {
          // Document exists, set up listener
          unsubscribe = onSnapshot(
            campaignRef,
            (snapshot) => {
              if (!mountedRef.current) return

              if (snapshot.exists()) {
                const data = snapshot.data()
                setStatus({
                  planGenerationStatus: data.planGenerationStatus,
                  planGenerationError: data.planGenerationError,
                  postGenerationStatus: data.postGenerationStatus,
                  postGenerationError: data.postGenerationError,
                  postGenerationProgress: data.postGenerationProgress,
                })
              }
              setLoading(false)
              setError(null)
              retryCountRef.current = 0
            },
            (err) => {
              if (!mountedRef.current) return
              console.error('Error listening to campaign generation status:', err)

              // On error, try to recover by re-fetching once
              if (retryCountRef.current < 3) {
                retryCountRef.current++
                retryTimeout = setTimeout(() => {
                  if (mountedRef.current) {
                    setupListener()
                  }
                }, 1000 * retryCountRef.current)
              } else {
                setError(err)
                setLoading(false)
              }
            }
          )
        } else {
          // Document doesn't exist yet, wait and retry
          if (retryCountRef.current < 10) {
            retryCountRef.current++
            retryTimeout = setTimeout(() => {
              if (mountedRef.current) {
                setupListener()
              }
            }, 500)
          } else {
            // Give up after 10 retries
            setLoading(false)
          }
        }
      } catch (err) {
        if (!mountedRef.current) return
        console.error('Error setting up campaign status listener:', err)
        setError(err instanceof Error ? err : new Error('Failed to set up listener'))
        setLoading(false)
      }
    }

    setupListener()

    return () => {
      mountedRef.current = false
      if (unsubscribe) unsubscribe()
      if (retryTimeout) clearTimeout(retryTimeout)
    }
  }, [campaignId])

  // Plan generation helpers
  const isPlanGenerating = status.planGenerationStatus === 'pending' || status.planGenerationStatus === 'generating'
  const hasPlanFailed = status.planGenerationStatus === 'failed'
  const isPlanCompleted = status.planGenerationStatus === 'completed'

  // Post generation helpers
  const isPostGenerating = status.postGenerationStatus === 'pending' || status.postGenerationStatus === 'generating'
  const hasPostFailed = status.postGenerationStatus === 'failed'
  const isPostCompleted = status.postGenerationStatus === 'completed'

  // Combined helpers (backward compatibility)
  const isGenerating = isPlanGenerating
  const hasFailed = hasPlanFailed
  const isCompleted = isPlanCompleted
  const resetStatus = resetPlanStatus

  return {
    ...status,
    loading,
    error,
    // Plan generation
    isPlanGenerating,
    hasPlanFailed,
    isPlanCompleted,
    resetPlanStatus,
    // Post generation
    isPostGenerating,
    hasPostFailed,
    isPostCompleted,
    resetPostStatus,
    // Backward compatibility aliases
    isGenerating,
    hasFailed,
    isCompleted,
    resetStatus,
  }
}
