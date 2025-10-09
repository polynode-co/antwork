export interface FormField {
  name: string
  label: string
  type: 'text' | 'textarea' | 'select' | 'date' | 'time' | 'multi-select'
  placeholder?: string
  required?: boolean
  maxLength?: number
  rows?: number
  defaultValue?: string
  defaultChips?: string[]
  options?: Array<{ value: string; label: string }>
  multiSelectOptions?: string[]
}

export interface FormDialogProps {
  trigger: React.ReactNode
  title: string
  description: string
  fields: FormField[]
  onSubmit: (data: Record<string, string>) => Promise<void>
  submitLabel: string
  cancelLabel?: string
  className?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export interface DeleteButtonProps {
  postId: string
  postTitle: string
  onSuccess?: () => void
}

export interface FeedbackDialogProps {
  trigger: React.ReactNode
  onSubmit: (data: Record<string, string>) => Promise<string | undefined>
}

export interface AccountSettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialData: {
    displayName: string
    firstName: string
    lastName: string
    company: string
    role: string
  }
  onSubmit: (data: Record<string, string>) => Promise<void>
}

