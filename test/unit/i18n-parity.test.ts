import en from '@/messages/en.json';
import es from '@/messages/es.json';

/**
 * Dotted key-paths that are intentionally allowed to be missing from one locale.
 *
 * At the time this test was written en.json and es.json were fully in sync
 * (5099 keys each, zero delta), so this list is empty. Keep it that way — if a
 * new key legitimately can't be translated yet, add its dotted path here with a
 * note, and drain it once translated.
 */
// TODO: drain KNOWN_GAPS
const KNOWN_GAPS: string[] = [];

function flatten(obj: unknown, prefix = '', acc: Set<string> = new Set()): Set<string> {
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        flatten(v, key, acc);
      } else {
        acc.add(key);
      }
    }
  }
  return acc;
}

const enKeys = flatten(en);
const esKeys = flatten(es);
const gaps = new Set(KNOWN_GAPS);

describe('i18n message parity (en ↔ es)', () => {
  it('has no en keys missing from es (except KNOWN_GAPS)', () => {
    const missingInEs = Array.from(enKeys).filter((k) => !esKeys.has(k) && !gaps.has(k));
    expect(missingInEs).toEqual([]);
  });

  it('has no es keys missing from en (except KNOWN_GAPS)', () => {
    const missingInEn = Array.from(esKeys).filter((k) => !enKeys.has(k) && !gaps.has(k));
    expect(missingInEn).toEqual([]);
  });

  it('has the same number of keys in both locales', () => {
    expect(enKeys.size).toBe(esKeys.size);
  });

  it('does not carry stale KNOWN_GAPS entries', () => {
    // Any listed gap should actually be missing from exactly one locale;
    // otherwise it is stale and should be removed.
    for (const gap of KNOWN_GAPS) {
      const missingSomewhere = !enKeys.has(gap) || !esKeys.has(gap);
      expect(missingSomewhere).toBe(true);
    }
  });
});
