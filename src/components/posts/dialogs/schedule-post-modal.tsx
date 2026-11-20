'use client'

import React, { useState, useEffect } from 'react'
import { reportClientFailure } from '@/lib/client-failure';
import { reportHandledError } from '@/lib/error-reporting';
import { X } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { DateTimePicker } from '@/components/workspace/compose/date-time-picker'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { format } from 'date-fns'
import { ScheduledPost } from '@/types/database'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations, useLocale } from 'next-intl'
import { cn } from '@/lib/utils'
import { FIELD_LABEL } from '@/components/ui/text-styles'
import { heldForApproval } from '@/components/posts/shared/approval'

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
  const tApproval = useTranslations('posts.approval')
  const locale = useLocale()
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
        // A workspace with approvals on holds it for a yes rather than queueing it.
        if (heldForApproval(data)) {
          toast.success(tApproval('sentForApproval'), { description: tApproval('sentForApprovalDescription') })
        } else {
          toast.success(t('success'))
        }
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
      {/* The floating close DialogContent renders itself is dropped for the
          bordered one in the header, the same way the settings modal does it. */}
      <DialogContent
        className={cn(
          'sm:max-w-[420px] p-0 gap-0 overflow-hidden',
          'bg-paper border-[1.5px] border-ink rounded-[4px]',
          'shadow-[0_3px_0_0_theme(colors.lift)]',
          '[&>button:last-child]:hidden'
        )}
      >
        <div className="h-[2px] w-full bg-flame" />

        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b-[1.5px] border-ink">
          <DialogTitle className="font-ibm-plex text-[18px] font-bold text-ink">
            {post?.status === 'scheduled' ? t('rescheduleTitle') : t('title')}
          </DialogTitle>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={t('cancel')}
            className="shrink-0 flex items-center justify-center w-[28px] h-[28px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] hover:border-ink transition-colors"
          >
            <X className="w-[14px] h-[14px] text-[#8C857D]" />
          </button>
        </div>

        <div className="flex flex-col gap-4 px-5 py-5">
          <div className="flex flex-col gap-3">
            <span className={FIELD_LABEL}>
              {t('date')} / {t('time')}
            </span>
            <DateTimePicker
              date={selectedDate}
              time={selectedTime}
              onDateChange={setSelectedDate}
              onTimeChange={setSelectedTime}
            />
          </div>

          {previewDate && selectedTime && (
            <div className="bg-band border border-rule px-3 py-2.5">
              <p className={cn(FIELD_LABEL, 'mb-1')}>
                {t('scheduledFor')}
              </p>
              <p className="font-sans text-[13px] font-semibold text-ink">
                {previewDate.toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
                  weekday: 'long',
                  month: 'long',
                  day: 'numeric',
                  year: 'numeric',
                })}{' '}
                <span className="tabular-nums">{selectedTime}</span>
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 py-4 border-t border-rule bg-band">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className={raisedButtonClass('neutral', 'sm')}
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={handleSchedule}
            disabled={!selectedDate || !selectedTime || isScheduling}
            className={raisedButtonClass('primary', 'sm')}
          >
            {isScheduling ? t('scheduling') : t('schedule')}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
