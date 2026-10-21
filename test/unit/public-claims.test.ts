import fs from 'fs';
import path from 'path';
import retired from '../../content/blog/retired.json';
import { AUTOMATION_LEAF_PAGES, LEAF_ANGLE, automationSlug } from '@/lib/automation-pages';
import { CHATGPT_APP_URL } from '@/lib/mcp-install';
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits';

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

  it('quotes the free allowance the code enforces', () => {
    for (const file of compareFiles) {
      for (const m of read(file).matchAll(/first (\d+) accounts|(\d+) primeras cuentas/gi)) {
        expect(Number(m[1] ?? m[2])).toBe(FREE_ACCOUNT_ALLOWANCE);
      }
    }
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
          expect(Number(m[1] ?? m[2])).toBe(FREE_ACCOUNT_ALLOWANCE);
        }
      }
    }
    expect(quoted).toBeGreaterThan(0);
  });
});
