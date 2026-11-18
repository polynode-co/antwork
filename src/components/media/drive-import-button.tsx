'use client'

import React, { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { apiResponseError, reportClientFailure } from '@/lib/client-failure'
import { flatButtonClass } from '@/components/ui/flat-button'
import { cn } from '@/lib/utils'
import {
  drivePickerConfigured,
  forgetDriveToken,
  pickFromDrive,
  prepareDrivePicker,
} from '@/lib/media/google-drive-picker'
import { isStorageLimitError, showStorageLimitToast } from '@/lib/media/storage-limit-client'

interface DriveResult {
  fileId: string
  ok: boolean
  code?: string
}

/**
 * "Google Drive" on the Media page: the user picks files from their Drive
 * (private ones included) and the server copies them into the library. The
 * AI's `add_media` sends people here (`driveUrl`, `?source=drive`) when a
 * Drive link was private; `highlight` rings the button then.
 */
export function DriveImportButton({
  workspaceId,
  onImported,
  highlight = false,
  className,
}: {
  workspaceId: string
  onImported: () => void | Promise<void>
  highlight?: boolean
  className?: string
}) {
  const t = useTranslations('media.drive')
  const tStorage = useTranslations('media.storage')
  const locale = useLocale()
  const [configured] = useState(drivePickerConfigured)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!configured) return
    prepareDrivePicker().catch((error) => reportClientFailure(error, 'media.drive_picker_load'))
  }, [configured])

  if (!configured) return null

  const failureMessage = (code: string | undefined): string => {
    switch (code) {
      case 'drive_not_granted':
        return t('failures.notGranted')
      case 'drive_token_invalid':
        return t('failures.tokenInvalid')
      case 'too_large':
        return t('failures.tooLarge')
      case 'unsupported_type':
      case 'not_a_file':
      case 'empty_file':
        return t('failures.unsupported')
      case 'storage_limit_reached':
        return t('failures.storageFull')
      default:
        return t('failures.generic')
    }
  }

  const handleClick = async () => {
    if (busy) return
    let outcome
    try {
      // Straight from the click: Google's sign-in popup is blocked otherwise.
      await prepareDrivePicker()
      outcome = await pickFromDrive(locale)
    } catch (error) {
      reportClientFailure(error, 'media.drive_picker_open')
      toast.error(t('loadFailed'))
      return
    }
    if (outcome.kind === 'denied') {
      toast.error(t('denied'))
      return
    }
    if (outcome.kind === 'cancelled' || outcome.fileIds.length === 0) return

    setBusy(true)
    const toastId = toast.loading(t('adding', { count: outcome.fileIds.length }))
    try {
      const { getAuth } = await import('firebase/auth')
      const idToken = await getAuth().currentUser?.getIdToken()
      const response = await fetch(`/api/workspace/${workspaceId}/media/drive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}) },
        body: JSON.stringify({ accessToken: outcome.accessToken, fileIds: outcome.fileIds }),
      })
      if (!response.ok) throw await apiResponseError(response, 'Failed to add the files from Google Drive')
      const { results } = (await response.json()) as { results: DriveResult[] }
      const added = results.filter((r) => r.ok).length
      const failed = results.filter((r) => !r.ok)
      if (failed.some((r) => r.code === 'drive_token_invalid')) forgetDriveToken()
      if (added > 0) await onImported()
      if (failed.length === 0) {
        toast.success(t('added', { count: added }), { id: toastId })
      } else if (added > 0) {
        toast.warning(t('partial', { added, failed: failed.length }), { id: toastId, description: failureMessage(failed[0].code) })
      } else {
        toast.error(t('noneAdded', { count: failed.length }), { id: toastId, description: failureMessage(failed[0].code) })
      }
    } catch (error) {
      if (isStorageLimitError(error)) {
        toast.dismiss(toastId)
        showStorageLimitToast(error, (key) => tStorage(key))
      } else {
        reportClientFailure(error, 'media.drive_import')
        toast.error(t('failures.generic'), { id: toastId })
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      disabled={busy}
      className={cn(
        flatButtonClass('neutral', 'sm', className),
        highlight && 'ring-2 ring-flame ring-offset-2',
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a 14px static mark */}
      <img src="/google-drive-logo.svg" alt="" className="h-3.5 w-3.5" />
      {busy ? t('busy') : t('button')}
    </button>
  )
}
