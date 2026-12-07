const lookupMock = jest.fn()
jest.mock('node:dns/promises', () => ({ lookup: (...a: unknown[]) => lookupMock(...a) }))

import { assertPublicUrl, pinnedLookup, ssrfSafePost, SsrfError } from '@/lib/ssrf-safe-fetch'

function run(host: string, all: boolean): Promise<{ err: Error | null; address: unknown }> {
  return new Promise((resolve) => pinnedLookup(host, { all }, (err, address) => resolve({ err, address })))
}

describe('ssrfSafePost', () => {
  it.each([
    'http://hooks.example.com/in',
    'https://hooks.example.com:8443/in',
    'https://user:pass@hooks.example.com/in',
    'https://localhost/in',
    'https://metadata.google.internal/computeMetadata/v1',
    'https://169.254.169.254/latest',
    'https://10.0.0.5/in',
    'https://[::1]/in',
    'not a url',
  ])('refuses %s before connecting', async (url) => {
    await expect(ssrfSafePost(url, '{}')).rejects.toBeInstanceOf(SsrfError)
    expect(lookupMock).not.toHaveBeenCalled()
  })
})

describe('assertPublicUrl on IP literals', () => {
  beforeEach(() => lookupMock.mockReset())

  it.each([
    'https://127.0.0.1/',
    'https://0x7f.1/', // URL normalises it to 127.0.0.1
    'https://[::1]/',
    'https://[::ffff:127.0.0.1]/', // URL keeps it as [::ffff:7f00:1]
    'https://[::ffff:a9fe:a9fe]/', // 169.254.169.254, IPv4-mapped
    'https://[64:ff9b::a00:1]/', // NAT64 to 10.0.0.1
    'https://[fd00::1]/',
    'https://[fe80::1]/',
    'https://100.64.0.1/',
    'https://198.18.0.1/',
  ])('refuses %s without a DNS lookup', async (url) => {
    await expect(assertPublicUrl(url)).rejects.toBeInstanceOf(SsrfError)
    expect(lookupMock).not.toHaveBeenCalled()
  })

  it.each(['https://8.8.8.8/', 'https://[2606:4700:4700::1111]/'])('lets the public literal %s through', async (url) => {
    await expect(assertPublicUrl(url)).resolves.toBeInstanceOf(URL)
    expect(lookupMock).not.toHaveBeenCalled()
  })
})

describe('pinnedLookup (the resolver the socket connects with)', () => {
  beforeEach(() => lookupMock.mockReset())

  it('refuses a host that resolves to a private address', async () => {
    lookupMock.mockResolvedValue([{ address: '127.0.0.1', family: 4 }])
    expect((await run('rebind.example.com', false)).err).toBeInstanceOf(SsrfError)
  })

  it('refuses when any answer is private, even beside a public one', async () => {
    lookupMock.mockResolvedValue([{ address: '93.184.216.34', family: 4 }, { address: '10.1.2.3', family: 4 }])
    expect((await run('mixed.example.com', true)).err).toBeInstanceOf(SsrfError)
  })

  it('hands back the validated address, in the shape the caller asked for', async () => {
    lookupMock.mockResolvedValue([{ address: '93.184.216.34', family: 4 }])
    expect(await run('ok.example.com', false)).toEqual({ err: null, address: '93.184.216.34' })
    expect((await run('ok.example.com', true)).address).toEqual([{ address: '93.184.216.34', family: 4 }])
  })
})
