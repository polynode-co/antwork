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

const variantConfig: Record<ConfirmVariant, { iconColor: string; btnBg: string; btnHover: string; Icon: React.ElementType }> = {
  danger: { iconColor: 'text-[#EF4444]', btnBg: 'bg-[#EF4444]', btnHover: 'hover:bg-[#DC2626]', Icon: Trash2 },
  warning: { iconColor: 'text-[#F59E0B]', btnBg: 'bg-[#F59E0B]', btnHover: 'hover:bg-[#D97706]', Icon: AlertTriangle },
  success: { iconColor: 'text-[#22C55E]', btnBg: 'bg-[#22C55E]', btnHover: 'hover:bg-[#16A34A]', Icon: CheckCircle2 },
  info: { iconColor: 'text-[#3B82F6]', btnBg: 'bg-[#3B82F6]', btnHover: 'hover:bg-[#2563EB]', Icon: Info },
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
      <AlertDialogContent className="bg-[#0A0A0A] border-[#222] !p-0 !gap-0 sm:max-w-[420px] rounded-xl overflow-hidden">
        {/* Accent top line */}
        <div className={cn(
          'h-1 w-full',
          variant === 'danger' && 'bg-[#EF4444]',
          variant === 'warning' && 'bg-[#F59E0B]',
          variant === 'success' && 'bg-[#22C55E]',
          variant === 'info' && 'bg-[#3B82F6]',
        )} />

        <AlertDialogHeader className="px-6 pt-5 pb-0">
          <AlertDialogTitle className="flex items-center gap-2.5 text-[15px] font-semibold text-white">
            <span className={config.iconColor}>
              {icon || <DefaultIcon className="h-[18px] w-[18px]" />}
            </span>
            {title}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-[13px] text-[#999] leading-relaxed pt-2">
            {description}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <AlertDialogFooter className="px-6 pb-5 pt-5 flex-row gap-2 sm:justify-end">
          <AlertDialogCancel
            disabled={isProcessing}
            className="border-[#333] bg-transparent text-[#999] hover:text-white hover:bg-[#1a1a1a] hover:border-[#444] disabled:opacity-40"
          >
            {cancelLabel}
          </AlertDialogCancel>
          <button
            onClick={handleConfirm}
            disabled={isProcessing}
            className={cn(
              'inline-flex items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-medium text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed',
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
