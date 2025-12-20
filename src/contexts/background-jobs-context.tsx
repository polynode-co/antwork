"use client"

import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react'

export type JobStatus = 'pending' | 'running' | 'completed' | 'failed'

export interface BackgroundJob {
  id: string
  type: 'brand-extraction' | 'knowledge-base-sync' | 'campaign-generation' | string
  title: string
  description?: string
  status: JobStatus
  progress?: number // 0-100
  error?: string
  createdAt: number
  completedAt?: number
  redirectTo?: string // URL to redirect to when job is clicked (for completed jobs)
  onClickAction?: () => void // Custom action to execute when job is clicked (for completed jobs)
  workspaceId?: string // Workspace ID for redirect context
}

interface BackgroundJobsContextType {
  jobs: BackgroundJob[]
  addJob: (job: Omit<BackgroundJob, 'id' | 'status' | 'createdAt'>) => string
  updateJob: (id: string, updates: Partial<BackgroundJob>) => void
  removeJob: (id: string) => void
  clearCompletedJobs: (workspaceId?: string) => void
}

const BackgroundJobsContext = createContext<BackgroundJobsContextType | undefined>(undefined)

export function BackgroundJobsProvider({ children }: { children: ReactNode }) {
  const [jobs, setJobs] = useState<BackgroundJob[]>([])

  const addJob = useCallback((job: Omit<BackgroundJob, 'id' | 'status' | 'createdAt'>): string => {
    const id = `${job.type}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
    const newJob: BackgroundJob = {
      ...job,
      id,
      status: 'pending',
      createdAt: Date.now(),
    }
    
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'background-jobs-context.tsx:35',message:'Adding new background job',data:{id,type:job.type,workspaceId:job.workspaceId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'D'})}).catch(()=>{});
    // #endregion
    
    setJobs((prev) => [...prev, newJob])
    
    // Auto-start pending jobs
    setTimeout(() => {
      setJobs((prev) =>
        prev.map((j) => (j.id === id && j.status === 'pending' ? { ...j, status: 'running' } : j))
      )
    }, 100)
    
    return id
  }, [])

  const updateJob = useCallback((id: string, updates: Partial<BackgroundJob>) => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'background-jobs-context.tsx:55',message:'Updating background job',data:{id,status:updates.status,hasProgress:updates.progress!==undefined},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'D'})}).catch(()=>{});
    // #endregion
    
    setJobs((prev) =>
      prev.map((job) => {
        if (job.id === id) {
          const updated = { ...job, ...updates }
          if (updates.status === 'completed' || updates.status === 'failed') {
            updated.completedAt = Date.now()
          }
          return updated
        }
        return job
      })
    )
  }, [])

  const removeJob = useCallback((id: string) => {
    setJobs((prev) => prev.filter((job) => job.id !== id))
  }, [])

  const clearCompletedJobs = useCallback((workspaceId?: string) => {
    setJobs((prev) => prev.filter((job) => {
      // Keep running and pending jobs
      if (job.status === 'running' || job.status === 'pending') return true
      
      // If workspaceId is provided, only clear jobs for that workspace
      if (workspaceId && job.workspaceId !== workspaceId) return true
      
      // Otherwise, clear all completed/failed jobs
      return false
    }))
  }, [])

  return (
    <BackgroundJobsContext.Provider
      value={{
        jobs,
        addJob,
        updateJob,
        removeJob,
        clearCompletedJobs,
      }}
    >
      {children}
    </BackgroundJobsContext.Provider>
  )
}

export function useBackgroundJobs() {
  const context = useContext(BackgroundJobsContext)
  if (context === undefined) {
    throw new Error('useBackgroundJobs must be used within a BackgroundJobsProvider')
  }
  return context
}



