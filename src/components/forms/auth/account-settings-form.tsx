"use client"

import React from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FORM_STYLES } from '@/components/forms/shared/form-styles'
import { AccountSettingsDialogProps } from '@/components/forms/shared/form-field-types'
import Image from 'next/image'
import { Loader2 } from 'lucide-react'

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
      <DialogContent className={FORM_STYLES.dialogContent}>
        <DialogHeader>
          <DialogTitle className={FORM_STYLES.dialogHeader}>Account Settings</DialogTitle>
          <DialogDescription className={FORM_STYLES.dialogDescription}>
            Update your account information
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className={FORM_STYLES.formSection}>
          <div className="space-y-2">
            <Label htmlFor="displayName">Display Name</Label>
            <Input
              id="displayName"
              value={formData.displayName}
              onChange={(e) => setFormData({ ...formData, displayName: e.target.value })}
              placeholder="Your display name"
              className={FORM_STYLES.input}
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
                className={FORM_STYLES.input}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lastName">Last Name</Label>
              <Input
                id="lastName"
                value={formData.lastName}
                onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                placeholder="Last name"
                className={FORM_STYLES.input}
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
              className={FORM_STYLES.input}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="role">Role</Label>
            <Input
              id="role"
              value={formData.role}
              onChange={(e) => setFormData({ ...formData, role: e.target.value })}
              placeholder="Your role"
              className={FORM_STYLES.input}
            />
          </div>
          <div className={FORM_STYLES.buttonGroup}>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className={FORM_STYLES.secondaryButton}
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className={FORM_STYLES.primaryButton}
              disabled={isLoading}
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  Save Changes
                  <Image 
                    src="/logo.png" 
                    alt="Antwork Logo" 
                    width={16} 
                    height={16}
                    className="object-contain"
                  />
                </>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

