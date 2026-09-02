/**
 * The styled alphabets, written out rather than computed.
 *
 * ## Why literals, not offsets
 *
 * This table used to derive each character arithmetically and call
 * `String.fromCharCode`. That function takes its argument modulo 65536, and
 * every alphabet here lives in Mathematical Alphanumeric Symbols from U+1D400
 * up — above the BMP. So `fromCharCode(0x1D400)` silently returned U+D400, a
 * Hangul syllable, and the tool rendered Korean instead of styled Latin for
 * every style. Valid strings, no error, wrong alphabet.
 *
 * Switching to `fromCodePoint` fixed the wrap and exposed three more faults the
 * arithmetic had been hiding: `fraktur` and `sansSerif` pointed at the wrong
 * blocks (double-struck and sans-serif *italic* respectively), `squared` was
 * offset onto the wrong letters entirely, and no offset can express the
 * "letterlike holes" — the dozen characters Unicode did not duplicate into
 * these blocks because they already existed elsewhere, so script B is ℬ at
 * U+212C and fraktur C is ℭ at U+212D, not where counting would put them.
 *
 * Written out, every glyph is visible in review and every one is checked by
 * `font-generator.test.ts` to be an assigned code point in the right block.
 *
 * ## Not in `generator.tsx`
 *
 * That file is `'use client'`, and a server component importing a plain value
 * out of a client module gets a proxy that stringifies to an error message
 * rather than the value. Shared data lives in a module neither side owns.
 */

export interface FontStyle {
  /** English name, rendered in its own style as the card label. */
  label: string;
  /** 26 characters, A-Z. */
  upper: string;
  /** 26 characters, a-z. */
  lower: string;
  /** 10 characters, 0-9. */
  digits: string;
}

const A = 'A'.codePointAt(0)!;
const Z = 'Z'.codePointAt(0)!;
const a = 'a'.codePointAt(0)!;
const z = 'z'.codePointAt(0)!;
const ZERO = '0'.codePointAt(0)!;
const NINE = '9'.codePointAt(0)!;

export const fonts: Record<string, FontStyle> = {
  bold: {
    label: 'Bold',
    upper: '𝐀𝐁𝐂𝐃𝐄𝐅𝐆𝐇𝐈𝐉𝐊𝐋𝐌𝐍𝐎𝐏𝐐𝐑𝐒𝐓𝐔𝐕𝐖𝐗𝐘𝐙',
    lower: '𝐚𝐛𝐜𝐝𝐞𝐟𝐠𝐡𝐢𝐣𝐤𝐥𝐦𝐧𝐨𝐩𝐪𝐫𝐬𝐭𝐮𝐯𝐰𝐱𝐲𝐳',
    digits: '𝟎𝟏𝟐𝟑𝟒𝟓𝟔𝟕𝟖𝟗',
  },
  italic: {
    label: 'Italic',
    upper: '𝐴𝐵𝐶𝐷𝐸𝐹𝐺𝐻𝐼𝐽𝐾𝐿𝑀𝑁𝑂𝑃𝑄𝑅𝑆𝑇𝑈𝑉𝑊𝑋𝑌𝑍',
    lower: '𝑎𝑏𝑐𝑑𝑒𝑓𝑔ℎ𝑖𝑗𝑘𝑙𝑚𝑛𝑜𝑝𝑞𝑟𝑠𝑡𝑢𝑣𝑤𝑥𝑦𝑧',
    digits: '0123456789',
  },
  boldItalic: {
    label: 'Bold Italic',
    upper: '𝑨𝑩𝑪𝑫𝑬𝑭𝑮𝑯𝑰𝑱𝑲𝑳𝑴𝑵𝑶𝑷𝑸𝑹𝑺𝑻𝑼𝑽𝑾𝑿𝒀𝒁',
    lower: '𝒂𝒃𝒄𝒅𝒆𝒇𝒈𝒉𝒊𝒋𝒌𝒍𝒎𝒏𝒐𝒑𝒒𝒓𝒔𝒕𝒖𝒗𝒘𝒙𝒚𝒛',
    digits: '0123456789',
  },
  monospace: {
    label: 'Monospace',
    upper: '𝙰𝙱𝙲𝙳𝙴𝙵𝙶𝙷𝙸𝙹𝙺𝙻𝙼𝙽𝙾𝙿𝚀𝚁𝚂𝚃𝚄𝚅𝚆𝚇𝚈𝚉',
    lower: '𝚊𝚋𝚌𝚍𝚎𝚏𝚐𝚑𝚒𝚓𝚔𝚕𝚖𝚗𝚘𝚙𝚚𝚛𝚜𝚝𝚞𝚟𝚠𝚡𝚢𝚣',
    digits: '𝟶𝟷𝟸𝟹𝟺𝟻𝟼𝟽𝟾𝟿',
  },
  script: {
    label: 'Script',
    upper: '𝒜ℬ𝒞𝒟ℰℱ𝒢ℋℐ𝒥𝒦ℒℳ𝒩𝒪𝒫𝒬ℛ𝒮𝒯𝒰𝒱𝒲𝒳𝒴𝒵',
    lower: '𝒶𝒷𝒸𝒹ℯ𝒻ℊ𝒽𝒾𝒿𝓀𝓁𝓂𝓃ℴ𝓅𝓆𝓇𝓈𝓉𝓊𝓋𝓌𝓍𝓎𝓏',
    digits: '0123456789',
  },
  boldScript: {
    label: 'Bold Script',
    upper: '𝓐𝓑𝓒𝓓𝓔𝓕𝓖𝓗𝓘𝓙𝓚𝓛𝓜𝓝𝓞𝓟𝓠𝓡𝓢𝓣𝓤𝓥𝓦𝓧𝓨𝓩',
    lower: '𝓪𝓫𝓬𝓭𝓮𝓯𝓰𝓱𝓲𝓳𝓴𝓵𝓶𝓷𝓸𝓹𝓺𝓻𝓼𝓽𝓾𝓿𝔀𝔁𝔂𝔃',
    digits: '0123456789',
  },
  fraktur: {
    label: 'Fraktur',
    upper: '𝔄𝔅ℭ𝔇𝔈𝔉𝔊ℌℑ𝔍𝔎𝔏𝔐𝔑𝔒𝔓𝔔ℜ𝔖𝔗𝔘𝔙𝔚𝔛𝔜ℨ',
    lower: '𝔞𝔟𝔠𝔡𝔢𝔣𝔤𝔥𝔦𝔧𝔨𝔩𝔪𝔫𝔬𝔭𝔮𝔯𝔰𝔱𝔲𝔳𝔴𝔵𝔶𝔷',
    digits: '0123456789',
  },
  doubleStruck: {
    label: 'Double Struck',
    upper: '𝔸𝔹ℂ𝔻𝔼𝔽𝔾ℍ𝕀𝕁𝕂𝕃𝕄ℕ𝕆ℙℚℝ𝕊𝕋𝕌𝕍𝕎𝕏𝕐ℤ',
    lower: '𝕒𝕓𝕔𝕕𝕖𝕗𝕘𝕙𝕚𝕛𝕜𝕝𝕞𝕟𝕠𝕡𝕢𝕣𝕤𝕥𝕦𝕧𝕨𝕩𝕪𝕫',
    digits: '𝟘𝟙𝟚𝟛𝟜𝟝𝟞𝟟𝟠𝟡',
  },
  sansSerif: {
    label: 'Sans Serif',
    upper: '𝖠𝖡𝖢𝖣𝖤𝖥𝖦𝖧𝖨𝖩𝖪𝖫𝖬𝖭𝖮𝖯𝖰𝖱𝖲𝖳𝖴𝖵𝖶𝖷𝖸𝖹',
    lower: '𝖺𝖻𝖼𝖽𝖾𝖿𝗀𝗁𝗂𝗃𝗄𝗅𝗆𝗇𝗈𝗉𝗊𝗋𝗌𝗍𝗎𝗏𝗐𝗑𝗒𝗓',
    digits: '𝟢𝟣𝟤𝟥𝟦𝟧𝟨𝟩𝟪𝟫',
  },
  sansSerifBold: {
    label: 'Sans Serif Bold',
    upper: '𝗔𝗕𝗖𝗗𝗘𝗙𝗚𝗛𝗜𝗝𝗞𝗟𝗠𝗡𝗢𝗣𝗤𝗥𝗦𝗧𝗨𝗩𝗪𝗫𝗬𝗭',
    lower: '𝗮𝗯𝗰𝗱𝗲𝗳𝗴𝗵𝗶𝗷𝗸𝗹𝗺𝗻𝗼𝗽𝗾𝗿𝘀𝘁𝘂𝘃𝘄𝘅𝘆𝘇',
    digits: '𝟬𝟭𝟮𝟯𝟰𝟱𝟲𝟳𝟴𝟵',
  },
  circled: {
    label: 'Circled',
    upper: 'ⒶⒷⒸⒹⒺⒻⒼⒽⒾⒿⓀⓁⓂⓃⓄⓅⓆⓇⓈⓉⓊⓋⓌⓍⓎⓏ',
    lower: 'ⓐⓑⓒⓓⓔⓕⓖⓗⓘⓙⓚⓛⓜⓝⓞⓟⓠⓡⓢⓣⓤⓥⓦⓧⓨⓩ',
    digits: '⓪①②③④⑤⑥⑦⑧⑨',
  },
  squared: {
    label: 'Squared',
    upper: '🄰🄱🄲🄳🄴🄵🄶🄷🄸🄹🄺🄻🄼🄽🄾🄿🅀🅁🅂🅃🅄🅅🅆🅇🅈🅉',
    lower: '🄰🄱🄲🄳🄴🄵🄶🄷🄸🄹🄺🄻🄼🄽🄾🄿🅀🅁🅂🅃🅄🅅🅆🅇🅈🅉',
    digits: '0123456789',
  },
  fullwidth: {
    label: 'Fullwidth',
    upper: 'ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺ',
    lower: 'ａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ',
    digits: '０１２３４５６７８９',
  },
  smallCaps: {
    label: 'Small Caps',
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lower: 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘqʀsᴛᴜᴠᴡxʏᴢ',
    digits: '0123456789',
  },
  superscript: {
    label: 'Superscript',
    upper: 'ᴬᴮᶜᴰᴱᶠᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾQᴿˢᵀᵁⱽᵂˣʸᶻ',
    lower: 'ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖqʳˢᵗᵘᵛʷˣʸᶻ',
    digits: '⁰¹²³⁴⁵⁶⁷⁸⁹',
  },
  subscript: {
    label: 'Subscript',
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lower: 'ₐbcdₑfgₕᵢⱼₖₗₘₙₒₚqᵣₛₜᵤᵥwₓyz',
    digits: '₀₁₂₃₄₅₆₇₈₉',
  },
};

export type FontKey = keyof typeof fonts;

/** How many styles the grid renders. Read by the page's stat rail. */
export const FONT_STYLE_COUNT = Object.keys(fonts).length;

/**
 * Map one code point through a style. Anything the style has no glyph for —
 * punctuation, spaces, emoji, every non-Latin script — passes through
 * unchanged, which is the honest outcome: these blocks only cover A-Z, a-z and
 * the digits.
 */
function mapChar(style: FontStyle, char: string): string {
  const code = char.codePointAt(0);
  if (code === undefined) return char;
  if (code >= A && code <= Z) return [...style.upper][code - A];
  if (code >= a && code <= z) return [...style.lower][code - a];
  if (code >= ZERO && code <= NINE) return [...style.digits][code - ZERO];
  return char;
}

/** Apply a style to a whole string, iterating by code point. */
export function applyStyle(style: FontStyle, text: string): string {
  return [...text].map((char) => mapChar(style, char)).join('');
}
