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
  const fn = (key: string, params?: Record<string, any>) => {
    const keys = `${namespace}.${key}`.split('.');
    let value: any = messages;
    for (const k of keys) {
      value = value?.[k];
    }
    if (typeof value === 'string' && params) {
      return value.replace(/\{(\w+)\}/g, (_, key) => params[key] || '');
    }
    return value;
  };
  
  // Add raw method for accessing arrays/objects
  fn.raw = (key: string) => {
    const keys = `${namespace}.${key}`.split('.');
    let value: any = messages;
    for (const k of keys) {
      value = value?.[k];
    }
    return value;
  };
  
  return fn;
}
