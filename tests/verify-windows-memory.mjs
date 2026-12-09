/* Executes the shared popup bootstrap with synthetic DOM and transport only. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = new TextDecoder('utf-8', { fatal: true }).decode(
  await readFile(new URL('../desktop/patch/setup.rs', import.meta.url))).replace(/\r\n/g, '\n');
const marker = 'const POPUP_BOOTSTRAP: &str = r#"';
const start = source.indexOf(marker) + marker.length;
const end = source.indexOf('"#;', start);
assert.ok(start >= marker.length && end > start, 'Production popup bootstrap is available');
const bootstrap = source.slice(start, end);

function fixture() {
  const elements = new Map();
  const frames = new Map();
  const timers = new Map();
  const requests = [];
  let sequence = 0;
  function element(id = '') {
    let text = '', html = '';
    const node = {
      id, children: [], style: { setProperty() {} }, dataset: {},
      setAttribute() {}, removeAttribute() {}, addEventListener() {},
      appendChild(child) { node.children.push(child); child.parentNode = node; return child; },
      querySelector(selector) { return html.includes('class="ph"') && selector.includes('.ph') ? {} : null; },
      get textContent() { return text + node.children.map(child => child.textContent).join(''); },
      set textContent(value) { text = String(value); html = ''; node.children = []; },
      get innerHTML() { return html; },
      set innerHTML(value) { html = String(value); text = ''; node.children = []; },
    };
    return node;
  }
  for (const id of ['out', 'meta', 'badge', 'copy', 'popup-background', 'card-frame']) {
    elements.set(id, element(id));
  }
  const root = element();
  const window = {
    ItLiquidGlass: { attach() {} },
    ItTranslationStream: { request(_url, _payload, options) {
      let resolve;
      const promise = new Promise(done => { resolve = done; });
      requests.push({ options, resolve });
      return promise;
    } },
  };
  const context = vm.createContext({
    window, AbortController,
    document: {
      documentElement: root,
      getElementById: id => elements.get(id),
      addEventListener() {},
      createTextNode: text => ({ textContent: text }),
      createElement: () => element(),
    },
    requestAnimationFrame: callback => { const id = ++sequence; frames.set(id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
    setTimeout: callback => { const id = ++sequence; timers.set(id, callback); return id; },
    clearTimeout: id => timers.delete(id),
  });
  vm.runInContext(bootstrap, context);
  return { window, requests, elements, frames, timers, root,
    replayBootstrap: () => vm.runInContext(bootstrap, context) };
}
const settle = async () => { for (let index = 0; index < 6; index++) await Promise.resolve(); };

{
  const test = fixture();
  const payload = { id: 1, phase: 'ready', text: 'Synthetic source '.repeat(10000), target: 'en' };
  test.window.__itPopupPayload = payload;
  test.window.__popupApply(payload);
  test.requests[0].resolve({ text: 'Synthetic completed translation '.repeat(10000) });
  await settle();
  assert.ok(test.elements.get('out').textContent.length > 100000);
  assert.equal(test.elements.get('copy').disabled, false);
  test.window.__popupDismiss();
  for (const id of ['out', 'meta', 'badge']) {
    assert.equal(test.elements.get(id).textContent.length, 0, `Dismiss releases retained ${id} text`);
    assert.equal(test.elements.get(id).children.length, 0, `Dismiss releases retained ${id} nodes`);
  }
  assert.equal(test.window.__itPopupPayload, null, 'Dismiss releases the bootstrap source payload');
  assert.equal(test.elements.get('copy').disabled, true);
  assert.equal(test.requests[0].options.signal.aborted, true);
  test.replayBootstrap();
  test.window.__popupApply(payload);
  assert.equal(test.requests.length, 1, 'Replaying an old generation cannot restart its dismissed request');
  assert.equal(test.elements.get('out').textContent, '');
}

{
  const test = fixture();
  test.window.__popupApply({ id: 1, phase: 'ready', text: 'Synthetic first source', target: 'en' });
  test.requests[0].options.onDelta('Synthetic queued translation '.repeat(10000));
  assert.equal(test.frames.size, 1);
  test.window.__popupDismiss();
  assert.equal(test.frames.size, 0, 'Dismiss cancels the frame holding queued output');
  test.requests[0].resolve({ text: 'Obsolete completed translation' });
  await settle();
  assert.equal(test.elements.get('out').textContent, '', 'Late completion cannot restore dismissed text');
  test.window.__popupApply({ id: 2, phase: 'pending' });
  test.window.__popupApply({ id: 2, phase: 'ready', text: 'Synthetic second source', target: 'en' });
  assert.equal(test.requests.length, 2, 'A new generation can reuse the prepared popup');
  test.requests[1].resolve({ text: 'New completed translation' });
  await settle();
  assert.equal(test.elements.get('out').textContent, 'New completed translation');
  assert.equal(test.elements.get('copy').disabled, false);
}

console.log('Popup memory lifecycle checks passed: dismissed text, payload and queued output are released.');

const forward = source.slice(source.indexOf('fn read_clipboard_for_translation('),
  source.indexOf('\n#[tauri::command]\npub fn it_get_settings()'));
assert.match(forward, /serde_json::to_writer\(&mut script, &content\)/,
  'The payload is serialized directly into the final script allocation');
assert.doesNotMatch(forward, /content\.to_string\(\)/, 'No full temporary JSON string is retained');
assert.match(forward, /drop\(content\)/, 'The native content is released before scheduling script delivery');
const prefixMatch = forward.match(/script\.extend_from_slice\(\s*b"([\s\S]*?)"\s*\);/);
const suffixMatch = forward.match(/script\.extend_from_slice\(format!\("([^"]*)"\)\.as_bytes\(\)\);/);
assert.ok(prefixMatch && suffixMatch, 'The production clipboard delivery wrapper is extractable');
const prefix = prefixMatch[1].replace(/\\\n\s*/g, '');
const suffix = suffixMatch[1].replace('{id}', '7');
const content = { text: 'Synthetic \\ path\n"quotes" 中文', image: 'data:image/png;base64,c3ludGhldGlj' };
const script = prefix + JSON.stringify(content) + suffix;
{
  const delivered = [];
  const context = vm.createContext({ window: { __itTranslateClipboard: (payload, id) => delivered.push({ payload, id }) } });
  vm.runInContext(script, context);
  assert.deepEqual(JSON.parse(JSON.stringify(delivered)), [{ payload: content, id: 7 }]);
  context.window.__itClipboardTranslationAccepted = '7';
  vm.runInContext(script, context);
  assert.equal(delivered.length, 1, 'Retry delivery still respects the accepted marker');
}
{
  const context = vm.createContext({ window: {} });
  vm.runInContext(script, context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.window.__itPendingSelection)),
    { ...content, id: 7, kind: 'clipboard' }, 'An uninitialized main window retains its normal deferred delivery');
}
console.log('Clipboard memory delivery checks passed: direct JSON encoding preserves escaping and request ownership.');
