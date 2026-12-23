export const replyLanguages = ['en', 'cs', 'de', 'fr', 'es', 'it', 'hu', 'sk', 'ro', 'nl', 'uk', 'bg', 'lt', 'sv', 'pt'] as const;
export const messageLanguages = ['pl', ...replyLanguages] as const;
export const sourceLanguages = [...messageLanguages, 'other'] as const;
export type MessageLanguage = typeof messageLanguages[number];
export type SourceLanguage = typeof sourceLanguages[number];
export const languageNames = {
  pl: 'Polski', en: 'Angielski', cs: 'Czeski', de: 'Niemiecki', fr: 'Francuski',
  es: 'Hiszpański', it: 'Włoski', hu: 'Węgierski',
  sk: 'Słowacki',
  ro: 'Rumuński',
  nl: 'Niderlandzki',
  uk: 'Ukraiński',
  bg: 'Bułgarski',
  lt: 'Litewski',
  sv: 'Szwedzki',
  pt: 'Portugalski',
  other: 'Inny język',
} satisfies Record<SourceLanguage, string>;
