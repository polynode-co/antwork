import { signConnectState } from './oauth-state'
import { facebookConnectScopes } from './facebook-scopes'
import { FACEBOOK_UNIFIED_CONFIG_ID, type FacebookLoginType, type FacebookLoginVariantSource } from './facebook-login-variant'

/**
 * The claims the Facebook connect signs into its OAuth `state`, and the
 * callback reads back.
 *
 * Built in one place because two routes send people to Meta's dialog: the
 * connect route, and the callback when a plain connect came back with no Pages
 * and it goes straight on to business access (`autoContinued`). A field added
 * to one and not the other would be lost on the second leg, and the second leg
 * is where the user ends up connecting.
 */
export type FacebookConnectClaims = {
  workspaceId: string
  /** Who started the connect (for a client link, the workspace owner). */
  userId: string
  clientLinkId?: string
  onboarding: boolean
  reauthAccountId: string | null
  /** Meta was asked for `business_management`. */
  businessAccess: boolean
  /** Who authenticated the connect, so the second leg's started event carries it. */
  surface?: 'web' | 'mcp' | 'client_link'
  /** Ties the plain leg and the business leg of one connect in the funnel. */
  flowId?: string
  /**
   * The callback already escalated this flow to business access once. A
   * second empty result ends on `no_facebook_pages`, never another round.
   */
  autoContinued?: boolean
  /**
   * The split's arm (`facebook-login-variant.ts`). `unified` sends the
   * Facebook Login for Business dialog with its configuration instead of
   * scopes, and the callback then holds a system-user token. Absent on a
   * state minted before the split: Facebook Login.
   */
  loginType?: FacebookLoginType
  /** Why, for the started event of a second leg. */
  loginVariantSource?: FacebookLoginVariantSource
}

const DIALOG = 'https://www.facebook.com/v22.0/dialog/oauth'

export function facebookRedirectUri(): string {
  return `${process.env.APP_URL}/api/socials/facebook/callback`
}

/**
 * The Meta dialog URL for one leg of a Facebook connect, or null when the app
 * is not configured to mint one (no client id, or no state secret).
 *
 * `authType` is the caller's call and is never `reauthenticate` except for an
 * explicit account switch: it forces a password prompt even for a user already
 * logged in, which the in-app browsers on mobile cannot answer.
 */
export function facebookDialogUrl(
  claims: FacebookConnectClaims,
  options: { authType: string | null } = { authType: null }
): string | null {
  const clientId = process.env.FACEBOOK_CLIENT_ID
  if (!clientId) return null
  const state = signConnectState(claims)
  if (!state) return null
  if (claims.loginType === 'unified') {
    // Exactly Meta's Facebook Login for Business format, like Instagram's
    // (`instagramUnifiedAuthUrl`): the configuration carries the permissions,
    // and no scope or `override_default_response_type` rides along (that made
    // Meta hand Instagram a plain user token). `auth_type` only as the caller
    // asks, the same as Instagram. The redirect is the same callback, already
    // allowlisted under Facebook Login for Business.
    const params = new URLSearchParams({
      client_id: clientId,
      config_id: FACEBOOK_UNIFIED_CONFIG_ID,
      redirect_uri: facebookRedirectUri(),
      response_type: 'code',
      state,
    })
    if (options.authType) params.set('auth_type', options.authType)
    return `${DIALOG}?${params}`
  }
  const scope = facebookConnectScopes({ businessAccess: claims.businessAccess, userId: claims.userId }).join(',')
  return (
    `${DIALOG}?` +
    `response_type=code&` +
    `client_id=${clientId}&` +
    `redirect_uri=${encodeURIComponent(facebookRedirectUri())}&` +
    `state=${state}&` +
    `scope=${encodeURIComponent(scope)}` +
    (options.authType ? `&auth_type=${options.authType}` : '')
  )
}
