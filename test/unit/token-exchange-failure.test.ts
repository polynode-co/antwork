import { readFileSync } from 'fs'
import { join } from 'path'
import {
  classifyTokenExchangeFailure,
  isTokenExchangeError,
  TokenExchangeError,
} from '@/lib/socials/token-exchange-failure'

/**
 * The case this file exists for.
 *
 * A server error was filed at scope `socials.callback`. Meta's redirect had been delivered TWICE with the
 * same `code`, 440ms apart. The first delivery connected the account; the
 * second was told `This authorization code has been used`, threw into the
 * generic catch, filed an `$exception`, and — because it returned first — was
 * the redirect the browser followed. The user got a red "connection failed"
 * toast over an Instagram account that had connected fine.
 *
 * Neither half of that is a defect in our code, which is the test for the
 * `$exception` tier.
 */
describe('classifyTokenExchangeFailure', () => {
  it('reads Meta’s replay message as a duplicate delivery', () => {
    // Verbatim from a prd log line.
    expect(
      classifyTokenExchangeFailure(
        400,
        '{"error_type": "OAuthException", "code": 400, "error_message": "This authorization code has been used"}'
      )
    ).toBe('code_replayed')
  })

  it('reads Instagram Login’s replay message as a duplicate delivery', () => {
    // Verbatim from prd, under a second after the same code connected the account.
    expect(
      classifyTokenExchangeFailure(
        400,
        '{"error_type": "OAuthException", "code": 400, "error_message": "You must provide a valid client_secret and code"}'
      )
    ).toBe('code_replayed')
  })

  it('keeps a wrong client secret as ours', () => {
    expect(
      classifyTokenExchangeFailure(
        400,
        '{"error_type": "OAuthException", "code": 101, "error_message": "Error validating client secret."}'
      )
    ).toBe('unexpected')
  })

  it('reads TikTok’s combined wording as a replay too', () => {
    expect(
      classifyTokenExchangeFailure(
        400,
        '{"error":"invalid_grant","error_description":"Authorization code is expired or has been used."}'
      )
    ).toBe('code_replayed')
  })

  it('takes a bare invalid_grant as an ordinary rejection', () => {
    // Google and LinkedIn will not say which it was, so this is as specific as
    // a duplicate callback on those providers can be classified. Still not ours.
    expect(
      classifyTokenExchangeFailure(400, '{"error":"invalid_grant","error_description":"Bad Request"}')
    ).toBe('code_rejected')
    expect(
      classifyTokenExchangeFailure(
        400,
        '{"error":"invalid_grant","error_description":"The provided authorization grant or refresh token is invalid, expired or revoked."}'
      )
    ).toBe('code_rejected')
  })

  it('keeps bad credentials in the reportable tier', () => {
    // A wrong client secret IS a line of our config someone would change, and
    // it arrives as a 400/401 alongside words the rejection list matches.
    expect(
      classifyTokenExchangeFailure(
        401,
        '{"error":"invalid_client","error_description":"invalid_request: client authentication failed"}'
      )
    ).toBe('unexpected')
  })

  it('keeps anything unrecognised in the reportable tier', () => {
    // The default is deliberate: the benign responses are enumerated, so a body
    // nobody has seen before is the one worth a page.
    expect(classifyTokenExchangeFailure(500, 'upstream connect error')).toBe('unexpected')
    expect(classifyTokenExchangeFailure(502, '<html>Bad Gateway</html>')).toBe('unexpected')
    expect(classifyTokenExchangeFailure(400, '{"error":"something_new"}')).toBe('unexpected')
  })

  it('does not read a 500 that happens to contain "expired" as a rejection', () => {
    expect(classifyTokenExchangeFailure(503, 'token cache expired, retry')).toBe('unexpected')
  })
})

describe('TokenExchangeError', () => {
  it('is recognised by its brand, not instanceof', () => {
    // A custom Error crossing a Next chunk boundary is a different class in prd.
    const carried = JSON.parse(JSON.stringify({ isTokenExchangeError: true }))
    expect(isTokenExchangeError(new TokenExchangeError(400, 'x'))).toBe(true)
    expect(isTokenExchangeError(carried)).toBe(true)
    expect(isTokenExchangeError(new Error('plain'))).toBe(false)
    expect(isTokenExchangeError(null)).toBe(false)
  })
})

/**
 * Coverage, in the style of social-connect-coverage: the bug was an absence in
 * five files and a wrong tier in three, and only "is it wired up everywhere"
 * catches that returning.
 */
const CALLBACK_DIR = join(process.cwd(), 'src/app/api/socials')
const PLATFORMS = [
  'x',
  'threads',
  'tiktok',
  'instagram',
  'pinterest',
  'facebook',
  'linkedin',
  'youtube',
] as const

function callbackSource(platform: string): string {
  return readFileSync(join(CALLBACK_DIR, platform, 'callback/route.ts'), 'utf8')
}

describe('token exchange failure handling coverage', () => {
  it.each(PLATFORMS)('%s routes its token-exchange refusal through the classifier', (platform) => {
    expect(callbackSource(platform)).toContain('respondToTokenExchangeFailure({')
  })

  it.each(PLATFORMS)('%s no longer throws the refusal into the generic catch', (platform) => {
    // instagram, facebook and threads did, which is what filed the $exception.
    expect(callbackSource(platform)).not.toMatch(/throw new Error\('Token exchange failed'\)/)
  })

  it.each(PLATFORMS)('%s no longer redirects the refusal without counting it', (platform) => {
    // linkedin, pinterest, tiktok, x and youtube returned a bare redirect, so
    // they emitted neither an $exception nor `social_connect_failed`.
    const source = callbackSource(platform)
    const bareRedirects = source.match(/NextResponse\.redirect\([^)]*token_exchange_failed[^)]*\)/g)
    expect(bareRedirects).toBeNull()
  })

  it('sends a replay somewhere the UI will not call it a failure', () => {
    const helper = readFileSync(
      join(process.cwd(), 'src/lib/socials/token-exchange-failure.ts'),
      'utf8'
    )
    expect(helper).toContain('notice=connect_duplicate')

    const tab = readFileSync(
      join(process.cwd(), 'src/components/workspace/socials-tab.tsx'),
      'utf8'
    )
    expect(tab).toContain("notice === 'connect_duplicate'")
    expect(tab).toContain("tErrorToasts('connectDuplicate')")
  })

  it('ships the notice in both locales', () => {
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(
        readFileSync(join(process.cwd(), `src/messages/${locale}.json`), 'utf8')
      )
      const value = messages.socials.toasts.errors.connectDuplicate
      expect(typeof value).toBe('string')
      expect(value.length).toBeGreaterThan(0)
    }
  })
})
