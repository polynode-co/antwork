import enMessages from '@/messages/en.json';
import esMessages from '@/messages/es.json';

type Messages = typeof enMessages;

/**
 * Get translations directly from message files based on locale
 * This bypasses next-intl's getTranslations which has issues in some contexts
 */
export function getMessages(locale: string): Messages {
  return locale === 'es' ? esMessages : enMessages;
}


/**
 * The options of an ICU plural: `one {# tool} other {# tools}` -> a lookup.
 *
 * Hand-scanned rather than regexed because the option bodies contain braces of
 * their own, which a regex cannot balance.
 */
function parsePluralOptions(source: string): Record<string, string> {
  const options: Record<string, string> = {};
  let i = 0;
  while (i < source.length) {
    while (i < source.length && /\s/.test(source[i])) i++;
    const keyStart = i;
    while (i < source.length && source[i] !== '{') i++;
    if (i >= source.length) break;
    const key = source.slice(keyStart, i).trim();
    let depth = 0;
    const bodyStart = i;
    for (; i < source.length; i++) {
      if (source[i] === '{') depth++;
      else if (source[i] === '}') {
        depth--;
        if (depth === 0) break;
      }
    }
    if (depth !== 0) break;
    options[key] = source.slice(bodyStart + 1, i);
    i++;
  }
  return options;
}

/**
 * Minimal ICU plural support: `{count, plural, one {# tool} other {# tools}}`.
 *
 * `createTranslator` used to do `{name}` substitution and nothing else, so a
 * plural message passed straight through and the page rendered the pattern —
 * literally `{count, plural, one {# tool} other {# tools}}` — to the user. It
 * failed silently: valid JSON, valid for `useTranslations` in a client
 * component, wrong only through this helper, which is what every server
 * component uses. Four plural messages already existed when this was found.
 *
 * Only `one` / `other` / `=N` are handled. That is what the message files use,
 * and a half-parser that quietly mishandles a form nobody writes is worse than
 * one that is honest about its scope.
 */
function applyPlurals(message: string, params: Record<string, string | number>): string {
  let out = '';
  let i = 0;
  while (i < message.length) {
    const start = message.indexOf('{', i);
    if (start === -1) {
      out += message.slice(i);
      break;
    }
    out += message.slice(i, start);

    let depth = 0;
    let end = start;
    for (; end < message.length; end++) {
      if (message[end] === '{') depth++;
      else if (message[end] === '}') {
        depth--;
        if (depth === 0) break;
      }
    }
    if (depth !== 0) {
      // Unbalanced: leave the rest untouched rather than mangling it.
      out += message.slice(start);
      break;
    }

    const inner = message.slice(start + 1, end);
    const plural = /^(\w+),\s*plural,\s*([\s\S]+)$/.exec(inner);
    if (plural) {
      const count = Number(params[plural[1]]);
      const options = parsePluralOptions(plural[2]);
      const chosen =
        options[`=${count}`] ?? (count === 1 ? options.one : options.other) ?? options.other ?? '';
      out += chosen.replace(/#/g, String(count));
    } else {
      // A plain `{name}`; the simple pass below resolves it.
      out += message.slice(start, end + 1);
    }
    i = end + 1;
  }
  return out;
}

/**
 * Create a translation function for a specific namespace
 */
export function createTranslator(messages: Messages, namespace: string) {
  const fn = (key: string, params?: Record<string, string | number>): string => {
    const keys = `${namespace}.${key}`.split('.');
    let value: unknown = messages;
    for (const k of keys) {
      if (value && typeof value === 'object' && k in value) {
        value = (value as Record<string, unknown>)[k];
      } else {
        value = undefined;
      }
    }
    if (typeof value === 'string' && params) {
      return applyPlurals(value, params).replace(/\{(\w+)\}/g, (_, key) =>
        String(params[key] ?? ''),
      );
    }
    return String(value ?? '');
  };
  
  // Add raw method for accessing arrays/objects
  fn.raw = (key: string) => {
    const keys = `${namespace}.${key}`.split('.');
    let value: unknown = messages;
    for (const k of keys) {
      if (value && typeof value === 'object' && k in value) {
        value = (value as Record<string, unknown>)[k];
      } else {
        value = undefined;
      }
    }
    return value;
  };
  
  return fn;
}






