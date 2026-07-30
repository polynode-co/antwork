import { surfaceFor } from '@/lib/surface'

describe('surfaceFor', () => {
  describe('product routes', () => {
    it.each([
      '/home',
      '/workspace/abc123/dashboard',
      '/workspace/abc123/compose',
      '/onboarding',
      '/billing',
      '/connect-ai',
    ])('classifies %s as app', (pathname) => {
      expect(surfaceFor(pathname)).toBe('app')
    })

    it('classifies locale-prefixed product routes as app', () => {
      expect(surfaceFor('/es/workspace/abc123/socials/youtube/select')).toBe('app')
      expect(surfaceFor('/en/home')).toBe('app')
    })
  })

  describe('marketing routes', () => {
    it.each([
      '/',
      '/blog',
      '/blog/tags/ai-marketing',
      '/tools/font-generator',
      '/pricing',
      '/login',
      '/docs',
      '/features',
      '/contact',
      '/privacy',
    ])('classifies %s as marketing', (pathname) => {
      expect(surfaceFor(pathname)).toBe('marketing')
    })

    it('classifies locale-prefixed marketing routes as marketing', () => {
      // Spanish blog pages and the Spanish home
      expect(surfaceFor('/es/blog/tags/agencias-de-marketing')).toBe('marketing')
      expect(surfaceFor('/es')).toBe('marketing')
    })

    it('does not confuse the public /socials marketing pages with the app', () => {
      // /socials is a public landing page; the app equivalent is nested under
      // /workspace/<id>/socials
      expect(surfaceFor('/es/socials/youtube')).toBe('marketing')
      expect(surfaceFor('/workspace/abc/socials')).toBe('app')
    })
  })

  describe('edge cases', () => {
    it('treats the bare root as marketing', () => {
      expect(surfaceFor('/')).toBe('marketing')
      expect(surfaceFor('')).toBe('marketing')
    })

    it('does not match a prefix of an app segment', () => {
      expect(surfaceFor('/homepage')).toBe('marketing')
      expect(surfaceFor('/workspaces')).toBe('marketing')
    })

    it('tolerates trailing slashes and repeated separators', () => {
      expect(surfaceFor('/home/')).toBe('app')
      expect(surfaceFor('//es//home')).toBe('app')
    })
  })
})
