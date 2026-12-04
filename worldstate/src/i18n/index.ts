import { en, type MessageKey } from "./en";

const dictionaries: Record<string, Partial<Record<MessageKey, string>>> = { en };
let current = "en";

export const setLanguage = (lang: string) => { if (dictionaries[lang]) current = lang; };
export const languages = Object.keys(dictionaries);

export function t(key: MessageKey): string {
  return dictionaries[current][key] ?? en[key];
}
