import { NextResponse } from 'next/server'
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth'
import { reportServerError } from '@/lib/server-error-reporting'
import { log } from '@/lib/log'
import { runOffsiteBackup } from '@/lib/backup/offsite-backup'
import { getConfig } from '@/lib/config'

export const dynamic = 'force-dynamic'
// The export is waited on for up to four minutes.
export const maxDuration = 300

/**
 * Weekly off-site backup, called by Cloud Scheduler (the infrastructure repo):
 * every Firebase Auth user and a Firestore export, into a bucket in another
 * project. A 500 here is what the `offsite-backup` alert watches.
 */
export async function GET() {
  try {
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json({ error: 'Unauthorized - must be called from Cloud Scheduler' }, { status: 401 })
    }

    const bucket = process.env.OFFSITE_BACKUP_BUCKET
    const projectId = getConfig().projectId
    if (!bucket || !projectId) {
      // Not configured (dev): nothing to do, and nothing wrong.
      return NextResponse.json({ success: true, skipped: 'no OFFSITE_BACKUP_BUCKET' })
    }

    const result = await runOffsiteBackup({ bucket, projectId })
    log.info('cron run completed', {
      event: 'cron_run_completed',
      job: 'offsite_backup',
      stamp: result.stamp,
      auth_users: result.authUsers.count,
      firestore_export: result.firestoreExport.state,
    })
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    await reportServerError(error, 'cron.offsite_backup')
    return NextResponse.json(
      { error: 'Off-site backup failed', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 },
    )
  }
}
