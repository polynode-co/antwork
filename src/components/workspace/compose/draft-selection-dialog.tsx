'use client'

import React from 'react'
import { Loader2 } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ScheduledPost } from '@/types/database'
import { useTranslations } from 'next-intl'

interface DraftSelectionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  drafts: ScheduledPost[]
  isLoading: boolean
  onSelectDraft: (draft: ScheduledPost) => void
}

export function DraftSelectionDialog({
  open,
  onOpenChange,
  drafts,
  isLoading,
  onSelectDraft,
}: DraftSelectionDialogProps) {
  const t = useTranslations('compose.draftSelection')
  
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>
            {t('description')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 mt-4">
          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
            </div>
          ) : drafts.length === 0 ? (
            <div className="flex items-center justify-center py-8 text-gray-500">
              {t('noDraftsAvailable')}
            </div>
          ) : (
            drafts.map((draft) => (
              <div
                key={draft.id}
                className="p-4 border border-gray-300 rounded-lg hover:bg-gray-50 cursor-pointer transition-colors"
                onClick={() => onSelectDraft(draft)}
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <p className="text-sm font-medium text-gray-900 line-clamp-2">
                      {draft.content?.text || t('noContent')}
                    </p>
                    <div className="flex items-center gap-2 mt-2 text-xs text-gray-500">
                      <span>
                        {draft.scheduledFor ? new Date(draft.scheduledFor).toLocaleDateString() : t('noDate')}
                      </span>
                      {draft.campaignId && (
                        <span className="px-2 py-0.5 bg-blue-100 text-blue-700 rounded">
                          {t('campaign')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}








































