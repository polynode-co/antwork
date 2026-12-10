import { inAppBrowserFor } from '@/lib/in-app-browser'
import { parseSetupClient } from '@/lib/connections/first-account-setup'

/**
 * Where an Instagram or Facebook connect was attempted from: the device, its
 * OS, whether the page ran inside a social app's own browser, and which AI
 * client handed out the link.
 *
 * Read from the connect request's `User-Agent` (and the `client` parameter
 * that `buildConnectLinks` puts on AI connect links), stored on the attempt
 * document, and carried onto `social_connect_started`, `social_connect_failed`
 * and `social_connect_abandoned`, so a stalled Meta connect can be split by
 * where it ran. Meta's dialogs behave differently in an in-app browser (no
 * password manager, no saved session) than in Safari or Chrome.
 *
 * DOM-free and pure, so the browser's own abandon event uses it too.
 */

export type ConnectOs = 'ios' | 'android' | 'windows' | 'macos' | 'linux' | 'chromeos' | 'other'
export type ConnectDeviceType = 'mobile' | 'tablet' | 'desktop'

/**
 * The browser the page ran in. A named social app (`instagram`, `facebook`,
 * ...), an unnamed Android WebView (`; wv)` in the user agent), an iOS app's
 * WebView (an iPhone user agent without `Safari`), or `none`: a real browser.
 */
export type InAppBrowserClass =
  | 'instagram'
  | 'facebook'
  | 'threads'
  | 'tiktok'
  | 'linkedin'
  | 'x'
  | 'snapchat'
  | 'pinterest'
  | 'line'
  | 'wechat'
  | 'android_webview'
  | 'ios_webview'
  | 'none'

export interface ConnectDevice {
  os: ConnectOs
  deviceType: ConnectDeviceType
  inAppBrowser: InAppBrowserClass
  /** The AI client named on the connect link (`Claude`, `ChatGPT`), or null for any other connect. */
  client: string | null
}

/** The analytics properties, snake_case as every connect event's others. */
export interface ConnectDeviceProps {
  os: ConnectOs
  device_type: ConnectDeviceType
  in_app_browser: InAppBrowserClass
  client: string | null
}

function osFor(ua: string): ConnectOs {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  if (/CrOS/.test(ua)) return 'chromeos'
  if (/Windows/i.test(ua)) return 'windows'
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macos'
  if (/Linux|X11/i.test(ua)) return 'linux'
  return 'other'
}

function deviceTypeFor(ua: string, os: ConnectOs): ConnectDeviceType {
  if (/iPad|Tablet/i.test(ua)) return 'tablet'
  // An Android phone says `Mobile`; an Android tablet leaves it out.
  if (os === 'android') return /Mobile/i.test(ua) ? 'mobile' : 'tablet'
  if (os === 'ios' || /Mobi|Windows Phone/i.test(ua)) return 'mobile'
  return 'desktop'
}

const NAMED_APPS: Record<string, InAppBrowserClass> = {
  Facebook: 'facebook',
  Instagram: 'instagram',
  Threads: 'threads',
  TikTok: 'tiktok',
  LinkedIn: 'linkedin',
  X: 'x',
  Snapchat: 'snapchat',
  Pinterest: 'pinterest',
  LINE: 'line',
  WeChat: 'wechat',
}

function inAppClassFor(ua: string, os: ConnectOs): InAppBrowserClass {
  const app = inAppBrowserFor(ua)
  if (app === null) return 'none'
  if (app !== 'app') return NAMED_APPS[app] ?? 'none'
  return os === 'android' ? 'android_webview' : os === 'ios' ? 'ios_webview' : 'none'
}

export function parseConnectDevice(userAgent: string | null | undefined, client?: string | null): ConnectDevice {
  const ua = userAgent ?? ''
  const os = osFor(ua)
  return {
    os,
    deviceType: deviceTypeFor(ua, os),
    inAppBrowser: inAppClassFor(ua, os),
    client: parseSetupClient(client),
  }
}

/** The connect request's device: its `User-Agent` header and the link's `client`. */
export function connectDeviceFromRequest(request: {
  headers: { get(name: string): string | null }
  nextUrl: { searchParams: { get(name: string): string | null } }
}): ConnectDevice {
  return parseConnectDevice(request.headers.get('user-agent'), request.nextUrl.searchParams.get('client'))
}

export function connectDeviceProps(device: ConnectDevice): ConnectDeviceProps {
  return {
    os: device.os,
    device_type: device.deviceType,
    in_app_browser: device.inAppBrowser,
    client: device.client,
  }
}

/**
 * This browser's device, for the abandon the page itself reports (Connections,
 * the first-account step). Null on the server.
 */
export function browserConnectDevice(client?: string | null): ConnectDevice | null {
  if (typeof navigator === 'undefined') return null
  return parseConnectDevice(navigator.userAgent, client)
}

/** The props only for Instagram and Facebook, and only when the device is known. */
export function metaConnectDeviceProps(platform: string, device: ConnectDevice | null | undefined): Partial<ConnectDeviceProps> {
  if (!device || (platform !== 'instagram' && platform !== 'facebook')) return {}
  return connectDeviceProps(device)
}

const OS_VALUES = new Set<ConnectOs>(['ios', 'android', 'windows', 'macos', 'linux', 'chromeos', 'other'])
const DEVICE_VALUES = new Set<ConnectDeviceType>(['mobile', 'tablet', 'desktop'])
const IN_APP_VALUES = new Set<InAppBrowserClass>([...Object.values(NAMED_APPS), 'android_webview', 'ios_webview', 'none'])

/** A device read back from an attempt document, or null when it holds none (older attempts). */
export function connectDeviceFromStored(value: unknown): ConnectDevice | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (!OS_VALUES.has(v.os as ConnectOs) || !DEVICE_VALUES.has(v.deviceType as ConnectDeviceType)) return null
  if (!IN_APP_VALUES.has(v.inAppBrowser as InAppBrowserClass)) return null
  return {
    os: v.os as ConnectOs,
    deviceType: v.deviceType as ConnectDeviceType,
    inAppBrowser: v.inAppBrowser as InAppBrowserClass,
    client: typeof v.client === 'string' ? parseSetupClient(v.client) : null,
  }
}
