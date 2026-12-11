import type { Language } from '../types';

/** Picks the text for the current language (English if a translation is missing). */
export function tr(language: Language, text: { en: string; hi: string; pa: string; gu: string }): string {
  return text[language] ?? text.en;
}
