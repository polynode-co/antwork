"use client"

import React from 'react'
import { Button } from '@/components/ui/button'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface DeletePostButtonProps {
  postId: string
  postTitle: string
  onSuccess?: () => void
}

export function DeletePostButton({ postId, postTitle, onSuccess }: DeletePostButtonProps) {
  const [isDeleting, setIsDeleting] = React.useState(false)

  const handleDelete = async () => {
    setIsDeleting(true)
    
    try {
      const response = await fetch(`/api/posts/delete?postId=${postId}`, {
        method: 'DELETE',
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to delete post')
      }

      toast.success('Post deleted successfully!')
      onSuccess?.()
    } catch (error) {
      console.error('Error deleting post:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to delete post. Please try again.')
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="text-red-600 hover:text-red-700 hover:bg-red-50"
        >
          <Trash2 className="w-4 h-4 mr-2" />
          Delete
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="bg-white border-2 border-gray-300">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete Post</AlertDialogTitle>
          <AlertDialogDescription>
            Are you sure you want to delete &quot;{postTitle}&quot;? This action cannot be undone and will also cancel the scheduled Cloud Task.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="border-gray-300">Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleDelete}
            disabled={isDeleting}
            className="bg-red-600 hover:bg-red-700 text-white"
          >
            {isDeleting ? 'Deleting...' : 'Delete'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

interface FeedbackDialogProps {
  trigger: React.ReactNode
  onSubmit: (data: Record<string, string>) => Promise<string | undefined>
}

export function FeatureRequestDialog({ trigger, onSubmit }: FeedbackDialogProps) {
  const fields: FormField[] = [
    {
      name: 'title',
      label: 'Feature Title',
      type: 'text',
      placeholder: 'Brief title for your feature request',
      required: true,
      maxLength: 100
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe the feature you would like to see',
      required: true,
      rows: 4,
      maxLength: 500
    },
    {
      name: 'useCase',
      label: 'Use Case',
      type: 'textarea',
      placeholder: 'How would this feature help you?',
      rows: 3,
      maxLength: 300
    }
  ]

  return (
    <ActionDialog
      trigger={trigger}
      title="Feature Request"
      description="Have an idea for a new feature? We'd love to hear it!"
      fields={fields}
      onSubmit={onSubmit}
      submitLabel="Submit Request"
    />
  )
}

export function SupportDialog({ trigger, onSubmit }: FeedbackDialogProps) {
  const fields: FormField[] = [
    {
      name: 'subject',
      label: 'Subject',
      type: 'text',
      placeholder: 'What do you need help with?',
      required: true,
      maxLength: 100
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Please describe your issue in detail',
      required: true,
      rows: 5,
      maxLength: 1000
    },
    {
      name: 'priority',
      label: 'Priority',
      type: 'select',
      placeholder: 'Select priority',
      options: [
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
        { value: 'urgent', label: 'Urgent' }
      ]
    }
  ]

  return (
    <ActionDialog
      trigger={trigger}
      title="Get Support"
      description="Need help? Our support team is here to assist you."
      fields={fields}
      onSubmit={onSubmit}
      submitLabel="Submit Request"
    />
  )
}

export function BugReportDialog({ trigger, onSubmit }: FeedbackDialogProps) {
  const fields: FormField[] = [
    {
      name: 'title',
      label: 'Bug Title',
      type: 'text',
      placeholder: 'Brief title for the bug',
      required: true,
      maxLength: 100
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe what happened',
      required: true,
      rows: 4,
      maxLength: 500
    },
    {
      name: 'steps',
      label: 'Steps to Reproduce',
      type: 'textarea',
      placeholder: 'How can we reproduce this bug?',
      rows: 3,
      maxLength: 500
    },
    {
      name: 'severity',
      label: 'Severity',
      type: 'select',
      placeholder: 'Select severity',
      options: [
        { value: 'minor', label: 'Minor' },
        { value: 'moderate', label: 'Moderate' },
        { value: 'major', label: 'Major' },
        { value: 'critical', label: 'Critical' }
      ]
    }
  ]

  return (
    <ActionDialog
      trigger={trigger}
      title="Report a Bug"
      description="Found a bug? Help us fix it by providing details."
      fields={fields}
      onSubmit={onSubmit}
      submitLabel="Submit Report"
    />
  )
}

interface AccountSettingsDialogProps {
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

export function AccountSettingsDialogTemplate({ 
  open, 
  onOpenChange, 
  initialData, 
  onSubmit 
}: AccountSettingsDialogProps) {
  const [isLoading, setIsLoading] = React.useState(false)
  const [formData, setFormData] = React.useState(initialData)

  // Update form data when initialData changes
  React.useEffect(() => {
    setFormData(initialData)
  }, [initialData])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    try {
      await onSubmit(formData)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-white border-2 border-gray-300">
        <DialogHeader>
          <DialogTitle>Account Settings</DialogTitle>
          <DialogDescription>
            Update your account information
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="displayName">Display Name</Label>
            <Input
              id="displayName"
              value={formData.displayName}
              onChange={(e) => setFormData({ ...formData, displayName: e.target.value })}
              placeholder="Your display name"
              className="border-gray-300"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="firstName">First Name</Label>
              <Input
                id="firstName"
                value={formData.firstName}
                onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                placeholder="First name"
                className="border-gray-300"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lastName">Last Name</Label>
              <Input
                id="lastName"
                value={formData.lastName}
                onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                placeholder="Last name"
                className="border-gray-300"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="company">Company</Label>
            <Input
              id="company"
              value={formData.company}
              onChange={(e) => setFormData({ ...formData, company: e.target.value })}
              placeholder="Company name"
              className="border-gray-300"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="role">Role</Label>
            <Input
              id="role"
              value={formData.role}
              onChange={(e) => setFormData({ ...formData, role: e.target.value })}
              placeholder="Your role"
              className="border-gray-300"
            />
          </div>
          <div className="flex justify-end gap-2 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="border-gray-300"
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="bg-black text-white hover:bg-gray-800"
              disabled={isLoading}
            >
              {isLoading ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// User Onboarding Dialog Template
export function UserOnboardingDialogTemplate({
  open,
  onOpenChange,
  onSubmit,
  initialData = {}
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: Record<string, string>) => void;
  initialData?: Record<string, string>;
}) {
  const fields: FormField[] = [
    {
      name: 'firstName',
      label: 'First Name',
      type: 'text',
      placeholder: 'Enter your first name',
      required: true,
      defaultValue: initialData.firstName || ''
    },
    {
      name: 'lastName',
      label: 'Last Name',
      type: 'text',
      placeholder: 'Enter your last name',
      required: true,
      defaultValue: initialData.lastName || ''
    },
    {
      name: 'company',
      label: 'Company',
      type: 'text',
      placeholder: 'Enter your company name',
      defaultValue: initialData.company || ''
    },
    {
      name: 'role',
      label: 'Role',
      type: 'text',
      placeholder: 'Enter your job title',
      defaultValue: initialData.role || ''
    }
  ];

  return (
    <ActionDialog
      trigger={<div />}
      open={open}
      onOpenChange={onOpenChange}
      title="Complete Your Profile"
      description="Tell us a bit about yourself to get started"
      fields={fields}
      onSubmit={onSubmit}
      submitLabel="Complete Setup"
      cancelLabel="Skip for Now"
    />
  );
}
