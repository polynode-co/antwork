import { googleApiUrl } from '@/lib/platforms/google-business/api'
import { slackResponseUrl } from '@/lib/slack/api'

describe('googleApiUrl', () => {
  it('passes Google API URLs through', () => {
    expect(googleApiUrl('https://mybusiness.googleapis.com/v4/accounts/1/locations/2/localPosts/3')).toBe(
      'https://mybusiness.googleapis.com/v4/accounts/1/locations/2/localPosts/3',
    )
  })

  it.each([
    'https://mybusiness.googleapis.com.example.com/v4/x',
    'https://example.com/mybusiness.googleapis.com',
    'http://mybusiness.googleapis.com/v4/x',
    'https://mybusiness.googleapis.com:8443/v4/x',
    'not a url',
  ])('refuses %s', (url) => {
    expect(() => googleApiUrl(url)).toThrow()
  })
})

describe('slackResponseUrl', () => {
  it('accepts a hooks.slack.com response_url', () => {
    expect(slackResponseUrl('https://hooks.slack.com/actions/T1/2/abc')).toBe('https://hooks.slack.com/actions/T1/2/abc')
  })

  it.each([
    undefined,
    '',
    'https://hooks.slack.com.example.com/actions/x',
    'https://example.com/https://hooks.slack.com/',
    'http://hooks.slack.com/actions/x',
    'https://hooks.slack.com:444/actions/x',
    'https://user@hooks.slack.com/actions/x',
  ])('refuses %s', (url) => {
    expect(slackResponseUrl(url)).toBeNull()
  })
})
