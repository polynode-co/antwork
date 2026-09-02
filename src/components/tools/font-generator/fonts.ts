/**
 * The Unicode transform tables, and the count the page advertises.
 *
 * Deliberately NOT inside `generator.tsx`. That file is `'use client'`, and a
 * server component importing a plain value out of a client module does not get
 * the value — it gets a client-reference proxy, a function that throws when
 * called. `String(proxy)` stringifies the function source instead of failing,
 * so the page rendered a 2,000px-wide error message inside a stat and pushed
 * every other element off screen. It type-checked and threw nothing.
 *
 * Data that both sides need lives in a module neither side owns.
 */
export const fonts = {
  bold: {
    name: '𝗕𝗼𝗹𝗱',
    map: (char: string) => {
      const code = char.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCharCode(code + 119743); // A-Z
      if (code >= 97 && code <= 122) return String.fromCharCode(code + 119737); // a-z
      if (code >= 48 && code <= 57) return String.fromCharCode(code + 120734); // 0-9
      return char;
    },
  },
  italic: {
    name: '𝘐𝘵𝘢𝘭𝘪𝘤',
    map: (char: string) => {
      const code = char.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCharCode(code + 119795); // A-Z
      if (code >= 97 && code <= 122) return String.fromCharCode(code + 119789); // a-z
      return char;
    },
  },
  boldItalic: {
    name: '𝘽𝙤𝙡𝙙 𝙄𝙩𝙖𝙡𝙞𝙘',
    map: (char: string) => {
      const code = char.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCharCode(code + 119847); // A-Z
      if (code >= 97 && code <= 122) return String.fromCharCode(code + 119841); // a-z
      return char;
    },
  },
  monospace: {
    name: '𝙼𝚘𝚗𝚘𝚜𝚙𝚊𝚌𝚎',
    map: (char: string) => {
      const code = char.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCharCode(code + 120367); // A-Z
      if (code >= 97 && code <= 122) return String.fromCharCode(code + 120361); // a-z
      if (code >= 48 && code <= 57) return String.fromCharCode(code + 120774); // 0-9
      return char;
    },
  },
  script: {
    name: '𝓢𝓬𝓻𝓲𝓹𝓽',
    map: (char: string) => {
      const code = char.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCharCode(code + 119899); // A-Z
      if (code >= 97 && code <= 122) return String.fromCharCode(code + 119893); // a-z
      return char;
    },
  },
  boldScript: {
    name: '𝓑𝓸𝓵𝓭 𝓢𝓬𝓻𝓲𝓹𝓽',
    map: (char: string) => {
      const code = char.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCharCode(code + 119951); // A-Z
      if (code >= 97 && code <= 122) return String.fromCharCode(code + 119945); // a-z
      return char;
    },
  },
  fraktur: {
    name: '𝔉𝔯𝔞𝔨𝔱𝔲𝔯',
    map: (char: string) => {
      const code = char.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCharCode(code + 120055); // A-Z
      if (code >= 97 && code <= 122) return String.fromCharCode(code + 120049); // a-z
      return char;
    },
  },
  doubleStruck: {
    name: '𝔻𝕠𝕦𝕓𝕝𝕖 𝕊𝕥𝕣𝕦𝕔𝕜',
    map: (char: string) => {
      const code = char.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCharCode(code + 120055); // A-Z
      if (code >= 97 && code <= 122) return String.fromCharCode(code + 120049); // a-z
      if (code >= 48 && code <= 57) return String.fromCharCode(code + 120744); // 0-9
      return char;
    },
  },
  sansSerif: {
    name: '𝖲𝖺𝗇𝗌 𝖲𝖾𝗋𝗂𝖿',
    map: (char: string) => {
      const code = char.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCharCode(code + 120263); // A-Z
      if (code >= 97 && code <= 122) return String.fromCharCode(code + 120257); // a-z
      if (code >= 48 && code <= 57) return String.fromCharCode(code + 120774); // 0-9
      return char;
    },
  },
  sansSerifBold: {
    name: '𝗦𝗮𝗻𝘀 𝗦𝗲𝗿𝗶𝗳 𝗕𝗼𝗹𝗱',
    map: (char: string) => {
      const code = char.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCharCode(code + 120315); // A-Z
      if (code >= 97 && code <= 122) return String.fromCharCode(code + 120309); // a-z
      if (code >= 48 && code <= 57) return String.fromCharCode(code + 120734); // 0-9
      return char;
    },
  },
  circled: {
    name: 'Ⓒⓘⓡⓒⓛⓔⓓ',
    map: (char: string) => {
      const code = char.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCharCode(code + 9333); // A-Z
      if (code >= 97 && code <= 122) return String.fromCharCode(code + 9327); // a-z
      if (code >= 48 && code <= 57) return String.fromCharCode(code + 9263); // 0-9
      return char;
    },
  },
  squared: {
    name: '🅂🅀🅄🄰🅁🄴🄳',
    map: (char: string) => {
      const code = char.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCharCode(code + 127280); // A-Z
      if (code >= 97 && code <= 122) return String.fromCharCode(code - 32 + 127280); // a-z
      return char;
    },
  },
  fullwidth: {
    name: 'Ｆｕｌｌｗｉｄｔｈ',
    map: (char: string) => {
      const code = char.charCodeAt(0);
      if (code === 32) return String.fromCharCode(12288); // space
      if (code >= 33 && code <= 126) return String.fromCharCode(code + 65248);
      return char;
    },
  },
  smallCaps: {
    name: 'Sᴍᴀʟʟ Cᴀᴘs',
    map: (char: string) => {
      const smallCapsMap: Record<string, string> = {
        a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
        j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ',
        s: 's', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ',
      };
      return smallCapsMap[char.toLowerCase()] || char;
    },
  },
  superscript: {
    name: 'ˢᵘᵖᵉʳˢᶜʳⁱᵖᵗ',
    map: (char: string) => {
      const superMap: Record<string, string> = {
        '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵',
        '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
        a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ',
        j: 'ʲ', k: 'ᵏ', l: 'ˡ', m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ',
        t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ',
      };
      return superMap[char.toLowerCase()] || char;
    },
  },
  subscript: {
    name: 'ₛᵤᵦₛ cᵣᵢₚₜ',
    map: (char: string) => {
      const subMap: Record<string, string> = {
        '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅',
        '6': '₆', '7': '₇', '8': '₈', '9': '₉',
        a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ',
        n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ',
      };
      return subMap[char.toLowerCase()] || char;
    },
  },
};

type FontKey = keyof typeof fonts;

/**
 * Every style at once, rendered live.
 *
 * These are Unicode code points, not fonts: the "bold" text is a run of
 * Mathematical Alphanumeric Symbols that happens to look bold. That is why it
 * survives being pasted into a bio, and also why the caveat below the grid is
 * not optional — a screen reader announces 𝗕𝗼𝗹𝗱 character by character as
 * "mathematical bold capital B", and platform search does not match it against
 * the plain word. A tool that hands people this without saying so is setting
 * them up to make a bio nobody can find or hear.
 */

/** How many styles the grid renders. Read by the page's stat rail. */
export const FONT_STYLE_COUNT = Object.keys(fonts).length;
