import {
  LINKEDIN_POST_LIMIT,
  applyInline,
  countChars,
  foldPost,
  isStyled,
  toPlain,
  toggleInline,
  toggleList,
  type InlineStyle,
} from '@/components/tools/linkedin-formatter/format';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

describe('linkedin formatter', () => {
  it('maps into the sans-serif Mathematical Alphanumeric blocks', () => {
    expect(applyInline('bold', 'Hi 5')).toBe('𝗛𝗶 𝟱');
    expect(applyInline('italic', 'Hi')).toBe('𝘏𝘪');
    expect(applyInline('boldItalic', 'Hi')).toBe('𝙃𝙞');
    expect(applyInline('mono', 'Hi 5')).toBe('𝙷𝚒 𝟻');
  });

  it('round-trips every letter and digit through every style', () => {
    const styles: InlineStyle[] = ['bold', 'italic', 'boldItalic', 'mono', 'strike', 'underline'];
    for (const style of styles) {
      expect(toPlain(applyInline(style, ALPHABET))).toBe(ALPHABET);
    }
  });

  it('never emits an unassigned or BMP-wrapped code point for letters', () => {
    for (const style of ['bold', 'italic', 'boldItalic', 'mono'] as const) {
      for (const ch of applyInline(style, 'AZaz')) {
        expect(ch.codePointAt(0)!).toBeGreaterThanOrEqual(0x1d400);
        expect(ch.codePointAt(0)!).toBeLessThan(0x1d800);
      }
    }
  });

  it('replaces rather than stacks styles, and toggles off', () => {
    const bold = applyInline('bold', 'ship it');
    expect(applyInline('italic', bold)).toBe(applyInline('italic', 'ship it'));
    expect(isStyled('bold', bold)).toBe(true);
    expect(toggleInline('bold', bold)).toBe('ship it');
  });

  it('marks visible characters only for underline and strike', () => {
    expect(applyInline('underline', 'a b')).toBe('a̲ b̲');
    expect(applyInline('strike', 'a\nb')).toBe('a̶\nb̶');
  });

  it('styles accented Latin letters by decomposing them, and restores them', () => {
    expect(applyInline('bold', 'ó')).toBe('𝗼\u0301');
    expect(toPlain(applyInline('bold', 'función año'))).toBe('función año');
  });

  it('leaves non-Latin text and emoji untouched', () => {
    expect(applyInline('bold', 'Ж 🚀')).toBe('Ж 🚀');
  });

  it('lists and unlists lines, restarting numbers after a blank line', () => {
    expect(toggleList('bullet', 'a\nb')).toBe('• a\n• b');
    expect(toggleList('bullet', '• a\n• b')).toBe('a\nb');
    expect(toggleList('number', 'a\nb\n\nc')).toBe('1. a\n2. b\n\n1. c');
    expect(toggleList('number', '• a')).toBe('1. a');
  });

  it('counts code points, so a styled letter is one character', () => {
    expect(countChars(applyInline('bold', 'abc'))).toBe(3);
    expect(LINKEDIN_POST_LIMIT).toBe(3000);
  });

  it('folds long posts and leaves short ones whole', () => {
    expect(foldPost('one line', 'desktop')).toEqual({ visible: 'one line', folded: false });
    const long = 'line 1\nline 2\nline 3\nline 4';
    expect(foldPost(long, 'desktop')).toEqual({ visible: 'line 1\nline 2\nline 3', folded: true });
    expect(foldPost(long, 'mobile').visible).toBe('line 1\nline 2');
  });
});
