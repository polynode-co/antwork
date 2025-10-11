"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'

interface UserOnboardingDialogTemplateProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: Record<string, string>) => void;
  initialData?: Record<string, string>;
}

export function UserOnboardingDialogTemplate({
  open,
  onOpenChange,
  onSubmit,
  initialData = {}
}: UserOnboardingDialogTemplateProps) {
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

