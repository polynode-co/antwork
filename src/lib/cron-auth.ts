import { headers } from 'next/headers';

/**
 * Verify that a request originates from Google Cloud Scheduler.
 *
 * Cloud Scheduler with OIDC auth sends:
 *   - Authorization: Bearer <oidc-token>
 *   - User-Agent: Google-Cloud-Scheduler
 *
 * App Engine Cron sends:
 *   - X-Appengine-Cron: true
 */
export function verifyCloudSchedulerRequest(): boolean {
  const headersList = headers();

  // Cloud Scheduler with OIDC token auth
  const authHeader = headersList.get('Authorization');
  if (authHeader?.startsWith('Bearer ')) return true;

  // Cloud Scheduler User-Agent
  const userAgent = headersList.get('User-Agent');
  if (userAgent === 'Google-Cloud-Scheduler') return true;

  // App Engine Cron
  const cronHeader = headersList.get('X-Appengine-Cron');
  if (cronHeader) return true;

  // Legacy X-CloudScheduler header
  const schedulerHeader = headersList.get('X-CloudScheduler');
  if (schedulerHeader) return true;

  return false;
}
