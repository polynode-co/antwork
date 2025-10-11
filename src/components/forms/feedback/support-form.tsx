"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { FeedbackDialogProps } from '@/components/forms/shared/form-field-types'

export function SupportDialog({ trigger, onSubmit }: FeedbackDialogProps) {
  const fields: FormField[] = [
    {
      name: 'subject',
      label: 'Subject',
      type: 'text',
      placeholder: 'What do you need help with?',
      required: true,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.SUBJECT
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
      name: 'category',
      label: 'Category',
      type: 'select',
      placeholder: 'Select category',
      required: true,
      options: [
        { value: 'account', label: 'Account' },
        { value: 'technical', label: 'Technical' },
        { value: 'features', label: 'Features' },
        { value: 'general', label: 'General' }
      ]
    },
    {
      name: 'priority',
      label: 'Priority',
      type: 'select',
      placeholder: 'Select priority',
      options: [...FORM_CONSTANTS.PRIORITY_LEVELS]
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

