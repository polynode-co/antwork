const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/**
 * Decode the HTML entities found in attribute values and text scraped from a
 * page: the five XML ones, `&nbsp;`, and numeric `&#39;` / `&#x2F;`.
 *
 * One pass, so a decoded `&` never starts another entity: `&amp;lt;` is the
 * text `&lt;`, not `<`. Chained `.replace(/&amp;/g, '&').replace(/&lt;/g, '<')`
 * decodes it twice. An unknown or out-of-range entity is left as written.
 */
export function decodeHtmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }
    return NAMED[body.toLowerCase()] ?? entity;
  });
}
