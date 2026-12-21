// Checks extension/lyricsStudy.js in two parts. No Spotify and no network needed; the
// translation answers below were recorded from the real endpoint.
//
//   1. The pure logic: finding the word under a caret, estimating when a word is sung,
//      reading Google Translate's answers, cleaning saved settings.
//   2. The extension as a whole, run against a minimal fake of the browser and of
//      Spicetify: the lines get their translations, the layouts, the panel, the click.
//
// The fake page says nothing about how Spotify's real page behaves or how any of it
// looks; that is the manual checklist in docs/LYRICS-STUDY.md.
//
// Usage: node tests/lyrics-study.test.js

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const core = require(path.join(__dirname, '..', 'extension', 'lyricsStudy.js'));

let failed = false;
function check(name, condition) {
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}`);
  if (!condition) failed = true;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// --- wordAt ---
const line = "I don't wanna walk, 'cause it's rock-n-roll";
check('caret inside a word finds it', same(core.wordAt(line, 3), { start: 2, end: 7, word: "don't", elided: false }));
check('caret right after a word still finds it', same(core.wordAt(line, 1), { start: 0, end: 1, word: 'I', elided: false }));
check('caret at the very start finds the first word', core.wordAt(line, 0).word === 'I');
check('caret at the very end finds the last word', core.wordAt(line, line.length).word === 'rock-n-roll');
check('comma is not part of the word', core.wordAt(line, 15).word === 'walk');
check('leading apostrophe is dropped', same(core.wordAt(line, 22), { start: 21, end: 26, word: 'cause', elided: true }));
check('inner apostrophe is kept', core.wordAt(line, 28).word === "it's");
check('hyphenated word is one word', core.wordAt(line, 36).word === 'rock-n-roll');
check('between two spaces there is no word', core.wordAt('a   b', 2) === null);
check('punctuation alone is no word', core.wordAt('... - ...', 4) === null);
check('accented letters are letters', core.wordAt('coração', 4).word === 'coração');
check('empty text has no word', core.wordAt('', 0) === null);
check('a typographic apostrophe in front also marks a cut-off word', core.wordAt('’Til the end', 2).elided === true);
check('an apostrophe at the end does not', core.wordAt("talkin' loud", 2).elided === false);

// --- fullForm: cut-off words are looked up by their full form ---
check("'cause is because", core.fullForm('Cause', true) === 'because' && core.fullForm('cause', true) === 'because');
check('cause without the apostrophe stays cause', core.fullForm('Cause', false) === 'Cause');
check("'til and 'em", core.fullForm('til', true) === 'until' && core.fullForm('em', true) === 'them');
check('a quoted word that is not a cut-off word stays', core.fullForm('hello', true) === 'hello' && core.fullForm('constructor', true) === 'constructor');

// --- sideLayout: the dividing line in the middle of the page ---
// A page from 6 to 1905. Spotify put the lyrics column from 534 to 1385, and the
// longest line of text ends at 1204. The gap between lyrics and translations is 48.
const page = core.sideLayout({ areaLeft: 6, areaRight: 1905, lineLeft: 534, lineRight: 1385, textRight: 1204 });
check('side: the divider stands in the middle of the page', Math.abs(page.divider - (6 + 1905) / 2) <= 1);
check('side: the lyrics move left so that their text ends half a gap before it', 1204 - page.shift + 24 === page.divider && page.shift === 273);
check('side: the translations start where the text ends, not where the column ends', page.pull === 1385 - 1204);
check('side: the translations are as wide as the lyrics, mirrored around the divider', page.room === 1204 - 534);
const narrowText = core.sideLayout({ areaLeft: 0, areaRight: 2000, lineLeft: 200, lineRight: 900, textRight: 600 });
check('side: short lyrics on a wide page move right, up to the middle', narrowText.shift === -376 && narrowText.divider === 1000 && narrowText.pull === 300 && narrowText.room === 400);
check('side: very short lyrics still leave the translations a minimum width', core.sideLayout({ areaLeft: 0, areaRight: 2000, lineLeft: 200, lineRight: 900, textRight: 320 }).room === 260);
check('side: centered lyrics are mirrored by the width of their text, not of their column', core.sideLayout({ areaLeft: 0, areaRight: 2000, lineLeft: 100, lineRight: 900, textLeft: 300, textRight: 700 }).room === 400);
const wideText = core.sideLayout({ areaLeft: 0, areaRight: 1200, lineLeft: 100, lineRight: 900, textRight: 880 });
check('side: lyrics too wide to end at the middle move left as far as the margin allows', wideText.shift === 76 && wideText.divider === 828 && wideText.room === 324);
check('side: too little room for the translations gives none', core.sideLayout({ areaLeft: 0, areaRight: 1000, lineLeft: 100, lineRight: 900, textRight: 880 }) === null);
check('side: text is never taken to end past its column', core.sideLayout({ areaLeft: 0, areaRight: 2000, lineLeft: 200, lineRight: 900, textRight: 5000 }).pull === 0);
const rightAligned = core.sideLayout({ areaLeft: 0, areaRight: 1200, lineLeft: 100, lineRight: 900, textLeft: 500, textRight: 900 });
check('side: right-aligned lyrics are held to the margin by where their text starts', rightAligned.shift === 324 && rightAligned.divider === 600 && rightAligned.pull === 0);
check('side: no text measured gives none', core.sideLayout({ areaLeft: 0, areaRight: 2000, lineLeft: 200, lineRight: 900, textRight: -Infinity }) === null);

// --- syllables: a rough count, good enough to pace a line ---
const counts = { love: 1, time: 1, the: 1, through: 1, table: 2, amazing: 3, dreaming: 2, 'coração': 3, x: 1, '日本語': 2 };
check('syllables are counted by vowel groups, less a silent e', Object.keys(counts).every((word) => core.syllables(word) === counts[word]));

// --- estimateSeek ---
// Ten syllables, one per word: guessed at 10 * 300 = 3000 ms. Word 6 starts at 15.
const sung = 'la la la la la la la la la la';
const at = (wordStart, nextStart, text = sung) => core.estimateSeek({ start: 10000, nextStart, text, wordStart });
check('first word seeks to the line start', at(0, 20000) === 10000);
check('middle word, long gap: paced by the syllables of the line', at(15, 60000) === 10000 + 1500 - 250);
check('middle word, short gap: capped by the next line', at(15, 12000) === 10000 + 1000 - 250);
check('last line (no next start) uses the syllables', at(27, Infinity) === 10000 + 2700 - 250);
check('never earlier than the line start', at(3, 10400) === 10000);
check('never reaches the next line', at(27, 12000) < 12000);
check('a short line gets at least 1.5 s', at(4, 60000, 'one two three four') === 10000 + Math.round(1500 / 4) - 250);
check('empty text seeks to the line start', at(3, 60000, '') === 10000);
check('a long word weighs more than a short one', at(8, 60000, 'amazing day') > at(4, 60000, 'the day'));
check('the word clicked is not counted as sung, apostrophe in front or not', at(4, 60000, "go 'cause now") === 10000 + 500 - 250);
check('backing vocals in brackets at the end do not change the pace', at(8, 60000, 'one two three (ooh)') === at(8, 60000, 'one two three'));
check('a click on them lands at the end of the line', at(15, 60000, 'one two three (ooh)') === 10000 + 1500 - 250);
check('a line that is all in brackets is paced as usual', at(5, 60000, '(one two)') === 10000 + 750 - 250);

// --- onsets: landing a jump on a sound ---
const analysis = { segments: [{ start: 11.4, confidence: 0.2 }, { start: 10.9, confidence: 0.9 }, { start: 11.05, confidence: 0.5 }, null, { start: 'x' }, { start: 12.5 }] };
const onsets = core.cleanOnsets(analysis);
check('onsets: read in milliseconds, in order, broken entries dropped', same(onsets, [{ start: 10900, confidence: 0.9 }, { start: 11050, confidence: 0.5 }, { start: 11400, confidence: 0.2 }, { start: 12500, confidence: 0 }]));
check('onsets: an answer without segments gives none', same(core.cleanOnsets(null), []) && same(core.cleanOnsets({ beats: [] }), []));
check('snap: the surest sound within a quarter of a second', core.snapToOnset(11000, onsets, 10001, 13000) === 10900);
check('snap: the nearest among equally sure ones', core.snapToOnset(11000, [{ start: 10900, confidence: 0.5 }, { start: 11050, confidence: 0.5 }], 10001, 13000) === 11050);
check('snap: nothing near enough gives none', core.snapToOnset(11900, onsets, 10001, 13000) === null);
check('snap: sounds outside the line are not used', core.snapToOnset(11000, onsets, 10950, 11040) === null && core.snapToOnset(11000, onsets, 10001, 11050) === 10900);
// Word 6 of ten: the plain guess is 11500, and without a sound to land on the jump is 250 earlier.
check('jump: with a sound near the guess, it lands just before that sound', at(15, 60000, sung) === 11250
  && core.estimateSeek({ start: 10000, nextStart: 60000, text: sung, wordStart: 15, onsets }) === 11400 - 60);
check('jump: without one near, the estimate alone is used', core.estimateSeek({ start: 10000, nextStart: 60000, text: sung, wordStart: 15, onsets: [{ start: 12500, confidence: 1 }] }) === 11250);
check('jump: an analysis not loaded yet changes nothing', core.estimateSeek({ start: 10000, nextStart: 60000, text: sung, wordStart: 15, onsets: null }) === 11250);

// --- translateUrl ---
const url = core.translateUrl('a b&c\nd', 'pt', false);
check('url escapes the text', url.endsWith('&q=a%20b%26c%0Ad'));
check('url carries the target language', url.includes('&tl=pt&'));
check('url without dictionary', !url.includes('dt=bd'));
check('url with dictionary', core.translateUrl('road', 'pt', true).includes('&dt=t&dt=bd&'));

// --- parseTranslation: answers recorded from the endpoint ---
const twoLines = [[['Eu ando por uma estrada solitária\n', 'I walk a lonely road\n', null, null, 3, null, null, [[]], [[['x', 'en_pt_2023q1.md'], true]]],
  ['O único que eu já conheci', 'The only one that I have ever known', null, null, 3, null, null, [[]], [[['x', 'en_pt_2023q1.md']]]]],
null, 'en', null, null, null, 1, [], [['en'], null, [1], ['en']]];
const parsedLines = core.parseTranslation(twoLines);
check('two lines: text joined', parsedLines.text === 'Eu ando por uma estrada solitária\nO único que eu já conheci');
check('two lines: language detected', parsedLines.language === 'en');
check('two lines: no alternatives', parsedLines.alternatives.length === 0);
check('two lines: split back in two', same(core.splitTranslated(parsedLines.text, 2), ['Eu ando por uma estrada solitária', 'O único que eu já conheci']));

const oneWord = [[['sozinho', 'lonely', null, null, 10]],
  [['adjective', ['solitário', 'sozinho', 'abandonado', 'solteiro', 'sem companhia'], [['solitário', ['lonely', 'lone'], null, 0.24]], 'lonely', 3]],
  'en', null, null, null, 1, [], [['en'], null, [1], ['en']]];
const parsedWord = core.parseTranslation(oneWord);
check('word: translation', parsedWord.text === 'sozinho');
check('word: alternatives in order', same(parsedWord.alternatives, ['solitário', 'sozinho', 'abandonado', 'solteiro', 'sem companhia']));

const noDictionary = [[['vai', 'gonna', null, null, 10]], null, 'en'];
check('word without dictionary entry', same(core.parseTranslation(noDictionary), { text: 'vai', language: 'en', alternatives: [] }));
check('unknown shape is refused', core.parseTranslation({ error: 1 }) === null && core.parseTranslation(null) === null && core.parseTranslation([null]) === null);
check('broken segments are skipped', core.parseTranslation([[null, ['ok', 'ok'], [null, 'x']], null, 'en']).text === 'ok');

// --- chunkLines / splitTranslated / sameText ---
check('lines that fit stay in one group', same(core.chunkLines(['aa', 'bb', 'cc'], 100), [['aa', 'bb', 'cc']]));
check('groups break at the limit', same(core.chunkLines(['aaaa', 'bbbb', 'cccc'], 10), [['aaaa', 'bbbb'], ['cccc']]));
check('a line longer than the limit goes alone', same(core.chunkLines(['a', 'x'.repeat(50), 'b'], 10), [['a'], ['x'.repeat(50)], ['b']]));
check('no lines, no groups', same(core.chunkLines([], 10), []));
check('line count mismatch is refused', core.splitTranslated('one\ntwo', 3) === null);
check('split trims the lines', same(core.splitTranslated(' one \n two', 2), ['one', 'two']));
check('same text ignoring case and punctuation', core.sameText('Yeah, yeah!', 'yeah yeah'));
check('different text', !core.sameText('Hello', 'Olá'));

// --- cleanSettings ---
const defaults = { enabled: true, language: '', layout: 'below', size: 'medium', lyricsSize: 'medium', align: 'left', translationAlign: 'left', hover: true, wordSeek: true };
check('nothing saved gives the defaults', same(core.cleanSettings(null), defaults) && same(core.cleanSettings('x'), defaults));
const custom = { enabled: false, language: 'zh-CN', layout: 'side', size: 'large', lyricsSize: 'small', align: 'right', translationAlign: 'center', hover: false, wordSeek: false };
check('valid values are kept', same(core.cleanSettings(custom), custom));
check('an unknown alignment falls back', same(core.cleanSettings({ align: 'justify', translationAlign: 'constructor' }), defaults));
check('an unknown size falls back', core.cleanSettings({ size: 'huge' }).size === 'medium' && core.cleanSettings({ size: 'toString' }).size === 'medium');
check('translation sizes: large is the size of the lyrics', same(core.SIZES, { small: 0.5, medium: 0.75, large: 1 }));
check('a size saved by an earlier build falls back to medium', core.cleanSettings({ size: 'same' }).size === 'medium');
check('lyrics sizes: medium leaves them as Spotify shows them', same(core.LYRICS_SIZES, { small: 0.75, medium: 1, large: 1.25 }) && core.cleanSettings({ lyricsSize: 'huge' }).lyricsSize === 'medium');
check('unknown values fall back', same(core.cleanSettings({ enabled: 'yes', language: 'x"}body{', layout: 'top', hover: 1, extra: true }), defaults));
check('language codes are well formed', core.LANGUAGES.every((code) => /^[a-z]{2,3}(-[A-Z]{2})?$/.test(code)));
check('no language is listed twice', new Set(core.LANGUAGES).size === core.LANGUAGES.length);
check('every language has a name of its own', core.LANGUAGES.every((code) => core.languageName(code) !== code));
check('names are in their own language, capitalized', core.languageName('pt') === 'Português' && core.languageName('ja') === '日本語' && core.languageName('es') === 'Español');
check('an unknown code is shown as it is', core.languageName('not a code') === 'not a code');
check('layouts: off first, below by default', same(core.LAYOUTS, ['off', 'below', 'side']) && core.cleanSettings(null).layout === 'below');

// --- googleCode: Spotify's locale names to Google Translate's ---
const codes = { 'pt-BR': 'pt', 'pt-PT': 'pt-PT', en: 'en', 'en-GB': 'en', 'es-419': 'es', 'zh-CN': 'zh-CN', 'zh-HK': 'zh-TW', 'zh-TW': 'zh-TW', zh: 'zh-CN', nb: 'no', fil: 'tl', 'pa-IN': 'pa', fr_CA: 'fr', '': 'en' };
check('Spotify locales map to translation codes', Object.keys(codes).every((locale) => core.googleCode(locale) === codes[locale]));
check('every mapped code is offered in the panel', Object.values(codes).every((code) => core.LANGUAGES.includes(code)));

// ---------------------------------------------------------------------------------
// The whole extension against a fake page.
// ---------------------------------------------------------------------------------

const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'lyricsStudy.js'), 'utf8');

function makeElement(tag) {
  const listeners = {};
  const props = {};
  const node = {
    tag,
    children: [],
    attributes: {},
    textContent: '',
    value: '',
    parentElement: null,
    rect: { left: 0, top: 0, right: 100, bottom: 20, width: 100, height: 20 },
    overflowX: 'visible',
    clientLeft: 0,
    clientWidth: 100,
    style: {
      cssText: '',
      setProperty(name, value) { props[name] = value; },
      getPropertyValue(name) { return props[name] || ''; },
      removeProperty(name) { delete props[name]; },
    },
    append(...nodes) { for (const child of nodes) { child.parentElement = node; node.children.push(child); } },
    appendChild(child) { node.append(child); return child; },
    setAttribute(name, value) { node.attributes[name] = String(value); },
    getAttribute(name) { return name in node.attributes ? node.attributes[name] : null; },
    hasAttribute(name) { return name in node.attributes; },
    removeAttribute(name) { delete node.attributes[name]; },
    getBoundingClientRect() { return node.rect; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    fire(type, event) { for (const fn of listeners[type] || []) fn(event || {}); },
    closest() { return null; },
  };
  return node;
}

// Every node below "node", depth first.
function descendants(node) {
  return node.children.reduce((all, child) => all.concat(child, descendants(child)), []);
}

// One line of lyrics the way Spotify draws it: a line element holding the text
// element, with the component's properties reachable from the text element.
function makeLine(container, text, start) {
  const lineNode = makeElement('div');
  const textNode = makeElement('div');
  textNode.textContent = text;
  // Like a real element, it reports its place after the move applied to it.
  textNode.getBoundingClientRect = () => {
    const moved = parseFloat(textNode.style.getPropertyValue('--lyrics-study-shift')) || 0;
    return { left: 400 - moved, top: 0, right: 1000 - moved, bottom: 60, width: 600, height: 60 };
  };
  textNode.__reactFiber$test = { memoizedProps: {}, return: { memoizedProps: { className: 'x' }, return: { memoizedProps: { text, start, onClick() {} } } } };
  textNode.closest = () => textNode;
  lineNode.append(textNode);
  container.append(lineNode);
  return textNode;
}

// Loads the extension in a fresh fake environment and returns handles to poke at it.
function boot({ stored, locale = 'pt-BR', lines = [], edge = 1700, lyricsButton = null, analysis: trackAnalysis = null }) {
  const storage = new Map(stored ? [['lyrics-study:settings', JSON.stringify(stored)]] : []);
  const state = { menu: null, bar: null, panel: null, timer: null, seeks: [], requests: [], listeners: {}, caret: null, highlights: 0, timeline: [], observed: [], mutate: null, targets: [], analysisAsked: [] };

  // Spotify's own lyrics button: 'open' (lyrics showing) or 'closed'.
  let nativeButton = null;
  if (lyricsButton) {
    nativeButton = makeElement('button');
    if (lyricsButton === 'open') nativeButton.attributes['aria-pressed'] = 'true';
    nativeButton.click = () => { state.timeline.push('lyrics'); nativeButton.attributes['aria-pressed'] = 'true'; };
  }
  const head = makeElement('head');
  const body = makeElement('body');
  const root = makeElement('html');
  // The part of the page that scrolls: it is what would cut a translation off.
  const scroller = makeElement('div');
  scroller.overflowX = 'auto';
  scroller.rect = { left: 300, top: 0, right: edge, bottom: 900, width: edge - 300, height: 900 };
  scroller.clientWidth = edge - 300;
  const lineTexts = lines.map(([text, start]) => makeLine(scroller, text, start));

  const document = {
    head,
    body,
    documentElement: root,
    getElementById: (id) => head.children.find((node) => node.id === id) || null,
    createElement: makeElement,
    querySelectorAll: () => lineTexts,
    querySelector: () => nativeButton,
    addEventListener(type, fn) { state.listeners[type] = fn; },
    caretRangeFromPoint: () => state.caret,
    // A range over a word covers the pointer wherever it is. A range over a whole
    // line of the fake page is its text, which ends 100 before the end of its column.
    createRange: () => {
      let whole = null;
      return {
        setStart() {},
        setEnd() {},
        selectNodeContents(node) { whole = node; },
        getClientRects: () => (whole
          ? [{ left: whole.getBoundingClientRect().left, right: whole.getBoundingClientRect().right - 100 }]
          : [{ left: 0, right: 2000, top: 0, bottom: 2000, width: 2000, height: 2000 }]),
      };
    },
  };

  // Answers like the endpoint: every line upper-cased after a "T", so a test can tell which
  // text a translation belongs to.
  const fetch = (url) => {
    const query = decodeURIComponent(url.split('&q=')[1]);
    state.requests.push(query);
    state.targets.push(url.match(/&tl=([^&]+)/)[1]);
    const parts = query.split('\n');
    const segments = parts.map((part, index) => ['T ' + part.toUpperCase() + (index < parts.length - 1 ? '\n' : ''), part]);
    return Promise.resolve({ ok: true, json: () => Promise.resolve([segments, null, 'en']) });
  };

  const Spicetify = {
    LocalStorage: { get: (key) => storage.get(key) || null, set: (key, value) => storage.set(key, value) },
    Locale: { getLocale: () => locale },
    Player: { seek: (position) => state.seeks.push(position), data: trackAnalysis ? { item: { uri: 'spotify:track:test' } } : null },
    getAudioData: (uri) => { state.analysisAsked.push(uri); return Promise.resolve(trackAnalysis); },
    PopupModal: { display: ({ content }) => { state.panel = content; state.timeline.push('panel'); } },
    Menu: { Item: function Item(name, checked, onClick) { state.menu = { name, onClick }; this.register = () => {}; } },
    Playbar: { Button: function Button(label, icon, onClick) { this.label = label; this.icon = icon; this.onClick = onClick; this.active = false; this.iconElement = makeElement('span'); state.bar = this; } },
  };

  const sandbox = {
    document,
    fetch,
    navigator: { language: 'en-US' },
    console: { warn() {} },
    getComputedStyle: (node) => ({ overflowX: node.overflowX, backgroundImage: 'none' }),
    setInterval: (fn) => { state.timer = fn; return 1; },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout() {},
    requestAnimationFrame: (fn) => fn(),
    CSS: { highlights: { set() { state.highlights += 1; }, delete() {} } },
    Highlight: function Highlight() {},
    // Records what is watched; "mutate" plays the part of Spotify redrawing a line.
    MutationObserver: function MutationObserver(fn) { state.mutate = fn; this.observe = (node) => state.observed.push(node); },
  };
  sandbox.window = Object.assign(sandbox, { Spicetify, innerWidth: 1900 });
  vm.runInNewContext(source, sandbox);

  // Lets the pending translation requests finish.
  const settle = async () => { for (let turn = 0; turn < 20; turn += 1) await Promise.resolve(); };
  const saved = () => JSON.parse(storage.get('lyrics-study:settings') || 'null');
  const find = (name, value) => descendants(state.panel).find((node) => node.attributes[name] === value);
  // Spotify draws a line anew: a fresh element, with the same text, takes its place.
  const redraw = (index) => { lineTexts[index] = makeLine(scroller, lineTexts[index].textContent, 0); return lineTexts[index]; };
  return { state, head, body, lineTexts, settle, saved, find, redraw, list: scroller };
}

const SONG = [['I walk a lonely road', 10000], ['The only one that I have ever known', 14000], ['♪', 18000]];
const TRANSLATION = 'data-lyrics-study';
const SIDE = 'data-lyrics-study-side';

(async () => {
  // Start-up.
  let app = boot({ lines: SONG });
  check('boot: adds the style with both layouts', app.head.children.length === 1 && app.head.children[0].textContent.includes('::after') && app.head.children[0].textContent.includes(SIDE));
  check('boot: adds the menu item and the bar button', app.state.menu.name === 'Lyrics Study' && app.state.bar.label === 'Lyrics Study');
  check('boot: sends nothing before the lines are checked', app.state.requests.length === 0);

  // The lines get their translations, in one request, and only lines with letters.
  app.state.timer();
  await app.settle();
  check('lines: Spotify in pt-BR translates into Portuguese', same(app.state.targets, ['pt']));
  check('lines: one request with the two lines that have words', same(app.state.requests, ['I walk a lonely road\nThe only one that I have ever known']));
  check('lines: each line gets its own translation', app.lineTexts[0].attributes[TRANSLATION] === 'T I WALK A LONELY ROAD' && app.lineTexts[1].attributes[TRANSLATION] === 'T THE ONLY ONE THAT I HAVE EVER KNOWN');
  check('lines: a line without letters gets none', !(TRANSLATION in app.lineTexts[2].attributes));
  check('lines: below by default', !(SIDE in app.lineTexts[0].attributes));
  app.state.timer();
  await app.settle();
  check('lines: known lines are not asked for again', app.state.requests.length === 1);

  // An element reused for another line must not keep the old translation.
  app.lineTexts[0].textContent = 'Something new';
  app.state.timer();
  check('lines: a changed line drops its old translation at once', !(TRANSLATION in app.lineTexts[0].attributes));
  await app.settle();
  check('lines: and then gets the new one', app.lineTexts[0].attributes[TRANSLATION] === 'T SOMETHING NEW');

  // A line drawn anew (it became the current line) gets its translation back at
  // once, without waiting for the timer.
  check('redraw: the list of lines is watched', app.state.observed.length === 1);
  const fresh = app.redraw(1);
  check('redraw: a new element starts without translation', !(TRANSLATION in fresh.attributes));
  app.state.mutate();
  check('redraw: and has it again as soon as the page changes', fresh.attributes[TRANSLATION] === 'T THE ONLY ONE THAT I HAVE EVER KNOWN');
  check('redraw: nothing is asked for again', app.state.requests.length === 2);

  // The panel.
  app.state.bar.onClick();
  check('panel: opens from the bar button', !!app.state.panel);
  check('panel: layouts are offered as off, below, side by side', same(descendants(app.state.panel).filter((node) => 'data-layout' in node.attributes).map((node) => node.attributes['data-layout']), ['off', 'below', 'side']));
  app.find('data-layout', 'side').fire('click');
  check('panel: side by side is saved', app.saved().layout === 'side');
  const first = app.lineTexts[0].style;
  check('panel: side by side marks the lines, with the room they have', SIDE in app.lineTexts[0].attributes && first.getPropertyValue('--lyrics-study-side') === `${500 + 48}px`);
  check('side: the text ends at 900 and the middle is 1000, so the lines move right by 76', first.getPropertyValue('--lyrics-study-shift') === '-76px' && first.getPropertyValue('--lyrics-study-pull') === '100px');
  check('side: every line moves, the one without translation too', app.lineTexts.every((node) => SIDE in node.attributes && node.style.getPropertyValue('--lyrics-study-shift') === '-76px'));
  check('side: the divider is drawn in the middle of the page', 'data-lyrics-study-list' in app.list.attributes && app.list.style.getPropertyValue('--lyrics-study-divider') === `${1000 - 300}px`);
  app.state.timer();
  check('side: measuring again gives the same, the move is not counted twice', first.getPropertyValue('--lyrics-study-shift') === '-76px' && first.getPropertyValue('--lyrics-study-side') === '548px' && app.list.style.getPropertyValue('--lyrics-study-divider') === '700px');
  app.find('data-size', 'large').fire('click');
  check('panel: the translation size is saved and applied', app.saved().size === 'large' && app.head.children[0].textContent.includes('font-size: 1em'));
  app.find('data-size', 'medium').fire('click');
  check('panel: medium is three quarters of the lyrics', app.head.children[0].textContent.includes('font-size: 0.75em'));
  check('panel: there are three sizes, no more', descendants(app.state.panel).filter((node) => 'data-size' in node.attributes).length === 3);
  const css = () => app.head.children[0].textContent;
  check('align: by default the lyrics are left as Spotify aligns them', !css().includes('.lyrics-lyricsContent-text {') && css().includes('text-align: start'));
  app.find('data-align', 'right').fire('click');
  app.find('data-translationAlign', 'center').fire('click');
  check('align: lyrics and translations are aligned each on its own', app.saved().align === 'right' && app.saved().translationAlign === 'center'
    && css().includes('.lyrics-lyricsContent-text {\n  text-align: end;') && css().includes('display: block;\n  text-align: center;'));
  app.find('data-lyricsSize', 'large').fire('click');
  check('size: the lyrics get their own size, in the same rule as their alignment', app.saved().lyricsSize === 'large'
    && css().includes('.lyrics-lyricsContent-text {\n  font-size: 1.25em;\n  text-align: end;\n}'));
  app.find('data-size', 'large').fire('click');
  check('size: large translations are the size of the lyrics', css().includes('text-align: center;\n  font-size: 1em;'));
  app.find('data-lyricsSize', 'medium').fire('click');
  app.find('data-size', 'medium').fire('click');
  app.find('data-align', 'left').fire('click');
  app.find('data-translationAlign', 'left').fire('click');
  check('size and alignment back to the defaults leave the lyrics untouched', !css().includes('.lyrics-lyricsContent-text {'));

  // Restore defaults asks twice, then puts every setting back.
  app.find('data-layout', 'side').fire('click');
  app.find('data-align', 'center').fire('click');
  app.find('data-action', 'reset').fire('click');
  check('reset: the first click only asks', app.saved().layout === 'side' && app.find('data-action', 'reset').textContent === 'Confirmar?');
  app.find('data-action', 'reset').fire('click');
  check('reset: the second click restores every default', same(app.saved(), defaults) && app.find('data-action', 'reset').textContent === 'Restaurar padrão' && !css().includes('.lyrics-lyricsContent-text {'));
  check('reset: the panel shows the defaults again', app.find('data-layout', 'below').attributes['aria-pressed'] === 'true' && app.find('data-align', 'left').attributes['aria-pressed'] === 'true');
  app.find('data-layout', 'side').fire('click');
  check('panel: no leftover line from the audio analysis probe', !descendants(app.state.panel).some((node) => 'data-probe' in node.attributes));
  app.find('data-layout', 'off').fire('click');
  check('panel: off removes the translations', !(TRANSLATION in app.lineTexts[0].attributes) && !(SIDE in app.lineTexts[0].attributes) && app.lineTexts[0].style.getPropertyValue('--lyrics-study-side') === ''
    && app.lineTexts[0].style.getPropertyValue('--lyrics-study-shift') === '' && app.lineTexts[0].style.getPropertyValue('--lyrics-study-pull') === ''
    && !('data-lyrics-study-list' in app.list.attributes) && app.list.style.getPropertyValue('--lyrics-study-divider') === '');
  app.find('data-layout', 'below').fire('click');
  check('panel: below brings them back', app.lineTexts[0].attributes[TRANSLATION] === 'T SOMETHING NEW');
  const select = descendants(app.state.panel).find((node) => node.tag === 'select');
  check('panel: first language entry follows Spotify', select.children[0].value === '' && select.children[0].textContent.includes('Português'));
  check('panel: every language is offered, sorted by name', select.children.length === core.LANGUAGES.length + 1
    && select.children.slice(2).every((node, index) => select.children[index + 1].textContent.localeCompare(node.textContent) <= 0));
  select.value = 'es';
  select.fire('change');
  await app.settle();
  check('panel: a new language is saved and the lines are asked for again', app.saved().language === 'es' && app.state.requests.length === 3 && app.state.targets[2] === 'es');
  check('button: marked as on while the translations are on', app.state.bar.active === true);
  app.find('data-setting', 'enabled').fire('click');
  check('button: the mark goes when they are switched off', app.state.bar.active === false);
  check('panel: the main switch is saved and clears the page', app.saved().enabled === false && !(TRANSLATION in app.lineTexts[1].attributes));
  check('panel: switched off, no style of the extension is left on the page', app.head.children[0].textContent === '');

  // Opening the panel shows the lyrics first, like Lyrics Color.
  app = boot({ lines: SONG, lyricsButton: 'closed' });
  app.state.menu.onClick();
  check('open: lyrics closed, they are opened before the panel', same(app.state.timeline, ['lyrics', 'panel']));
  app = boot({ lines: SONG, lyricsButton: 'open' });
  app.state.bar.onClick();
  check('open: lyrics showing, the button is left alone', same(app.state.timeline, ['panel']));
  app = boot({ lines: SONG, locale: 'zh-HK', stored: { hover: false } });
  app.state.timer();
  await app.settle();
  check('language: Spotify in zh-HK translates into Traditional Chinese', same(app.state.targets, ['zh-TW']));

  // Side by side needs room.
  app = boot({ lines: SONG, stored: { layout: 'side' }, edge: 1100 });
  app.state.timer();
  await app.settle();
  check('side: without room the translation goes below, and nothing moves', TRANSLATION in app.lineTexts[0].attributes && !(SIDE in app.lineTexts[0].attributes) && !('data-lyrics-study-list' in app.list.attributes));
  app = boot({ lines: SONG, stored: { layout: 'side' }, edge: 1400 });
  app.state.timer();
  await app.settle();
  check('side: on a narrower page the lines move left, and the divider is still in the middle', app.lineTexts[0].style.getPropertyValue('--lyrics-study-shift') === '74px'
    && app.list.style.getPropertyValue('--lyrics-study-divider') === `${850 - 300}px` && app.lineTexts[0].style.getPropertyValue('--lyrics-study-side') === `${500 + 48}px`);

  // Click on a word. The caret is on "lonely" (character 9 of the first line).
  const click = () => {
    const event = { button: 0, clientX: 5, clientY: 5, stopped: false, stopPropagation() { event.stopped = true; }, preventDefault() {} };
    app.state.listeners.click(event);
    return event;
  };
  const caretOn = (index, offset) => ({ startContainer: { nodeType: 3, data: SONG[index][0], parentElement: app.lineTexts[index] }, startOffset: offset });
  app = boot({ lines: SONG });
  app.state.caret = caretOn(0, 10);
  let event = click();
  const expected = core.estimateSeek({ start: 10000, nextStart: 14000, text: SONG[0][0], wordStart: 9 });
  check('click: a word in the middle seeks to its estimate', same(app.state.seeks, [expected]) && expected > 10000 && expected < 14000);
  check('click: and keeps the click from Spotify', event.stopped);
  app.state.caret = caretOn(0, 0);
  event = click();
  check('click: the first word is left to Spotify', app.state.seeks.length === 1 && !event.stopped);
  app.state.caret = null;
  event = click();
  check('click: outside the lyrics is left alone', app.state.seeks.length === 1 && !event.stopped);
  // With Spotify's analysis of the track, the jump lands on a sound near the guess.
  app = boot({ lines: SONG, analysis: { segments: [{ start: expected / 1000 + 0.35, confidence: 0.8 }] } });
  app.state.timer();
  await app.settle();
  check('analysis: asked once, for the track that is playing', same(app.state.analysisAsked, ['spotify:track:test']));
  app.state.timer();
  await app.settle();
  check('analysis: not asked again for the same track', app.state.analysisAsked.length === 1);
  app.state.caret = caretOn(0, 10);
  click();
  check('analysis: the jump lands just before the sound', same(app.state.seeks, [expected + 350 - 60]));
  app = boot({ lines: SONG, stored: { wordSeek: false }, analysis: { segments: [] } });
  app.state.timer();
  await app.settle();
  check('analysis: not asked for while the jump to a word is off', app.state.analysisAsked.length === 0);

  app = boot({ lines: SONG, stored: { wordSeek: false } });
  app.state.caret = caretOn(0, 10);
  event = click();
  check('click: switched off, nothing is intercepted', app.state.seeks.length === 0 && !event.stopped);

  // Hover.
  app = boot({ lines: SONG });
  app.state.caret = caretOn(0, 10);
  app.state.listeners.mousemove({ clientX: 5, clientY: 5 });
  await app.settle();
  const tip = app.body.children[0];
  check('hover: marks the word and shows the box', app.state.highlights === 1 && tip.style.display === 'block');
  check('hover: the box has the word and its translation', tip.children[0].textContent === 'lonely  →  T LONELY' && same(app.state.requests, ['lonely']));
  app.state.caret = null;
  app.state.listeners.mousemove({ clientX: 5, clientY: 5 });
  check('hover: leaving the word hides the box', tip.style.display === 'none');
  // A cut-off word: "'Cause" is looked up as "because".
  app = boot({ lines: [["'Cause she's the only thing", 1000]] });
  app.state.caret = { startContainer: { nodeType: 3, data: "'Cause she's the only thing", parentElement: app.lineTexts[0] }, startOffset: 3 };
  app.state.listeners.mousemove({ clientX: 5, clientY: 5 });
  await app.settle();
  check('hover: a cut-off word is looked up by its full form', same(app.state.requests, ['because']) && app.body.children[0].children[0].textContent === "'Cause (because)  →  T BECAUSE");

  app = boot({ lines: SONG, stored: { hover: false } });
  app.state.caret = caretOn(0, 10);
  app.state.listeners.mousemove({ clientX: 5, clientY: 5 });
  await app.settle();
  check('hover: switched off, nothing is sent', app.state.requests.length === 0);

  // Everything off: no requests at all.
  app = boot({ lines: SONG, stored: { enabled: false } });
  app.state.timer();
  await app.settle();
  check('off: nothing is sent', app.state.requests.length === 0);

  process.exit(failed ? 1 : 0);
})();
