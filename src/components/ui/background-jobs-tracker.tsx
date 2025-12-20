"use client"

import React, { useState, useEffect, useRef } from 'react'
import { useBackgroundJobs, type BackgroundJob } from '@/contexts/background-jobs-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { useRouter } from 'next/navigation'
import { 
  CheckCircle2, 
  XCircle, 
  Loader2, 
  Clock, 
  ChevronUp, 
  ChevronDown,
  X,
  Sparkles
} from 'lucide-react'
import { cn } from '@/lib/utils'

function JobItem({ job }: { job: BackgroundJob }) {
  const { removeJob } = useBackgroundJobs()
  const router = useRouter()
  const [, setTick] = useState(0)

  // Force re-render every second for running jobs to update the timer
  useEffect(() => {
    if (job.status === 'running' || job.status === 'pending') {
      const interval = setInterval(() => {
        setTick(tick => tick + 1)
      }, 1000)
      
      return () => clearInterval(interval)
    }
  }, [job.status])

  const handleJobClick = (e: React.MouseEvent) => {
    // Only handle clicks on completed jobs, and prevent if clicking the X button
    if (job.status === 'completed') {
      e.stopPropagation()
      
      // Execute custom action if provided
      if (job.onClickAction) {
        job.onClickAction()
      } 
      // Otherwise, redirect if URL is provided
      else if (job.redirectTo) {
        router.push(job.redirectTo)
      }
    }
  }

  const getStatusIcon = () => {
    switch (job.status) {
      case 'completed':
        return <CheckCircle2 className="w-4 h-4 text-green-500" />
      case 'failed':
        return <XCircle className="w-4 h-4 text-red-500" />
      case 'running':
        return <Loader2 className="w-4 h-4 text-palette-gold animate-spin" />
      case 'pending':
        return <Clock className="w-4 h-4 text-gray-400" />
      default:
        return null
    }
  }

  const getStatusColor = () => {
    switch (job.status) {
      case 'completed':
        return 'border-green-200 bg-green-50'
      case 'failed':
        return 'border-red-200 bg-red-50'
      case 'running':
        return 'border-palette-gold/30 bg-white'
      case 'pending':
        return 'border-gray-200 bg-gray-50'
      default:
        return 'border-gray-200 bg-white'
    }
  }

  const formatDuration = () => {
    if (!job.completedAt && job.status === 'running') {
      const duration = Date.now() - job.createdAt
      const totalSeconds = Math.floor(duration / 1000)
      if (totalSeconds < 60) return `${totalSeconds}s`
      const minutes = Math.floor(totalSeconds / 60)
      const seconds = totalSeconds % 60
      return `${minutes}m ${seconds}s`
    }
    if (job.completedAt) {
      const duration = job.completedAt - job.createdAt
      const totalSeconds = Math.floor(duration / 1000)
      if (totalSeconds < 60) return `${totalSeconds}s`
      const minutes = Math.floor(totalSeconds / 60)
      const seconds = totalSeconds % 60
      return `${minutes}m ${seconds}s`
    }
    // Show 0s for pending jobs
    return '0s'
  }

  const isClickable = job.status === 'completed' && (job.redirectTo || job.onClickAction)

  return (
    <Card 
      className={cn(
        'p-3 border-2 transition-all',
        getStatusColor(),
        isClickable && 'cursor-pointer hover:shadow-md'
      )}
      onClick={handleJobClick}
    >
      <div className="flex items-start gap-2">
        <div className="flex-shrink-0 mt-0.5">{getStatusIcon()}</div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-palette-navy truncate">
                {job.title}
              </p>
              {job.description && (
                <p className="text-xs text-gray-600 mt-0.5 line-clamp-1">
                  {job.description}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              <span className="text-xs text-gray-500">{formatDuration()}</span>
              {(job.status === 'completed' || job.status === 'failed') && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 w-6 p-0 hover:bg-gray-200"
                  onClick={(e) => {
                    e.stopPropagation()
                    removeJob(job.id)
                  }}
                >
                  <X className="w-3 h-3" />
                </Button>
              )}
            </div>
          </div>
          
          {job.status === 'running' && job.progress !== undefined && (
            <div className="mt-2">
              <Progress value={job.progress} className="h-1.5" />
            </div>
          )}
          
          {job.error && (
            <div className="mt-2 p-2 bg-red-50 border border-red-200 rounded text-xs text-red-700">
              {job.error}
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}

export function BackgroundJobsTracker() {
  const { jobs, clearCompletedJobs } = useBackgroundJobs()
  const { currentWorkspace } = useWorkspace()
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [isHidden, setIsHidden] = useState(false)
  const previousWorkspaceIdRef = useRef<string | null>(null)
  
  // Clear completed jobs from previous workspace when switching
  useEffect(() => {
    const currentWorkspaceId = currentWorkspace?.id || null
    const previousWorkspaceId = previousWorkspaceIdRef.current
    
    // If workspace changed and we had a previous workspace
    if (previousWorkspaceId && currentWorkspaceId !== previousWorkspaceId) {
      // Clear completed jobs from the previous workspace
      clearCompletedJobs(previousWorkspaceId)
    }
    
    // Update the ref
    previousWorkspaceIdRef.current = currentWorkspaceId
  }, [currentWorkspace?.id, clearCompletedJobs])

  // Filter jobs by current workspace and active status
  const activeJobs = jobs.filter(
    (job) => {
      // Only show jobs for the current workspace (or jobs without a workspaceId for backwards compatibility)
      const isCurrentWorkspace = !job.workspaceId || job.workspaceId === currentWorkspace?.id
      
      // Filter by status and time
      const isActive = 
        job.status === 'running' ||
        job.status === 'pending' ||
        (job.completedAt && Date.now() - job.completedAt < 5000) ||
        (job.status === 'failed' && job.completedAt && Date.now() - job.completedAt < 10000)
      
      return isCurrentWorkspace && isActive
    }
  )

  // Auto-show component when there are running jobs
  useEffect(() => {
    const hasRunningJobs = activeJobs.some(job => job.status === 'running' || job.status === 'pending')
    if (hasRunningJobs && isHidden) {
      setIsHidden(false)
    }
  }, [activeJobs, isHidden])

  if (activeJobs.length === 0 || isHidden) {
    return null
  }

  const runningJobs = activeJobs.filter((j) => j.status === 'running' || j.status === 'pending')
  const completedJobs = activeJobs.filter((j) => j.status === 'completed')
  const failedJobs = activeJobs.filter((j) => j.status === 'failed')

  return (
    <div 
      data-background-jobs-tracker
      className="fixed bottom-4 right-4 z-[9990] w-80 max-w-[calc(100vw-2rem)]"
    >
      <Card className="border-2 border-gray-200 bg-white shadow-lg">
        <div className="p-3 border-b border-gray-200 bg-gray-50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-palette-gold" />
              <h3 className="text-sm font-semibold text-palette-navy">
                Background Jobs
              </h3>
              {runningJobs.length > 0 && (
                <span className="px-1.5 py-0.5 text-xs font-semibold text-palette-gold bg-palette-gold/10 rounded">
                  {runningJobs.length}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              {completedJobs.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  onClick={() => clearCompletedJobs(currentWorkspace?.id)}
                >
                  Clear
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="h-6 w-6 p-0"
                onClick={() => setIsCollapsed(!isCollapsed)}
              >
                {isCollapsed ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 w-6 p-0 hover:bg-gray-200"
                onClick={() => setIsHidden(true)}
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </div>
        
        {!isCollapsed && (
          <div className="p-3 space-y-2 max-h-96 overflow-y-auto">
            {activeJobs.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-4">
                No active jobs
              </p>
            ) : (
              activeJobs.map((job) => (
                <JobItem key={job.id} job={job} />
              ))
            )}
          </div>
        )}
      </Card>
    </div>
  )
}


