// Lyrics Study - Spicetify extension (prototype)
//
// Turns Spotify's own lyrics view into a study aid for people learning the language
// of a song. Three things, all on top of the lyrics Spotify already shows:
//
//   1. Hover a word: a small box shows its translation and the translation of the line.
//   2. Click a word: the song jumps to that word instead of the start of the line.
//   3. Every line gets its translation underneath, in smaller type.
//
// Each of the three can be switched off, and the language chosen, in a panel opened
// with the button in the bottom bar or from the profile menu (top right) > "Lyrics Study".
//
// UNLIKE Lyrics Color, THIS EXTENSION USES THE NETWORK: the text of the lyrics on
// screen, and the words you hover, are sent to Google Translate (an unofficial, keyless
// endpoint) to be translated. Nothing else is sent. See docs/LYRICS-STUDY.md.
//
// It never changes the elements Spotify draws. Words are found from the pointer
// position, the hovered word is marked with the CSS highlight API, and the line
// translations are drawn by a stylesheet from an attribute.

(function lyricsStudy() {
  // ---------------------------------------------------------------------------------
  // Pure logic. No browser and no Spotify needed, so tests/lyrics-study.test.js can
  // load this file in Node and check it.
  // ---------------------------------------------------------------------------------

  // Letters, digits, apostrophes and hyphens make up a word: "don't", "rock-n-roll".
  const WORD_CHAR = /[\p{L}\p{N}'’\-]/u;
  const WORD_EDGE = /^['’\-]+|['’\-]+$/g;

  // The word around a caret position in a text. "offset" is a position between two
  // characters, so the character under the pointer may be on either side of it.
  // Returns { start, end, word } or null when the position is not on a word.
  function wordAt(text, offset) {
    const isWord = (index) => index >= 0 && index < text.length && WORD_CHAR.test(text[index]);
    let at = -1;
    if (isWord(offset)) at = offset;
    else if (isWord(offset - 1)) at = offset - 1;
    if (at < 0) return null;
    let start = at;
    let end = at + 1;
    while (isWord(start - 1)) start -= 1;
    while (isWord(end)) end += 1;
    // Quotes and dashes around the word are not part of it: 'cause -> cause.
    const raw = text.slice(start, end);
    const word = raw.replace(WORD_EDGE, '');
    if (!word) return null;
    start += raw.indexOf(word);
    // "elided" tells that an apostrophe stood in front of it, as in 'cause.
    return { start, end: start + word.length, word, elided: /^['’]/.test(raw) };
  }

  // English words that lyrics write with their beginning cut off. On its own, the
  // short form is another word ("'cause" reads as "cause", a reason), and the
  // translator gets it wrong with or without the apostrophe. So the full word is
  // what gets translated. Only applied when the apostrophe is there in the lyrics.
  const ELISIONS = {
    cause: 'because', cos: 'because', coz: 'because', cuz: 'because',
    til: 'until', till: 'until', em: 'them', bout: 'about', round: 'around', cross: 'across',
    fore: 'before', neath: 'beneath', tween: 'between', gainst: 'against',
    twas: 'it was', tis: 'it is', nother: 'another', nuff: 'enough', kay: 'okay',
  };

  // The word to look up for a word of the lyrics: the full form of a cut-off word,
  // or the word itself.
  function fullForm(word, elided) {
    const key = word.toLowerCase();
    return elided && Object.prototype.hasOwnProperty.call(ELISIONS, key) ? ELISIONS[key] : word;
  }

  // Side by side: where the lyrics and the translations go. The dividing line is the
  // reference: it stands in the middle of the part of the page the lyrics have, the
  // lyrics end just left of it and the translations start just right of it.
  //
  // Given the edges of that part, the edges of the lyrics column where Spotify put
  // it, and where the longest line of text really ends (the column is usually much
  // wider than the text in it), returns:
  //   shift    how far left the lyrics move (negative: to the right)
  //   pull     how far before the end of the column the translations start
  //   room     how wide the translations are: as wide as the lyrics, so that the two
  //            sides mirror each other around the dividing line, or what there is
  //   divider  where the dividing line is, across the window
  // or null when the translations would be too narrow.
  //
  // Lyrics too wide to end at the middle are moved left as far as the margin allows,
  // and the dividing line then stands right of the middle.
  const SIDE_MIN = 260;       // narrower than this, the translation goes below instead
  const SIDE_MARGIN = 24;     // kept free at both edges
  const SIDE_GAP = 48;        // between lyrics and translations; the divider is in its middle

  function sideLayout({ areaLeft, areaRight, lineLeft, lineRight, textLeft, textRight }) {
    const textEnd = Math.min(lineRight, textRight);
    if (!(textEnd > lineLeft)) return null;
    // Where the text itself starts: the left edge of the column, unless the lyrics
    // are centered or right-aligned in it.
    const textStart = Number.isFinite(textLeft) ? Math.max(lineLeft, Math.min(textLeft, textEnd)) : lineLeft;
    const center = (areaLeft + areaRight) / 2;
    const shift = Math.round(Math.min(textEnd + SIDE_GAP / 2 - center, textStart - areaLeft - SIDE_MARGIN));
    const divider = Math.round(textEnd - shift + SIDE_GAP / 2);
    const free = Math.floor(areaRight - SIDE_MARGIN - divider - SIDE_GAP / 2);
    if (free < SIDE_MIN) return null;
    const room = Math.min(free, Math.max(SIDE_MIN, Math.ceil(textEnd - textStart)));
    return { room, shift, pull: Math.round(lineRight - textEnd), divider };
  }

  // The size of the translations, as a part of the size of the lyrics as they are
  // shown. Large is the size of the lyrics. (Spotify uses 0.6 for the translations
  // it has, between small and medium.)
  const SIZES = { small: 0.5, medium: 0.75, large: 1 };

  // The size of the lyrics themselves, as a part of the size Spotify gives them.
  // Medium leaves them as they are.
  const LYRICS_SIZES = { small: 0.75, medium: 1, large: 1.25 };

  // How the lyrics and the translations are aligned, each on its own, and the CSS
  // value for it. "start" and "end" are left and right, swapped for languages
  // written from right to left.
  const ALIGNS = { left: 'start', center: 'center', right: 'end' };

  // Spotify only knows when each LINE starts; there is no timing per word. The moment
  // a word is sung is therefore an estimate: the line is assumed to be sung at an even
  // pace, starting when the line starts.
  //
  // What is sung is syllables, not letters: "through" takes one beat and "amazing"
  // three, whatever their length on the page. So the pace is counted in syllables.
  //
  // The time the line takes is guessed from its syllables and can never run past the
  // start of the next line. Without that cap, a line followed by a long instrumental
  // break would be stretched over the whole break.
  //
  // The result is pulled a little earlier on purpose: landing just before the word is
  // fine, landing after it is not.
  const MS_PER_SYLLABLE = 300;
  const MIN_LINE_MS = 1500;
  const LEAD_IN_MS = 250;

  // A rough count of the syllables of a word: its groups of vowels, less a silent
  // "e" at the end ("love", "time"; not "table"). Accents are ignored. Words in
  // scripts without these vowels are counted by their length.
  function syllables(word) {
    const plain = word.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const groups = plain.match(/[aeiouy]+/g);
    if (!groups) return Math.max(1, Math.ceil(plain.replace(/[^\p{L}\p{N}]/gu, '').length / 2));
    let count = groups.length;
    if (count > 1 && /[^aeiouy]e$/.test(plain) && !/le$/.test(plain)) count -= 1;
    return count;
  }

  // The words of a line with where each ends and how many syllables it weighs.
  // Words in brackets at the end of a line, "(ooh)", weigh nothing: that is the
  // backing vocals, sung over or after the line, and counting it would push every
  // word of the line earlier. A line that is all in brackets is counted as usual.
  function wordWeights(text) {
    const trailing = text.match(/\([^()]*\)\s*$/);
    const cut = trailing && trailing.index > 0 ? trailing.index : text.length;
    const words = [];
    const pattern = /[\p{L}\p{N}'’\-]+/gu;
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
      words.push({ end: match.index + match[0].length, weight: match.index >= cut ? 0 : syllables(match[0]) });
    }
    return words;
  }

  // Spotify's analysis of a track, reduced to what is used here: when each sound
  // starts (a note, a drum hit, a syllable), in milliseconds, and how sure the
  // analysis is that something starts there. It is of the whole mix, not the voice.
  function cleanOnsets(data) {
    const segments = data && Array.isArray(data.segments) ? data.segments : [];
    return segments
      .filter((segment) => segment && Number.isFinite(segment.start))
      .map((segment) => ({ start: Math.round(segment.start * 1000), confidence: Number.isFinite(segment.confidence) ? segment.confidence : 0 }))
      .sort((a, b) => a.start - b.start);
  }

  // The sound that most clearly starts near a moment: within a quarter of a second
  // of it, inside the line (from "from" up to "to"), the one the analysis is surest
  // of, and the nearest among equals. Returns when it starts, or null.
  const SNAP_MS = 250;
  const ONSET_LEAD_MS = 60;

  function snapToOnset(time, onsets, from, to) {
    let best = null;
    for (const onset of onsets) {
      const distance = Math.abs(onset.start - time);
      if (onset.start < from || onset.start >= to || distance > SNAP_MS) continue;
      if (!best || onset.confidence > best.confidence || (onset.confidence === best.confidence && distance < Math.abs(best.start - time))) best = onset;
    }
    return best ? best.start : null;
  }

  // With "onsets" (see cleanOnsets), the guess is moved to the sound that starts
  // nearest to it, since a word starts with a sound. That sound may be a drum and
  // not the voice, so this sharpens the guess without making it exact.
  function estimateSeek({ start, nextStart, text, wordStart, onsets }) {
    const words = wordWeights(text);
    const total = words.reduce((sum, word) => sum + word.weight, 0);
    // What is sung before the word: every word that ends before it starts.
    const before = words.reduce((sum, word) => (word.end <= wordStart ? sum + word.weight : sum), 0);
    if (!total || !before) return start;
    let span = Math.max(MIN_LINE_MS, total * MS_PER_SYLLABLE);
    if (Number.isFinite(nextStart) && nextStart > start) span = Math.min(span, nextStart - start);
    const guess = start + span * (before / total);
    const onset = Array.isArray(onsets) ? snapToOnset(guess, onsets, start + 1, start + span) : null;
    // Without a sound to land on, the guess is pulled earlier by more.
    const at = onset === null ? guess - LEAD_IN_MS : onset - ONSET_LEAD_MS;
    return Math.max(start, Math.round(at));
  }

  // Google Translate's keyless endpoint. "dt=t" asks for the translation and "dt=bd"
  // for dictionary alternatives, which only come back for single words.
  function translateUrl(text, target, withDictionary) {
    return 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto'
      + `&tl=${encodeURIComponent(target)}&dt=t${withDictionary ? '&dt=bd' : ''}`
      + `&q=${encodeURIComponent(text)}`;
  }

  // Reads the endpoint's answer, which is nested arrays with no field names:
  //   [0] the translation, split in segments: [[translated, original, ...], ...]
  //   [1] dictionary entries, or null: [[part of speech, [terms...], ...], ...]
  //   [2] the language it detected
  // Returns { text, language, alternatives }, or null if the answer has another shape.
  function parseTranslation(data) {
    if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
    const text = data[0].map((segment) => (Array.isArray(segment) && typeof segment[0] === 'string' ? segment[0] : '')).join('');
    const alternatives = [];
    if (Array.isArray(data[1])) {
      for (const entry of data[1]) {
        if (!Array.isArray(entry) || !Array.isArray(entry[1])) continue;
        for (const term of entry[1]) {
          if (typeof term === 'string' && !alternatives.includes(term)) alternatives.push(term);
        }
      }
    }
    return { text, language: typeof data[2] === 'string' ? data[2] : '', alternatives };
  }

  // Groups lines so that each group, joined with line breaks, fits in one request.
  function chunkLines(lines, maxChars) {
    const chunks = [];
    let current = [];
    let size = 0;
    for (const line of lines) {
      if (current.length && size + line.length + 1 > maxChars) {
        chunks.push(current);
        current = [];
        size = 0;
      }
      current.push(line);
      size += line.length + 1;
    }
    if (current.length) chunks.push(current);
    return chunks;
  }

  // Splits a translated group back into lines. Returns null when the count does not
  // match what was sent, which means the translator merged or split lines and the
  // result cannot be trusted line by line.
  function splitTranslated(text, count) {
    const lines = String(text).split('\n').map((line) => line.trim());
    return lines.length === count ? lines : null;
  }

  // Whether a translation says the same as the original, ignoring case and
  // punctuation. Showing "Yeah" under "Yeah" is noise.
  function sameText(a, b) {
    const bare = (value) => String(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    return bare(a) === bare(b);
  }

  // Where the line translations go: under each line, beside it, or nowhere.
  // In the order the panel shows them.
  const LAYOUTS = ['off', 'below', 'side'];

  // The languages offered in the panel, by the code Google Translate uses. They are
  // the languages the Spotify app itself can be set to (63 as of Spotify 1.3.13, its
  // regional variants folded together), and each was checked against the endpoint.
  const LANGUAGES = [
    'af', 'am', 'ar', 'az', 'bg', 'bho', 'bn', 'bs', 'ca', 'cs', 'da', 'de', 'el', 'en', 'es', 'et',
    'eu', 'fa', 'fi', 'tl', 'fr', 'gl', 'gu', 'he', 'hi', 'hr', 'hu', 'id', 'is', 'it', 'ja', 'kn',
    'ko', 'lt', 'lv', 'mk', 'ml', 'mr', 'ms', 'no', 'ne', 'nl', 'or', 'pa', 'pl', 'pt', 'pt-PT', 'ro',
    'ru', 'sk', 'sl', 'sr', 'sv', 'sw', 'ta', 'te', 'th', 'tr', 'uk', 'ur', 'vi', 'zh-CN', 'zh-TW', 'zu',
  ];

  // The name of a language written in that language ("Português", "日本語"), as the
  // browser knows it. Falls back to the code.
  function languageName(code) {
    let name = '';
    try {
      name = new Intl.DisplayNames([code], { type: 'language' }).of(code) || '';
    } catch (err) {
      // Unknown to this browser: show the code.
    }
    if (!name || name === code) return code;
    return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
  }

  // The Google Translate code for a locale as Spotify names it ("pt-BR", "zh-HK",
  // "nb"). The two differ for a handful of languages.
  function googleCode(locale) {
    const value = String(locale || '').toLowerCase().replace('_', '-');
    if (value === 'zh-tw' || value === 'zh-hk') return 'zh-TW';
    if (value.startsWith('zh')) return 'zh-CN';
    if (value === 'pt-pt') return 'pt-PT';
    const base = value.split('-')[0];
    if (base === 'nb' || base === 'nn') return 'no';
    if (base === 'fil') return 'tl';
    return base || 'en';
  }

  // "language" empty means: follow the language Spotify is set to.
  const DEFAULTS = { enabled: true, language: '', layout: 'below', size: 'medium', lyricsSize: 'medium', align: 'left', translationAlign: 'left', hover: true, wordSeek: true };

  // Keeps only well-formed values from what was saved; anything else gets the default.
  function cleanSettings(saved) {
    const clean = Object.assign({}, DEFAULTS);
    if (!saved || typeof saved !== 'object') return clean;
    for (const key of ['enabled', 'hover', 'wordSeek']) {
      if (typeof saved[key] === 'boolean') clean[key] = saved[key];
    }
    if (LAYOUTS.includes(saved.layout)) clean.layout = saved.layout;
    if (Object.prototype.hasOwnProperty.call(SIZES, saved.size)) clean.size = saved.size;
    if (Object.prototype.hasOwnProperty.call(LYRICS_SIZES, saved.lyricsSize)) clean.lyricsSize = saved.lyricsSize;
    for (const key of ['align', 'translationAlign']) {
      if (Object.prototype.hasOwnProperty.call(ALIGNS, saved[key])) clean[key] = saved[key];
    }
    if (LANGUAGES.includes(saved.language)) clean.language = saved.language;
    return clean;
  }

  const core = { wordAt, syllables, estimateSeek, translateUrl, parseTranslation, chunkLines, splitTranslated, sameText, cleanSettings, languageName, googleCode, fullForm, sideLayout, cleanOnsets, snapToOnset, LANGUAGES, LAYOUTS, SIZES, LYRICS_SIZES, ALIGNS };
  if (typeof module === 'object' && module && module.exports) {
    module.exports = core;
    return;
  }

  // ---------------------------------------------------------------------------------
  // Inside Spotify.
  // ---------------------------------------------------------------------------------

  const S = window.Spicetify;
  if (!S || !S.LocalStorage || !S.Menu || !S.Player || !S.PopupModal) {
    setTimeout(lyricsStudy, 300);
    return;
  }

  // Shown at the bottom of the panel.
  const VERSION = '0.2.0';

  const STORAGE_KEY = 'lyrics-study:settings';
  const STYLE_ID = 'lyrics-study-style';
  const HIGHLIGHT = 'lyrics-study-word';
  // The attribute the stylesheet reads the line translation from.
  const LINE_ATTR = 'data-lyrics-study';
  // Marks a line whose translation goes beside it, and carries the room it has there.
  const SIDE_ATTR = 'data-lyrics-study-side';
  const SIDE_WIDTH = '--lyrics-study-side';
  const SIDE_SHIFT = '--lyrics-study-shift';
  const SIDE_PULL = '--lyrics-study-pull';
  // Marks the element the dividing line between lyrics and translations is drawn
  // on, and carries where on it the line goes.
  const LIST_ATTR = 'data-lyrics-study-list';
  const LIST_DIVIDER = '--lyrics-study-divider';
  // The element holding the text of one line. Its parent is the clickable line.
  const LINE_TEXT = '.lyrics-lyricsContent-text';

  const SYNC_MS = 500;        // how often the lines on screen are checked
  const HOVER_MS = 250;       // how long the pointer rests on a word before the box shows
  const CHUNK_CHARS = 1800;   // lyrics text per translation request
  const RETRY_MS = 30000;     // pause after a failed request

  let settings = cleanSettings(null);
  try {
    settings = cleanSettings(JSON.parse(S.LocalStorage.get(STORAGE_KEY) || '{}'));
  } catch (err) {
    // Corrupt value: keep the defaults.
  }

  // Panel texts: English and Portuguese for now. The panel follows the language
  // Spotify is set to; any other language gets English.
  const TEXTS = {
    en: {
      title: 'Lyrics Study',
      enabledOn: 'On: the lyrics are translated.',
      enabledOff: 'Off: the lyrics are as Spotify shows them.',
      language: 'Translate into',
      languageAuto: 'Language of Spotify ({name})',
      layout: 'Line translations',
      below: 'Below',
      side: 'Side by side',
      off: 'Off',
      layoutHint: 'Side by side needs a wide window. Without room, the translation goes below the line.',
      size: 'Translation size',
      small: 'Small',
      medium: 'Medium',
      large: 'Large',
      lyricsSize: 'Lyrics size',
      sectionTranslation: 'Translation',
      sectionLook: 'Appearance',
      sectionUse: 'Words',
      reset: 'Restore defaults',
      resetConfirm: 'Click again to confirm: every setting of Lyrics Study goes back to its default',
      resetConfirmShort: 'Confirm?',
      align: 'Lyrics alignment',
      translationAlign: 'Translation alignment',
      left: 'Left',
      center: 'Center',
      right: 'Right',
      hover: 'Translate the word under the pointer',
      wordSeek: 'Click a word to jump to it',
      wordSeekHint: 'Approximate. Spotify only gives the time of each line, so the moment of the word is estimated: the jump may land a little before or after it, more often on long or held notes.',
      note: 'The lyrics on screen and the words you point at are sent to Google Translate.',
    },
    pt: {
      title: 'Lyrics Study',
      enabledOn: 'Ligado: a letra é traduzida.',
      enabledOff: 'Desligado: a letra fica como o Spotify mostra.',
      language: 'Traduzir para',
      languageAuto: 'Idioma do Spotify ({name})',
      layout: 'Tradução das linhas',
      below: 'Embaixo',
      side: 'Lado a lado',
      off: 'Desligada',
      layoutHint: 'Lado a lado precisa de uma janela larga. Sem espaço, a tradução vai para baixo da linha.',
      size: 'Tamanho da tradução',
      small: 'Pequeno',
      medium: 'Médio',
      large: 'Grande',
      lyricsSize: 'Tamanho da letra',
      sectionTranslation: 'Tradução',
      sectionLook: 'Aparência',
      sectionUse: 'Palavras',
      reset: 'Restaurar padrão',
      resetConfirm: 'Clique de novo para confirmar: todas as opções do Lyrics Study voltam ao padrão',
      resetConfirmShort: 'Confirmar?',
      align: 'Alinhamento da letra',
      translationAlign: 'Alinhamento da tradução',
      left: 'Esquerda',
      center: 'Centro',
      right: 'Direita',
      hover: 'Traduzir a palavra sob o ponteiro',
      wordSeek: 'Clicar numa palavra para pular até ela',
      wordSeekHint: 'Aproximado. O Spotify só informa o tempo de cada linha, então o momento da palavra é estimado: o pulo pode cair um pouco antes ou depois dela, mais em notas longas ou sustentadas.',
      note: 'A letra na tela e as palavras apontadas são enviadas ao Google Tradutor.',
    },
  };

  // The language Spotify is set to, as Spotify names it: "pt-BR", "en".
  function spotifyLocale() {
    let locale = '';
    try {
      locale = (S.Locale && S.Locale.getLocale && S.Locale.getLocale()) || '';
    } catch (err) {
      // Fall through to the browser language.
    }
    return String(locale || navigator.language || 'en');
  }

  function t(key) {
    const table = TEXTS[spotifyLocale().toLowerCase().split(/[-_]/)[0]] || TEXTS.en;
    return table[key] || TEXTS.en[key];
  }

  // The language to translate into: the one chosen in the panel, or Spotify's.
  function targetLanguage() {
    return settings.language || googleCode(spotifyLocale());
  }

  // The line translation is drawn by these rules. Being generated content, it adds
  // no element and no text node to Spotify's page. Written again when a setting that
  // is part of it (the size) changes.
  function installStyle() {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      document.head.appendChild(style);
    }
    // The lyrics are left as Spotify sizes and aligns them unless something else is
    // chosen. The size is a part of the size they inherit, whatever that is.
    const own = [];
    if (settings.lyricsSize !== 'medium') own.push(`  font-size: ${LYRICS_SIZES[settings.lyricsSize]}em;`);
    if (settings.align !== 'left') own.push(`  text-align: ${ALIGNS[settings.align]};`);
    const lyricsAlign = own.length ? `${LINE_TEXT} {\n${own.join('\n')}\n}\n` : '';
    const css = !settings.enabled ? '' : `${lyricsAlign}${LINE_TEXT}[${LINE_ATTR}]::after {
  content: attr(${LINE_ATTR});
  display: block;
  text-align: ${ALIGNS[settings.translationAlign]};
  font-size: ${SIZES[settings.size]}em;
  font-weight: 400;
  line-height: 1.3;
  opacity: .7;
  margin-top: .15em;
}
/* Side by side: the line becomes two columns. The first is as wide as the line
   always was, so the lyrics wrap exactly as before. The second has no width of its
   own: the translation hangs out of it, starting where the longest line of the
   lyrics ends, which is usually well before the end of the first column. A row is
   as tall as the taller of the two, so translations never run into each other.
   The whole line is moved sideways so that the gap between lyrics and translations
   is in the middle of the page. The move is only visual: Spotify's layout and
   scrolling do not change. */
${LINE_TEXT}[${SIDE_ATTR}] {
  display: grid;
  grid-template-columns: 100% 0px;
  align-items: baseline;
  transform: translateX(calc(-1 * var(${SIDE_SHIFT}, 0px)));
}
${LINE_TEXT}[${SIDE_ATTR}]::after {
  margin-top: 0;
  justify-self: start;
  width: var(${SIDE_WIDTH}, 0px);
  margin-left: calc(-1 * var(${SIDE_PULL}, 0px));
  padding-left: ${SIDE_GAP}px;
  box-sizing: border-box;
}
/* The dividing line between the two. It is one line, drawn as a background, so it
   is not broken between lines and does not fade with the lines already sung. */
[${LIST_ATTR}] {
  background-image: linear-gradient(color-mix(in srgb, var(--lyrics-color-inactive, #858585) 45%, transparent), color-mix(in srgb, var(--lyrics-color-inactive, #858585) 45%, transparent));
  background-repeat: no-repeat;
  background-size: 1px 100%;
  background-position: var(${LIST_DIVIDER}, -10px) 0;
}
::highlight(${HIGHLIGHT}) {
  background-color: rgba(127, 127, 127, .4);
  text-decoration: underline;
}`;
    if (style.textContent !== css) style.textContent = css;
  }

  // --- Translating ---

  // Line text -> its translation. '' means "nothing worth showing": the line is
  // already in the target language, or the translation repeats it.
  const lineCache = new Map();
  // Lower-case word -> { text, alternatives }.
  const wordCache = new Map();
  let cacheLanguage = '';
  let busy = false;
  let blockedUntil = 0;

  function request(text, target, withDictionary) {
    return fetch(translateUrl(text, target, withDictionary))
      .then((response) => {
        if (!response.ok) throw new Error(`translation request failed: ${response.status}`);
        return response.json();
      })
      .then((data) => {
        const parsed = parseTranslation(data);
        if (!parsed) throw new Error('translation answer has an unknown shape');
        return parsed;
      });
  }

  function remember(line, translated, language, target) {
    const useless = !translated || language === target || sameText(line, translated);
    lineCache.set(line, useless ? '' : translated);
  }

  // Translates the lines not seen before, a whole group per request. When a group
  // comes back with a different number of lines, its lines are sent one by one.
  async function translateLines(lines, target) {
    for (const chunk of chunkLines(lines, CHUNK_CHARS)) {
      const answer = await request(chunk.join('\n'), target, false);
      const parts = splitTranslated(answer.text, chunk.length);
      if (parts) {
        chunk.forEach((line, index) => remember(line, parts[index], answer.language, target));
        continue;
      }
      for (const line of chunk) {
        const single = await request(line, target, false);
        remember(line, single.text.trim(), single.language, target);
      }
    }
  }

  function translateWord(word, target) {
    const key = word.toLowerCase();
    if (wordCache.has(key)) return Promise.resolve(wordCache.get(key));
    return request(word, target, true).then((answer) => {
      const entry = { text: answer.language === target ? '' : answer.text.trim(), alternatives: answer.alternatives };
      wordCache.set(key, entry);
      return entry;
    });
  }

  // --- The lines on screen ---

  function lineTexts() {
    return Array.from(document.querySelectorAll(LINE_TEXT));
  }

  // The text of a line as Spotify wrote it, without the translation drawn under it.
  function ownText(node) {
    return String(node.textContent || '').trim();
  }

  // The list a line belongs to: the text is inside the line, the line inside the list.
  function listOf(node) {
    const line = node.parentElement;
    return (line && line.parentElement) || null;
  }

  // The part of the page a list of lines has: the nearest ancestor that clips or
  // scrolls. Anything past its edges would be cut off.
  function areaOf(list) {
    for (let up = list; up && up !== document.documentElement; up = up.parentElement) {
      if (getComputedStyle(up).overflowX !== 'visible') {
        const left = up.getBoundingClientRect().left + up.clientLeft;
        return { node: up, left, right: left + up.clientWidth };
      }
    }
    return { node: null, left: 0, right: window.innerWidth };
  }

  // The side by side layout for a list and its lines, or null when there is no room.
  function measureSide(list, nodes) {
    const area = areaOf(list);
    let lineLeft = Infinity;
    let lineRight = -Infinity;
    let textLeft = Infinity;
    let textRight = -Infinity;
    const range = document.createRange();
    for (const node of nodes) {
      // Everything is wanted where Spotify put it, so a move already applied is undone.
      const applied = parseFloat(node.style.getPropertyValue(SIDE_SHIFT)) || 0;
      const box = node.getBoundingClientRect();
      if (!box.width) continue;
      lineLeft = Math.min(lineLeft, box.left + applied);
      lineRight = Math.max(lineRight, box.right + applied);
      // Where the text itself ends, on each of the rows it wraps into. The
      // translation is generated content and is not part of this.
      range.selectNodeContents(node);
      for (const part of Array.from(range.getClientRects())) {
        textLeft = Math.min(textLeft, part.left + applied);
        textRight = Math.max(textRight, part.right + applied);
      }
    }
    const layout = sideLayout({ areaLeft: area.left, areaRight: area.right, lineLeft, lineRight, textLeft, textRight });
    if (!layout) return null;
    // The dividing line is drawn on the list of lines, as its background. The part
    // of the page that scrolls would be the natural place, being as wide as the
    // page, but Spotify covers it with the background of the lyrics, and a line
    // drawn there is never seen. It is only used when the dividing line falls
    // outside the list, where the alternative is no line at all.
    const listBox = list.getBoundingClientRect();
    const inList = layout.divider > listBox.left && layout.divider < listBox.right;
    layout.host = inList || !area.node ? list : area.node;
    layout.x = Math.round(layout.divider - (layout.host === list ? listBox.left : area.left));
    return layout;
  }

  function setVariable(node, name, value) {
    if (node.style.getPropertyValue(name) !== value) node.style.setProperty(name, value);
  }

  // Makes a line side by side, or takes that off it with a null layout.
  function setSide(node, layout) {
    if (layout) {
      setVariable(node, SIDE_WIDTH, `${layout.room + SIDE_GAP}px`);
      setVariable(node, SIDE_SHIFT, `${layout.shift}px`);
      setVariable(node, SIDE_PULL, `${layout.pull}px`);
      if (!node.hasAttribute(SIDE_ATTR)) node.setAttribute(SIDE_ATTR, '');
    } else if (node.hasAttribute(SIDE_ATTR)) {
      node.removeAttribute(SIDE_ATTR);
      node.style.removeProperty(SIDE_WIDTH);
      node.style.removeProperty(SIDE_SHIFT);
      node.style.removeProperty(SIDE_PULL);
    }
  }

  // Draws the dividing lines that are wanted (element -> position on it) and
  // removes the ones that no longer are.
  const dividers = new Set();
  function drawDividers(wanted) {
    for (const host of Array.from(dividers)) {
      if (wanted.has(host)) continue;
      host.removeAttribute(LIST_ATTR);
      host.style.removeProperty(LIST_DIVIDER);
      dividers.delete(host);
    }
    for (const [host, x] of wanted) {
      setVariable(host, LIST_DIVIDER, `${x}px`);
      if (!host.hasAttribute(LIST_ATTR)) host.setAttribute(LIST_ATTR, '');
      dividers.add(host);
    }
  }

  function clearLine(node) {
    if (node.hasAttribute(LINE_ATTR)) node.removeAttribute(LINE_ATTR);
    setSide(node, null);
  }

  // Spotify draws a line anew when it becomes the current line and when it stops
  // being it, and the new element has no translation on it. Waiting for the timer
  // left those two lines without translation for up to half a second on every line
  // change. Watching the list puts the translation back before the page is painted.
  // Only elements coming and going are watched, not attributes, so what sync() itself
  // writes does not call it again.
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(() => sync()) : null;
  const watched = new WeakSet();

  function watch(nodes) {
    if (!observer) return;
    for (const node of nodes) {
      // The text is inside the line, the line inside the list; one level above the
      // list as well, in case Spotify wraps each line.
      const line = node.parentElement;
      const list = line && line.parentElement;
      const area = (list && list.parentElement) || list;
      if (!area || watched.has(area)) continue;
      watched.add(area);
      observer.observe(area, { childList: true, subtree: true, characterData: true });
    }
  }

  // Puts the translation under or beside each line on screen, and asks for the missing ones.
  // Runs on a timer because the lines change with the song and with Spotify redrawing
  // the page; an element can be reused for another line, so every pass sets the
  // attribute again from the text the element has now.
  function sync() {
    // The box of a hovered word goes when the word is no longer what is under that
    // point: the line was redrawn or scrolled away, or something opened over the
    // lyrics (a panel, another extension's screen) without the pointer moving.
    if (hovered) {
      const box = hovered.box;
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      if (!hovered.line.isConnected || !top || !hovered.line.contains(top)) hideTip();
    }
    const nodes = lineTexts();
    watch(nodes);
    if (settings.enabled && settings.wordSeek && nodes.length) loadOnsets();
    // The lines are translated for the page and for the box of the hovered word.
    const show = settings.enabled && settings.layout !== 'off';
    if (!settings.enabled || (!show && !settings.hover)) {
      nodes.forEach(clearLine);
      drawDividers(new Map());
      return;
    }
    if (!nodes.length) return;

    const target = targetLanguage();
    if (target !== cacheLanguage) {
      lineCache.clear();
      wordCache.clear();
      cacheLanguage = target;
    }

    // Side by side is worked out once per list, from all of its lines: every line
    // of a list moves the same way, translated or not, so that the lyrics keep one
    // left edge.
    const layouts = new Map();
    const wanted = new Map();
    if (show && settings.layout === 'side') {
      const groups = new Map();
      for (const node of nodes) {
        const list = listOf(node);
        if (!groups.has(list)) groups.set(list, []);
        groups.get(list).push(node);
      }
      for (const [list, group] of groups) {
        // A list showing Spotify's own translations is left as Spotify lays it out.
        const native = group.some((node) => node.parentElement && node.parentElement.children.length > 1);
        const layout = list && !native ? measureSide(list, group) : null;
        layouts.set(list, layout);
        if (layout) wanted.set(layout.host, layout.x);
      }
    }
    drawDividers(wanted);

    const missing = [];
    for (const node of nodes) {
      const text = ownText(node);
      // A line with a second element is showing Spotify's own translation.
      const native = node.parentElement && node.parentElement.children.length > 1;
      const known = lineCache.get(text);
      setSide(node, layouts.get(listOf(node)) || null);
      if (known && !native && show) {
        if (node.getAttribute(LINE_ATTR) !== known) node.setAttribute(LINE_ATTR, known);
      } else {
        if (node.hasAttribute(LINE_ATTR)) node.removeAttribute(LINE_ATTR);
        // Lines without letters ("♪") have nothing to translate.
        if (known === undefined && /\p{L}/u.test(text) && !missing.includes(text)) missing.push(text);
      }
    }

    if (!missing.length || busy || Date.now() < blockedUntil) return;
    busy = true;
    translateLines(missing, target)
      .catch((err) => {
        blockedUntil = Date.now() + RETRY_MS;
        console.warn('[Lyrics Study] could not translate the lyrics', err);
      })
      .then(() => { busy = false; sync(); });
  }

  // What Spotify knows about a line: its text, when it starts, and its own click
  // handler. Read from the component that drew the element. Returns null when it
  // cannot be found, and the extension then leaves the click to Spotify.
  function lineInfo(node) {
    const key = Object.keys(node).find((name) => name.startsWith('__reactFiber$'));
    let fiber = key ? node[key] : null;
    for (let depth = 0; fiber && depth < 8; depth += 1) {
      const props = fiber.memoizedProps;
      if (props && typeof props.text === 'string' && typeof props.start === 'number') return props;
      fiber = fiber.return;
    }
    return null;
  }

  // The word under a point of the window, if that point is on a word of the lyrics.
  function locate(x, y) {
    let node = null;
    let offset = 0;
    if (typeof document.caretRangeFromPoint === 'function') {
      const caret = document.caretRangeFromPoint(x, y);
      if (caret) { node = caret.startContainer; offset = caret.startOffset; }
    } else if (typeof document.caretPositionFromPoint === 'function') {
      const caret = document.caretPositionFromPoint(x, y);
      if (caret) { node = caret.offsetNode; offset = caret.offset; }
    }
    if (!node || node.nodeType !== 3 || !node.parentElement) return null;
    const line = node.parentElement.closest(LINE_TEXT);
    if (!line) return null;

    const found = wordAt(node.data, offset);
    if (!found) return null;
    const range = document.createRange();
    range.setStart(node, found.start);
    range.setEnd(node, found.end);
    // The caret is the nearest text position even when the pointer is beside or
    // below the text, so check that the pointer really is over the word.
    const over = Array.from(range.getClientRects()).find((box) => x >= box.left - 2 && x <= box.right + 2 && y >= box.top && y <= box.bottom);
    if (!over) return null;
    return { line, node, range, box: over, word: found.word, start: found.start, elided: found.elided };
  }

  // --- Where the sounds of the song start ---

  // Track -> where its sounds start (see cleanOnsets), null while it is being
  // fetched and when it could not be. Asked from Spotify, once per track, through
  // Spicetify; used to land a jump to a word on a sound.
  const onsetCache = new Map();

  // Spicetify empties Player.data whenever Spotify reports a state without the
  // track in it, which happens while a song is playing; the player's own state
  // still has the track then.
  function currentTrack() {
    const own = S.Player.origin && S.Player.origin._state;
    const item = (S.Player.data && S.Player.data.item) || (own && own.item);
    return (item && item.uri) || '';
  }

  function loadOnsets() {
    const uri = currentTrack();
    if (!uri || onsetCache.has(uri) || typeof S.getAudioData !== 'function') return;
    onsetCache.set(uri, null);
    if (onsetCache.size > 20) onsetCache.delete(onsetCache.keys().next().value);
    Promise.resolve()
      .then(() => S.getAudioData(uri))
      .then((data) => { if (onsetCache.has(uri)) onsetCache.set(uri, cleanOnsets(data)); })
      .catch((err) => console.warn('[Lyrics Study] no audio analysis for this track; jumps use the estimate alone', err));
  }

  // --- Hover: mark the word and show the box ---

  const tip = document.createElement('div');
  tip.style.cssText = 'position:fixed;z-index:9999;display:none;max-width:320px;padding:8px 12px;border-radius:8px;'
    + 'background:#282828;color:#ffffff;border:1px solid #7a7a7a55;box-shadow:0 8px 24px #000000aa;'
    + 'font-size:14px;line-height:1.4;pointer-events:none';
  const tipWord = document.createElement('div');
  tipWord.style.cssText = 'font-weight:700';
  const tipMore = document.createElement('div');
  tipMore.style.cssText = 'font-size:12px;opacity:.7';
  const tipLine = document.createElement('div');
  tipLine.style.cssText = 'margin-top:6px;padding-top:6px;border-top:1px solid #7a7a7a55;font-size:12px;opacity:.85';
  tip.append(tipWord, tipMore, tipLine);
  document.body.appendChild(tip);

  let hovered = null;   // the word the pointer is on
  let hoverTimer = null;

  function mark(range) {
    if (!window.CSS || !CSS.highlights || typeof Highlight !== 'function') return;
    if (range) CSS.highlights.set(HIGHLIGHT, new Highlight(range));
    else CSS.highlights.delete(HIGHLIGHT);
  }

  function hideTip() {
    clearTimeout(hoverTimer);
    hovered = null;
    tip.style.display = 'none';
    mark(null);
  }

  function placeTip(box) {
    tip.style.display = 'block';
    const size = tip.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - size.width - 8, box.left + box.width / 2 - size.width / 2));
    // Above the word; below it when there is no room above.
    const top = box.top - size.height - 8 >= 8 ? box.top - size.height - 8 : box.bottom + 8;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }

  function showTip(hit) {
    const lineTranslation = lineCache.get(ownText(hit.line)) || '';
    // A cut-off word is looked up by its full form, and the box says so:
    // 'Cause (because) → porque.
    const lookup = fullForm(hit.word, hit.elided);
    const shown = lookup === hit.word ? hit.word : `'${hit.word} (${lookup})`;
    const fill = (entry) => {
      tipWord.textContent = entry && entry.text ? `${shown}  →  ${entry.text}` : shown;
      const others = entry ? entry.alternatives.filter((term) => !sameText(term, entry.text)).slice(0, 4) : [];
      tipMore.textContent = others.join(', ');
      tipMore.style.display = others.length ? 'block' : 'none';
      tipLine.textContent = lineTranslation;
      tipLine.style.display = lineTranslation ? 'block' : 'none';
      placeTip(hit.box);
    };
    fill(wordCache.get(lookup.toLowerCase()) || null);
    translateWord(lookup, targetLanguage())
      .then((entry) => { if (hovered === hit) fill(entry); })
      .catch((err) => console.warn('[Lyrics Study] could not translate the word', err));
  }

  let pending = null;
  function onMove(event) {
    if (!settings.enabled || !settings.hover) return;
    const first = !pending;
    pending = { x: event.clientX, y: event.clientY };
    if (!first) return;
    requestAnimationFrame(() => {
      const point = pending;
      pending = null;
      const hit = locate(point.x, point.y);
      if (!hit) { if (hovered) hideTip(); return; }
      if (hovered && hovered.node === hit.node && hovered.start === hit.start) return;
      hideTip();
      hovered = hit;
      mark(hit.range);
      hoverTimer = setTimeout(() => { if (hovered === hit) showTip(hit); }, HOVER_MS);
    });
  }

  // --- Click: jump to the word ---

  // Runs before Spotify's own handler. A click on a word of a time-synced line seeks
  // to the estimated moment of that word and stops there; any other click (the first
  // word, the empty part of a line, lyrics without timing) goes on to Spotify, which
  // seeks to the start of the line as always.
  function onClick(event) {
    if (!settings.enabled || !settings.wordSeek || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const hit = locate(event.clientX, event.clientY);
    if (!hit || hit.start === 0) return;
    const info = lineInfo(hit.line);
    if (!info || typeof info.onClick !== 'function') return;

    // The next line that starts later tells when this one must be over.
    let nextStart = Infinity;
    const nodes = lineTexts();
    for (let index = nodes.indexOf(hit.line) + 1; index > 0 && index < nodes.length; index += 1) {
      const next = lineInfo(nodes[index]);
      if (next && next.start > info.start) { nextStart = next.start; break; }
    }

    const position = estimateSeek({ start: info.start, nextStart, text: hit.node.data, wordStart: hit.start, onsets: onsetCache.get(currentTrack()) });
    event.stopPropagation();
    event.preventDefault();
    S.Player.seek(position);
  }

  installStyle();
  document.addEventListener('mousemove', onMove, { passive: true });
  document.addEventListener('scroll', () => { if (hovered) hideTip(); }, { capture: true, passive: true });
  document.addEventListener('click', onClick, true);
  setInterval(sync, SYNC_MS);

  // --- The panel ---

  function el(tag, css, text) {
    const node = document.createElement(tag);
    if (css) node.style.cssText = css;
    if (text) node.textContent = text;
    return node;
  }

  // The button in the bottom bar, once it is there. While the translations are on, it is
  // shown the way Spotify shows its own buttons that are on: green, with a dot under it.
  let barButton = null;
  function markButton(on) {
    try {
      if (barButton) barButton.active = !!on;
    } catch (err) {
      console.warn('[Lyrics Study] could not mark the bottom bar button', err);
    }
  }

  // Saves a change and applies it at once: the page follows on the next line check,
  // which is run right away.
  function update(changes) {
    Object.assign(settings, changes);
    S.LocalStorage.set(STORAGE_KEY, JSON.stringify(settings));
    if (!settings.enabled || !settings.hover) hideTip();
    installStyle();
    sync();
    markButton(settings.enabled);
  }

  function buildPanel() {
    // Laid out like the Lyrics Color panel: the main switch on top, then the parts
    // of the panel separated by thin lines, each under a bold title, then the note
    // and a footer with the version and "Restore defaults". Every setting is one
    // row: its name on the left, its control on the right.
    const root = el('div', 'display:flex;flex-direction:column;gap:16px;min-width:340px');
    const refreshers = [];
    const refresh = () => refreshers.forEach((fn) => fn());

    // A label, an optional smaller line under it, and a switch for one setting.
    function switchRow(key, label, hint) {
      const row = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:16px');
      const text = el('div', 'display:flex;flex-direction:column;gap:2px');
      const hintNode = el('span', 'font-size:12px;opacity:0.7');
      text.append(el('span', key === 'enabled' ? 'font-weight:700' : '', label), hintNode);
      const toggle = el('button', 'position:relative;flex:none;width:42px;height:24px;border-radius:12px;border:none;padding:0;cursor:pointer;transition:background .15s');
      toggle.type = 'button';
      toggle.setAttribute('role', 'switch');
      toggle.setAttribute('aria-label', label);
      toggle.setAttribute('data-setting', key);
      const knob = el('span', 'position:absolute;top:3px;width:18px;height:18px;border-radius:50%;background:#ffffff;transition:left .15s');
      toggle.append(knob);
      toggle.addEventListener('click', () => { update({ [key]: !settings[key] }); refresh(); });
      refreshers.push(() => {
        const on = settings[key];
        toggle.setAttribute('aria-checked', on ? 'true' : 'false');
        toggle.style.background = on ? '#1db954' : '#7a7a7a';
        knob.style.left = on ? '21px' : '3px';
        const shown = typeof hint === 'function' ? hint(on) : hint;
        hintNode.textContent = shown || '';
        hintNode.style.display = shown ? 'block' : 'none';
      });
      row.append(text, toggle);
      return row;
    }

    const divider = () => el('div', 'flex:none;height:1px;background:#7a7a7a40');
    const sectionTitle = (text) => el('div', 'font-weight:700', text);

    // The language to translate into. The first entry follows Spotify's language
    // and is what a fresh install uses.
    const languageRow = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:16px');
    const select = el('select', 'flex:none;max-width:220px;padding:6px 10px;border-radius:4px;border:1px solid #7a7a7a;background:#282828;color:#ffffff;cursor:pointer');
    select.setAttribute('aria-label', t('language'));
    const option = (value, label) => {
      const node = el('option', 'background:#282828;color:#ffffff', label);
      node.value = value;
      return node;
    };
    select.append(option('', t('languageAuto').replace('{name}', languageName(googleCode(spotifyLocale())))));
    const named = LANGUAGES.map((code) => ({ code, name: languageName(code) }));
    named.sort((a, b) => a.name.localeCompare(b.name));
    for (const { code, name } of named) select.append(option(code, name));
    select.addEventListener('change', () => { update({ language: select.value }); refresh(); });
    refreshers.push(() => { select.value = settings.language; });
    languageRow.append(el('span', '', t('language')), select);

    // One setting chosen among a few values, as a row of buttons.
    // A hint, when there is one, goes under the row.
    function choiceRow(key, label, values, hint) {
      const row = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:8px 16px;flex-wrap:wrap');
      const buttons = el('div', 'display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end');
      for (const value of values) {
        const button = el('button', 'padding:6px 14px;border-radius:500px;border:1px solid #7a7a7a;cursor:pointer', t(value));
        button.type = 'button';
        button.setAttribute(`data-${key}`, value);
        button.addEventListener('click', () => { update({ [key]: value }); refresh(); });
        refreshers.push(() => {
          const selected = settings[key] === value;
          button.style.background = selected ? '#ffffff' : 'transparent';
          button.style.color = selected ? '#000000' : 'inherit';
          button.setAttribute('aria-pressed', selected ? 'true' : 'false');
        });
        buttons.append(button);
      }
      row.append(el('span', '', label), buttons);
      if (!hint) return row;
      const withHint = el('div', 'display:flex;flex-direction:column;gap:6px');
      withHint.append(row, hint);
      return withHint;
    }

    // Where the line translations go, and how big they are next to the lyrics.
    const layoutHint = el('span', 'font-size:12px;opacity:0.7', t('layoutHint'));
    refreshers.push(() => { layoutHint.style.visibility = settings.layout === 'side' ? 'visible' : 'hidden'; });
    const layoutRow = choiceRow('layout', t('layout'), LAYOUTS, layoutHint);
    const sizeRow = choiceRow('size', t('size'), Object.keys(SIZES));
    const lyricsSizeRow = choiceRow('lyricsSize', t('lyricsSize'), Object.keys(LYRICS_SIZES));
    const alignRow = choiceRow('align', t('align'), Object.keys(ALIGNS));
    const translationAlignRow = choiceRow('translationAlign', t('translationAlign'), Object.keys(ALIGNS));

    // Everything under the main switch is dimmed and locked while it is off.
    const body = el('div', 'display:flex;flex-direction:column;gap:16px;transition:opacity .15s');
    body.append(
      sectionTitle(t('sectionTranslation')), languageRow, layoutRow,
      divider(),
      sectionTitle(t('sectionLook')), lyricsSizeRow, sizeRow, alignRow, translationAlignRow,
      divider(),
      sectionTitle(t('sectionUse')), switchRow('hover', t('hover')), switchRow('wordSeek', t('wordSeek'), t('wordSeekHint')),
    );
    refreshers.push(() => {
      body.style.opacity = settings.enabled ? '1' : '0.4';
      body.style.pointerEvents = settings.enabled ? 'auto' : 'none';
      body.inert = !settings.enabled;
    });

    root.append(
      switchRow('enabled', t('title'), (on) => (on ? t('enabledOn') : t('enabledOff'))),
      divider(),
      body,
      divider(),
      el('div', 'font-size:12px;opacity:0.7', t('note')),
    );

    // Footer, as in Lyrics Color: the version on the left, "Restore defaults" on the
    // right. It asks for a second click, because it changes every setting at once.
    const footer = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:12px');
    const reset = el('button', 'padding:0;border:none;background:transparent;color:inherit;font-size:12px;text-decoration:underline;cursor:pointer;opacity:0.7;white-space:nowrap', t('reset'));
    reset.type = 'button';
    reset.setAttribute('data-action', 'reset');
    let resetArmed = false;
    reset.addEventListener('click', () => {
      resetArmed = !resetArmed;
      // Short label, so the footer keeps its size; the full warning is the tooltip.
      reset.textContent = resetArmed ? t('resetConfirmShort') : t('reset');
      reset.title = resetArmed ? t('resetConfirm') : '';
      reset.style.color = resetArmed ? '#ffa42b' : 'inherit';
      if (resetArmed) return;
      update(cleanSettings(null));
      refresh();
    });
    footer.append(el('div', 'flex:none;font-size:11px;opacity:0.5;white-space:nowrap', `v${VERSION}`), reset);
    root.append(footer);

    refresh();
    return root;
  }

  // Spotify's own lyrics button, and whether it reports the lyrics as showing.
  function lyricsButton() {
    return document.querySelector('[data-testid="lyrics-button"]');
  }

  function lyricsShowing(button) {
    return button.getAttribute('aria-pressed') === 'true' || button.getAttribute('data-active') === 'true';
  }

  // Spicetify's popup closes itself, but its close routine can fail halfway and leave
  // the popup on screen. This makes sure the close button and a click outside always
  // remove it. (Same as in Lyrics Color.)
  function guaranteeClose() {
    const modal = S.PopupModal;
    if (!modal || typeof modal.querySelector !== 'function') return;
    const forceClose = () => setTimeout(() => { if (modal.isConnected) modal.remove(); }, 0);
    const closeButton = modal.querySelector('.spicetify-popup-closeBtn');
    const overlay = modal.querySelector('.GenericModal__overlay');
    const dialog = modal.querySelector('.GenericModal');
    if (closeButton) closeButton.addEventListener('click', forceClose);
    if (overlay && dialog) overlay.addEventListener('click', (event) => { if (!dialog.contains(event.target)) forceClose(); });
  }

  function showPanel() {
    S.PopupModal.display({ title: t('title'), content: buildPanel() });
    try { guaranteeClose(); } catch (err) { /* the popup's own closing still applies */ }
  }

  // Opens the panel over the lyrics, the way Lyrics Color does. When the lyrics are
  // not showing, they are opened first by pressing Spotify's own lyrics button, and
  // the panel waits for them: every setting here acts on the lyrics, so they should
  // be what is behind the panel. The button is left alone when the lyrics are already
  // showing (pressing would close them) and when the song has no lyrics (it is
  // disabled); the panel then opens at once.
  let opening = false;
  function openPanel() {
    if (opening) return;
    let button = null;
    try { button = lyricsButton(); } catch (err) { /* no button: open the panel alone */ }
    if (!button || button.disabled || lyricsShowing(button)) { showPanel(); return; }

    opening = true;
    const finish = () => { opening = false; showPanel(); };
    try {
      button.click();
    } catch (err) {
      finish();
      return;
    }
    // Checks every 100 ms, for up to 2 seconds, then opens the panel regardless.
    let attempts = 0;
    const wait = () => {
      attempts += 1;
      let showing = false;
      try { const now = lyricsButton(); showing = !!now && lyricsShowing(now); } catch (err) { /* keep waiting */ }
      if (showing) setTimeout(finish, 150); // let the lyrics page finish drawing
      else if (attempts >= 20) finish();
      else setTimeout(wait, 100);
    };
    setTimeout(wait, 100);
  }

  // Entry in the profile menu (top right).
  new S.Menu.Item(t('title'), false, openPanel).register();

  // Button in the bottom bar, next to the Lyrics Color droplet when that is installed.
  // Older Spicetify versions may lack this API; the menu entry above still works there.
  //
  // The icon is two letters from different scripts, drawn as outlines in the 16px box
  // like Spotify's own bottom bar icons.
  const TRANSLATE_ICON =
    '<svg role="img" height="16" width="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:block">'
    + '<path d="M1.2 3.4h7.2M4.8 1.4v2M7 3.4C6.5 6 4.6 8 2 9M3 5.6C3.8 7 5.3 8.3 7.2 9"/>'
    + '<path d="M8.4 14.6l3-7.4 3 7.4M9.5 12.1h3.8"/>'
    + '</svg>';
  if (S.Playbar && typeof S.Playbar.Button === 'function') {
    try {
      barButton = new S.Playbar.Button(t('title'), TRANSLATE_ICON, openPanel, false, false);
      markButton(settings.enabled);
      if (barButton && barButton.iconElement && barButton.iconElement.style) {
        barButton.iconElement.style.cssText = 'display:flex;align-items:center;justify-content:center;line-height:0';
      }
    } catch (err) {
      console.warn('[Lyrics Study] could not add the bottom bar button', err);
    }
  }
})();
