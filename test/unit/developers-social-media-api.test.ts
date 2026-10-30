import fs from 'fs';
import path from 'path';
import { getDevelopersSubpage } from '@/lib/compare';
import { developersApiTokens, fillTokens } from '@/lib/developers-api-facts';
import { type Platform } from '@/lib/platforms/common/text-validations';
import { getPlatformSpecs } from '@/lib/platforms/common/media-specs';
import { isPublicApiPlatform } from '@/lib/platforms/common/platform-options';
import { PLANS } from '@/lib/billing/entitlements';
import { URL_INGEST_PER_WINDOW } from '@/lib/api-v1/constants';
import { MAX_CAMPAIGN_POSTS } from '@/lib/api-v1/send';
import { PLATFORM_READS_PER_WINDOW } from '@/lib/api-v1/platform-read-limit';
import { MAX_IMAGE_UPLOAD_BYTES, MAX_VIDEO_PDF_UPLOAD_BYTES, formatUploadCap } from '@/lib/media/upload-limits';
// Public platforms only: a gated one (src/lib/platforms/gated.ts) has no page, count or list entry yet.
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated'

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
const platforms = PUBLIC_PLATFORMS as Platform[];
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
    const money = (n: number) => (l === 'es' ? `${n} $` : `$${n}`);
    expect(tokens.freeAccounts).toBe(String(PLANS.free.accounts));
    expect(tokens.freePosts).toBe(String(PLANS.free.postsPerMonth));
    expect(tokens.proPrice).toBe(money(PLANS.builder.monthlyUsd));
    expect(tokens.proAccounts).toBe(String(PLANS.builder.accounts));
    expect(tokens.businessPrice).toBe(money(PLANS.business.monthlyUsd));
    expect(tokens.businessAccounts).toBe(String(PLANS.business.accounts));
    expect(tokens.trialDays).toBe(String(PLANS.trialDays));
    expect(tokens).not.toHaveProperty('accountPrice');
  });

  it.each(LOCALES)('%s types no Antwork figure and no em dash', (l) => {
    const raw = fs.readFileSync(path.join(process.cwd(), 'content/developers/social-media-api', `${l}.mdx`), 'utf8');
    expect(raw).not.toContain('—');
    expect(raw).not.toMatch(/\$5 per account|first 2 accounts|primeras 2 cuentas|accountPrice/i);
  });

  it('quotes the API limits the routes enforce', () => {
    const tokens = developersApiTokens('en');
    expect(tokens.maxCampaignPosts).toBe(String(MAX_CAMPAIGN_POSTS));
    expect(tokens.urlIngestPerWindow).toBe(String(URL_INGEST_PER_WINDOW));
    expect(tokens.platformReadsPerWindow).toBe(String(PLATFORM_READS_PER_WINDOW));
    expect(tokens.imageUploadMax).toBe(formatUploadCap(MAX_IMAGE_UPLOAD_BYTES));
    expect(tokens.videoUploadMax).toBe(formatUploadCap(MAX_VIDEO_PDF_UPLOAD_BYTES));
  });

  it.each(LOCALES)('%s lists every endpoint the API serves', (l) => {
    const raw = fs.readFileSync(path.join(process.cwd(), 'content/developers/social-media-api', `${l}.mdx`), 'utf8');
    const specDir = path.join(process.cwd(), 'src/lib/api-v1/spec');
    const paths = new Set<string>();
    for (const f of fs.readdirSync(specDir)) {
      for (const m of fs.readFileSync(path.join(specDir, f), 'utf8').matchAll(/path: '([^']+)'/g)) paths.add(m[1]);
    }
    expect(paths.size).toBeGreaterThan(10);
    // `{postId}` in a spec is `{id}` in prose.
    for (const p of paths) expect(raw).toContain(p.replace(/\{\w+Id\}/g, '{id}'));
  });

  it('refuses a hole with no value', () => {
    expect(() => fillTokens('{{nope}}', {})).toThrow(/nope/);
  });
});
