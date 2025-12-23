"use client"

import React, { useEffect, useState } from 'react'
import { Sparkles, Check } from 'lucide-react'
import { cn } from '@/components/ui/utils'

interface BrandExtractionLoaderProps {
  progress?: number
  message?: string
  isComplete?: boolean
  onComplete?: () => void
  className?: string
}

interface TaskStatus {
  id: string
  label: string
  completed: boolean
}

export function BrandExtractionLoader({ 
  progress: externalProgress, 
  message: externalMessage,
  isComplete,
  onComplete, 
  className 
}: BrandExtractionLoaderProps) {
  const [progress, setProgress] = useState(externalProgress || 0)
  const [currentMessage, setCurrentMessage] = useState(externalMessage || 'Discovering Your Brand Identity...')
  const [tasks, setTasks] = useState<TaskStatus[]>([
    { id: 'branding', label: 'Extracting logo and colors', completed: false },
    { id: 'brand-data', label: 'Analyzing brand personality', completed: false },
    { id: 'products', label: 'Extracting products & services', completed: false },
    { id: 'audience', label: 'Identifying target audience', completed: false },
  ])
  const [isExiting, setIsExiting] = useState(false)

  // Update progress from external prop
  useEffect(() => {
    if (externalProgress !== undefined) {
      setProgress(externalProgress)
      
      // Update task completion based on progress (4 tasks total)
      setTasks(prevTasks => {
        const newTasks = [...prevTasks]
        
        // Task 1 completes at ~25%
        if (externalProgress >= 25 && !newTasks[0].completed) {
          newTasks[0].completed = true
        }
        
        // Task 2 completes at ~50%
        if (externalProgress >= 50 && !newTasks[1].completed) {
          newTasks[1].completed = true
        }
        
        // Task 3 completes at ~75%
        if (externalProgress >= 75 && !newTasks[2].completed) {
          newTasks[2].completed = true
        }
        
        // Task 4 completes at ~95%
        if (externalProgress >= 95 && !newTasks[3].completed) {
          newTasks[3].completed = true
        }
        
        return newTasks
      })
    }
  }, [externalProgress])

  // Update message from external prop
  useEffect(() => {
    if (externalMessage) {
      setCurrentMessage(externalMessage)
    }
  }, [externalMessage])

  // Handle completion
  useEffect(() => {
    if (isComplete && progress === 100) {
      // Start exit animation after a brief delay
      setTimeout(() => {
        setIsExiting(true)
        // Call onComplete after animation starts
        setTimeout(() => {
          onComplete?.()
        }, 300) // Match fade-out duration
      }, 500) // Brief pause to show completion
    }
  }, [isComplete, progress, onComplete])

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex items-center justify-center bg-gradient-to-br from-palette-navy to-palette-navy",
        "transition-opacity duration-300",
        isExiting ? "opacity-0" : "opacity-100",
        className
      )}
    >
      <div className="flex flex-col items-center max-w-md w-full px-6">
        {/* Animated Icon */}
        <div className="mb-8 relative">
          <div className="absolute inset-0 animate-ping opacity-20">
            <Sparkles className="w-16 h-16 text-palette-gold" />
          </div>
          <Sparkles className="w-16 h-16 text-palette-gold animate-pulse" />
        </div>

        {/* Heading */}
        <h2 className="text-3xl font-bold text-white mb-2 text-center">
          Discovering Your Brand Identity
        </h2>
        
        {/* Status Message */}
        <p className="text-palette-gold/80 text-center mb-8 min-h-[24px] transition-all duration-300">
          {currentMessage}
        </p>

        {/* Progress Bar */}
        <div className="w-full mb-8">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-white/60">Progress</span>
            <span className="text-sm font-semibold text-white">{Math.round(progress)}%</span>
          </div>
          <div className="h-2 bg-white/10 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-palette-gold to-palette-gold/80 rounded-full transition-all duration-500 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        {/* Task List */}
        <div className="w-full space-y-3">
          {tasks.map((task, index) => (
            <div
              key={task.id}
              className={cn(
                "flex items-center gap-3 p-3 rounded-lg transition-all duration-300",
                task.completed
                  ? "bg-palette-gold/10 border border-palette-gold/20"
                  : "bg-white/5 border border-white/10"
              )}
            >
              <div
                className={cn(
                  "flex items-center justify-center w-6 h-6 rounded-full transition-all duration-300",
                  task.completed
                    ? "bg-palette-gold text-palette-navy"
                    : "bg-white/10 text-white/40"
                )}
              >
                {task.completed ? (
                  <Check className="w-4 h-4 animate-in zoom-in duration-300" />
                ) : (
                  <span className="text-xs font-semibold">{index + 1}</span>
                )}
              </div>
              <span
                className={cn(
                  "text-sm transition-colors duration-300",
                  task.completed ? "text-white font-medium" : "text-white/60"
                )}
              >
                {task.label}
              </span>
            </div>
          ))}
        </div>

        {/* Subtle hint text */}
        <p className="text-white/40 text-xs text-center mt-8">
          This usually takes 30-60 seconds
        </p>
      </div>
    </div>
  )
}

