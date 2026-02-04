'use client'

import React from 'react'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { CheckCircle2, XCircle } from 'lucide-react'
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
  const handleConfirm = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    await onConfirm()
  }

  const isApprove = action === 'approve'
  const isClear = action === 'clear'
  const postText = count === 1 ? t('bulkActions.post') : t('bulkActions.posts')
  const actionTextCapitalized = isApprove ? 'Approve' : isClear ? 'Clear' : 'Discard'
  const description = isApprove
    ? t('bulkActions.confirmApprove', { count, postText })
    : isClear
    ? t('bulkActions.confirmClear', { count, postText })
    : t('bulkActions.confirmDiscard', { count, postText })

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-lg font-semibold text-palette-navy dark:text-palette-cream">
            {isApprove ? (
              <CheckCircle2 className="h-5 w-5 text-green-600 dark:text-green-500" />
            ) : isClear ? (
              <XCircle className="h-5 w-5 text-gray-600 dark:text-gray-400" />
            ) : (
              <XCircle className="h-5 w-5 text-red-600 dark:text-red-500" />
            )}
            {actionTextCapitalized}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-gray-600 dark:text-palette-cream/70 pt-2">
            {description}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            disabled={isProcessing}
            className="border-gray-300 dark:border-palette-cream/20 hover:bg-gray-50 dark:hover:bg-palette-dark dark:text-palette-cream"
          >
            {t('bulkActions.cancel')}
          </AlertDialogCancel>
          <Button
            onClick={handleConfirm}
            disabled={isProcessing}
            className={
              isApprove
                ? 'bg-green-600 hover:bg-green-600 text-white focus:ring-green-600 shadow-none'
                : isClear
                ? 'bg-gray-600 hover:bg-gray-600 text-white focus:ring-gray-600 shadow-none'
                : 'bg-red-600 hover:bg-red-600 text-white focus:ring-red-600 shadow-none'
            }
          >
            {isProcessing
              ? (isApprove ? t('bulkActions.approveAllButton') + '...' : isClear ? t('bulkActions.clearing') : t('bulkActions.discarding'))
              : (isApprove ? t('bulkActions.approveAllButton') : isClear ? t('bulkActions.clearAllButton') : t('bulkActions.discardAllButton'))
            }
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

