/**
 * Utility functions for translating error messages
 */

import { PlatformError } from '@/types/database'

/**
 * Helper to capitalize platform name
 */
function capitalizePlatform(name: string): string {
  const platformMap: Record<string, string> = {
    'facebook': 'Facebook',
    'threads': 'Threads',
    'linkedin': 'LinkedIn',
    'x': 'X',
    'twitter': 'X',
    'instagram': 'Instagram',
    'youtube': 'YouTube',
    'tiktok': 'TikTok',
    'pinterest': 'Pinterest',
    'google_business': 'Google Business Profile',
    'slack': 'Slack'
  }
  return platformMap[name.toLowerCase()] || name.charAt(0).toUpperCase() + name.slice(1)
}

/**
 * Translate common error messages from API to user-friendly translated messages
 * This function should be called in client components that have access to translations
 */
export function translateErrorMessage(
  errorMessage: string,
  t: (key: string, params?: Record<string, string>) => string
): string {
  const errorMsg = errorMessage.toLowerCase()
  
  // Translate "No active X accounts found" messages
  const noActiveMatch = errorMsg.match(/no active (\w+) accounts found/i)
  if (noActiveMatch) {
    const platformName = capitalizePlatform(noActiveMatch[1])
    return t('noActiveAccounts', { platform: platformName })
  }
  
  // Translate Threads token expired messages
  if (errorMsg.includes('threads access token') && (errorMsg.includes('expired') || errorMsg.includes('revoked'))) {
    return t('tokenExpired')
  }
  
  // Translate Facebook session invalidated errors
  if (errorMsg.includes('session has been invalidated') || errorMsg.includes('user changed their password') || errorMsg.includes('facebook has changed the session')) {
    return t('facebookSessionInvalidated')
  }
  
  // Translate Facebook access token validation errors
  if (errorMsg.includes('error validating access token') || errorMsg.includes('invalid access token')) {
    return t('facebookTokenInvalid')
  }
  
  // Try to extract JSON error messages
  try {
    const jsonMatch = errorMessage.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      const jsonStr = jsonMatch[0]
      const parsed = JSON.parse(jsonStr)
      const nestedMessage = parsed?.error?.message || parsed?.message || parsed?.error
      if (nestedMessage && typeof nestedMessage === 'string') {
        const nestedLower = nestedMessage.toLowerCase()
        // Check for specific Facebook errors in nested message
        if (nestedLower.includes('session has been invalidated') || nestedLower.includes('user changed their password') || nestedLower.includes('facebook has changed the session')) {
          return t('facebookSessionInvalidated')
        }
        if (nestedLower.includes('error validating access token') || nestedLower.includes('invalid access token')) {
          return t('facebookTokenInvalid')
        }
      }
    }
  } catch {
    // error-reporting: log-only — probes a value that may not be JSON; the
    // fallback below handles it
    // Not JSON, continue with other patterns
  }
  
  // Translate generic API errors with status codes - extract the meaningful part
  const apiErrorMatch = errorMsg.match(/(\w+) api error \((\d{3})\):?\s*(.+)/i)
  if (apiErrorMatch) {
    const platform = apiErrorMatch[1]
    const statusCode = apiErrorMatch[2]
    const errorDetail = apiErrorMatch[3]
    
    // Check if it's a known error type we can translate
    if (errorDetail.includes('session has been invalidated') || errorDetail.includes('password') || errorDetail.includes('user changed their password')) {
      return t('facebookSessionInvalidated')
    }
    if (errorDetail.includes('error validating access token') || errorDetail.includes('access token') || errorDetail.includes('invalid access token')) {
      return t('facebookTokenInvalid')
    }
    
    // Return a user-friendly message with platform and status code
    const platformName = capitalizePlatform(platform)
    return t('apiError', { platform: platformName, statusCode })
  }
  
  // Return original message if no translation pattern matches
  return errorMessage
}

/**
 * Translate actionable advice messages
 */
export function translateActionableAdvice(
  actionableAdvice: string,
  t: (key: string, params?: Record<string, string>) => string
): string {
  const advice = actionableAdvice.toLowerCase()
  
  // Translate reconnect account messages
  const reconnectMatch = advice.match(/reconnect your (\w+) account/i)
  if (reconnectMatch) {
    const platformName = capitalizePlatform(reconnectMatch[1])
    return t('reconnectAccount', { platform: platformName })
  }
  
  // Translate "doesn't meet requirements" messages
  const requirementsMatch = advice.match(/your post content doesn't meet (\w+)'s requirements/i)
  if (requirementsMatch) {
    const platformName = capitalizePlatform(requirementsMatch[1])
    return t('contentRequirements', { platform: platformName })
  }
  
  // Translate "doesn't meet length requirements" messages
  const lengthMatch = advice.match(/doesn't meet (\w+)'s length requirements/i)
  if (lengthMatch) {
    const platformName = capitalizePlatform(lengthMatch[1])
    return t('lengthRequirements', { platform: platformName })
  }
  
  // Translate authentication/token expired messages
  if (advice.includes('access token has expired') || advice.includes('token has expired')) {
    const tokenMatch = advice.match(/your (\w+) access token/i)
    if (tokenMatch) {
      const platformName = capitalizePlatform(tokenMatch[1])
      return t('tokenExpiredReconnect', { platform: platformName })
    }
  }
  
  // Translate authentication failed messages
  const authFailedMatch = advice.match(/authentication failed for (\w+)/i)
  if (authFailedMatch) {
    const platformName = capitalizePlatform(authFailedMatch[1])
    return t('authenticationFailed', { platform: platformName })
  }
  
  // Translate rate limiting messages
  if (advice.includes('rate limit') || advice.includes('temporarily limiting')) {
    const rateMatch = advice.match(/(\w+) is temporarily limiting/i)
    if (rateMatch) {
      const platformName = capitalizePlatform(rateMatch[1])
      return t('rateLimit', { platform: platformName })
    }
  }
  
  // Translate duplicate content messages
  if (advice.includes('duplicate') || advice.includes('already posted')) {
    const duplicateMatch = advice.match(/this (content|tweet|post) appears to be a duplicate/i)
    if (duplicateMatch) {
      return t('duplicateContent')
    }
  }
  
  // Translate media/file issues
  if (advice.includes('media') || advice.includes('image') || advice.includes('video') || advice.includes('file')) {
    if (advice.includes('format') || advice.includes('size')) {
      return t('mediaFormatIssue')
    }
  }
  
  // Translate server error messages
  if (advice.includes('servers are experiencing issues') || advice.includes('server error')) {
    const serverMatch = advice.match(/(\w+)'s servers/i)
    if (serverMatch) {
      const platformName = capitalizePlatform(serverMatch[1])
      return t('serverError', { platform: platformName })
    }
  }
  
  // Translate connection/timeout messages
  if (advice.includes('connection issue') || advice.includes('timeout') || advice.includes('network')) {
    const connectionMatch = advice.match(/connection issue with (\w+)/i)
    if (connectionMatch) {
      const platformName = capitalizePlatform(connectionMatch[1])
      return t('connectionIssue', { platform: platformName })
    }
  }
  
  // Translate default support message
  if (advice === 'please contact support if this issue persists.' || advice.includes('contact support')) {
    return t('contactSupport')
  }
  
  // Return original advice if no translation pattern matches
  return actionableAdvice
}

/**
 * Translate a PlatformError object
 */
export function translatePlatformError(
  error: PlatformError,
  t: (key: string, params?: Record<string, string>) => string
): Omit<PlatformError, 'actionableAdvice'> & { actionableAdvice?: string } {
  return {
    ...error,
    errorMessage: translateErrorMessage(error.errorMessage, t),
    actionableAdvice: error.actionableAdvice 
      ? translateActionableAdvice(error.actionableAdvice, t)
      : undefined
  }
}


