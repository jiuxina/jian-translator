/* Real pane handlers with synthetic DOM, network and file reader callbacks. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const source = new TextDecoder('utf-8', { fatal: true }).decode(
  await readFile(new URL('../web/app.js', import.meta.url))).replace(/\r\n/g, '\n');
function section(from, to) { return source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from))); }
const helpers = source.includes('  /* ---------------- Translation tasks')
  ? section('  /* ---------------- Translation tasks', '  function runText()') : '';
function fixture(initialWindow = {}, options = {}) {
  const elements = new Map(), handlers = new Map(), pending = [], readers = [], copied = [], decodes = [], notices = [];
  const keyboardEvents = [];
  const browserWindow = { matchMedia: () => ({ matches: !!options.mobile }), ...initialWindow };
  if (options.android) browserWindow.NativeBridge = options.nativeBridge || {
    hideKeyboard() { keyboardEvents.push('native-hide'); },
  };
  const el = (id) => {
    if (!elements.has(id)) elements.set(id, { id, value: '', textContent: '', dataset: {}, style: {}, hidden: false,
      classList: { add() {}, remove() {}, toggle() {} }, click() {} });
    return elements.get(id);
  };
  const context = vm.createContext({ window: browserWindow, state: { model: { text: 'text', doc: 'doc', syllable: 'syl' },
    src: 'auto', tgt: 'zh', image: null, running: false, controller: null },
    document: { activeElement: null, createElement: () => ({ remove() {} }), body: { appendChild() {} },
      documentElement: { classList: { remove() {} } } },
    performance, AbortController, MAX_SRC: 8000, imageSeq: 0, imageImportRevision: 0, docEditRevision: 0, docImportSequence: 0,
    nativeImagePickPrefix: 'test', nativeImagePickSequence: 0,
    $: el, on: (target, type, handler) => handlers.set(target.id + ':' + type, handler),
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    readPendingTransfer: () => null, writePendingTransfer() {}, removePendingTransfer() {},
    Bridge: { isMac: false, isAndroid: !!options.android, isDesktop: !!options.desktop },
    setTimeout: (fn) => { fn(); return 0; }, clearTimeout() {},
    toast: message => notices.push(message), switchTab() {}, refreshCount() {}, fmtSeconds: () => '1s',
    stopTaskDockMotion() {}, setBusy: (button, busy) => { button.disabled = busy; },
    setImage: (value) => { context.state.image = value; context.imageSeq++; context.imageImportRevision++; },
    shrinkImage: (image, done, fail) => decodes.push({ image, done, fail }),
    outText: (element, text) => { element.textContent = text; }, copyText: (text) => copied.push(text),
    startWriter: (out) => {
      keyboardEvents.push('writer');
      return { closed: false, push(text) { if (!this.closed) out.textContent += text; },
        commit(text) { if (!this.closed) out.textContent = text; }, stop() { this.closed = true; } };
    },
    stopActiveWriter() {}, basePayload: (model, prompt) => ({ model, prompt, messages: [{ content: prompt }] }),
    buildInstructionPrompt: (text) => text, buildImagePrompt: (text) => text,
    buildSyllablePrompt: (text) => text, plainPrompt: (text, src, tgt) => ({ text, src, tgt }), maxTokensFor: () => 2000,
    chatStream: (payload, onDelta, signal, sourceText) => new Promise((resolve, reject) => {
      keyboardEvents.push('request');
      pending.push({ payload, onDelta, signal, sourceText, resolve, reject });
    }),
    FileReader: class { constructor() { readers.push(this); } readAsText() {} abort() {} },
  });
  vm.runInContext(helpers + '\n' + section('  function runText()', '  /* 展开和回收') + '\n' +
    section('  function runSyllable()', '  /* ---------------- 12.') +
    '\ninitTextPane(); initSyllablePane(); initDocPane();', context);
  return { context, el, pending, readers, copied, decodes, notices, keyboardEvents,
    focus(id, editable = true) {
      const element = el(id);
      element.tagName = editable ? 'TEXTAREA' : 'BUTTON';
      element.isContentEditable = editable === 'contenteditable';
      element.matches = () => !!editable;
      element.blur = () => { keyboardEvents.push('blur:' + id); context.document.activeElement = null; };
      context.document.activeElement = element;
      return element;
    },
    event(id, type = 'click', event = {}) {
      const handler = handlers.get(id + ':' + type);
      assert.ok(handler, `${id} has a ${type} handler`);
      handler.call(el(id), event);
      return event;
    } };
}
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

function keyEvent(overrides = {}) {
  return { key: 'Enter', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false,
    isComposing: false, keyCode: 13, repeat: false, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }, ...overrides };
}
for (const sourceId of ['src', 'syl-src', 'doc-src']) {
  for (const modifiers of [{}, { shiftKey: true }, { metaKey: true },
    { ctrlKey: true, altKey: true }, { ctrlKey: true, shiftKey: true },
    { ctrlKey: true, metaKey: true }, { ctrlKey: true, isComposing: true },
    { ctrlKey: true, keyCode: 229 }, { ctrlKey: true, key: 'a' }]) {
    const test = fixture();
    test.el(sourceId).value = 'First line';
    const event = test.event(sourceId, 'keydown', keyEvent(modifiers));
    assert.equal(event.defaultPrevented, false, `${sourceId} preserves normal editing and IME input`);
    assert.equal(test.pending.length, 0, `${sourceId} translates only with Ctrl+Enter`);
  }
  const test = fixture();
  test.el(sourceId).value = 'First line\nSecond line';
  const event = test.event(sourceId, 'keydown', keyEvent({ ctrlKey: true }));
  assert.equal(event.defaultPrevented, true, `${sourceId} consumes Ctrl+Enter without inserting a newline`);
  assert.equal(test.pending.length, 1, `${sourceId} starts its own translation with Ctrl+Enter`);
  assert.equal(test.pending[0].sourceText, 'First line\nSecond line', `${sourceId} preserves source line breaks`);
  test.event(sourceId, 'keydown', keyEvent({ ctrlKey: true }));
  assert.equal(test.pending.length, 1, `${sourceId} cannot submit again while its task runs`);
  test.pending[0].resolve({ text: 'Completed translation', ms: 1 });
  await flush();
  const repeated = test.event(sourceId, 'keydown', keyEvent({ ctrlKey: true, repeat: true }));
  assert.equal(repeated.defaultPrevented, true, `${sourceId} consumes a held shortcut after completion`);
  assert.equal(test.pending.length, 1, `${sourceId} never resubmits because a shortcut is held`);
  test.event(sourceId, 'keydown', keyEvent({ ctrlKey: true, defaultPrevented: true }));
  assert.equal(test.pending.length, 1, `${sourceId} respects a previously handled key event`);
  test.event(sourceId, 'keydown', keyEvent({ ctrlKey: true }));
  assert.equal(test.pending.length, 2, `${sourceId} accepts a fresh shortcut after completion`);
}
{
  const test = fixture();
  test.el('src').value = 'original';
  test.context.runText();
  test.pending[0].onDelta('old partial');
  test.event('btn-clear');
  const error = new Error('cancelled'); error.name = 'AbortError';
  test.pending[0].reject(error);
  await flush();
  assert.equal(test.el('out-text').textContent, '', 'A late abort must not revive cleared text');
}
{
  const test = fixture();
  test.el('src').value = 'text'; test.el('syl-src').value = 'syllable';
  test.context.runText(); test.context.runSyllable();
  assert.equal(test.pending.length, 2, 'Modes own independent tasks');
  test.event('btn-clear-syllable');
  assert.equal(test.pending[0].signal.aborted, false, 'Clearing another mode never aborts text');
  test.event('btn-copy'); assert.deepEqual(test.copied, [], 'No placeholder or incomplete text can be copied');
  test.pending[0].resolve({ text: 'complete', ms: 1 }); await flush();
  test.event('btn-copy'); assert.deepEqual(test.copied, ['complete']);
}
{
  const test = fixture(); test.el('doc-src').value = 'first。second'; test.el('doc-chunk').value = '6';
  test.context.runDoc(); test.context.state.model.doc = 'changed'; test.context.state.tgt = 'en';
  test.pending[0].resolve({ text: 'one', ms: 1 }); await flush();
  assert.equal(test.pending[1].payload.model, 'doc', 'Document model is fixed at task start');
  assert.equal(test.pending[1].payload.prompt.tgt, 'zh', 'Document language is fixed at task start');
}
{
  const test = fixture(); test.el('doc-file').files = [{ name: 'old.txt' }];
  test.event('doc-file', 'change'); test.el('doc-src').value = 'new edit'; test.event('doc-src', 'input');
  test.readers[0].onload({ target: { result: 'late file' } });
  assert.equal(test.el('doc-src').value, 'new edit', 'A delayed import cannot replace newer edits');
}
{
  const test = fixture();
  test.context.window.__itTranslateSelection('selection', 'request-1');
  test.el('src').value = 'my edit';
  test.context.window.__itTranslateSelection('selection', 'request-1');
  assert.equal(test.el('src').value, 'my edit', 'Duplicate selection delivery cannot overwrite input');
  assert.equal(test.pending.length, 1, 'A native request is translated once');
}
{
  const test = fixture();
  test.context.state.image = 'synthetic old image';
  test.context.window.__itTranslateClipboard('clipboard content', 'clipboard-1');
  assert.equal(test.el('src').value, 'clipboard content', 'The shortcut fills the text input');
  assert.equal(test.context.state.image, null, 'A clipboard text request clears the previous image');
  assert.equal(test.pending.length, 1, 'The shortcut starts translation without a second action');
  assert.equal(test.pending[0].payload.prompt.text, 'clipboard content');
  test.el('src').value = 'newer manual edit';
  test.context.window.__itTranslateClipboard('clipboard content', 'clipboard-1');
  assert.equal(test.el('src').value, 'newer manual edit', 'A retried clipboard request preserves newer input');
  assert.equal(test.pending.length, 1, 'A retried clipboard request never starts another translation');
  test.context.window.__itTranslateClipboard('   ', 'clipboard-empty');
  assert.equal(test.el('src').value, 'newer manual edit', 'An empty clipboard preserves the current input');
  assert.equal(test.pending.length, 1, 'An empty clipboard never submits a translation');
}
{
  const test = fixture({ __itPendingSelection: {
    text: 'early clipboard content', id: 'clipboard-startup', kind: 'clipboard'
  } });
  assert.equal(test.el('src').value, 'early clipboard content', 'A startup shortcut is consumed when the pane is ready');
  assert.equal(test.pending.length, 1, 'A startup clipboard action starts exactly one translation');
}
{
  const test = fixture();
  test.el('src').value = 'old input';
  test.context.window.__itTranslateClipboard({ text: 'image alternative text', image: 'data:image/png;base64,c3ludGhldGlj' }, 'image-1');
  assert.equal(test.el('src').value, 'old input', 'Image preparation preserves the previous input until decoding succeeds');
  assert.equal(test.decodes.length, 1, 'The clipboard image uses the shared resize and white-background pipeline');
  assert.equal(test.pending.length, 0, 'Image translation waits for preprocessing');
  test.decodes[0].done('data:image/jpeg;base64,cHJlcGFyZWQ=');
  assert.equal(test.el('src').value, '', 'A decoded clipboard image replaces old text rather than translating alternative text');
  assert.equal(test.context.state.image, 'data:image/jpeg;base64,cHJlcGFyZWQ=');
  assert.equal(test.pending.length, 1, 'A processed clipboard image starts translation automatically');
  assert.equal(test.pending[0].payload.messages[0].content[1].image_url.url, test.context.state.image);
  test.context.window.__itTranslateClipboard({ image: 'data:image/png;base64,c3ludGhldGlj' }, 'image-1');
  assert.equal(test.decodes.length, 1, 'A repeated image delivery neither decodes nor submits twice');
}
for (const action of ['btn-clear', 'img-del', 'manual-text', 'replacement-image', 'new-text-request', 'new-empty-request']) {
  const test = fixture();
  test.context.window.__itTranslateClipboard({ image: 'data:image/png;base64,b2xk' }, 'old-image');
  if (action === 'manual-text') {
    test.el('src').value = 'new edit'; test.event('src', 'input');
  } else if (action === 'replacement-image') test.context.setImage('synthetic newer image');
  else if (action === 'new-text-request') test.context.window.__itTranslateClipboard('new clipboard text', 'new-text');
  else if (action === 'new-empty-request') test.context.window.__itTranslateClipboard('', 'new-empty');
  else test.event(action);
  const previousInput = test.el('src').value;
  const previousImage = test.context.state.image;
  const submissions = test.pending.length;
  test.decodes[0].done('data:image/jpeg;base64,bGF0ZQ==');
  assert.equal(test.el('src').value, previousInput, `${action} keeps input ownership over late image decoding`);
  assert.equal(test.context.state.image, previousImage, `${action} keeps image ownership over late decoding`);
  assert.equal(test.pending.length, submissions, `${action} prevents a late image translation`);
}
{
  const test = fixture({ __itPendingSelection: {
    image: 'data:image/png;base64,c3RhcnR1cA==', id: 'startup-image', kind: 'clipboard'
  } });
  assert.equal(test.decodes.length, 1, 'Startup image payload is retained until the pane is ready');
  test.decodes[0].done('data:image/jpeg;base64,c3RhcnR1cA==');
  assert.equal(test.pending.length, 1, 'A startup image shortcut starts one visual translation');
}
{
  const test = fixture();
  test.context.window.__itTranslateClipboard({ image: 'data:image/png;base64,aW52YWxpZA==' }, 'bad-image');
  test.decodes[0].fail();
  assert.equal(test.pending.length, 0, 'A decode failure never submits a broken image');
  assert.match(test.notices.at(-1), /图片/);
  test.context.window.__itTranslateClipboard({ error: 'clipboard image is too large' }, 'native-error');
  assert.equal(test.pending.length, 0, 'Native image failures never become text to translate');
}
{
  const test = fixture();
  test.el('src').value = 'existing source';
  test.context.setImage('data:image/jpeg;base64,ZXhpc3Rpbmc=');
  test.context.runText();
  const existingTask = test.pending[0];
  const existingPreviewRevision = test.context.imageSeq;
  test.context.window.__itTranslateClipboard({ image: 'data:image/png;base64,YnJva2Vu' }, 'broken-replacement');
  assert.equal(test.el('src').value, 'existing source', 'Preparing a replacement keeps the previous source');
  assert.equal(test.context.state.image, 'data:image/jpeg;base64,ZXhpc3Rpbmc=', 'Preparing a replacement keeps the previous image');
  assert.equal(existingTask.signal.aborted, false, 'Preparing a replacement leaves the active translation running');
  assert.equal(test.context.imageSeq, existingPreviewRevision, 'Preparing an import preserves the existing preview lifecycle');
  test.decodes[0].fail();
  assert.equal(test.el('src').value, 'existing source', 'A failed image decode preserves the previous source');
  assert.equal(test.context.state.image, 'data:image/jpeg;base64,ZXhpc3Rpbmc=', 'A failed image decode preserves the previous image');
  assert.equal(existingTask.signal.aborted, false, 'A failed image decode preserves the active translation');
  assert.equal(test.pending.length, 1, 'A failed replacement does not start another translation');
}
for (const action of ['manual-text', 'img-del', 'btn-clear', 'replacement-image']) {
  const test = fixture();
  test.context.window.__itBeginClipboardTranslation('native-read');
  if (action === 'manual-text') {
    test.el('src').value = 'typed while reading'; test.event('src', 'input');
  } else if (action === 'replacement-image') test.context.setImage('new image while reading');
  else test.event(action);
  test.context.window.__itBeginClipboardTranslation('native-read');
  const previousInput = test.el('src').value;
  const previousImage = test.context.state.image;
  test.context.window.__itTranslateClipboard({ image: 'data:image/png;base64,bGF0ZQ==' }, 'native-read');
  assert.equal(test.el('src').value, previousInput, `${action} wins over a pending native clipboard read`);
  assert.equal(test.context.state.image, previousImage, `${action} keeps the image after native reading`);
  assert.equal(test.decodes.length, 0, `${action} skips decoding an obsolete native clipboard result`);
  assert.equal(test.context.window.__itClipboardTranslationAccepted, 'native-read', 'Discarded native requests are acknowledged');
}
{
  const test = fixture();
  test.context.window.__itBeginClipboardTranslation('old-native-read');
  test.context.window.__itBeginClipboardTranslation('new-native-read');
  test.context.window.__itBeginClipboardTranslation('old-native-read');
  test.context.window.__itTranslateClipboard('old clipboard', 'old-native-read');
  assert.equal(test.pending.length, 0, 'An older clipboard read cannot replace the latest request');
  test.context.window.__itTranslateClipboard('new clipboard', 'new-native-read');
  assert.equal(test.el('src').value, 'new clipboard');
  assert.equal(test.pending.length, 1, 'The newest native request is translated once');
}
{
  const test = fixture({ __itPendingClipboardStart: 'startup-start', __itPendingSelection: {
    image: 'data:image/png;base64,c3RhcnR1cA==', id: 'startup-start', kind: 'clipboard'
  } });
  assert.equal(test.decodes.length, 1, 'A startup begin marker is consumed before its image payload');
  test.decodes[0].done('data:image/jpeg;base64,c3RhcnR1cA==');
  assert.equal(test.pending.length, 1);
}
{
  const test = fixture();
  let deliver;
  test.context.navigator = { clipboard: { read: () => new Promise((resolve) => { deliver = resolve; }) } };
  test.event('btn-paste');
  test.event('btn-clear');
  deliver([{ types: ['image/png'], getType: async () => ({ synthetic: true }) }]);
  await flush();
  assert.equal(test.readers.length, 0, 'Clearing during clipboard permission wait discards late images');
}
{
  const test = fixture();
  let deliver;
  test.context.navigator = { clipboard: { readText: () => new Promise((resolve) => { deliver = resolve; }) } };
  test.event('btn-paste'); test.event('btn-clear'); deliver('old clipboard'); await flush();
  assert.equal(test.el('src').value, '', 'Clearing during clipboard text read discards late text');
}
{
  const test = fixture();
  let deliver;
  test.context.navigator = { clipboard: { readText: () => new Promise(resolve => { deliver = resolve; }) } };
  test.context.window.__itBeginClipboardTranslation('older-native-read');
  test.event('btn-paste');
  test.context.window.__itTranslateClipboard({ image: 'data:image/png;base64,b2xk' }, 'older-native-read');
  assert.equal(test.decodes.length, 0, 'A newer paste action invalidates a native clipboard read before permissions resolve');
  deliver('newer pasted text');
  await flush();
  assert.equal(test.el('src').value, 'newer pasted text', 'The newer asynchronous paste retains input ownership');
  assert.equal(test.pending.length, 0, 'The superseded native shortcut cannot start an automatic translation');
}

function repetitionFailure() {
  const error = new Error('检测到译文异常重复，已停止输出，请重试');
  error.name = 'TranslationRepetitionError';
  error.code = 'repetitive_output';
  return error;
}
for (const mode of ['text', 'image', 'syllable']) {
  const test = fixture();
  const syllable = mode === 'syllable';
  const pane = syllable ? 'syllable' : 'text';
  const sourceId = syllable ? 'syl-src' : 'src';
  const outputId = syllable ? 'out-syllable' : 'out-text';
  const copyId = syllable ? 'btn-copy-syllable' : 'btn-copy';
  const goId = syllable ? 'btn-go-syllable' : 'btn-go';
  const run = () => syllable ? test.context.runSyllable() : test.context.runText();
  test.el(sourceId).value = 'original text';
  test.el('instruct').value = 'Use formal wording.';
  if (mode === 'image') test.context.state.image = 'data:image/jpeg;base64,c3ludGhldGlj';
  run();
  assert.equal(test.pending[0].sourceText, 'original text', `${mode} sends raw source context to repetition protection`);
  test.pending[0].onDelta('temporary preview');
  test.pending[0].reject(repetitionFailure());
  await flush();
  assert.equal(test.context.taskFor(pane).current, null, `${mode} releases the failed task`);
  assert.equal(test.context.taskFor(pane).result, '', `${mode} cannot promote an abnormal preview to a result`);
  assert.match(test.el(outputId).textContent, /异常重复.*重试/);
  assert.ok(!test.el(outputId).textContent.includes('temporary preview'));
  assert.equal(test.el(goId).disabled, false, `${mode} permits retry after the stopped request`);
  assert.equal(test.el('btn-cancel-' + pane).hidden, true);
  assert.equal(test.el(copyId).disabled, true);
  test.event(copyId);
  assert.deepEqual(test.copied, [], `${mode} cannot copy the failed preview`);
  run();
  assert.equal(test.pending.length, 2, `${mode} can start a fresh request`);
  test.pending[1].resolve({ text: 'successful retry', ms: 1 });
  await flush();
  test.event(copyId);
  assert.deepEqual(test.copied, ['successful retry']);
}
{
  const test = fixture();
  test.context.state.image = 'data:image/jpeg;base64,c3ludGhldGlj';
  test.context.runText();
  assert.equal(test.pending[0].sourceText, '', 'Image-only translation does not use image data or prompts as source repetition context');
}
{
  const test = fixture();
  test.el('doc-src').value = '甲一。乙二。丙三。';
  test.el('doc-chunk').value = '3';
  test.context.runDoc();
  assert.equal(test.pending[0].sourceText, '甲一。', 'Each document request uses only its own original chunk');
  test.pending[0].resolve({ text: 'first completed', ms: 1 });
  await flush();
  assert.equal(test.pending[1].sourceText, '乙二。');
  test.pending[1].onDelta('abnormal incomplete preview');
  test.pending[1].reject(repetitionFailure());
  await flush();
  assert.equal(test.pending.length, 2, 'A failed chunk prevents subsequent document requests');
  assert.equal(test.context.taskFor('doc').current, null);
  assert.equal(test.context.taskFor('doc').result, 'first completed');
  assert.equal(test.el('out-doc').textContent, 'first completed', 'The failed chunk is removed while completed chunks stay visible');
  assert.match(test.el('meta-doc').textContent, /第 2 块失败.*异常重复/);
  assert.equal(test.el('doc-bar').style.width, '33%');
  test.event('btn-copy-doc');
  assert.deepEqual(test.copied, ['first completed']);
  test.context.runDoc();
  for (let index = 2; index < 5; index++) {
    test.pending[index].resolve({ text: `retry chunk ${index - 1}`, ms: 1 });
    await flush();
  }
  assert.equal(test.el('out-doc').textContent, 'retry chunk 1\n\nretry chunk 2\n\nretry chunk 3');
  assert.equal(test.el('meta-doc').textContent, '3 块 · 完成');
}

for (const mode of ['text', 'image', 'syllable', 'doc']) {
  const test = fixture({}, { mobile: true, android: true });
  const sourceId = mode === 'syllable' ? 'syl-src' : mode === 'doc' ? 'doc-src' : 'src';
  const buttonId = mode === 'syllable' ? 'btn-go-syllable' : mode === 'doc' ? 'btn-go-doc' : 'btn-go';
  test.el(sourceId).value = 'Synthetic mobile source.';
  if (mode === 'image') test.context.state.image = 'data:image/jpeg;base64,c3ludGhldGlj';
  test.focus(sourceId);
  test.event(buttonId);
  assert.deepEqual(test.keyboardEvents.slice(0, 4), ['blur:' + sourceId, 'native-hide', 'writer', 'request'],
    `${mode} dismisses the editor and Android IME before starting translation or output animation`);
  assert.equal(test.el(sourceId).value, 'Synthetic mobile source.', `${mode} dismissal preserves source content`);
  assert.equal(test.pending.length, 1);
}
{
  const test = fixture({}, { mobile: true });
  test.el('src').value = 'Mobile browser source'; test.focus('src'); test.event('btn-go');
  assert.deepEqual(test.keyboardEvents.slice(0, 3), ['blur:src', 'writer', 'request'],
    'A mobile browser dismisses the editor without requiring a native bridge');
}
{
  const test = fixture({}, { android: true });
  test.el('src').value = 'Android landscape source'; test.focus('btn-go', false); test.event('btn-go');
  assert.deepEqual(test.keyboardEvents.slice(0, 3), ['native-hide', 'writer', 'request'],
    'Android still hides the IME when a button already owns DOM focus or the viewport is wide');
}
for (const options of [{ desktop: true, mobile: true }, {}]) {
  const test = fixture({}, options);
  test.el('src').value = 'Desktop source'; test.focus('src'); test.event('btn-go');
  assert.deepEqual(test.keyboardEvents, ['writer', 'request'], 'Desktop and wide web translation preserve editor focus');
  assert.equal(test.context.document.activeElement, test.el('src'));
}
for (const nativeBridge of [{}, { hideKeyboard() { throw new Error('Synthetic old bridge failure'); } }]) {
  const test = fixture({}, { mobile: true, android: true, nativeBridge });
  test.el('src').value = 'Compatible bridge source'; test.focus('src'); test.event('btn-go');
  assert.equal(test.pending.length, 1, 'An absent or failing optional hide-IME bridge cannot block translation');
  assert.equal(test.keyboardEvents[0], 'blur:src');
}
for (const sourceId of ['src', 'syl-src', 'doc-src']) {
  const test = fixture({}, { mobile: true, android: true });
  test.focus(sourceId);
  test.event(sourceId === 'src' ? 'btn-go' : sourceId === 'syl-src' ? 'btn-go-syllable' : 'btn-go-doc');
  assert.deepEqual(test.keyboardEvents, [], 'Empty input validation keeps the editor open');
  assert.equal(test.pending.length, 0);
}
{
  const test = fixture({}, { mobile: true, android: true });
  test.el('src').value = 'x'.repeat(8001); test.focus('src'); test.event('btn-go');
  assert.deepEqual(test.keyboardEvents, [], 'Oversized input is rejected before keyboard dismissal');
  test.el('src').value = 'Valid source'; test.event('btn-go');
  test.keyboardEvents.length = 0; test.focus('src'); test.context.runText();
  assert.deepEqual(test.keyboardEvents, [], 'An already-running task does not dismiss a newly focused editor');
  assert.equal(test.pending.length, 1);
}
console.log('Translation task ownership and delayed import checks passed.');
