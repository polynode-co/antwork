'use client'

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { SupportContent } from '@/components/workspace/support-content'
import { useTranslations } from 'next-intl'

interface SupportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function SupportModal({ open, onOpenChange }: SupportModalProps) {
  const t = useTranslations('supportTicket')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[90vw] w-full max-h-[90vh] p-0 gap-0 bg-white dark:bg-palette-dark border-gray-300 dark:border-border sm:max-w-5xl">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-gray-200 dark:border-border">
          <DialogTitle className="text-2xl font-bold text-palette-navy dark:text-palette-cream">
            {t('title')}
          </DialogTitle>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto custom-scrollbar px-6 py-6 max-h-[calc(90vh-100px)]">
          <SupportContent />
        </div>
      </DialogContent>
    </Dialog>
  )
}
