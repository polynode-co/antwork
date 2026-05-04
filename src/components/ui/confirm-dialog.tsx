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
import { Loader2, Trash2, AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import { cn } from '@/lib/utils'

type ConfirmVariant = 'danger' | 'warning' | 'success' | 'info'

interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void | Promise<void>
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  isProcessing?: boolean
  processingLabel?: string
  variant?: ConfirmVariant
  icon?: React.ReactNode
}

const variantConfig: Record<ConfirmVariant, { iconColor: string; btnBg: string; btnHover: string; accent: string; Icon: React.ElementType }> = {
  danger: { iconColor: 'text-[#DC2626]', btnBg: 'bg-[#DC2626]', btnHover: 'hover:bg-[#B91C1C]', accent: 'bg-[#DC2626]', Icon: Trash2 },
  warning: { iconColor: 'text-[#D97706]', btnBg: 'bg-[#D97706]', btnHover: 'hover:bg-[#B45309]', accent: 'bg-[#D97706]', Icon: AlertTriangle },
  success: { iconColor: 'text-[#16A34A]', btnBg: 'bg-[#16A34A]', btnHover: 'hover:bg-[#15803D]', accent: 'bg-[#16A34A]', Icon: CheckCircle2 },
  info: { iconColor: 'text-[#FF6D1F]', btnBg: 'bg-[#FF6D1F]', btnHover: 'hover:bg-[#FF6D1F]/90', accent: 'bg-[#FF6D1F]', Icon: Info },
}

export function ConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  isProcessing = false,
  processingLabel,
  variant = 'danger',
  icon,
}: ConfirmDialogProps) {
  const config = variantConfig[variant]
  const DefaultIcon = config.Icon

  const handleConfirm = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    await onConfirm()
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="bg-[#FDFCF9] border border-[#E5E2DC] !p-0 !gap-0 sm:max-w-[420px] rounded-none shadow-lg overflow-hidden">
        {/* Accent top line */}
        <div className={cn('h-[2px] w-full', config.accent)} />

        <AlertDialogHeader className="px-5 pt-4 pb-0">
          <AlertDialogTitle className="flex items-center gap-2 font-sans text-[15px] font-semibold text-[#1A1A1A] tracking-[-0.005em]">
            <span className={config.iconColor}>
              {icon || <DefaultIcon className="h-4 w-4" />}
            </span>
            {title}
          </AlertDialogTitle>
          <AlertDialogDescription className="font-sans text-[13px] text-[#555555] leading-relaxed pt-2">
            {description}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <AlertDialogFooter className="px-5 pb-4 pt-5 flex-row gap-2 sm:justify-end">
          <AlertDialogCancel
            disabled={isProcessing}
            className="border border-[#E5E2DC] bg-[#FDFCF9] text-[#555555] hover:text-[#1A1A1A] hover:bg-[#F5F0E5] hover:border-[#D6D2CA] rounded-none font-sans text-[13px] font-medium px-3 py-2 disabled:opacity-40"
          >
            {cancelLabel}
          </AlertDialogCancel>
          <button
            onClick={handleConfirm}
            disabled={isProcessing}
            className={cn(
              'inline-flex items-center justify-center gap-2 px-3.5 py-2 font-sans text-[13px] font-semibold text-[#FDFCF9] transition-colors disabled:opacity-40 disabled:cursor-not-allowed',
              config.btnBg,
              config.btnHover,
            )}
          >
            {isProcessing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {isProcessing ? (processingLabel || confirmLabel + '...') : confirmLabel}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
