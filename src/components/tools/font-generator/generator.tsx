'use client';

import React, { useState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Copy, Check } from 'lucide-react';
import { trackToolView, trackToolUsage, trackResultCopy } from '@/lib/tool-analytics';

// Unicode font mappings
const fonts = {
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

export default function FontGenerator() {
  const t = useTranslations('tools.fontGenerator.component');
  const tFontNames = useTranslations('tools.fontGenerator.component.fontNames');
  const [text, setText] = useState<string>('');
  const [copiedFont, setCopiedFont] = useState<string | null>(null);

  const getFontName = (fontKey: FontKey): string => {
    return tFontNames(fontKey as string);
  };

  // Track tool view on mount
  useEffect(() => {
    trackToolView('font-generator');
  }, []);

  useEffect(() => {
    if (copiedFont) {
      const timer = setTimeout(() => setCopiedFont(null), 2000);
      return () => clearTimeout(timer);
    }
  }, [copiedFont]);

  const convertText = (fontKey: FontKey): string => {
    if (!text) return '';
    return text
      .split('')
      .map((char) => fonts[fontKey].map(char))
      .join('');
  };

  const copyToClipboard = async (fontKey: FontKey) => {
    const convertedText = convertText(fontKey);
    try {
      await navigator.clipboard.writeText(convertedText);
      setCopiedFont(fontKey);
      trackResultCopy('font-generator');
      trackToolUsage('font-generator', {
        font_style: fontKey,
        text_length: text.length,
      });
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  return (
    <section className="py-16 bg-palette-dark-lighter">
      <div className="container mx-auto px-4">
        <div className="max-w-4xl mx-auto">
          {/* Input */}
          <div className="bg-palette-dark border border-palette-cream/10 rounded-2xl p-8 md:p-12 mb-8">
            <label className="block text-sm font-semibold text-palette-cream mb-3">
              {t('enterText')}
            </label>
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('placeholder')}
              className="w-full px-6 py-4 bg-palette-dark-lighter border border-palette-cream/20 rounded-lg text-palette-cream text-lg placeholder:text-palette-cream/40 focus:outline-none focus:border-palette-orange transition-colors"
            />
            <p className="text-xs text-palette-cream/50 mt-2">
              {t('helpText')}
            </p>
          </div>

          {/* Font Outputs */}
          <div className="space-y-4">
            {(Object.keys(fonts) as FontKey[]).map((fontKey) => {
              const convertedText = convertText(fontKey);
              const isCopied = copiedFont === fontKey;

              return (
                <div
                  key={fontKey}
                  className="bg-palette-dark border border-palette-cream/10 rounded-xl p-6 hover:border-palette-orange/30 transition-all"
                >
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-palette-cream/70">
                      {getFontName(fontKey)}
                    </h3>
                    <Button
                      onClick={() => copyToClipboard(fontKey)}
                      disabled={!text}
                      size="sm"
                      variant={isCopied ? 'default' : 'outline'}
                      className={
                        isCopied
                          ? 'bg-green-500 hover:bg-green-600 text-white'
                          : 'border-palette-cream/20 text-palette-cream hover:bg-palette-cream/10'
                      }
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-4 h-4 mr-2" />
                          {t('copied')}
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4 mr-2" />
                          {t('copy')}
                        </>
                      )}
                    </Button>
                  </div>
                  <div className="bg-palette-dark-lighter border border-palette-cream/10 rounded-lg p-4 min-h-[60px] flex items-center">
                    <p className="text-palette-cream text-lg break-all">
                      {convertedText || (
                        <span className="text-palette-cream/40">
                          {t('emptyPlaceholder')}
                        </span>
                      )}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Tips */}
          <div className="mt-8 p-6 bg-palette-dark border border-palette-orange/20 rounded-xl">
            <h3 className="text-lg font-bold text-palette-cream mb-3">
              💡 Pro Tips
            </h3>
            <ul className="space-y-2 text-sm text-palette-cream/80">
              <li>• Click &quot;Copy&quot; next to any font style to copy it to your clipboard</li>
              <li>• Paste the copied text directly into Instagram, X, TikTok, or any social platform</li>
              <li>• Not all fonts support all characters - some may display as regular text</li>
              <li>• Use sparingly for maximum impact - less is more!</li>
              <li>• Test on mobile devices to ensure readability</li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
