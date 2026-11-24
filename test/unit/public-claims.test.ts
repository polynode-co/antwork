import fs from 'fs';
import path from 'path';
import retired from '../../content/blog/retired.json';
import { AUTOMATION_LEAF_PAGES, LEAF_ANGLE, automationSlug } from '@/lib/automation-pages';
import { PLANS } from '@/lib/billing/entitlements';
import { QUEUED_POST_CAPS } from '@/lib/posts/daily-cap-limits';
import { CHATGPT_APP_URL } from '@/lib/mcp-install';
import { getComparePostBySlug } from '@/lib/compare';
// Public platforms only: a gated one (src/lib/platforms/gated.ts) has no page, count or list entry yet.
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated'

/**
 * Public copy that drifted from the product, pinned so it cannot drift back.
 *
 * On 2026-09-28 the /compare pages still said Antwork was priced "per workspace"
 * and learned voice "from your website", months after billing moved to per
 * connected account and the website-extraction pipeline was deleted. Those are
 * the pages the new alternatives roundups link to, so the claims were being
 * amplified. And llms-full.txt told AI crawlers "there are no API keys" after
 * the REST API shipped them.
 */

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

const compareFiles = ['en', 'es'].flatMap((locale) =>
  fs
    .readdirSync(path.join(root, 'content/compare', locale))
    .filter((f) => f.endsWith('.mdx'))
    .map((f) => `content/compare/${locale}/${f}`)
);

describe('compare pages describe current pricing and voice', () => {
  it('never claims per-workspace pricing', () => {
    for (const file of compareFiles) {
      expect(`${file}: ${read(file)}`).not.toMatch(/per[- ]workspace|por workspace/i);
    }
  });

  it('never claims voice is learned from the website', () => {
    for (const file of compareFiles) {
      expect(`${file}: ${read(file)}`).not.toMatch(
        /(analy[sz]es|learns?|aprende)[^.\n]{0,40}(website|sitio web|tu web)|site \+ posts|del sitio \+ posts/i
      );
    }
  });

  it('quotes the Free plan the code enforces', () => {
    // Antwork's own claims only: "Free: 3 accounts", "Gratis: 3 cuentas",
    // "first 3 accounts". Competitor rows never phrase their tiers this way.
    const claims =
      /first (\d+) accounts|(\d+) primeras cuentas|Free: (\d+) (?:social )?accounts|Gratis: (\d+) cuentas/gi;
    for (const file of compareFiles) {
      for (const m of read(file).matchAll(claims)) {
        expect(`${file}: ${Number(m[1] ?? m[2] ?? m[3] ?? m[4])}`).toBe(`${file}: ${PLANS.free.accounts}`);
      }
    }
  });
});

describe('Business sells no extra accounts', () => {
  // Iker, 2026-10-28: above Business's 10 the next plan is Agency, the only
  // plan that bills accounts above its included ones. Copy that quoted a
  // Business extra-account price would sell something checkout refuses.
  const files = [
    ...compareFiles,
    'content/developers/en.mdx',
    'content/developers/es.mdx',
    'content/blog/en/decoding-social-media-management-pricing.mdx',
    'public/llms.txt',
    'public/llms-full.txt',
    'src/messages/en.json',
    'src/messages/es.json',
  ];
  const BUSINESS_EXTRA =
    /\{\{businessExtra\}\}|Business(?:(?!Agency)[^.\n]){0,160}(per extra account|each account above|each one after|cuenta extra|cada una adicional|por encima de \{?\w+\}? cuesta)/i;

  it.each(files)('%s quotes no Business extra-account price', (file) => {
    expect(read(file)).not.toMatch(BUSINESS_EXTRA);
  });

  // Scale (2026-10-28) never sold extras either: above its 30 it is Agency.
  const SCALE_EXTRA =
    /\{\{scaleExtra\}\}|\{scaleExtra\}|Scale(?:(?!Agency)[^.\n]){0,160}(per extra account|each account above|each one after|cuenta extra|cada una adicional|por encima de \{?\w+\}? cuesta)/i;

  it.each(files)('%s quotes no Scale extra-account price', (file) => {
    expect(read(file)).not.toMatch(SCALE_EXTRA);
  });
});

describe('llms files', () => {
  const llms = read('public/llms.txt');
  const full = read('public/llms-full.txt');

  it('list every automate leaf page', () => {
    for (const { client, platform } of AUTOMATION_LEAF_PAGES) {
      expect(llms).toContain(`https://antwork.io/automate/${automationSlug(client)}/${platform}`);
    }
  });

  it('mention no retired blog post', () => {
    const entries = retired as unknown as Record<string, { noindex?: string[]; merged?: Record<string, string> } | string>;
    for (const entry of Object.values(entries)) {
      if (typeof entry !== 'object') continue;
      for (const slug of [...(entry.noindex ?? []), ...Object.keys(entry.merged ?? {})]) {
        expect(llms).not.toContain(`/blog/${slug}`);
        expect(full).not.toContain(`/blog/${slug}`);
      }
    }
  });

  // The official listing is the canonical page for posting from ChatGPT; a
  // crawler reading these files should be able to follow it.
  it('link the official ChatGPT plugin listing', () => {
    expect(llms).toContain(CHATGPT_APP_URL);
    expect(full).toContain(CHATGPT_APP_URL);
    expect(llms).not.toMatch(/Developer-mode custom app/);
  });

  // The files are static text, so the prices are typed; this keeps each
  // paid plan's quote equal to `PLANS`. Agency and Scale joined on 2026-10-28.
  it('quote every paid plan at the price billing charges', () => {
    const { builder, business, scale, agency } = PLANS;
    for (const [name, text] of [['llms.txt', llms], ['llms-full.txt', full]] as const) {
      // Prices live only in the "## Pricing" section (#3297), so read them there.
      const pricing = `${name}: ${text.split(/^(?=## )/m).find((s) => /^## Pricing\b/.test(s)) ?? ''}`;
      for (const p of [builder, business, scale, agency]) {
        expect(pricing).toMatch(new RegExp(`\\$${p.monthlyUsd} a month,? or \\$${p.yearlyUsd} a year`));
        expect(pricing).toMatch(new RegExp(`\\b${p.accounts} (social )?accounts`));
      }
      expect(pricing).toContain(`$${agency.extraAccountMonthlyUsd} a month`);
      expect(text).not.toMatch(/Three plans|Four plans/);
    }
  });

  // Media storage has a per-plan limit since 2026-10-29; the files must not
  // call it unlimited, and the GB they quote are `PLANS`'.
  it('quote each plan’s media storage, and never call media unlimited', () => {
    const plans = ['free', 'builder', 'business', 'scale', 'agency'] as const;
    const names = { free: 'Free', builder: 'Pro', business: 'Business', scale: 'Scale', agency: 'Agency' };
    for (const [name, text] of [['llms.txt', llms], ['llms-full.txt', full]] as const) {
      for (const plan of plans) {
        expect(`${name}: ${text}`).toMatch(new RegExp(`${PLANS[plan].mediaStorageGb} GB on ${names[plan]}`));
      }
      expect(`${name}: ${text}`).not.toMatch(/media (?:is|are) unlimited|unlimited media|media[^.]{0,40}never metered/i);
    }
  });

  // #3297: pricing was described twice in each file (a short copy near the
  // top, the full one under "## Pricing"), and two copies drift. Plan prices
  // live only in the Pricing section; anywhere else points to it.
  it('quote plan prices only in the Pricing section', () => {
    for (const [name, text] of [['llms.txt', llms], ['llms-full.txt', full]] as const) {
      const sections = text.split(/^(?=## )/m);
      const pricing = sections.filter((s) => /^## Pricing\b/.test(s));
      expect(`${name}: ${pricing.length}`).toBe(`${name}: 1`);
      const elsewhere = sections.filter((s) => !/^## Pricing\b/.test(s)).join('\n');
      expect(`${name}: ${elsewhere}`).not.toMatch(/\$\d+(?:\/mo| a month| a year)/);
    }
  });

  it('quote the scheduled-post queue cap the code enforces', () => {
    expect(full).toContain(
      `up to ${QUEUED_POST_CAPS.free} scheduled posts (${QUEUED_POST_CAPS.paid.toLocaleString('en-US')} on paid plans)`
    );
  });

  it('do not deny that API keys exist', () => {
    expect(full).not.toMatch(/There are no API keys and no way to obtain one/);
    expect(full).toContain('https://antwork.io/docs/api');
  });
});

describe('automate leaf snippets', () => {
  // These pages' descriptions state the free allowance. It must be the one the
  // billing code applies.
  it('quote the free allowance the code enforces', () => {
    let quoted = 0;
    for (const entry of Object.values(LEAF_ANGLE)) {
      for (const l of ['en', 'es'] as const) {
        for (const m of entry[l].description.matchAll(/free for (\d+)|gratis para (\d+)/gi)) {
          quoted++;
          expect(Number(m[1] ?? m[2])).toBe(PLANS.free.accounts);
        }
      }
    }
    expect(quoted).toBeGreaterThan(0);
  });
});

describe('the platform count', () => {
  // Bluesky made it nine on 2026-10-22, and about seventy strings still said
  // eight. The count is the rules file's; the copy below states it in words.
  // The best-time-to-post tool is left out on purpose: its eight networks are
  // the ones its studies cover, not the ones Antwork publishes to.
  const count = PUBLIC_PLATFORMS.length;
  const WORDS: Record<string, number> = {
    seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
    siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13,
  };
  // "The other seven" counts the rest of a list, not the whole.
  const CLAIM = /(?<!other |otras )\b(7|8|9|10|11|12|13|seven|eight|nine|ten|eleven|twelve|thirteen|siete|ocho|nueve|diez|once|doce|trece)\s+(?:supported\s+|social(?: media)?\s+)?(networks|platforms|redes|plataformas)\b/gi;

  const strings = (value: unknown, path = '', out: [string, string][] = []): [string, string][] => {
    if (typeof value === 'string') out.push([path, value]);
    else if (value && typeof value === 'object')
      for (const [k, v] of Object.entries(value)) strings(v, `${path}.${k}`, out);
    return out;
  };

  const sources: [string, string][] = [
    ...['public/llms.txt', 'public/llms-full.txt', 'content/developers/en.mdx', 'content/developers/es.mdx'].map(
      (f) => [f, read(f)] as [string, string]
    ),
    ...['en', 'es'].flatMap((l) =>
      strings(JSON.parse(read(`src/messages/${l}.json`)), l).filter(([p]) => !p.includes('.tools.bestTimeToPost'))
    ),
  ];

  it('is the number of platforms in the rules file', () => {
    const claims: string[] = [];
    for (const [where, text] of sources) {
      for (const m of text.matchAll(CLAIM)) {
        const n = WORDS[m[1].toLowerCase()] ?? Number(m[1]);
        if (n !== count) claims.push(`${where}: ${m[0]}`);
      }
    }
    expect(claims).toEqual([]);
  });
});

describe('compare pages quote the platform count from the rules file', () => {
  // On 2026-10-26 eleven comparisons still said Antwork had nine networks, and
  // four said "so no Mastodon" after Mastodon shipped. Antwork's count is a
  // `{{platformCount}}` hole now, filled by the loader.
  const count = String(PUBLIC_PLATFORMS.length);

  it('fills every hole', () => {
    for (const file of compareFiles) {
      const [, , locale, name] = file.split('/');
      const post = getComparePostBySlug(name.replace(/\.mdx$/, ''), locale);
      expect(`${file}: ${post.content} ${JSON.stringify(post.tldr)}`).not.toMatch(/\{\{\w+\}\}/);
    }
  });

  it('never types the count by hand', () => {
    for (const file of compareFiles) {
      expect(`${file}: ${read(file)}`).not.toMatch(/Nine networks|Nueve redes|\b9 (networks|redes)\b|so no Reddit or Mastodon|no hay Reddit ni Mastodon/);
    }
    const buffer = getComparePostBySlug('antwork-vs-buffer', 'en');
    expect(buffer.content).toContain(`| ${count}: `);
  });
});
