/* Synthetic preferences only; snapshots must not serialize large image strings. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = new TextDecoder('utf-8', { fatal: true }).decode(
  await readFile(new URL('../web/app.js', import.meta.url))).replace(/\r\n/g, '\n');
const start = source.indexOf('  function copyObject(');
const end = source.indexOf('  function enumValue(', start);
assert.ok(start >= 0 && end > start, 'Production settings snapshot helpers are present');
let serializations = 0;
const context = vm.createContext({
  JSON: {
    parse(value) { serializations++; return JSON.parse(value); },
    stringify(value) { serializations++; return JSON.stringify(value); },
  },
});
vm.runInContext(source.slice(start, end), context);
const image = 'data:image/png;base64,' + 'c3ludGhldGlj'.repeat(400000);
const original = {
  preferences: {
    background: { data: image, opacity: 34 }, popup: { backgroundData: image },
    appearance: { mode: 'light', ambientLight: true },
  },
  models: ['synthetic-model', { enabled: false }], nullable: null,
};
const snapshot = context.copyObject(original);
assert.equal(snapshot.preferences.background.data, image);
assert.equal(snapshot.preferences.popup.backgroundData, image);
assert.equal(serializations, 0, 'Copying preferences does not encode or parse either full-size image');
assert.notEqual(snapshot, original);
assert.notEqual(snapshot.preferences, original.preferences);
assert.notEqual(snapshot.models, original.models);
snapshot.preferences.appearance.mode = 'dark';
snapshot.models[1].enabled = true;
assert.equal(original.preferences.appearance.mode, 'light', 'Editing a snapshot preserves the live preferences');
assert.equal(original.models[1].enabled, false, 'Nested array entries are independent');
original.preferences.background.opacity = 52;
assert.equal(snapshot.preferences.background.opacity, 34, 'Later live edits preserve the pending write');
assert.equal(snapshot.nullable, null);
for (const value of [null, '', 'synthetic', 0, 34, false, true]) {
  assert.equal(context.copyObject(value), value, 'Primitive preference values remain unchanged');
}

const special = JSON.parse('{"__proto__":{"synthetic":true},"constructor":"safe"}');
const copiedSpecial = context.copyObject(special);
assert.equal(Object.hasOwn(copiedSpecial, '__proto__'), true, 'JSON keys remain own data properties');
assert.equal(copiedSpecial.__proto__.synthetic, true);
assert.equal(copiedSpecial.synthetic, undefined, 'Copying a key cannot change the object prototype');

assert.equal(typeof context.settingsEqual, 'function', 'Production settings comparison is present');
const saved = context.copyObject(original);
assert.equal(context.settingsEqual(original, saved), true, 'An unchanged snapshot compares equal');
saved.preferences.background.opacity++;
assert.equal(context.settingsEqual(original, saved), false, 'A visible setting change requires persistence');
saved.preferences.background.opacity--;
assert.equal(context.settingsEqual(original, saved), true, 'Returning to the pending value can reuse its write');
saved.preferences.popup.backgroundData = image + 'changed';
assert.equal(context.settingsEqual(original, saved), false, 'Image replacement requires persistence');
for (const [left, right] of [[null, {}], [[], {}], [{ a: 1 }, { b: 1 }], [[1], [1, 2]], [true, false]]) {
  assert.equal(context.settingsEqual(left, right), false, 'Different shapes and values never deduplicate');
}
assert.equal(serializations, 0, 'Snapshot comparison does not serialize image strings');
console.log('Settings memory checks passed: independent snapshots and comparisons without image serialization.');
