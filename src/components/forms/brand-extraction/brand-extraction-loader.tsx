"use client"

import React, { useEffect, useState } from 'react'
import { Sparkles, Check } from 'lucide-react'
import { cn } from '@/components/ui/utils'

export interface LoaderTask {
  id: string
  label: string
  completed: boolean
  progress?: number // Optional specific progress for this task
}

interface BrandExtractionLoaderProps {
  progress?: number
  message?: string
  isComplete?: boolean
  onComplete?: () => void
  className?: string
  tasks?: LoaderTask[] // Allow custom tasks to be passed in
  title?: string // Allow custom title
  subtitle?: string // Allow custom subtitle/hint
}

export function BrandExtractionLoader({ 
  progress: externalProgress, 
  message: externalMessage,
  isComplete,
  onComplete, 
  className,
  tasks: customTasks,
  title = 'Discovering Your Brand Identity',
  subtitle = 'This usually takes 30-40 seconds',
}: BrandExtractionLoaderProps) {
  const defaultTasks: LoaderTask[] = [
    { id: 'branding', label: 'Extracting logo, colors, and typography', completed: false },
  ];
  
  const [progress, setProgress] = useState(externalProgress || 0)
  const [currentMessage, setCurrentMessage] = useState(externalMessage || 'Starting setup...')
  const [tasks, setTasks] = useState<LoaderTask[]>(customTasks || defaultTasks)
  const [isExiting, setIsExiting] = useState(false)

  // Sync custom tasks when they change
  useEffect(() => {
    if (customTasks) {
      setTasks(customTasks);
    }
  }, [customTasks]);

  // Update progress from external prop
  useEffect(() => {
    if (externalProgress !== undefined) {
      setProgress(externalProgress)
      
      // If no custom tasks, update task completion based on progress automatically
      if (!customTasks) {
        setTasks(prevTasks => {
          const newTasks = [...prevTasks]
          const taskCount = newTasks.length;
          const progressPerTask = 100 / taskCount;
          
          // Mark tasks as completed based on progress
          newTasks.forEach((task, index) => {
            const taskThreshold = (index + 1) * progressPerTask - (progressPerTask * 0.1); // Complete slightly before next task
            if (externalProgress >= taskThreshold && !task.completed) {
              newTasks[index].completed = true;
            }
          });
          
          return newTasks
        })
      }
    }
  }, [externalProgress, customTasks])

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
          {title}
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
          {tasks.map((task, index) => {
            // Determine if this is the current active task
            const isActive = !task.completed && (index === 0 || tasks[index - 1]?.completed);
            
            return (
              <div
                key={task.id}
                className={cn(
                  "flex items-center gap-3 p-3 rounded-lg transition-all duration-300",
                  task.completed
                    ? "bg-palette-gold/10 border border-palette-gold/20"
                    : isActive
                    ? "bg-palette-orange/10 border border-palette-orange/30"
                    : "bg-white/5 border border-white/10"
                )}
              >
                <div
                  className={cn(
                    "flex items-center justify-center w-6 h-6 rounded-full transition-all duration-300",
                    task.completed
                      ? "bg-palette-gold text-palette-navy"
                      : isActive
                      ? "bg-palette-orange/20 text-palette-orange"
                      : "bg-white/10 text-white/40"
                  )}
                >
                  {task.completed ? (
                    <Check className="w-4 h-4 animate-in zoom-in duration-300" />
                  ) : isActive ? (
                    <div className="w-3 h-3 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <span className="text-xs font-semibold">{index + 1}</span>
                  )}
                </div>
                <span
                  className={cn(
                    "text-sm transition-colors duration-300",
                    task.completed 
                      ? "text-white font-medium" 
                      : isActive
                      ? "text-white/90 font-medium"
                      : "text-white/60"
                  )}
                >
                  {task.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Subtle hint text */}
        {subtitle && (
          <p className="text-white/40 text-xs text-center mt-8">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  )
}

