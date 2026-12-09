/* Exercise production image preparation with synthetic files and DOM resources. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = new TextDecoder('utf-8', { fatal: true }).decode(
  await readFile(new URL('../web/app.js', import.meta.url))).replace(/\r\n/g, '\n');
function section(from, to) {
  const start = source.indexOf(from), end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}
const prepareSource = section('  function shrinkImage(', '  /* ---------------- 3.');
const pickSource = section('    pickImage: function (onPicked, purpose) {', '\n    /* 背景图')
  .trim().replace(/^pickImage: /, '').replace(/,$/, '');

function preparation({ drawFails = false, encodeFails = false, objectUrls = true,
  sourceFails = false, readThrows = false, urlThrows = false } = {}) {
  const images = [], canvases = [], urls = new Set(), revoked = [], readers = [], operations = [], errors = [];
  const context = vm.createContext({
    Image: class {
      constructor() { this.width = 4000; this.height = 2000; images.push(this); }
      get src() { return this.source || ''; }
      set src(value) { if (value && sourceFails) throw new Error('synthetic source failure'); this.source = value; }
      removeAttribute(name) { assert.equal(name, 'src'); this.source = ''; }
    },
    URL: objectUrls ? {
      createObjectURL(file) { if (urlThrows) throw new Error('synthetic URL failure'); assert.equal(file.kind, 'synthetic-file'); const url = 'blob:test-' + urls.size; urls.add(url); return url; },
      revokeObjectURL(url) { assert.ok(urls.delete(url), 'An object URL is revoked exactly once'); revoked.push(url); }
    } : {},
    FileReader: class {
      constructor() { readers.push(this); }
      readAsDataURL(file) { this.file = file; if (readThrows) throw new Error('synthetic read failure'); }
    },
    document: { createElement(type) {
      assert.equal(type, 'canvas');
      const canvas = { getContext: () => ({
        set fillStyle(value) { operations.push(['fillStyle', value]); },
        fillRect: (...args) => operations.push(['fillRect', ...args]),
        drawImage() { if (drawFails) throw new Error('synthetic draw failure'); operations.push(['drawImage']); }
      }), toDataURL(type, quality) {
        if (encodeFails) throw new Error('synthetic encode failure');
        operations.push(['encode', type, quality]);
        return 'data:image/jpeg;base64,cHJlcGFyZWQ=';
      } };
      canvases.push(canvas);
      return canvas;
    } },
    toast: message => errors.push(message)
  });
  vm.runInContext(prepareSource, context);
  return { prepare: context.shrinkImage, images, canvases, urls, revoked, readers, operations, errors };
}

{
  const test = preparation(), results = [];
  test.prepare({ kind: 'synthetic-file' }, value => {
    assert.equal(test.urls.size, 0, 'Object URL is released before delivering the prepared image');
    assert.equal(test.images[0].src, '', 'Decoded source is detached before delivery');
    assert.equal(test.canvases[0].width * test.canvases[0].height, 1, 'Canvas backing store is released before delivery');
    results.push(value);
  });
  assert.equal(test.readers.length, 0, 'A normal file import does not allocate original-image base64');
  assert.equal(test.urls.size, 1);
  const image = test.images[0], staleLoad = image.onload;
  image.onload();
  assert.equal(image.onload, null);
  assert.equal(image.onerror, null);
  staleLoad();
  assert.deepEqual(results, ['data:image/jpeg;base64,cHJlcGFyZWQ='], 'Delayed duplicate callbacks do not deliver twice');
  assert.deepEqual(test.operations, [['fillStyle', '#FFFFFF'], ['fillRect', 0, 0, 1600, 800],
    ['drawImage'], ['encode', 'image/jpeg', 0.85]], 'Resolution, white background and JPEG quality stay unchanged');
}

for (const failure of ['decode', 'dimensions', 'draw', 'encode']) {
  const test = preparation({ drawFails: failure === 'draw', encodeFails: failure === 'encode' });
  let failures = 0;
  test.prepare({ kind: 'synthetic-file' }, () => assert.fail('Failed strict import cannot succeed'), () => { failures++; });
  const image = test.images[0];
  if (failure === 'decode') image.onerror();
  else { if (failure === 'dimensions') image.width = 0; image.onload(); }
  assert.equal(failures, 1, failure);
  assert.equal(test.urls.size, 0, failure + ': object URL is released');
  assert.equal(image.src, '', failure + ': source pixels are detached');
  assert.equal(image.onload, null);
  assert.equal(image.onerror, null);
  assert.equal(test.readers.length, 0, failure + ': strict failures do not read original-image base64');
  for (const canvas of test.canvases) assert.equal(canvas.width * canvas.height, 1, failure + ': canvas backing store is released');
}

{
  const test = preparation(), results = [];
  test.prepare({ kind: 'synthetic-file' }, value => results.push(value));
  test.images[0].onerror();
  assert.equal(test.urls.size, 0, 'Failed decode releases its URL before legacy fallback');
  assert.equal(test.readers.length, 1, 'Legacy fallback reads original bytes only after decoding fails');
  const reader = test.readers[0];
  reader.onload({ target: { result: 'data:image/png;base64,bGVnYWN5' } });
  assert.deepEqual(results, ['data:image/png;base64,bGVnYWN5']);
  assert.equal(reader.onload, null);
  assert.equal(reader.onerror, null);
}

{
  const test = preparation({ objectUrls: false }), results = [];
  test.prepare({ kind: 'synthetic-file' }, value => results.push(value));
  assert.equal(test.readers.length, 1, 'Old engines retain FileReader compatibility');
  test.readers[0].onload({ target: { result: 'data:image/png;base64,bGVnYWN5' } });
  test.images[0].onload();
  assert.deepEqual(results, ['data:image/jpeg;base64,cHJlcGFyZWQ=']);
}

for (const options of [{ sourceFails: true }, { objectUrls: false, sourceFails: true }]) {
  const test = preparation(options);
  let failures = 0;
  test.prepare({ kind: 'synthetic-file' }, () => assert.fail('Source assignment failure cannot succeed'), () => { failures++; });
  if (options.objectUrls === false) {
    test.readers[0].onload({ target: { result: 'data:image/png;base64,c291cmNl' } });
  }
  assert.equal(failures, 1, 'Source assignment failures are reported');
  assert.equal(test.urls.size, 0, 'Source assignment failure releases its object URL');
  assert.equal(test.images[0].onload, null);
  assert.equal(test.images[0].onerror, null);
  for (const reader of test.readers) {
    assert.equal(reader.onload, null);
    assert.equal(reader.onerror, null);
  }
}

for (const options of [{ objectUrls: false }, { objectUrls: false, readThrows: true }]) {
  const test = preparation(options), results = [];
  test.prepare({ kind: 'synthetic-file' }, value => results.push(value));
  if (!options.readThrows) test.readers[0].onerror();
  assert.deepEqual(results, [], 'A failed FileReader never delivers a Blob as an image');
  assert.equal(test.errors.length, 1, 'A legacy import reports a read failure once');
  assert.equal(test.readers.length, 1, 'A failed FileReader is not retried');
  assert.equal(test.readers[0].onload, null);
  assert.equal(test.readers[0].onerror, null);
  assert.equal(test.images[0].onload, null);
  assert.equal(test.images[0].onerror, null);
}

{
  const test = preparation({ urlThrows: true }), results = [];
  test.prepare({ kind: 'synthetic-file' }, value => results.push(value));
  assert.equal(test.readers.length, 1, 'Rejected object URLs use the legacy decoding path');
  test.readers[0].onload({ target: { result: 'data:image/png;base64,c291cmNl' } });
  test.images[0].onload();
  assert.deepEqual(results, ['data:image/jpeg;base64,cHJlcGFyZWQ=']);
}

function picker() {
  const attached = new Set(), inputs = [], decodes = [];
  const context = vm.createContext({
    window: {}, Bridge: { isAndroid: false }, desktopImageInput: null,
    document: { body: { appendChild(input) { attached.add(input); } }, createElement() {
      const input = { style: {}, value: '', files: [],
        addEventListener(type, handler) { this['on' + type] = handler; },
        click() {}, remove() { attached.delete(this); } };
      inputs.push(input); return input;
    } },
    shrinkImage: (file, callback) => decodes.push({ file, callback }),
    FileReader: class { constructor() { assert.fail('Picker should decode the File directly'); } },
    toast() {}
  });
  vm.runInContext(`Bridge.pickImage = ${pickSource};`, context);
  return { pick: callback => context.Bridge.pickImage(callback), attached, inputs, decodes };
}

{
  const test = picker();
  for (let index = 0; index < 100; index++) {
    test.pick(() => {});
    const input = test.inputs.at(-1);
    assert.equal(test.attached.size, 1);
    if (input.oncancel) input.oncancel();
  }
  assert.equal(test.attached.size, 0, 'Repeated cancellation leaves no hidden file inputs');
  for (const input of test.inputs) {
    assert.equal(input.onchange, null, 'Cancelled inputs release their callbacks');
    assert.equal(input.oncancel, null);
  }
}

{
  const test = picker(), results = [];
  for (let index = 0; index < 100; index++) test.pick(value => results.push(value));
  assert.equal(test.attached.size, 1, 'Engines without cancel events retain at most one reusable input');
  const input = test.inputs.at(-1), file = { kind: 'synthetic-file' };
  input.files = [file]; input.onchange();
  assert.equal(test.attached.size, 0);
  assert.equal(input.value, '');
  assert.equal(input.onchange, null);
  assert.equal(input.oncancel, null);
  assert.equal(test.decodes[0].file, file, 'Selected file goes directly to bounded image preparation');
  test.decodes[0].callback('synthetic-prepared-image');
  assert.deepEqual(results, ['synthetic-prepared-image']);
}

console.log('Image memory checks passed: bounded picker DOM, direct Blob decode and released source/canvas/URL resources.');
