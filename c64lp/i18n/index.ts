// [c64lp] i18n for the C64 learning panels: English and Italian, English fallback.
//
// Usage: t('reg.d011', { value: '$1B', ... }). Dictionaries live in en.ts/it.ts;
// add a locale by adding a dictionary and widening Locale. Strings are short on
// purpose: the tutor (5.2) reuses the same keys.

import { en } from './en';
import { it } from './it';

export type Locale = 'en' | 'it';

const dictionaries: Record<Locale, Record<string, string>> = { en, it };

/** Best guess at the user's language: browser UI first, then the process env. */
export function detectLocale(): Locale {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator.language : '';
    const env = typeof process !== 'undefined' && process.env ? process.env.LANG || '' : '';
    const lang = (nav || env || '').toLowerCase();
    return lang.startsWith('it') ? 'it' : 'en';
  } catch (e) {
    return 'en';
  }
}

let currentLocale: Locale = detectLocale();

const localeListeners = new Set<() => void>();

/** Subscribe to locale changes (e.g. the Settings modal language selector). */
export function onLocaleChange(cb: () => void): () => void {
  localeListeners.add(cb);
  return () => { localeListeners.delete(cb); };
}

export function setLocale(locale: Locale): void {
  if (currentLocale === locale) return;
  currentLocale = locale;
  for (const cb of [...localeListeners]) cb();
}
export function getLocale(): Locale { return currentLocale; }

/**
 * Look up `key` in the current locale, falling back to English, then to the key
 * itself. `{name}` placeholders are replaced from `params`.
 */
export function t(key: string, params?: Record<string, string | number>): string {
  let s = dictionaries[currentLocale][key] ?? dictionaries.en[key] ?? key;
  if (params) {
    for (const k of Object.keys(params)) {
      s = s.split('{' + k + '}').join(String(params[k]));
    }
  }
  return s;
}
