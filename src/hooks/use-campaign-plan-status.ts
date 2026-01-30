'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { doc, onSnapshot, Unsubscribe, getDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase'

// Timeout threshold for detecting stuck generation (5 minutes)
const GENERATION_TIMEOUT_MS = 5 * 60 * 1000

export interface CampaignGenerationStatus {
  // Plan generation
  planGenerationStatus: 'pending' | 'generating' | 'completed' | 'failed' | undefined
  planGenerationError?: string
  planGenerationStartedAt?: Date // Timestamp when generation started (for timeout detection)
  // Post generation
  postGenerationStatus: 'idle' | 'pending' | 'generating' | 'completed' | 'failed' | undefined
  postGenerationError?: string
  postGenerationProgress?: { current: number; total: number }
}

// Keep backward compatibility alias
export type CampaignPlanStatus = CampaignGenerationStatus

/**
 * Parse Firestore timestamp to Date
 */
function parseFirestoreTimestamp(timestamp: unknown): Date | undefined {
  if (!timestamp) return undefined
  if (timestamp instanceof Date) return timestamp
  // Firestore Timestamp with toDate() method
  if (typeof timestamp === 'object' && 'toDate' in timestamp && typeof (timestamp as { toDate: () => Date }).toDate === 'function') {
    return (timestamp as { toDate: () => Date }).toDate()
  }
  // Firestore Timestamp serialized with seconds property
  if (typeof timestamp === 'object' && 'seconds' in timestamp) {
    const ts = timestamp as { seconds: number; nanoseconds?: number }
    return new Date(ts.seconds * 1000 + (ts.nanoseconds || 0) / 1000000)
  }
  // Try parsing as string or number
  if (typeof timestamp === 'string' || typeof timestamp === 'number') {
    const parsed = new Date(timestamp)
    if (!isNaN(parsed.getTime())) return parsed
  }
  return undefined
}

/**
 * Hook to subscribe to campaign generation status in real-time
 * Tracks both plan generation and post generation status
 * Includes timeout detection for stuck generation jobs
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
  const timeoutCheckRef = useRef<NodeJS.Timeout | null>(null)
  const recoveryAttemptedRef = useRef(false)

  // Reset plan status function - call this when retrying plan generation
  const resetPlanStatus = useCallback(() => {
    // Reset recovery state so timeout detection starts fresh
    recoveryAttemptedRef.current = false
    if (timeoutCheckRef.current) {
      clearTimeout(timeoutCheckRef.current)
      timeoutCheckRef.current = null
    }
    setStatus(prev => ({
      ...prev,
      planGenerationStatus: 'pending',
      planGenerationError: undefined,
      planGenerationStartedAt: undefined,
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

  // Attempt recovery for stuck generation by calling GET endpoint
  // This triggers the server-side defensive fix that checks if plan exists
  const attemptRecovery = useCallback(async () => {
    if (!campaignId || recoveryAttemptedRef.current) return

    recoveryAttemptedRef.current = true
    console.log(`[useCampaignPlanStatus] Attempting recovery for stuck campaign ${campaignId}`)

    try {
      // Call the GET endpoint which has defensive logic to fix stale status
      const response = await fetch(`/api/ai/campaigns/${campaignId}/plan`)
      if (response.ok) {
        const data = await response.json()
        // If plan exists, the server should have fixed the status
        if (data.plan) {
          console.log(`[useCampaignPlanStatus] Recovery successful - plan exists`)
        }
      } else if (response.status === 404) {
        // No plan exists, mark as failed
        console.log(`[useCampaignPlanStatus] Recovery: No plan found, marking as failed`)
        setStatus(prev => ({
          ...prev,
          planGenerationStatus: 'failed',
          planGenerationError: 'Generation timed out. Please try again.',
        }))
      }
    } catch (err) {
      console.error('[useCampaignPlanStatus] Recovery attempt failed:', err)
      // Mark as failed so user can retry
      setStatus(prev => ({
        ...prev,
        planGenerationStatus: 'failed',
        planGenerationError: 'Generation timed out. Please try again.',
      }))
    }
  }, [campaignId])

  // Check if generation has timed out
  const checkForTimeout = useCallback((startedAt: Date | undefined, currentStatus: string | undefined) => {
    if (currentStatus !== 'generating' && currentStatus !== 'pending') {
      // Clear any existing timeout check
      if (timeoutCheckRef.current) {
        clearTimeout(timeoutCheckRef.current)
        timeoutCheckRef.current = null
      }
      recoveryAttemptedRef.current = false
      return
    }

    if (!startedAt) {
      // No start time recorded, set a check for later
      if (!timeoutCheckRef.current) {
        timeoutCheckRef.current = setTimeout(() => {
          if (mountedRef.current) {
            attemptRecovery()
          }
        }, GENERATION_TIMEOUT_MS)
      }
      return
    }

    const elapsed = Date.now() - startedAt.getTime()
    if (elapsed > GENERATION_TIMEOUT_MS) {
      // Generation has been running too long, attempt recovery
      attemptRecovery()
    } else {
      // Set a timeout for when it would expire
      const remainingTime = GENERATION_TIMEOUT_MS - elapsed
      if (timeoutCheckRef.current) {
        clearTimeout(timeoutCheckRef.current)
      }
      timeoutCheckRef.current = setTimeout(() => {
        if (mountedRef.current) {
          attemptRecovery()
        }
      }, remainingTime + 1000) // Add 1 second buffer
    }
  }, [attemptRecovery])

  useEffect(() => {
    mountedRef.current = true
    recoveryAttemptedRef.current = false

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
                const startedAt = parseFirestoreTimestamp(data.planGenerationStartedAt)

                setStatus({
                  planGenerationStatus: data.planGenerationStatus,
                  planGenerationError: data.planGenerationError,
                  planGenerationStartedAt: startedAt,
                  postGenerationStatus: data.postGenerationStatus,
                  postGenerationError: data.postGenerationError,
                  postGenerationProgress: data.postGenerationProgress,
                })

                // Check for timeout on plan generation
                checkForTimeout(startedAt, data.planGenerationStatus)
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
      if (timeoutCheckRef.current) {
        clearTimeout(timeoutCheckRef.current)
        timeoutCheckRef.current = null
      }
    }
  }, [campaignId, checkForTimeout])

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
