const VOICE_PROFILE_TTL_DAYS = 30;

/**
 * Check if a voice profile was recently analyzed (within TTL).
 * Uses the lastVoiceSyncAt timestamp from the social account.
 * Returns true if generation should be skipped.
 */
export function hasRecentVoiceProfile(lastVoiceSyncAt: unknown): boolean {
  if (!lastVoiceSyncAt) return false;

  const syncDate = lastVoiceSyncAt instanceof Date
    ? lastVoiceSyncAt
    : (lastVoiceSyncAt as { toDate?: () => Date }).toDate?.();

  if (!syncDate) return false;

  const ttlThreshold = new Date(Date.now() - VOICE_PROFILE_TTL_DAYS * 24 * 60 * 60 * 1000);
  return syncDate > ttlThreshold;
}
