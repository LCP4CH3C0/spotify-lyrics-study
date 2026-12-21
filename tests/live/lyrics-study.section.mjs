// Live checks of Lyrics Study, run by harness.mjs (see live.test.mjs).

const STUDY = 'M1.2 3.4h7.2';

export default {
    name: 'Lyrics Study',
    storage: ['lyrics-study:settings'],
    // Known settings for the test: on, translated into Portuguese, below the line,
    // hover and word jump on. The harness writes the user's own back at the end.
    async prepare(t) {
        await t.js(() => Spicetify.LocalStorage.set('lyrics-study:settings', JSON.stringify({ enabled: true, language: 'pt', layout: 'below', hover: true, wordSeek: true })));
    },
    async run(t) {
        const { js, wait, check } = t;
        const loaded = await js((m) => !!window.__live.barButton(m), STUDY);
        check('Lyrics Study loaded (button in the bottom bar)', loaded);
        if (!loaded) return;

        await js(() => window.__live.showLyrics());
        const translated = await js(async () => {
            for (let i = 0; i < 40; i += 1) {
                const lines = window.__live.lines().filter((l) => /\p{L}/u.test(l.textContent));
                const done = lines.filter((l) => (l.getAttribute('data-lyrics-study') || '').trim() && l.getAttribute('data-lyrics-study') !== l.textContent);
                if (lines.length && done.length >= lines.length * 0.8) return { lines: lines.length, done: done.length, sample: [lines[5]?.textContent, lines[5]?.getAttribute('data-lyrics-study')] };
                await new Promise((r) => setTimeout(r, 250));
            }
            const lines = window.__live.lines();
            return { lines: lines.length, done: lines.filter((l) => l.getAttribute('data-lyrics-study')).length, sample: [] };
        });
        check('Line translations on screen (80% of the lines or more)', translated.lines > 0 && translated.done >= translated.lines * 0.8,
            `${translated.done}/${translated.lines}; "${translated.sample[0]}" -> "${translated.sample[1]}"`);
        await t.shot('lyrics-study-lines');

        // Pause and wait until the lyrics stop scrolling to the current line.
        await js(() => Spicetify.Player.pause());
        await js(async () => {
            let last = null;
            for (let i = 0; i < 40; i += 1) {
                const top = window.__live.lines()[0]?.getBoundingClientRect().top;
                if (last !== null && Math.abs(top - last) < 0.5) return;
                last = top;
                await new Promise((r) => setTimeout(r, 250));
            }
        });
        // The third word of a line with four words or more, in the middle of the screen.
        const findTarget = () => js(() => {
            const nodes = window.__live.lines();
            const middle = window.__live.visibleLines().filter((l) => { const r = l.getBoundingClientRect(); return r.top > innerHeight * 0.3 && r.bottom < innerHeight * 0.75; });
            for (const line of middle) {
                const text = line.firstChild;
                if (!text || text.nodeType !== 3 || text.data.split(/\s+/).length < 4) continue;
                const p = window.__live.props(line);
                if (!p) continue;
                const word = [...text.data.matchAll(/[\p{L}'’]+/gu)][2];
                const range = document.createRange();
                range.setStart(text, word.index);
                range.setEnd(text, word.index + word[0].length);
                const box = range.getClientRects()[0];
                let next = Infinity;
                for (let i = nodes.indexOf(line) + 1; i < nodes.length; i += 1) { const q = window.__live.props(nodes[i]); if (q && q.start > p.start) { next = q.start; break; } }
                return { word: word[0], line: text.data, start: p.start, next, x: box.left + box.width / 2, y: box.top + box.height / 2 };
            }
            return null;
        });
        const target = await findTarget();
        check('A visible line to test hover and click on', !!target, target ? `"${target.word}" in "${target.line}"` : '');
        if (target) {
            await t.mouse('mouseMoved', target.x - 40, target.y + 200);
            await t.mouse('mouseMoved', target.x, target.y);
            const tip = await js(async () => {
                for (let i = 0; i < 30; i += 1) {
                    const box = [...document.body.children].find((d) => d.tagName === 'DIV' && d.style.position === 'fixed' && d.style.zIndex === '9999');
                    if (box && box.style.display === 'block' && box.textContent.includes('→')) return box.textContent;
                    await new Promise((r) => setTimeout(r, 200));
                }
                return '';
            });
            check('Hover on a word shows its translation', tip.includes('→'), tip.slice(0, 120));
            await t.shot('lyrics-study-hover');

            // Something opens over the lyrics while the pointer rests (here a Spicetify
            // popup, as the panels of the extensions are): the box must go.
            const covered = await js(async () => {
                Spicetify.PopupModal.display({ title: 'Lyrics Study test', content: 'Covering the lyrics.' });
                await new Promise((r) => setTimeout(r, 1200));
                const box = [...document.body.children].find((d) => d.tagName === 'DIV' && d.style.position === 'fixed' && d.style.zIndex === '9999');
                const shown = !!box && box.style.display === 'block';
                window.__live.closeModal();
                return shown;
            });
            check('The word box goes when something covers the lyrics', !covered);

            const now = (await findTarget()) || target;
            await t.click(now.x, now.y);
            await wait(1200);
            const position = await js(() => Spicetify.Player.getProgress());
            check('Click on the third word jumps inside the line, past its start', position > now.start + 150 && position < Math.min(now.next, now.start + 15000),
                `"${now.word}": line ${now.start}-${now.next} ms, jumped to ${position} ms`);
            // Move away, so the box does not stay over what comes next.
            await t.mouse('mouseMoved', 5, 5);
        }

        // Word timing from Spotify: is there any for this track? (see docs/LYRICS-STUDY.md)
        const timing = await js(async (uri) => {
            const id = uri.split(':').pop();
            const r = await Spicetify.CosmosAsync.get(`https://spclient.wg.spotify.com/color-lyrics/v2/track/${id}?format=json&vocalRemoval=false&market=from_token`);
            const lines = r?.lyrics?.lines || [];
            return { syncType: r?.lyrics?.syncType, provider: r?.lyrics?.provider, withSyllables: lines.filter((l) => l.syllables && l.syllables.length).length, lines: lines.length };
        }, t.TRACK);
        t.info('Word timing in color-lyrics/v2', `${timing.syncType} from ${timing.provider}; ${timing.withSyllables}/${timing.lines} lines with syllables`);
    },
};
