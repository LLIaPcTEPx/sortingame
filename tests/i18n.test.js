import test from 'node:test';
import assert from 'node:assert/strict';

import { LANGS, STRINGS, DEFAULT_LANG, initialLang, makeT, orderName, localName } from '../js/i18n.js';
import { ORDERS, CATEGORIES } from '../js/algorithms.js';

test('both languages define exactly the same keys', () => {
  assert.deepEqual(LANGS, ['ru', 'en']);
  assert.deepEqual(Object.keys(STRINGS.ru).sort(), Object.keys(STRINGS.en).sort());
  for (const lang of LANGS) {
    for (const [key, value] of Object.entries(STRINGS[lang])) {
      assert.equal(typeof value, 'string');
      assert.ok(value.trim().length > 0, `${lang}.${key} is not empty`);
    }
  }
  assert.notEqual(STRINGS.ru.tagline, STRINGS.en.tagline, 'the languages really differ');
});

test('names for every starting order and every category', () => {
  assert.ok(ORDERS.length >= 9);
  for (const lang of LANGS) {
    for (const order of ORDERS) assert.ok(STRINGS[lang][`order_${order}`], `${lang}: order_${order}`);
    for (const cat of CATEGORIES) assert.ok(STRINGS[lang][`cat_${cat}`], `${lang}: cat_${cat}`);
  }
});

test('every mistake a list of your own can be refused with has its text', () => {
  for (const error of ['empty', 'number', 'count', 'same']) {
    for (const lang of LANGS) assert.ok(STRINGS[lang][`listError_${error}`], `${lang}: listError_${error}`);
  }
  assert.equal(makeT('ru')('listError_number', { token: 'x' }), 'Не удалось прочитать число «x»');
  assert.equal(makeT('en')('listError_number', { token: 'x' }), 'Could not read the number “x”');
  assert.equal(makeT('en')('listActive', { n: 12 }), 'Your numbers are in use: 12 values.');
});

test('placeholders are the same in both languages', () => {
  const placeholders = (s) =>
    [...s.matchAll(/\{(\w+)\}/g)]
      .map((m) => m[1])
      .sort()
      .join(',');
  for (const key of Object.keys(STRINGS.en)) {
    assert.equal(placeholders(STRINGS.ru[key]), placeholders(STRINGS.en[key]), key);
  }
  assert.equal(placeholders(STRINGS.en.capped), 'n');
  assert.equal(placeholders(STRINGS.ru.photoSquare), 'n');
});

test('the interface starts in English until another language is chosen', () => {
  assert.equal(DEFAULT_LANG, 'en');
  assert.equal(initialLang(null), 'en', 'nothing stored yet');
  assert.equal(initialLang(undefined), 'en');
  assert.equal(initialLang(''), 'en');
  assert.equal(initialLang('ru'), 'ru', 'the stored choice wins');
  assert.equal(initialLang('en'), 'en');
  assert.equal(initialLang('de'), 'en', 'a language we do not have falls back to English');
  assert.equal(initialLang(42), 'en');
  for (const lang of LANGS) assert.equal(initialLang(lang), lang);
});

test('makeT translates, substitutes and falls back', () => {
  const ru = makeT('ru');
  const en = makeT('en');
  assert.equal(ru('play'), 'Пуск');
  assert.equal(en('play'), 'Play');
  assert.equal(ru('capped', { n: 8 }), 'Для этого алгоритма максимум — 8 элементов');
  assert.equal(en('capped', { n: 8 }), 'This algorithm is capped at 8 elements');
  assert.equal(en('capped'), 'This algorithm is capped at {n} elements', 'no variables, no substitution');
  assert.equal(en('capped', { other: 1 }), 'This algorithm is capped at {n} elements', 'unknown variable stays');
  assert.equal(ru('nope'), 'nope', 'unknown key returns itself');
  assert.equal(makeT('de')('play'), 'Play', 'unknown language falls back to English');
  assert.equal(makeT(undefined)('play'), 'Play');
});

test('orderName and localName', () => {
  assert.equal(orderName('shuffle', 'ru'), 'Случайный');
  assert.equal(orderName('shuffle', 'en'), 'Shuffle');
  assert.equal(orderName('sawtooth', 'en'), 'Sawtooth');
  assert.equal(orderName('nope', 'ru'), 'nope');
  assert.equal(orderName('shuffle', 'de'), 'Shuffle');

  assert.equal(localName({ name: { ru: 'Колесо', en: 'Wheel' } }, 'ru'), 'Колесо');
  assert.equal(localName({ name: { ru: 'Колесо', en: 'Wheel' } }, 'en'), 'Wheel');
  assert.equal(localName({ name: { en: 'Wheel' } }, 'ru'), 'Wheel', 'falls back to English');
  assert.equal(localName({ name: { ru: 'Колесо' } }, 'en'), '', 'no silent empty fallback to Russian');
  assert.equal(localName(null, 'ru'), '');
  assert.equal(localName({}, 'ru'), '');
});
