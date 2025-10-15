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
    },
    {
      name: 'teamName',
      label: 'Team Name',
      type: 'text',
      placeholder: 'e.g., Marketing Team',
      required: true,
      defaultValue: initialData.teamName || '',
      helpText: 'You can change this later'
    },
    {
      name: 'projectName',
      label: 'First Project Name',
      type: 'text',
      placeholder: 'e.g., Q1 Social Media',
      required: true,
      defaultValue: initialData.projectName || '',
      helpText: 'You can change this later'
    },
    {
      name: 'campaignName',
      label: 'First Campaign Name',
      type: 'text',
      placeholder: 'e.g., January Posts',
      required: true,
      defaultValue: initialData.campaignName || '',
      helpText: 'You can change this later'
    }
  ];

  return (
    <ActionDialog
      trigger={<div />}
      open={open}
      onOpenChange={onOpenChange}
      title="Complete Your Profile"
      description="Tell us a bit about yourself and set up your workspace"
      fields={fields}
      onSubmit={onSubmit}
      submitLabel="Complete Setup"
      cancelLabel="Skip for Now"
    />
  );
}

