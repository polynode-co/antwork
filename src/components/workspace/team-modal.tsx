'use client'

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { TeamTab } from '@/components/brand-hub/team-tab'
import { useWorkspace } from '@/contexts/workspace-context'
import { useTranslations } from 'next-intl'

interface TeamModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function TeamModal({ open, onOpenChange }: TeamModalProps) {
  const { currentWorkspace } = useWorkspace()
  const t = useTranslations('team')

  if (!currentWorkspace) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[90vw] w-full max-h-[90vh] p-0 gap-0 bg-white dark:bg-palette-dark border-gray-300 dark:border-border sm:max-w-4xl">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-gray-200 dark:border-border">
          <DialogTitle className="text-2xl font-bold text-palette-navy dark:text-palette-cream">
            {t('title')}
          </DialogTitle>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto custom-scrollbar px-6 py-6 max-h-[calc(90vh-100px)]">
          <TeamTab workspaceId={currentWorkspace.id} />
        </div>
      </DialogContent>
    </Dialog>
  )
}
