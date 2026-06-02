import { verifyGoogleOidcRequest } from './oidc-auth';

/**
 * Verify that a request originates from Google Cloud Scheduler.
 *
 * Cloud Scheduler is configured (terraform/app/cloud_scheduler.tf) to send a
 * signed OIDC identity token minted by the scheduler service account. We verify
 * that token here — presence of header values alone is NOT sufficient (any
 * client can set arbitrary headers), so we delegate to the shared OIDC verifier.
 */
export async function verifyCloudSchedulerRequest(): Promise<boolean> {
  const callerEmail = await verifyGoogleOidcRequest();
  return callerEmail !== null;
}
