import fs from 'fs';
import path from 'path';
import { getDevelopersSubpage } from '@/lib/compare';
import { developersApiTokens, fillTokens } from '@/lib/developers-api-facts';
import { PLATFORM_TEXT_LIMITS, type Platform } from '@/lib/platforms/common/text-validations';
import { getPlatformSpecs } from '@/lib/platforms/common/media-specs';
import { isPublicApiPlatform } from '@/lib/platforms/common/platform-options';
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits';
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data';

/**
 * `/developers/social-media-api` must never promise a REST endpoint the API
 * does not serve, and never carry an Antwork number typed by hand. Both are
 * structural: the content has `{{token}}` holes, and these tests hold the
 * filled page to the constants.
 */

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn() }));

const LOCALES = ['en', 'es'] as const;
const load = (l: 'en' | 'es') =>
  getDevelopersSubpage('social-media-api', l, (raw, fl) => fillTokens(raw, developersApiTokens(fl)));
const platforms = Object.keys(PLATFORM_TEXT_LIMITS) as Platform[];
const name = (p: Platform) => getPlatformSpecs(p)!.displayName;

describe('/developers/social-media-api', () => {
  it.each(LOCALES)('%s ships its own file and fills every hole', (l) => {
    expect(fs.existsSync(path.join(process.cwd(), 'content/developers/social-media-api', `${l}.mdx`))).toBe(true);
    const page = load(l);
    const all = JSON.stringify(page);
    expect(all).not.toMatch(/\{\{\w+\}\}/);
    expect(page.title).toContain(String(platforms.length));
  });

  it.each(LOCALES)('%s names every platform in the rules file, each in the requirements table', (l) => {
    const page = load(l);
    for (const p of platforms) {
      expect(page.content).toMatch(new RegExp(`^\\| ${name(p).replace(/[()]/g, '\\$&')} \\|`, 'm'));
    }
  });

  it('says REST only for the platforms the REST API accepts', () => {
    const rest = platforms.filter((p) => isPublicApiPlatform(p));
    const tokens = developersApiTokens('en');
    for (const p of platforms) {
      expect(tokens.restPlatforms.includes(name(p))).toBe(rest.includes(p));
    }
    // Every platform is on the REST API since A3, Instagram (the query this
    // page targets) included; the copy must not say otherwise.
    expect(isPublicApiPlatform('instagram')).toBe(true);
    for (const l of LOCALES) {
      const all = JSON.stringify(load(l));
      expect(all).not.toContain('platform_not_available');
      expect(all).not.toMatch(/not on the REST API|no está en la API REST|Not yet: MCP|Aún no: servidor MCP/);
    }
  });

  it.each(LOCALES)('%s quotes the price the billing code charges', (l) => {
    const tokens = developersApiTokens(l);
    expect(tokens.freeAccounts).toBe(String(FREE_ACCOUNT_ALLOWANCE));
    expect(tokens.accountPrice).toBe(l === 'es' ? `${ACCOUNT_PRICE_USD} $` : `$${ACCOUNT_PRICE_USD}`);
  });

  it.each(LOCALES)('%s types no Antwork figure and no em dash', (l) => {
    const raw = fs.readFileSync(path.join(process.cwd(), 'content/developers/social-media-api', `${l}.mdx`), 'utf8');
    expect(raw).not.toContain('—');
    expect(raw).not.toMatch(/\$5 per account|first 2 accounts|primeras 2 cuentas/i);
  });

  it('refuses a hole with no value', () => {
    expect(() => fillTokens('{{nope}}', {})).toThrow(/nope/);
  });
});
