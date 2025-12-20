'use client'

import { useEffect, useState } from 'react'
import { collection, query, where, onSnapshot, Unsubscribe, orderBy, limit } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { KnowledgeBaseSyncJob } from '@/types/database'

/**
 * Hook to check for active knowledge base sync jobs for a workspace
 * Returns the most recent active job (pending or processing status)
 */
export function useActiveSyncJob(workspaceId: string | null) {
  const [activeJob, setActiveJob] = useState<KnowledgeBaseSyncJob | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  useEffect(() => {
    if (!workspaceId) {
      setLoading(false)
      setActiveJob(null)
      return
    }

    setLoading(true)
    
    // Query for active jobs (pending, processing, or recently completed) for this workspace
    const pendingQuery = query(
      collection(db, 'knowledge_base_sync_jobs'),
      where('workspaceId', '==', workspaceId),
      where('status', '==', 'pending'),
      orderBy('createdAt', 'desc'),
      limit(1)
    )
    
    const processingQuery = query(
      collection(db, 'knowledge_base_sync_jobs'),
      where('workspaceId', '==', workspaceId),
      where('status', '==', 'processing'),
      orderBy('createdAt', 'desc'),
      limit(1)
    )
    
    // Also query for recently completed jobs (last 10 seconds)
    // This ensures the frontend can detect completion and trigger refresh
    const completedQuery = query(
      collection(db, 'knowledge_base_sync_jobs'),
      where('workspaceId', '==', workspaceId),
      where('status', '==', 'completed'),
      orderBy('completedAt', 'desc'),
      limit(1)
    )
    
    let pendingUnsubscribe: Unsubscribe | null = null
    let processingUnsubscribe: Unsubscribe | null = null
    let completedUnsubscribe: Unsubscribe | null = null
    let pendingJob: KnowledgeBaseSyncJob | null = null
    let processingJob: KnowledgeBaseSyncJob | null = null
    let completedJob: KnowledgeBaseSyncJob | null = null
    let pendingLoaded = false
    let processingLoaded = false
    let completedLoaded = false
    
    const updateActiveJob = () => {
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'use-active-sync-job.ts:50',message:'updateActiveJob called',data:{pendingLoaded,processingLoaded,completedLoaded,hasPendingJob:!!pendingJob,hasProcessingJob:!!processingJob,hasCompletedJob:!!completedJob,pendingJobStatus:pendingJob?.status,processingJobStatus:processingJob?.status,completedJobStatus:completedJob?.status},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
      // #endregion
      
      // Only update if all queries have loaded
      if (!pendingLoaded || !processingLoaded || !completedLoaded) return
      
      // Priority: processing > pending > recently completed (within 10 seconds)
      let job = processingJob || pendingJob
      
      // If no active job but we have a recently completed one, use it
      // Only use completed job if it was completed within the last 10 seconds
      if (!job && completedJob && completedJob.completedAt) {
        // Handle different timestamp formats from Firestore
        let completedTime: number
        if (completedJob.completedAt instanceof Date) {
          completedTime = completedJob.completedAt.getTime()
        } else if (typeof completedJob.completedAt === 'object' && completedJob.completedAt !== null && 'toMillis' in completedJob.completedAt) {
          completedTime = (completedJob.completedAt as { toMillis: () => number }).toMillis()
        } else if (typeof completedJob.completedAt === 'object' && completedJob.completedAt !== null && 'seconds' in completedJob.completedAt) {
          completedTime = (completedJob.completedAt as { seconds: number }).seconds * 1000
        } else {
          completedTime = Date.now()
        }
        
        const now = Date.now()
        const timeSinceCompletion = now - completedTime
        
        if (timeSinceCompletion < 10000) { // 10 seconds
          job = completedJob
        }
      }
      
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'use-active-sync-job.ts:58',message:'Setting active job',data:{jobId:job?.id,jobStatus:job?.status,isNull:job===null},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
      // #endregion
      
      setActiveJob(job)
      setLoading(false)
      setError(null)
    }
    
    pendingUnsubscribe = onSnapshot(
      pendingQuery,
      (snapshot) => {
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'use-active-sync-job.ts:61',message:'Pending query snapshot received',data:{isEmpty:snapshot.empty,docCount:snapshot.docs.length,docId:snapshot.docs[0]?.id,docStatus:snapshot.docs[0]?.data()?.status},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
        // #endregion
        
        if (!snapshot.empty) {
          const doc = snapshot.docs[0]
          const data = doc.data()
          pendingJob = {
            id: doc.id,
            ...data,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            completedAt: data.completedAt,
          } as KnowledgeBaseSyncJob
        } else {
          pendingJob = null
        }
        pendingLoaded = true
        updateActiveJob()
      },
      (err) => {
        console.error('Error listening to pending sync jobs:', err)
        pendingJob = null
        pendingLoaded = true
        setError(err)
        updateActiveJob()
      }
    )
    
    processingUnsubscribe = onSnapshot(
      processingQuery,
      (snapshot) => {
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'use-active-sync-job.ts:89',message:'Processing query snapshot received',data:{isEmpty:snapshot.empty,docCount:snapshot.docs.length,docId:snapshot.docs[0]?.id,docStatus:snapshot.docs[0]?.data()?.status},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
        // #endregion
        
        if (!snapshot.empty) {
          const doc = snapshot.docs[0]
          const data = doc.data()
          processingJob = {
            id: doc.id,
            ...data,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            completedAt: data.completedAt,
          } as KnowledgeBaseSyncJob
        } else {
          processingJob = null
        }
        processingLoaded = true
        updateActiveJob()
      },
      (err) => {
        console.error('Error listening to processing sync jobs:', err)
        processingJob = null
        processingLoaded = true
        setError(err)
        updateActiveJob()
      }
    )
    
    completedUnsubscribe = onSnapshot(
      completedQuery,
      (snapshot) => {
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'use-active-sync-job.ts:117',message:'Completed query snapshot received',data:{isEmpty:snapshot.empty,docCount:snapshot.docs.length,docId:snapshot.docs[0]?.id,docStatus:snapshot.docs[0]?.data()?.status},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
        // #endregion
        
        if (!snapshot.empty) {
          const doc = snapshot.docs[0]
          const data = doc.data()
          completedJob = {
            id: doc.id,
            ...data,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            completedAt: data.completedAt,
          } as KnowledgeBaseSyncJob
        } else {
          completedJob = null
        }
        completedLoaded = true
        updateActiveJob()
      },
      (err) => {
        console.error('Error listening to completed sync jobs:', err)
        completedJob = null
        completedLoaded = true
        setError(err)
        updateActiveJob()
      }
    )

    return () => {
      if (pendingUnsubscribe) pendingUnsubscribe()
      if (processingUnsubscribe) processingUnsubscribe()
      if (completedUnsubscribe) completedUnsubscribe()
    }
  }, [workspaceId])

  return { activeJob, loading, error }
}



