import {
  validateWebsiteFormat,
  normalizeWebsiteUrl,
  extractDomain,
  isValidDomainFormat,
} from '@/lib/website-validation';

describe('validateWebsiteFormat', () => {
  it('treats empty / whitespace input as valid (optional field)', () => {
    expect(validateWebsiteFormat('')).toBeNull();
    expect(validateWebsiteFormat('   ')).toBeNull();
  });

  it('accepts well-formed domains with and without protocol/www/path', () => {
    expect(validateWebsiteFormat('antwork.io')).toBeNull();
    expect(validateWebsiteFormat('https://antwork.io')).toBeNull();
    expect(validateWebsiteFormat('http://www.antwork.io')).toBeNull();
    expect(validateWebsiteFormat('https://antwork.io/pricing')).toBeNull();
    expect(validateWebsiteFormat('sub.antwork.co.uk')).toBeNull();
  });

  it('rejects strings that are not valid domains', () => {
    expect(validateWebsiteFormat('not a domain')).toBe('invalidUrl');
    expect(validateWebsiteFormat('antwork')).toBe('invalidUrl'); // no dot
    expect(validateWebsiteFormat('antwork.')).toBe('invalidUrl'); // trailing dot
  });

  it('rejects a one-character TLD', () => {
    expect(validateWebsiteFormat('antwork.x')).toBe('invalidDomain');
  });
});

describe('normalizeWebsiteUrl', () => {
  it('strips protocol and trailing slash and lowercases', () => {
    expect(normalizeWebsiteUrl('https://Antwork.io/')).toBe('antwork.io');
    expect(normalizeWebsiteUrl('http://antwork.io')).toBe('antwork.io');
    expect(normalizeWebsiteUrl('  https://antwork.io/pricing  ')).toBe('antwork.io/pricing');
  });

  it('keeps www (normalization is protocol/slash only)', () => {
    expect(normalizeWebsiteUrl('https://www.antwork.io')).toBe('www.antwork.io');
  });

  it('returns empty string for empty input', () => {
    expect(normalizeWebsiteUrl('')).toBe('');
    expect(normalizeWebsiteUrl('   ')).toBe('');
  });
});

describe('extractDomain', () => {
  it('strips protocol, www and path to yield the bare domain', () => {
    expect(extractDomain('https://www.antwork.io/pricing')).toBe('antwork.io');
    expect(extractDomain('antwork.io')).toBe('antwork.io');
    expect(extractDomain('http://sub.antwork.co.uk/x/y')).toBe('sub.antwork.co.uk');
  });

  it('returns null for empty input or a value without a dot', () => {
    expect(extractDomain('')).toBeNull();
    expect(extractDomain('localhost')).toBeNull();
  });
});

describe('isValidDomainFormat', () => {
  it('accepts multi-label domains with a 2+ char TLD', () => {
    expect(isValidDomainFormat('antwork.io')).toBe(true);
    expect(isValidDomainFormat('sub.antwork.co.uk')).toBe(true);
  });

  it('rejects empty, single-label, leading/trailing dot, and bad chars', () => {
    expect(isValidDomainFormat('')).toBe(false);
    expect(isValidDomainFormat('antwork')).toBe(false);
    expect(isValidDomainFormat('.antwork.io')).toBe(false);
    expect(isValidDomainFormat('antwork.io.')).toBe(false);
    expect(isValidDomainFormat('antwork.i')).toBe(false); // 1-char TLD
    expect(isValidDomainFormat('ant work.io')).toBe(false); // space
    expect(isValidDomainFormat('antwork_io.com')).toBe(false); // underscore
  });
});
