/**
 * Picking files from the user's Google Drive, in the browser.
 *
 * Google Identity Services gives a short-lived access token with the
 * `drive.file` scope (non-sensitive: it reaches only the files the user picks
 * here), and the Google Picker shows their Drive. The picked ids and the token
 * go to `POST /api/workspace/[id]/media/drive`, which downloads the files once.
 * Nothing is stored about the Drive: no refresh token, no connection.
 *
 * Needs `NEXT_PUBLIC_GOOGLE_ONE_TAP_CLIENT_ID` (the app's Google sign-in web
 * client, which Google's consent screen lists `drive.file` for) and
 * `NEXT_PUBLIC_GOOGLE_PICKER_API_KEY` (a browser key restricted to the Picker
 * API). Without both the Drive button does not render.
 */

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_ONE_TAP_CLIENT_ID ?? '';
const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_PICKER_API_KEY ?? '';
/** The Cloud project number, the client id's prefix: the Picker grants the picked files to this app. */
const APP_ID = CLIENT_ID.split('-')[0] ?? '';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GSI_SRC = 'https://accounts.google.com/gsi/client';
const GAPI_SRC = 'https://apis.google.com/js/api.js';

/** The files the Picker offers: what the media library stores. */
const PICKABLE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'application/pdf',
].join(',');

/** Files per pick (the route's `DRIVE_PICK_MAX_FILES`). */
const MAX_FILES = 20;

export const drivePickerConfigured = (): boolean => Boolean(CLIENT_ID && API_KEY && /^\d+$/.test(APP_ID));

// The slices of Google's two browser libraries used here.
interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
}
interface TokenClient {
  callback: (response: TokenResponse) => void;
  error_callback?: (error: { type?: string }) => void;
  requestAccessToken: (options?: { prompt?: string }) => void;
}
interface PickerDoc {
  id: string;
}
interface PickerResponse {
  action: string;
  docs?: PickerDoc[];
}
interface PickerNamespace {
  Action: { PICKED: string; CANCEL: string };
  Feature: { MULTISELECT_ENABLED: string };
  ViewId: { DOCS: string };
  DocsView: new (viewId?: string) => DocsView;
  PickerBuilder: new () => PickerBuilder;
}
interface DocsView {
  setMimeTypes: (types: string) => DocsView;
  setIncludeFolders: (include: boolean) => DocsView;
  setSelectFolderEnabled: (enabled: boolean) => DocsView;
}
interface PickerBuilder {
  addView: (view: unknown) => PickerBuilder;
  enableFeature: (feature: string) => PickerBuilder;
  setMaxItems: (max: number) => PickerBuilder;
  setOAuthToken: (token: string) => PickerBuilder;
  setDeveloperKey: (key: string) => PickerBuilder;
  setAppId: (appId: string) => PickerBuilder;
  setLocale: (locale: string) => PickerBuilder;
  setOrigin: (origin: string) => PickerBuilder;
  setCallback: (callback: (response: PickerResponse) => void) => PickerBuilder;
  build: () => { setVisible: (visible: boolean) => void };
}
interface GoogleGlobals {
  google?: {
    accounts?: { oauth2?: { initTokenClient: (config: Record<string, unknown>) => TokenClient } };
    picker?: PickerNamespace;
  };
  gapi?: { load: (name: string, callback: () => void) => void };
}
const globals = () => window as unknown as GoogleGlobals;

/**
 * How long to wait on a `<script>` someone else added (One Tap's GSI tag) whose
 * library is not on `window` yet. It may still be loading, or it may have failed
 * before we listened, and then it never fires again.
 */
const FOREIGN_SCRIPT_WAIT_MS = 15_000;

const libraryPresent = (src: string): boolean =>
  src === GSI_SRC ? Boolean(globals().google?.accounts?.oauth2) : Boolean(globals().gapi);

const scripts = new Map<string, Promise<void>>();
function loadScript(src: string): Promise<void> {
  const pending = scripts.get(src);
  if (pending) return pending;
  const loaded = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing && libraryPresent(src)) {
      resolve(); // One Tap (or an earlier pick) loaded it already.
      return;
    }
    const script = existing ?? document.createElement('script');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fail = () => {
      clearTimeout(timer);
      // A failed element never fires again: take it out so the next try appends a fresh one.
      script.remove();
      reject(new Error(`Could not load ${src}`));
    };
    script.addEventListener('load', () => {
      clearTimeout(timer);
      resolve();
    });
    script.addEventListener('error', fail);
    if (existing) {
      timer = setTimeout(fail, FOREIGN_SCRIPT_WAIT_MS);
    } else {
      script.src = src;
      script.async = true;
      document.head.appendChild(script);
    }
  });
  // A failed load can be tried again on the next click.
  // error-reporting: log-only — the caller's `prepareDrivePicker` reports it.
  loaded.catch(() => scripts.delete(src));
  scripts.set(src, loaded);
  return loaded;
}

let ready: Promise<void> | null = null;
let tokenClient: TokenClient | null = null;
let cachedToken: { value: string; expiresAt: number } | null = null;

/**
 * Load Google's sign-in and Picker libraries. Called when the button mounts:
 * the token popup must open inside the click itself, or the browser blocks it.
 */
export function prepareDrivePicker(): Promise<void> {
  if (!ready) {
    ready = Promise.all([loadScript(GSI_SRC), loadScript(GAPI_SRC)])
      .then(
        () =>
          new Promise<void>((resolve) => {
            globals().gapi!.load('picker', () => resolve());
          }),
      )
      .then(() => {
        const oauth2 = globals().google?.accounts?.oauth2;
        if (!oauth2) throw new Error('Google sign-in did not load');
        tokenClient = oauth2.initTokenClient({
          client_id: CLIENT_ID,
          scope: DRIVE_SCOPE,
          // Ask for drive.file alone. By default Google adds every scope the user
          // already granted this client (YouTube's, from connecting a channel),
          // and refuses drive.file together with them: "scopes that cannot be
          // requested together", Error 400 invalid_request.
          include_granted_scopes: false,
          callback: () => {},
        });
      });
    // error-reporting: log-only — reported by the button that asked; this only allows a retry.
    ready.catch(() => {
      ready = null;
    });
  }
  return ready;
}

export const drivePickerReady = (): boolean => tokenClient !== null;

export type DrivePickOutcome =
  | { kind: 'picked'; accessToken: string; fileIds: string[] }
  | { kind: 'cancelled' }
  | { kind: 'denied' };

/** A token for this pick: the one from earlier in this visit while it lasts, else Google's popup. */
function requestToken(): Promise<string | null> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return Promise.resolve(cachedToken.value);
  const client = tokenClient;
  if (!client) return Promise.reject(new Error('Google Drive is not ready'));
  return new Promise((resolve) => {
    client.callback = (response) => {
      if (!response.access_token || response.error) {
        resolve(null);
        return;
      }
      const seconds = Number(response.expires_in) || 3600;
      cachedToken = { value: response.access_token, expiresAt: Date.now() + seconds * 1000 };
      resolve(response.access_token);
    };
    // Closed popup, blocked popup: the user did not grant it.
    client.error_callback = () => resolve(null);
    // No prompt after the first grant: Google answers without a screen.
    client.requestAccessToken({ prompt: '' });
  });
}

/** The server said the token no longer works: the next pick asks Google again. */
export function forgetDriveToken(): void {
  cachedToken = null;
}

/**
 * Ask for Drive access (once per visit) and show the Picker. Call from a click
 * handler, after `prepareDrivePicker` resolved.
 */
export async function pickFromDrive(locale: string): Promise<DrivePickOutcome> {
  const accessToken = await requestToken();
  if (!accessToken) return { kind: 'denied' };
  const picker = globals().google?.picker;
  if (!picker) throw new Error('Google Picker did not load');
  return new Promise((resolve) => {
    const view = new picker.DocsView(picker.ViewId.DOCS)
      .setMimeTypes(PICKABLE_MIME_TYPES)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(false);
    new picker.PickerBuilder()
      .addView(view)
      .enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .setMaxItems(MAX_FILES)
      .setOAuthToken(accessToken)
      .setDeveloperKey(API_KEY)
      .setAppId(APP_ID)
      .setLocale(locale)
      .setOrigin(window.location.origin)
      .setCallback((response) => {
        if (response.action === picker.Action.PICKED) {
          resolve({ kind: 'picked', accessToken, fileIds: (response.docs ?? []).map((doc) => doc.id).slice(0, MAX_FILES) });
        } else if (response.action === picker.Action.CANCEL) {
          resolve({ kind: 'cancelled' });
        }
      })
      .build()
      .setVisible(true);
  });
}
