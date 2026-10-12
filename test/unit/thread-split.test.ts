import { COUNTER_RESERVE, X_LIMIT, splitThread, xLength } from '@/components/tools/thread-maker/split';

/**
 * The thread split shared by the character counter and the thread maker. The
 * promise both pages make is "every part fits X", counted the way X counts, so
 * that is what most of this pins.
 */

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

describe('splitThread', () => {
  it('returns nothing for blank input', () => {
    expect(splitThread('')).toEqual([]);
    expect(splitThread('   \n\n  ', { paragraphs: true })).toEqual([]);
  });

  it('keeps short text in one numbered part', () => {
    expect(splitThread('Hello there')).toEqual(['Hello there 1/1']);
    expect(splitThread('Hello there', { numbered: false })).toEqual(['Hello there']);
  });

  it('never lets a numbered part past the limit', () => {
    const parts = splitThread(words(300));
    expect(parts.length).toBeGreaterThan(5);
    for (const part of parts) expect(xLength(part)).toBeLessThanOrEqual(X_LIMIT);
    parts.forEach((part, i) => expect(part.endsWith(` ${i + 1}/${parts.length}`)).toBe(true));
  });

  it('breaks between words, never inside one', () => {
    const text = words(200);
    const parts = splitThread(text, { numbered: false });
    expect(parts.join(' ')).toBe(text);
  });

  it('counts the way X does: a long link costs 23', () => {
    const url = `https://example.com/${'a'.repeat(200)}`;
    const parts = splitThread(`Read this ${url} now`, { numbered: false });
    expect(parts).toEqual([`Read this ${url} now`]);
  });

  it('weights non-Latin text, so a 200-character Japanese draft is two parts', () => {
    const parts = splitThread(Array.from({ length: 40 }, () => 'こんにちは').join(' '), {
      numbered: false,
    });
    expect(parts.length).toBe(2);
    for (const part of parts) expect(xLength(part)).toBeLessThanOrEqual(X_LIMIT);
  });

  it('hard-cuts a single token longer than a whole part', () => {
    const parts = splitThread('x'.repeat(600), { numbered: false });
    expect(parts.join('')).toBe('x'.repeat(600));
    for (const part of parts) expect(xLength(part)).toBeLessThanOrEqual(X_LIMIT);
  });

  it('starts a new part at a blank line and keeps single line breaks, in paragraph mode', () => {
    const parts = splitThread('Hook line\nsecond line\n\nNext point', { paragraphs: true });
    expect(parts).toEqual(['Hook line\nsecond line 1/2', 'Next point 2/2']);
  });

  it('collapses whitespace outside paragraph mode, as the counter always has', () => {
    expect(splitThread('a\n\nb', { numbered: false })).toEqual(['a b']);
  });

  it('reserves room for the counter only when numbering', () => {
    const fill = 'a '.repeat(X_LIMIT / 2).trim(); // exactly X_LIMIT - 1 long
    expect(splitThread(fill, { numbered: false })).toHaveLength(1);
    expect(splitThread(fill)).toHaveLength(2);
    expect(COUNTER_RESERVE).toBeGreaterThanOrEqual(' 99/99'.length);
  });
});
