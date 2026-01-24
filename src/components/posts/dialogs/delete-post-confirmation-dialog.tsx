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
import { Trash2 } from 'lucide-react'

interface DeletePostConfirmationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void | Promise<void>
  isDeleting?: boolean
}

export function DeletePostConfirmationDialog({
  open,
  onOpenChange,
  onConfirm,
  isDeleting = false,
}: DeletePostConfirmationDialogProps) {
  const handleConfirm = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    await onConfirm()
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-lg font-semibold text-palette-navy dark:text-palette-cream">
            <Trash2 className="h-5 w-5 text-red-600 dark:text-red-500" />
            Delete Post
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-gray-600 dark:text-palette-cream/70 pt-2">
            Are you sure you want to delete this post? This action cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel 
            disabled={isDeleting}
            className="border-gray-300 dark:border-palette-cream/10 hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 text-palette-dark dark:text-palette-cream"
          >
            Cancel
          </AlertDialogCancel>
          <Button
            onClick={handleConfirm}
            disabled={isDeleting}
            className="bg-red-600 text-white hover:bg-red-700 dark:hover:bg-red-600/90 focus:ring-red-600"
          >
            {isDeleting ? 'Deleting...' : 'Delete Post'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

