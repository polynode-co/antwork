'use client'

import { useEffect, useState } from 'react'
import { collection, query, where, onSnapshot, Unsubscribe, orderBy, limit } from 'firebase/firestore'
import { db } from '@/lib/firebase'

export interface PostGenerationJob {
  id: string
  campaignId: string
  status: 'pending' | 'processing' | 'completed' | 'failed'
  total: number
  completed: number
  createdAt: Date | { toDate: () => Date } | { seconds: number; nanoseconds: number }
  updatedAt?: Date | { toDate: () => Date } | { seconds: number; nanoseconds: number }
}

/**
 * Hook to check for active post generation jobs for a campaign
 * Returns the most recent active job (pending or processing status)
 */
export function useActiveCampaignJob(campaignId: string | null) {
  const [activeJob, setActiveJob] = useState<PostGenerationJob | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  useEffect(() => {
    if (!campaignId) {
      setLoading(false)
      setActiveJob(null)
      return
    }

    setLoading(true)
    
    // Query for active jobs (pending or processing) for this campaign
    // Use two separate queries and combine results to avoid index requirements
    const pendingQuery = query(
      collection(db, 'post_generation_jobs'),
      where('campaignId', '==', campaignId),
      where('status', '==', 'pending'),
      orderBy('createdAt', 'desc'),
      limit(1)
    )
    
    const processingQuery = query(
      collection(db, 'post_generation_jobs'),
      where('campaignId', '==', campaignId),
      where('status', '==', 'processing'),
      orderBy('createdAt', 'desc'),
      limit(1)
    )
    
    let pendingUnsubscribe: Unsubscribe | null = null
    let processingUnsubscribe: Unsubscribe | null = null
    let pendingJob: PostGenerationJob | null = null
    let processingJob: PostGenerationJob | null = null
    let pendingLoaded = false
    let processingLoaded = false
    
    const updateActiveJob = () => {
      // Only update if both queries have loaded
      if (!pendingLoaded || !processingLoaded) return
      
      // Prefer processing job over pending job
      const job = processingJob || pendingJob
      setActiveJob(job)
      setLoading(false)
      setError(null)
    }
    
    pendingUnsubscribe = onSnapshot(
      pendingQuery,
      (snapshot) => {
        if (!snapshot.empty) {
          const doc = snapshot.docs[0]
          const data = doc.data()
          pendingJob = {
            id: doc.id,
            ...data,
          } as PostGenerationJob
        } else {
          pendingJob = null
        }
        pendingLoaded = true
        updateActiveJob()
      },
      (err) => {
        console.error('Error listening to pending jobs:', err)
        pendingJob = null
        pendingLoaded = true
        updateActiveJob()
      }
    )
    
    processingUnsubscribe = onSnapshot(
      processingQuery,
      (snapshot) => {
        if (!snapshot.empty) {
          const doc = snapshot.docs[0]
          const data = doc.data()
          processingJob = {
            id: doc.id,
            ...data,
          } as PostGenerationJob
        } else {
          processingJob = null
        }
        processingLoaded = true
        updateActiveJob()
      },
      (err) => {
        console.error('Error listening to processing jobs:', err)
        processingJob = null
        processingLoaded = true
        updateActiveJob()
      }
    )

    return () => {
      if (pendingUnsubscribe) pendingUnsubscribe()
      if (processingUnsubscribe) processingUnsubscribe()
    }
  }, [campaignId])

  return { activeJob, loading, error }
}

