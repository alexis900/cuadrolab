import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { en } from './locales/en';
import { es, type TranslationKey } from './locales/es';
import { pt } from './locales/pt';

export const LOCALES = ['es', 'en', 'pt'] as const;
export type Locale = (typeof LOCALES)[number];

export type TranslateParams = Record<string, string | number | string[] | undefined>;

const CATALOGS: Record<Locale, Record<TranslationKey, string>> = { es, en, pt };
const BCP47: Record<Locale, string> = { es: 'es-ES', en: 'en-GB', pt: 'pt-PT' };

export const LOCALE_STORAGE_KEY = 'cuadrolab.locale';

export function hasTranslation(locale: Locale, key: string | undefined): key is TranslationKey {
  if (!key) return false;
  return Object.prototype.hasOwnProperty.call(CATALOGS[locale], key);
}

function formatValue(value: string | number | string[], locale: Locale, depth: number): string {
  if (Array.isArray(value)) {
    return new Intl.ListFormat(BCP47[locale], { style: 'long', type: 'conjunction' }).format(value);
  }
  if (typeof value === 'number') {
    return new Intl.NumberFormat(BCP47[locale], { maximumFractionDigits: 2 }).format(value);
  }
  if (value.startsWith('@')) {
    const nestedKey = value.slice(1);
    return hasTranslation(locale, nestedKey)
      ? interpolate(locale, nestedKey, {}, depth + 1)
      : value;
  }
  return value;
}

function interpolate(
  locale: Locale,
  key: TranslationKey,
  params: TranslateParams | undefined,
  depth: number,
): string {
  const template = CATALOGS[locale][key];
  if (depth > 4) return template;
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    const value = params?.[name];
    if (value === undefined) return placeholder;
    return formatValue(value, locale, depth);
  });
}

/**
 * Translates a catalog key at render time.
 * Named parameters are formatted with Intl (numbers, lists). A string value
 * prefixed with "@" is resolved as another translation key.
 * When `params.count` is present, a plural suffix (.one / .other) is used if
 * the catalog defines it.
 */
export function translate(
  locale: Locale,
  key: string,
  params?: TranslateParams,
): string {
  let resolvedKey: TranslationKey | null = null;
  if (hasTranslation(locale, key)) resolvedKey = key;

  if (typeof params?.count === 'number') {
    const category = new Intl.PluralRules(BCP47[locale]).select(params.count);
    const pluralKey = `${key}.${category}`;
    if (hasTranslation(locale, pluralKey)) resolvedKey = pluralKey;
  }

  if (!resolvedKey) {
    if (import.meta.env.DEV) console.warn(`[i18n] Missing translation key: ${key}`);
    return key;
  }

  return interpolate(locale, resolvedKey, params, 0);
}

function detectLocale(): Locale {
  try {
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored === 'es' || stored === 'en' || stored === 'pt') return stored;
  } catch {
    // Storage may be unavailable in private contexts; fall back to navigator.
  }
  const language =
    typeof navigator !== 'undefined' ? navigator.language.toLowerCase() : 'es';
  if (language.startsWith('en')) return 'en';
  if (language.startsWith('pt')) return 'pt';
  return 'es';
}

export interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, params?: TranslateParams) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatDate: (
    value: Date | string,
    options?: Intl.DateTimeFormatOptions,
  ) => string;
  formatList: (items: string[]) => string;
  bcp47: string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = 'ltr';
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore storage failures; locale still applies for this session.
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => setLocaleState(next), []);

  const t = useCallback(
    (key: string, params?: TranslateParams) => translate(locale, key, params),
    [locale],
  );

  const formatNumber = useCallback(
    (value: number, options?: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat(BCP47[locale], options ?? { maximumFractionDigits: 2 }).format(value),
    [locale],
  );

  const formatDate = useCallback(
    (value: Date | string, options?: Intl.DateTimeFormatOptions) => {
      const date = typeof value === 'string' ? new Date(value) : value;
      return new Intl.DateTimeFormat(
        BCP47[locale],
        options ?? { dateStyle: 'medium', timeStyle: 'short' },
      ).format(date);
    },
    [locale],
  );

  const formatList = useCallback(
    (items: string[]) =>
      new Intl.ListFormat(BCP47[locale], { style: 'long', type: 'conjunction' }).format(items),
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t,
      formatNumber,
      formatDate,
      formatList,
      bcp47: BCP47[locale],
    }),
    [locale, setLocale, t, formatNumber, formatDate, formatList],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used inside I18nProvider');
  return context;
}
