import {
  getPlatformTextLimit,
  validateTextForPlatform,
  assertTextValidForPlatform,
  PLATFORM_TEXT_LIMITS,
  type Platform,
} from '@/lib/platforms/common/text-validations';

describe('getPlatformTextLimit', () => {
  it('returns the documented per-platform limits', () => {
    expect(getPlatformTextLimit('x')).toBe(280);
    expect(getPlatformTextLimit('linkedin')).toBe(3000);
    expect(getPlatformTextLimit('threads')).toBe(500);
    expect(getPlatformTextLimit('instagram')).toBe(2200);
  });
});

describe('validateTextForPlatform', () => {
  it('accepts text exactly at the limit', () => {
    const atLimit = 'a'.repeat(280);
    const result = validateTextForPlatform('x', atLimit);
    expect(result.valid).toBe(true);
    expect(result.characterCount).toBe(280);
    expect(result.remaining).toBe(0);
    expect(result.error).toBeUndefined();
  });

  it('rejects text one character over the limit and reports the overage', () => {
    const overLimit = 'a'.repeat(281);
    const result = validateTextForPlatform('x', overLimit);
    expect(result.valid).toBe(false);
    expect(result.characterCount).toBe(281);
    expect(result.remaining).toBe(-1);
    expect(result.error).toContain('280');
    expect(result.error).toContain('281');
    // error message capitalizes the platform name
    expect(result.error).toContain('X ');
  });

  it('trims whitespace before measuring length', () => {
    const result = validateTextForPlatform('threads', '  hello  ');
    expect(result.characterCount).toBe(5);
    expect(result.remaining).toBe(495);
    expect(result.valid).toBe(true);
  });

  it('treats null and undefined as empty (valid) text', () => {
    for (const empty of [null, undefined, '']) {
      const result = validateTextForPlatform('linkedin', empty);
      expect(result.valid).toBe(true);
      expect(result.characterCount).toBe(0);
      expect(result.remaining).toBe(3000);
    }
  });

  it('exposes maxLength matching the platform constant', () => {
    (Object.keys(PLATFORM_TEXT_LIMITS) as Platform[]).forEach((platform) => {
      const result = validateTextForPlatform(platform, 'hi');
      expect(result.maxLength).toBe(PLATFORM_TEXT_LIMITS[platform]);
    });
  });
});

describe('assertTextValidForPlatform', () => {
  it('does not throw for text within the limit', () => {
    expect(() => assertTextValidForPlatform('x', 'a'.repeat(280))).not.toThrow();
    expect(() => assertTextValidForPlatform('x', '')).not.toThrow();
  });

  it('throws for text over the limit', () => {
    expect(() => assertTextValidForPlatform('x', 'a'.repeat(281))).toThrow(/280/);
  });
});
