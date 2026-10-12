/**
 * The auth surfaces are kept out of Google by exactly one mechanism: the
 * `noindex, nofollow` meta tag each of their layouts emits.
 *
 * They used to be belt-and-braces with a `Disallow` in robots.txt, but the two
 * signals cancelled rather than reinforced: a blocked crawler never fetches the
 * page, so it never reads the tag, and the URL stays eligible for link-only
 * indexing. The Disallow lines are gone, which makes the tag load-bearing and
 * worth a test.
 *
 * This is not hypothetical. `/reset-password` is a 'use client' page and had no
 * layout at all, so it inherited the root `index: true` and served
 * `index, follow` on every locale. The robots.txt entry that was supposed to
 * cover it (`Disallow: /reset-password`) is anchored at the root and never
 * matched `/en/...` or `/es/...` anyway.
 */
import type { Metadata } from 'next';

// next-intl ships ESM that jest does not transform; the consent layout only
// calls setRequestLocale for rendering, which has no bearing on its metadata.
jest.mock('next-intl/server', () => ({ setRequestLocale: jest.fn() }));
// Same reason: the layouts wrap their children in `IntlScope`, whose client
// provider imports next-intl's client entry.
jest.mock('@/i18n/scoped-messages-provider', () => ({ ScopedMessagesProvider: () => null }));

import { generateMetadata as loginMetadata } from '@/app/[locale]/(public)/login/layout';
import { generateMetadata as resetPasswordMetadata } from '@/app/[locale]/(public)/reset-password/layout';
import { generateMetadata as authFinishMetadata } from '@/app/[locale]/(public)/auth/finish/layout';
import { generateMetadata as oauthConsentMetadata } from '@/app/[locale]/(public)/oauth/consent/layout';
import { metadata as verifyEmailMetadata } from '@/app/[locale]/(public)/verify-email/layout';

const dynamicLayouts: [string, (args: { params: Promise<{ locale: string }> }) => Promise<Metadata>][] = [
  ['/login', loginMetadata],
  ['/reset-password', resetPasswordMetadata],
  ['/auth/finish', authFinishMetadata],
  ['/oauth/consent', oauthConsentMetadata],
];

describe('auth pages stay out of the index', () => {
  describe.each(dynamicLayouts)('%s', (_route, generateMetadata) => {
    it.each(['en', 'es'])('is noindex, nofollow in %s', async (locale) => {
      const meta = await generateMetadata({ params: Promise.resolve({ locale }) });

      expect(meta.robots).toMatchObject({ index: false, follow: false });
    });
  });

  it('/verify-email is noindex, nofollow', () => {
    expect(verifyEmailMetadata.robots).toMatchObject({ index: false, follow: false });
  });
});

describe('robots.txt does not block the pages carrying those tags', () => {
  const authPaths = ['/login', '/reset-password', '/verify-email', '/auth/*', '/oauth/*'];

  // Asserted one path at a time on purpose. `expect.not.arrayContaining([...])`
  // only fails when EVERY listed path is present, so re-adding a single
  // Disallow line would slip straight through it.
  it.each(authPaths)('leaves %s crawlable so its noindex tag is readable', (path) => {
    jest.isolateModules(() => {
      process.env.NEXT_PUBLIC_ENV = 'prd';
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config = require('../../next-sitemap.config.js');
      const policy = config.robotsTxtOptions.policies.find(
        (p: { userAgent: string }) => p.userAgent === '*'
      );

      expect(policy.disallow).not.toContain(path);
    });
  });

  it.each(authPaths)('keeps %s out of the sitemap, where noindex pages have no place', (path) => {
    jest.isolateModules(() => {
      process.env.NEXT_PUBLIC_ENV = 'prd';
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config = require('../../next-sitemap.config.js');

      expect(config.exclude).toContain(path);
    });
  });
});
