/**
 * `/docs/platforms` publishes every platform, and publishes none of them twice.
 *
 * The page derives its list from the rules file, so a ninth platform appears
 * automatically — but its prose does not. A platform with a section and no
 * blurb renders a heading over an empty paragraph, which is the silent failure
 * `createTranslator` produces for a missing key (it returns `''`, never throws).
 *
 * This repo has had four hand-typed copies of the platform numbers and three
 * were wrong at once. The page exists to end that, so these tests are about
 * whether it can drift, not about what the numbers currently are.
 */

import fs from 'fs';
import path from 'path';
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';
import enMessages from '@/messages/en.json';
import esMessages from '@/messages/es.json';
// Public platforms only: a gated one (src/lib/platforms/gated.ts) has no page, count or list entry yet.
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated'

const PAGE = path.join(
  process.cwd(),
  'src/app/[locale]/(public)/docs/platforms/page.tsx',
);

const PLATFORMS = PUBLIC_PLATFORMS;

/** The blurb map, which is the only part of the catalogue these tests read. */
function blurbsFor(locale: 'en' | 'es'): Record<string, string> {
  const messages = (locale === 'en' ? enMessages : esMessages) as unknown as {
    docsPlatforms: { platform: { blurb: Record<string, string> } };
  };
  return messages.docsPlatforms.platform.blurb;
}

describe('/docs/platforms covers the rules file', () => {
  it('finds the platforms from the rules rather than a list in the page', () => {
    // If someone replaces the derived list with a literal array, the page stops
    // tracking the rules file and this whole suite stops meaning anything.
    const source = fs.readFileSync(PAGE, 'utf8');
    expect(source).toContain('PUBLIC_PLATFORMS');
  });

  it.each(['en', 'es'] as const)('has a blurb for every platform in %s', (locale) => {
    const blurbs = blurbsFor(locale);
    for (const platform of PLATFORMS) {
      expect(typeof blurbs[platform]).toBe('string');
      expect(blurbs[platform].length).toBeGreaterThan(20);
    }
  });

  it('carries no blurb for a platform that no longer exists', () => {
    // The other direction: a platform removed from the rules leaves prose
    // behind that nothing renders and nobody deletes.
    expect(Object.keys(blurbsFor('en')).sort()).toEqual([...PLATFORMS].sort());
  });

  it('says something different about each platform', () => {
    // A page that repeats one sentence eight times is thin content wearing a
    // reference table. `automation-pages.test.ts` holds the same line for the
    // /automate pages.
    const values = Object.values(blurbsFor('en'));
    expect(new Set(values).size).toBe(values.length);
  });

  it('does not hardcode a limit the rules already carry', () => {
    // The fifth-copy guard. Every number on this page must come through an
    // accessor; a literal here is how the other four copies started.
    //
    // Comments are stripped first. The file's own docblock explains the drift
    // this page exists to end, and quotes the numbers to do it — prose that
    // renders nowhere. Scanning it would make the guard fire on its own
    // rationale, and the fix for that would be to delete the explanation.
    const source = fs
      .readFileSync(PAGE, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    const limits = PUBLIC_PLATFORMS.map((p) => PLATFORM_TEXT_LIMITS[p]).map(String);
    for (const limit of limits) {
      expect(source).not.toContain(limit);
    }
  });
});
