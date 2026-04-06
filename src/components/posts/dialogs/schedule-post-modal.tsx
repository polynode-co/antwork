'use client'

import React, { useState, useEffect } from 'react'
import { Calendar as CalendarIcon } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { format } from 'date-fns'
import { ScheduledPost } from '@/types/database'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations } from 'next-intl'

interface SchedulePostModalProps {
  post: ScheduledPost | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onScheduleComplete?: () => void
}

export function SchedulePostModal({
  post,
  open,
  onOpenChange,
  onScheduleComplete
}: SchedulePostModalProps) {
  const { user } = useAuth()
  const t = useTranslations('posts.schedule')
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined)
  const [selectedTime, setSelectedTime] = useState<string>('12:00')
  const [isScheduling, setIsScheduling] = useState(false)

  // Initialize with post's scheduled time or current time
  useEffect(() => {
    if (post && open) {
      const postDate = new Date(post.scheduledFor)
      setSelectedDate(postDate)
      setSelectedTime(format(postDate, 'HH:mm'))
    } else if (open) {
      // Default to current date and time
      const now = new Date()
      setSelectedDate(now)
      setSelectedTime(format(now, 'HH:mm'))
    }
  }, [post, open])

  const handleSchedule = async () => {
    if (!post || !selectedDate || !user?.uid) {
      toast.error(t('selectDateTime'))
      return
    }

    // Combine date and time
    const [hours, minutes] = selectedTime.split(':').map(Number)
    const scheduledDateTime = new Date(selectedDate)
    scheduledDateTime.setHours(hours, minutes, 0, 0)

    // Validate that the scheduled time is in the future
    if (scheduledDateTime <= new Date()) {
      toast.error(t('mustBeFuture'))
      return
    }

    setIsScheduling(true)
    try {
      // Update status to 'scheduled' for draft posts
      // For already scheduled posts, keep the status as scheduled
      const shouldUpdateStatus = post.status === 'draft' || post.status === 'scheduled'
      
      const updatePayload = {
        postId: post.id,
        scheduledFor: scheduledDateTime.toISOString(),
        status: shouldUpdateStatus ? 'scheduled' : undefined,
        userId: user.uid
      }

      console.log('Scheduling post with payload:', updatePayload)

      const token = await user.getIdToken()
      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify(updatePayload)
      })

      const data = await response.json()
      console.log('Schedule response:', data)
      
      if (response.ok && data.success) {
        toast.success(t('success'))
        onOpenChange(false)
        if (onScheduleComplete) {
          await onScheduleComplete()
        }
      } else {
        console.error('Failed to schedule post:', data)
        toast.error(data.error || t('failed'))
      }
    } catch (error) {
      console.error('Error scheduling post:', error)
      toast.error(t('failed'))
    } finally {
      setIsScheduling(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px] bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10">
        <DialogHeader>
          <DialogTitle className="text-palette-dark dark:text-palette-cream">
            {t('title')}
          </DialogTitle>
        </DialogHeader>
        
        <div className="space-y-4 py-4">
          {/* Date Picker */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-palette-dark dark:text-palette-cream">
              {t('date')}
            </label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className={cn(
                    "w-full justify-start text-left font-medium font-[family-name:var(--font-jetbrains-mono)] bg-[#0F0F0F] border-[#222] text-[#9CA3AF] hover:bg-[#1a1a1a] hover:text-[#FAFAFA] hover:border-[#333] rounded-none",
                    !selectedDate && "text-[#4B5563]"
                  )}
                >
                  <CalendarIcon className="mr-2 h-4 w-4 text-[#6B7280]" />
                  {selectedDate ? format(selectedDate, 'PPP') : <span>{t('pickDate')}</span>}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0 bg-[#0F0F0F] border border-[#222]" align="start">
                <Calendar
                  mode="single"
                  selected={selectedDate}
                  onSelect={setSelectedDate}
                  initialFocus
                  disabled={(date) => date < new Date(new Date().setHours(0, 0, 0, 0))}
                  className="border-0 bg-[#0F0F0F]"
                />
              </PopoverContent>
            </Popover>
          </div>

          {/* Time Picker */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-palette-dark dark:text-palette-cream">
              {t('time')}
            </label>
            <input
              type="time"
              value={selectedTime}
              onChange={(e) => setSelectedTime(e.target.value)}
              className="w-full px-3 py-2 border border-[#222] bg-[#0F0F0F] text-[#9CA3AF] font-[family-name:var(--font-jetbrains-mono)] text-sm focus:outline-none focus:ring-1 focus:ring-[#FF6D1F] focus:border-[#FF6D1F] rounded-none"
            />
          </div>

          {/* Preview */}
          {selectedDate && selectedTime && (
            <div className="p-3 bg-[#0F0F0F] border border-[#222]">
              <p className="text-xs text-[#6B7280] font-[family-name:var(--font-jetbrains-mono)] mb-1">
                {t('scheduledFor')}
              </p>
              <p className="text-sm font-medium text-[#FAFAFA] font-[family-name:var(--font-jetbrains-mono)]">
                {format(selectedDate, 'EEEE, MMMM d, yyyy')} at {selectedTime}
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="bg-white dark:bg-palette-dark border-gray-200 dark:border-palette-cream/10 text-palette-dark dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter"
          >
            {t('cancel')}
          </Button>
          <Button
            onClick={handleSchedule}
            disabled={!selectedDate || !selectedTime || isScheduling}
            className="bg-palette-dark dark:bg-palette-orange hover:bg-palette-dark/80 text-white"
          >
            {isScheduling ? t('scheduling') : t('schedule')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
