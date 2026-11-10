import { isFacebookIdentityCheck, parsePlatformError, wasRecognised } from '@/lib/platforms'

/**
 * Facebook holding a Page until its admin confirms their identity was answered
 * with "Your post content doesn't meet facebook's requirements" (prd
 * 2026-11-10, reported through report_issue), which sent the user to edit copy.
 */
const IDENTITY =
  'Facebook API error (400): {"error":{"message":"Confirm your identity before you can publish as this Page. Open the Facebook app on your phone and follow the instructions.","type":"OAuthException","code":368}}'

describe("Facebook's identity confirmation", () => {
  it('is told apart from other Facebook errors', () => {
    expect(isFacebookIdentityCheck(IDENTITY)).toBe(true)
    expect(isFacebookIdentityCheck('Facebook API error (400): {"error":{"message":"Invalid parameter"}}')).toBe(false)
  })

  it('tells the user to confirm their identity in the Facebook app, not to edit the post', () => {
    const parsed = parsePlatformError(new Error(IDENTITY), 'facebook')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain('confirm their identity')
    expect(parsed.actionableAdvice).toContain('Facebook app')
    expect(parsed.actionableAdvice).not.toMatch(/content doesn't meet/)
    expect(parsed.actionableAdvice.toLowerCase()).not.toContain('reconnect facebook')
  })
})
