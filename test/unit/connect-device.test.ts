/**
 * The device, OS, in-app browser and AI client an Instagram or Facebook
 * connect was attempted from, parsed from the connect request's User-Agent
 * and the AI link's `client` parameter.
 */
import {
  browserConnectDevice,
  connectDeviceFromRequest,
  connectDeviceFromStored,
  connectDeviceProps,
  metaConnectDeviceProps,
  parseConnectDevice,
} from '@/lib/socials/connect-device'

const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  iphoneInstagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 340.0.0.22.109 (iPhone15,2; iOS 17_5; en_US; en; scale=3.00; 1179x2556; 624196183)',
  iphoneFacebook:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.40.98;FBBV/123;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBCR/;FBID/phone;FBLC/en_US;FBOP/80]',
  iphoneAppWebView:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  androidInstagram:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36 Instagram 340.0.0.22.109 Android (34/14; 480dpi; 1080x2340; samsung; SM-S918B; dm3q; qcom; en_US; 624196183)',
  androidFacebook:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/470.0.0.40.98;]',
  androidWebView:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36',
  androidTablet:
    'Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  windowsChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  linuxFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0',
  chromebook:
    'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
}

describe('parseConnectDevice', () => {
  it.each([
    ['iphoneSafari', 'ios', 'mobile', 'none'],
    ['iphoneInstagram', 'ios', 'mobile', 'instagram'],
    ['iphoneFacebook', 'ios', 'mobile', 'facebook'],
    ['iphoneAppWebView', 'ios', 'mobile', 'ios_webview'],
    ['androidChrome', 'android', 'mobile', 'none'],
    ['androidInstagram', 'android', 'mobile', 'instagram'],
    ['androidFacebook', 'android', 'mobile', 'facebook'],
    ['androidWebView', 'android', 'mobile', 'android_webview'],
    ['androidTablet', 'android', 'tablet', 'none'],
    ['ipad', 'ios', 'tablet', 'none'],
    ['macSafari', 'macos', 'desktop', 'none'],
    ['windowsChrome', 'windows', 'desktop', 'none'],
    ['linuxFirefox', 'linux', 'desktop', 'none'],
    ['chromebook', 'chromeos', 'desktop', 'none'],
  ] as const)('reads %s as %s / %s / %s', (key, os, deviceType, inAppBrowser) => {
    expect(parseConnectDevice(UA[key])).toEqual({ os, deviceType, inAppBrowser, client: null })
  })

  it('reads a missing or unknown user agent as other, desktop, no in-app browser', () => {
    expect(parseConnectDevice(null)).toEqual({ os: 'other', deviceType: 'desktop', inAppBrowser: 'none', client: null })
    expect(parseConnectDevice('curl/8.4.0')).toMatchObject({ os: 'other', inAppBrowser: 'none' })
  })

  it("keeps the AI client's name, and drops anything that does not look like one", () => {
    expect(parseConnectDevice(UA.iphoneSafari, 'Claude Code').client).toBe('Claude Code')
    expect(parseConnectDevice(UA.iphoneSafari, '<script>').client).toBeNull()
    expect(parseConnectDevice(UA.iphoneSafari, 'x'.repeat(41)).client).toBeNull()
    expect(parseConnectDevice(UA.iphoneSafari, '').client).toBeNull()
  })
})

describe('connectDeviceFromRequest', () => {
  it('reads the User-Agent header and the link\'s client parameter', () => {
    const request = {
      headers: new Headers({ 'user-agent': UA.androidInstagram }),
      nextUrl: new URL('https://antwork.io/api/socials/instagram/connect?workspaceId=w&client=ChatGPT'),
    }
    expect(connectDeviceFromRequest(request)).toEqual({
      os: 'android',
      deviceType: 'mobile',
      inAppBrowser: 'instagram',
      client: 'ChatGPT',
    })
  })
})

describe('the event properties', () => {
  const device = parseConnectDevice(UA.iphoneFacebook, 'Claude')

  it('are snake_case, as the other connect properties', () => {
    expect(connectDeviceProps(device)).toEqual({ os: 'ios', device_type: 'mobile', in_app_browser: 'facebook', client: 'Claude' })
  })

  it('go on Instagram and Facebook only, and only with a device', () => {
    expect(metaConnectDeviceProps('instagram', device)).toEqual(connectDeviceProps(device))
    expect(metaConnectDeviceProps('facebook', device)).toEqual(connectDeviceProps(device))
    expect(metaConnectDeviceProps('linkedin', device)).toEqual({})
    expect(metaConnectDeviceProps('instagram', null)).toEqual({})
  })
})

describe('connectDeviceFromStored', () => {
  it('reads back what an attempt stored', () => {
    const device = parseConnectDevice(UA.androidWebView, 'Cursor')
    expect(connectDeviceFromStored({ ...device })).toEqual(device)
  })

  it('answers null for an older attempt, or values outside the known sets', () => {
    expect(connectDeviceFromStored(undefined)).toBeNull()
    expect(connectDeviceFromStored({ os: 'beos', deviceType: 'mobile', inAppBrowser: 'none' })).toBeNull()
    expect(connectDeviceFromStored({ os: 'ios', deviceType: 'watch', inAppBrowser: 'none' })).toBeNull()
    expect(connectDeviceFromStored({ os: 'ios', deviceType: 'mobile', inAppBrowser: 'myspace' })).toBeNull()
    expect(connectDeviceFromStored({ os: 'ios', deviceType: 'mobile', inAppBrowser: 'none', client: 42 })).toEqual({
      os: 'ios',
      deviceType: 'mobile',
      inAppBrowser: 'none',
      client: null,
    })
  })
})

describe('browserConnectDevice', () => {
  it('is null where there is no browser', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', { value: undefined, configurable: true })
    try {
      expect(browserConnectDevice('Claude')).toBeNull()
    } finally {
      if (original) Object.defineProperty(globalThis, 'navigator', original)
      else delete (globalThis as { navigator?: unknown }).navigator
    }
  })
})
