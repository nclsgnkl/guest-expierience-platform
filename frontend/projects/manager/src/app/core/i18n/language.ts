/** The languages of the app, with the locale that dates are written in. */
export const LOCALES = { de: 'de-DE', en: 'en-GB' } as const;
export type Language = keyof typeof LOCALES;
