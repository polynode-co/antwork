'use client'

import React, { useState, useEffect } from 'react'
import { reportClientFailure } from '@/lib/client-failure';
import { reportHandledError } from '@/lib/error-reporting';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { DateTimePicker } from '@/components/workspace/compose/date-time-picker'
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
  // Date stored as 'YYYY-MM-DD' to match DateTimePicker contract
  const [selectedDate, setSelectedDate] = useState<string>('')
  const [selectedTime, setSelectedTime] = useState<string>('12:00')
  const [isScheduling, setIsScheduling] = useState(false)

  // Initialize with post's scheduled time or current time
  useEffect(() => {
    if (post && open) {
      const postDate = new Date(post.scheduledFor)
      setSelectedDate(format(postDate, 'yyyy-MM-dd'))
      setSelectedTime(format(postDate, 'HH:mm'))
    } else if (open) {
      const now = new Date()
      setSelectedDate(format(now, 'yyyy-MM-dd'))
      setSelectedTime(format(now, 'HH:mm'))
    }
  }, [post, open])

  const handleSchedule = async () => {
    if (!post || !selectedDate || !user?.uid) {
      toast.error(t('selectDateTime'))
      return
    }

    // Combine date (YYYY-MM-DD) and time (HH:mm) in local time
    const [hours, minutes] = selectedTime.split(':').map(Number)
    const scheduledDateTime = new Date(`${selectedDate}T00:00:00`)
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
      reportClientFailure(error, 'schedule_post_modal.schedule')
      toast.error(t('failed'))
    } finally {
      setIsScheduling(false)
    }
  }

  const previewDate = selectedDate ? new Date(`${selectedDate}T00:00:00`) : null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px] bg-[#0A0A0A] border border-[#222] rounded-none">
        <DialogHeader>
          <DialogTitle className="font-[family-name:var(--font-jetbrains-mono)] text-[#FAFAFA] text-lg font-bold">
            {t('title')}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-[#6B7280] font-[family-name:var(--font-jetbrains-mono)]">
              {t('date')} / {t('time')}
            </label>
            <DateTimePicker
              date={selectedDate}
              time={selectedTime}
              onDateChange={setSelectedDate}
              onTimeChange={setSelectedTime}
            />
          </div>

          {previewDate && selectedTime && (
            <div className="p-3 bg-[#0F0F0F] border border-[#222]">
              <p className="text-[10px] uppercase tracking-wider text-[#6B7280] font-[family-name:var(--font-jetbrains-mono)] mb-1">
                {t('scheduledFor')}
              </p>
              <p className="text-sm font-medium text-[#FAFAFA] font-[family-name:var(--font-jetbrains-mono)]">
                {format(previewDate, 'EEEE, MMMM d, yyyy')} at {selectedTime}
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="bg-[#0F0F0F] border border-[#222] text-[#9CA3AF] hover:bg-[#1a1a1a] hover:text-[#FAFAFA] hover:border-[#333] font-[family-name:var(--font-jetbrains-mono)] rounded-none"
          >
            {t('cancel')}
          </Button>
          <Button
            onClick={handleSchedule}
            disabled={!selectedDate || !selectedTime || isScheduling}
            className="bg-palette-orange hover:bg-palette-orange/90 text-[#0A0A0A] font-bold font-[family-name:var(--font-jetbrains-mono)] rounded-none disabled:opacity-50"
          >
            {isScheduling ? t('scheduling') : t('schedule')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
