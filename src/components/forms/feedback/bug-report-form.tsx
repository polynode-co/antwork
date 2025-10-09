"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { FeedbackDialogProps } from '@/components/forms/shared/form-field-types'

export function BugReportDialog({ trigger, onSubmit }: FeedbackDialogProps) {
  const fields: FormField[] = [
    {
      name: 'title',
      label: 'Bug Title',
      type: 'text',
      placeholder: 'Brief title for the bug',
      required: true,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.BUG_TITLE
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe what happened',
      required: true,
      rows: 4,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT
    },
    {
      name: 'steps',
      label: 'Steps to Reproduce',
      type: 'textarea',
      placeholder: 'How can we reproduce this bug?',
      rows: 3,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.STEPS
    },
    {
      name: 'severity',
      label: 'Severity',
      type: 'select',
      placeholder: 'Select severity',
      required: true,
      options: [...FORM_CONSTANTS.SEVERITY_LEVELS]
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

