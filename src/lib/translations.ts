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
      return value.replace(/\{(\w+)\}/g, (_, key) => String(params[key] || ''));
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






