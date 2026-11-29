/**
 * Cut text to at most `max` characters without splitting one in half.
 *
 * `String.prototype.substring` counts UTF-16 code units, and anything outside
 * the Basic Multilingual Plane (emoji, and the Unicode "bold" letters people
 * paste into LinkedIn posts, like 𝗪𝗲𝗯) is two code units. Cutting between the two
 * leaves a lone surrogate, which is not valid Unicode. On 2026-10-12 a LinkedIn
 * company-page post failed five times with LinkedIn answering 500, because the
 * image title we derive from the first 50 units of the text ended in `\ud835`.
 *
 * This counts code points, so a surrogate pair is never split. A visible
 * cluster such as a flag or a family emoji is several code points and can
 * still be cut, but every piece left is valid Unicode, which is what the
 * platforms reject on.
 */
export function truncateChars(text: string, max: number): string {
  if (text.length <= max) return text;
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max).join('');
}

/**
 * Cut text to at most `maxBytes` bytes of UTF-8, whole code points only, for
 * limits a platform counts in bytes (YouTube's 5000-byte description).
 */
export function truncateUtf8Bytes(text: string, maxBytes: number): string {
  const encoder = new TextEncoder();
  if (encoder.encode(text).length <= maxBytes) return text;
  let bytes = 0;
  let out = '';
  for (const char of text) {
    const size = encoder.encode(char).length;
    if (bytes + size > maxBytes) break;
    bytes += size;
    out += char;
  }
  return out;
}
