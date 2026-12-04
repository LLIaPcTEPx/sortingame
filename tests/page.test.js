import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { STRINGS, LANGS } from '../js/i18n.js';

const root = new URL('..', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const html = read('index.html');
const css = read('css/style.css');
const app = read('js/app.js');

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);

test('the page shell loads the stylesheet and the application module', () => {
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /<html[^>]+lang="en"/);
  assert.match(html, /<meta[^>]+name="viewport"[^>]+width=device-width/);
  assert.match(html, /<title>[^<]+<\/title>/);
  assert.match(html, /<link[^>]+rel="stylesheet"[^>]+href="css\/style\.css"/);
  assert.match(html, /<script[^>]+type="module"[^>]+src="js\/app\.js"/);
  // module scripts do not run from file://, so the page says so
  assert.match(html, /location\.protocol\s*===\s*'file:'/);
  assert.match(html, /id="module-hint"[^>]*hidden/);
});

test('the page is in English by default', () => {
  // the markup is what a visitor (and a search engine) sees before the script runs
  assert.equal(html.match(/<title>([^<]+)<\/title>/)[1], STRINGS.en.title);
  assert.doesNotMatch(html, /[А-Яа-яЁё]/, 'no Russian left in the markup');
  // the script starts in English too and keeps a language the visitor chose
  assert.match(app, /let lang = initialLang\(S\.lang\)/);
  assert.doesNotMatch(app, /detectLang|navigator\.language/);
  // the button offers the other language
  assert.match(html, /id="btn-lang"[^>]*>RU</);
  assert.equal(STRINGS.en.langButton, 'RU');
  assert.equal(STRINGS.ru.langButton, 'EN');
});

test('ids are unique and every element the script looks up exists', () => {
  assert.equal(new Set(ids).size, ids.length, 'no duplicate ids');
  const wanted = [...app.matchAll(/\$\$?\('#([A-Za-z0-9_-]+)'/g)].map((m) => m[1]);
  assert.ok(wanted.length > 40, 'the script really uses the page');
  for (const id of new Set(wanted)) assert.ok(ids.includes(id), `#${id} exists in index.html`);
  // ids that the script builds from a template
  for (const tab of ['look', 'data', 'battle', 'sound', 'video']) assert.ok(ids.includes(`tab-${tab}`), `#tab-${tab}`);
  for (const key of ['comparisons', 'swaps', 'writes', 'reads', 'ops', 'time']) {
    assert.ok(ids.includes(`st-${key}`), `#st-${key}`);
  }
});

test('the page has a mode switch, a battle setup, element glyphs and a live video preview', () => {
  // one algorithm or a battle, right above the stage
  assert.match(html, /class="mode-bar"[^>]*id="mode-bar"/);
  assert.match(html, /data-mode="solo"/);
  assert.match(html, /data-mode="battle"/);
  // the battle tab: two racers, a swap button, the shared look
  assert.match(html, /id="tab-battle"/);
  assert.match(html, /id="duel-a"/);
  assert.match(html, /id="duel-b"/);
  assert.match(html, /id="btn-swap"/);
  assert.match(html, /id="shapes-battle"/);
  assert.match(html, /id="gradients-battle"/);
  assert.match(html, /id="backgrounds-battle"/);
  assert.doesNotMatch(html, /id="battle"/, 'the old checkbox is gone');
  // what the elements look like
  assert.match(html, /id="glyphs"/);
  // the recording: its speed can be changed while it runs, the frames are shown live
  assert.match(html, /id="video-speed"/);
  assert.match(html, /id="pace"/);
  assert.match(html, /data-pace="auto"/);
  assert.match(html, /data-pace="faster"/);
  assert.match(html, /data-pace="slower"/);
  assert.match(html, /id="video-frame"/);
  assert.match(app, /\$\('#video-frame'\)\.prepend\(canvas\)/);
  assert.match(app, /function setPace\(rate\)/);
});

test('the page shows all operations, lists up to nine racers and has a sound editor', () => {
  // the total of all operations, also in a battle
  assert.match(html, /id="st-ops"/);
  assert.match(html, /class="stats-title"[^>]*data-i18n="allRacers"/);
  assert.match(app, /function stageTotals\(\)/);
  assert.match(app, /total\.ops \+= run\.ops/);
  assert.match(app, /className: key === 'ops' \? 'stat total' : 'stat'/);
  // a battle of up to nine
  assert.match(html, /id="duel-more"/);
  assert.match(html, /id="racer-count"/);
  assert.match(app, /classList\.toggle\('dense', ids\.length >= 5\)/);
  assert.match(app, /max: MAX_RACERS/);
  // a sound of your own: the voice, every operation, the jingle
  for (const id of [
    'synth-wave',
    'synth-scale',
    'synth-octave',
    'synth-attack',
    'synth-dur',
    'synth-low',
    'synth-range',
    'synth-ops',
    'synth-finish-on',
    'jingle',
    'synth-finish-wave',
    'synth-finish-dur',
    'synth-finish-gap',
    'btn-synth-ops',
    'btn-synth-finish',
    'btn-synth-reset',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  assert.match(app, /function renderJingle\(\)/);
  assert.match(app, /function previewSound\(kind\)/);
  assert.match(app, /sound\.setSynth\(S\.synth\)/);
  // the names of the operations are translated
  for (const kind of ['compare', 'swap', 'set', 'read', 'mark']) {
    for (const lang of LANGS) assert.ok(STRINGS[lang][`op_${kind}`], `${lang}: op_${kind}`);
  }
});

test('the Data tab has a shuffle seed, the inversions meter and a list of your own', () => {
  for (const id of [
    'seed',
    'btn-seed-roll',
    'seed-hint',
    'seed-note',
    'inversions',
    'inversions-out',
    'inversions-bar',
    'btn-listen',
    'own-list',
    'own-list-error',
    'list-note',
    'btn-list-apply',
    'btn-list-sample',
    'btn-list-clear',
    'photo-btn',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  // six decimal digits, nothing else
  assert.match(html, /id="seed"[^>]*maxlength="6"[^>]*pattern="\[0-9\]\{6\}"/);
  assert.match(html, /id="seed"[^>]*data-i18n-aria="seed"/);
  assert.match(html, /id="seed"[^>]*aria-describedby="seed-hint"/);
  // the layout is built from the seed, and the list of your own replaces the generated array
  assert.match(app, /makeValues\(n, S\.order, seededRandom\(S\.seed\)\)/);
  assert.match(app, /function setSeed\(value, typing = false\)/);
  assert.match(app, /function listenArray\(\)/);
  assert.match(app, /function applyList\(\)/);
  assert.match(app, /parseList\(\$\('#own-list'\)\.value\)/);
  assert.match(app, /sound\.melody\(values, \{ step, maxNotes: MELODY_NOTES \}\)/);
  assert.match(app, /for \(const node of \$\$\('\[data-i18n-aria\]'\)\)/);
});

test('every translated key used by the page or the script exists in both languages', () => {
  const keys = new Set();
  for (const m of html.matchAll(/data-i18n(?:-title|-aria)?="([^"]+)"/g)) keys.add(m[1]);
  for (const m of app.matchAll(/\bt\('([A-Za-z0-9_]+)'/g)) keys.add(m[1]);
  assert.ok(keys.size > 50);
  for (const key of keys) {
    for (const lang of LANGS) assert.ok(STRINGS[lang][key], `${lang}: ${key}`);
  }
});

test('every class used in the page or built by the script is styled', () => {
  const styled = new Set([...css.matchAll(/\.([A-Za-z][\w-]*)/g)].map((m) => m[1]));
  const used = new Set();
  const add = (list) => list.split(/\s+/).forEach((c) => c && used.add(c));
  for (const m of html.matchAll(/\bclass="([^"]+)"/g)) add(m[1]);
  for (const m of app.matchAll(/\bclass="([^"`]+)"/g)) add(m[1]);
  for (const m of app.matchAll(/className\s*=\s*'([^']+)'/g)) add(m[1]);
  for (const m of app.matchAll(/classList\.(?:add|remove|toggle|contains)\('([^']+)'/g)) used.add(m[1]);
  assert.ok(used.size > 40);
  for (const c of used) assert.ok(styled.has(c), `.${c} is styled`);
});

test('the stylesheet is responsive and keeps the stage inside the viewport', () => {
  assert.match(css, /@media\s*\(max-width:\s*1180px\)/);
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /@media\s*\(max-width:\s*520px\)/);
  assert.match(css, /\.stage\s*\{[^}]*container-type:\s*inline-size/s);
  assert.match(css, /box-sizing:\s*border-box/);
  // the canvas never grows taller than the window
  assert.match(css, /\.racer-canvas\s*\{[^}]*max-height:[^;}]*100vh/s);
});
