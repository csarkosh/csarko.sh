/**
 * languages.mjs: the languages the pages are written in, and which one a visitor gets on this Mac. Live,
 * Firebase Hosting chooses; the local servers choose the same way.
 */

export const LANGUAGES = [
  { code: 'en', html: 'en', og: 'en_US' },
  { code: 'de', html: 'de', og: 'de_DE' },
  { code: 'es', html: 'es', og: 'es_ES' },
  { code: 'fr', html: 'fr', og: 'fr_FR' },
  { code: 'ja', html: 'ja', og: 'ja_JP' },
  { code: 'ko', html: 'ko', og: 'ko_KR' },
  { code: 'ru', html: 'ru', og: 'ru_RU' },
  { code: 'zh', html: 'zh-Hans', og: 'zh_CN' },
];

/** The code to answer an Accept-Language header with: the highest q first, the header's order among equals. */
export function pickLanguage(header) {
  const wanted = String(header ?? '').split(',').map((part) => {
    const [tag, ...params] = part.split(';').map((piece) => piece.trim());
    const q = params.find((param) => /^q=/i.test(param));
    return { code: tag.split('-')[0].toLowerCase(), q: q === undefined ? 1 : Number(q.slice(2)) };
  });
  // The sort is stable, so equals stay as the browser wrote them. A q of 0 or nonsense refuses the language.
  const found = wanted.filter(({ q }) => q > 0).sort((a, b) => b.q - a.q)
    .find(({ code }) => LANGUAGES.some((language) => language.code === code));
  return found ? found.code : 'en';
}
