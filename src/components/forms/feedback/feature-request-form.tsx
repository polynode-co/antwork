"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { FeedbackDialogProps } from '@/components/forms/shared/form-field-types'

export function FeatureRequestDialog({ trigger, onSubmit }: FeedbackDialogProps) {
  const fields: FormField[] = [
    {
      name: 'title',
      label: 'Feature Title',
      type: 'text',
      placeholder: 'Brief title for your feature request',
      required: true,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.FEATURE_TITLE
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe the feature you would like to see',
      required: true,
      rows: 4,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT
    },
    {
      name: 'useCase',
      label: 'Use Case',
      type: 'textarea',
      placeholder: 'How would this feature help you?',
      rows: 3,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.USE_CASE
    },
    {
      name: 'priority',
      label: 'Priority',
      type: 'select',
      placeholder: 'Select priority level',
      required: true,
      options: [
        { value: 'nice-to-have', label: 'Nice to Have' },
        { value: 'would-help', label: 'Would Help' },
        { value: 'important', label: 'Important' },
        { value: 'critical', label: 'Critical' }
      ]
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

