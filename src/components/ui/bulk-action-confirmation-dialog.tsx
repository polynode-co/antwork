'use client'

import React from 'react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from 'next-intl'

interface BulkActionConfirmationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void | Promise<void>
  action: 'approve' | 'discard' | 'clear'
  count: number
  isProcessing?: boolean
}

export function BulkActionConfirmationDialog({
  open,
  onOpenChange,
  onConfirm,
  action,
  count,
  isProcessing = false,
}: BulkActionConfirmationDialogProps) {
  const t = useTranslations('common')

  const postText = count === 1 ? t('bulkActions.post') : t('bulkActions.posts')

  const variant = action === 'approve' ? 'success' : action === 'clear' ? 'warning' : 'danger'

  const title = action === 'approve'
    ? t('bulkActions.approveAllButton')
    : action === 'clear'
    ? t('bulkActions.clearAllButton')
    : t('bulkActions.discardAllButton')

  const description = action === 'approve'
    ? t('bulkActions.confirmApprove', { count, postText })
    : action === 'clear'
    ? t('bulkActions.confirmClear', { count, postText })
    : t('bulkActions.confirmDiscard', { count, postText })

  const confirmLabel = title
  const processingLabel = action === 'approve'
    ? t('bulkActions.approveAllButton') + '...'
    : action === 'clear'
    ? t('bulkActions.clearing')
    : t('bulkActions.discarding')

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={onConfirm}
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      processingLabel={processingLabel}
      isProcessing={isProcessing}
      variant={variant}
    />
  )
}
