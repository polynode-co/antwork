'use client'

import { useEffect, useState } from 'react'
import { collection, query, where, onSnapshot, Unsubscribe, orderBy, limit } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { BrandExtractionJob } from '@/types/database'

/**
 * Hook to check for active brand extraction jobs for a workspace
 * Returns the most recent active job (pending or processing status)
 */
export function useActiveBrandExtractionJob(workspaceId: string | null) {
  const [activeJob, setActiveJob] = useState<BrandExtractionJob | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  useEffect(() => {
    if (!workspaceId) {
      setLoading(false)
      setActiveJob(null)
      return
    }

    setLoading(true)
    
    // Query for active jobs (pending or processing) for this workspace
    const pendingQuery = query(
      collection(db, 'brand_extraction_jobs'),
      where('workspaceId', '==', workspaceId),
      where('status', '==', 'pending'),
      orderBy('createdAt', 'desc'),
      limit(1)
    )
    
    const processingQuery = query(
      collection(db, 'brand_extraction_jobs'),
      where('workspaceId', '==', workspaceId),
      where('status', '==', 'processing'),
      orderBy('createdAt', 'desc'),
      limit(1)
    )
    
    let pendingUnsubscribe: Unsubscribe | null = null
    let processingUnsubscribe: Unsubscribe | null = null
    let pendingJob: BrandExtractionJob | null = null
    let processingJob: BrandExtractionJob | null = null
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
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            completedAt: data.completedAt,
          } as BrandExtractionJob
        } else {
          pendingJob = null
        }
        pendingLoaded = true
        updateActiveJob()
      },
      (err) => {
        console.error('Error listening to pending extraction jobs:', err)
        pendingJob = null
        pendingLoaded = true
        setError(err)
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
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            completedAt: data.completedAt,
          } as BrandExtractionJob
        } else {
          processingJob = null
        }
        processingLoaded = true
        updateActiveJob()
      },
      (err) => {
        console.error('Error listening to processing extraction jobs:', err)
        processingJob = null
        processingLoaded = true
        setError(err)
        updateActiveJob()
      }
    )

    return () => {
      if (pendingUnsubscribe) pendingUnsubscribe()
      if (processingUnsubscribe) processingUnsubscribe()
    }
  }, [workspaceId])

  return { activeJob, loading, error }
}


