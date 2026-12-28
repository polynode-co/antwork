import fs from 'node:fs'
import path from 'node:path'

/**
 * The Firebase web config comes from env, and the emulators run as a `demo-`
 * project, so a fresh clone on `npm run dev:emu` names no real project and a
 * deployment on another Firebase project needs only env values.
 */
const root = path.resolve(__dirname, '../..')
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')
// eslint-disable-next-line @typescript-eslint/no-require-imports
const emulators = require('../../scripts/lib/emulators.js') as { PROJECT: string }

const KEYS = [
  'NODE_ENV',
  'NEXT_PUBLIC_ENV',
  'NEXT_PUBLIC_PROJECT_ID',
  'NEXT_PUBLIC_FIREBASE_EMULATORS',
  'NEXT_PUBLIC_FIREBASE_API_KEY',
  'NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN',
  'NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET',
  'NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID',
  'NEXT_PUBLIC_FIREBASE_APP_ID',
] as const
const env = process.env as Record<string, string | undefined>
const saved = Object.fromEntries(KEYS.map((k) => [k, env[k]]))

async function configWith(values: Partial<Record<(typeof KEYS)[number], string>>) {
  for (const k of KEYS) delete env[k]
  Object.assign(env, values)
  jest.resetModules()
  return (await import('@/lib/config')).getConfig()
}

afterAll(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete env[k]
    else env[k] = saved[k]
  }
})

describe('Firebase web config', () => {
  it('runs the emulators as the demo project the browser config names', async () => {
    const { EMULATOR_PROJECT_ID } = await import('@/lib/config')
    expect(emulators.PROJECT).toBe(EMULATOR_PROJECT_ID)
    expect(EMULATOR_PROJECT_ID).toMatch(/^demo-/)
    expect(read('scripts/seed-emulator.mjs')).not.toMatch(/antwork-app-/)
  })

  it('names no real project or key on the emulators, whatever .env says', async () => {
    const config = await configWith({
      NODE_ENV: 'development',
      NEXT_PUBLIC_FIREBASE_EMULATORS: '1',
      NEXT_PUBLIC_PROJECT_ID: 'antwork-app-dev-01',
      NEXT_PUBLIC_FIREBASE_API_KEY: 'real-key',
    })
    expect(config.projectId).toBe(emulators.PROJECT)
    expect(config.firebase.projectId).toBe(emulators.PROJECT)
    expect(JSON.stringify(config)).not.toMatch(/antwork-app-|AIza|real-key/)
  })

  it('takes another project entirely from env', async () => {
    const config = await configWith({
      NODE_ENV: 'production',
      NEXT_PUBLIC_ENV: 'prd',
      NEXT_PUBLIC_PROJECT_ID: 'acme-social',
      NEXT_PUBLIC_FIREBASE_API_KEY: 'acme-key',
      NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '42',
      NEXT_PUBLIC_FIREBASE_APP_ID: '1:42:web:acme',
    })
    expect(config.projectId).toBe('acme-social')
    expect(config.firebase).toEqual({
      apiKey: 'acme-key',
      authDomain: 'acme-social.firebaseapp.com',
      projectId: 'acme-social',
      storageBucket: 'acme-social.firebasestorage.app',
      messagingSenderId: '42',
      appId: '1:42:web:acme',
    })
  })

  it('never lends Antwork’s web config to another project', async () => {
    const config = await configWith({ NODE_ENV: 'production', NEXT_PUBLIC_ENV: 'prd', NEXT_PUBLIC_PROJECT_ID: 'acme-social' })
    expect(JSON.stringify(config)).not.toMatch(/antwork-app-|AIza/)
  })

  it('keeps Antwork’s own config when its deploys set no Firebase values', async () => {
    const prd = await configWith({ NODE_ENV: 'production', NEXT_PUBLIC_ENV: 'prd', NEXT_PUBLIC_PROJECT_ID: 'antwork-app-prd-01' })
    expect(prd.projectId).toBe('antwork-app-prd-01')
    expect(prd.firebase.authDomain).toBe('antwork-app-prd-01.firebaseapp.com')
    expect(prd.firebase.apiKey).toMatch(/^AIza/)
    const dev = await configWith({ NODE_ENV: 'development' })
    expect(dev.projectId).toBe('antwork-app-dev-01')
    expect(dev.devAllowlist).toBe(true)
    // An empty build arg (Dockerfile ENV from an unset ARG) is "not set".
    const emptyArgs = await configWith({ NODE_ENV: 'production', NEXT_PUBLIC_ENV: 'prd', NEXT_PUBLIC_FIREBASE_API_KEY: '' })
    expect(emptyArgs.firebase.apiKey).toBe(prd.firebase.apiKey)
  })

  describe('auth handler on the app’s own origin (#185)', () => {
    const g = globalThis as unknown as { window?: { location: { host: string } } }
    const onHost = async (host: string, values: Parameters<typeof configWith>[0]) => {
      g.window = { location: { host } }
      try {
        return await configWith(values)
      } finally {
        delete g.window
      }
    }
    const PRD = { NODE_ENV: 'production', NEXT_PUBLIC_ENV: 'prd', NEXT_PUBLIC_PROJECT_ID: 'antwork-app-prd-01' } as const

    it('names the page’s host as authDomain on antwork.io and dev.antwork.io', async () => {
      expect((await onHost('antwork.io', PRD)).firebase.authDomain).toBe('antwork.io')
      const dev = await onHost('dev.antwork.io', { NODE_ENV: 'production', NEXT_PUBLIC_ENV: 'dev' })
      expect(dev.firebase.authDomain).toBe('dev.antwork.io')
    })

    it('keeps firebaseapp.com on hosts whose handler Google does not redirect to', async () => {
      for (const host of ['localhost:3000', 'www.antwork.io', 'antwork-app-abc.run.app', 'dev.antwork.io']) {
        expect((await onHost(host, PRD)).firebase.authDomain).toBe('antwork-app-prd-01.firebaseapp.com')
      }
    })

    it('lets NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN win, and never applies to another project', async () => {
      const set = await onHost('antwork.io', { ...PRD, NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'auth.example.com' })
      expect(set.firebase.authDomain).toBe('auth.example.com')
      const other = await onHost('antwork.io', { ...PRD, NEXT_PUBLIC_PROJECT_ID: 'acme-social' })
      expect(other.firebase.authDomain).toBe('acme-social.firebaseapp.com')
    })

    it('keeps firebaseapp.com on the server, which never opens a popup', async () => {
      expect((await configWith(PRD)).firebase.authDomain).toBe('antwork-app-prd-01.firebaseapp.com')
    })

    it('proxies the handler paths to the project’s firebaseapp.com, past the locale proxy', () => {
      const config = read('next.config.mjs')
      // Through our own route, which retries (`firebase-auth-helper.test.ts`).
      expect(config).toMatch(/source: '\/__\/auth\/:path\*', destination: '\/api\/firebase-auth\/:path\*'/)
      expect(config).toMatch(/source: '\/__\/firebase\/init\.json'/)
      expect(config).toMatch(/const firebaseHandler = `https:\/\/\$\{firebaseProject\}\.firebaseapp\.com`/)

      const matcher = read('src/proxy.ts').match(/'(\/\(\(\?!api\/[^']+)'/)?.[1]
      expect(matcher).toBeDefined()
      const matches = (path: string) => new RegExp(`^${matcher}$`).test(path)
      expect(matches('/__/auth/handler')).toBe(false)
      expect(matches('/__/auth/iframe.js')).toBe(false)
      expect(matches('/__/firebase/init.json')).toBe(false)
      expect(matches('/login')).toBe(true)
      expect(matches('/es/oauth/consent')).toBe(true)
    })
  })

  it('ships no Stripe key and no Antwork project in the example env files', () => {
    expect(read('src/lib/config.ts')).not.toMatch(/pk_(test|live)_/)
    expect(read('.env.example')).not.toMatch(/antwork-app-/)
    expect(read('agent-service/.env.example')).not.toMatch(/antwork-app-/)
  })
})
