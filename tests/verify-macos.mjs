import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const core = require('../app/macos/core.cjs');
const webRoot = path.resolve('web');
const shellRoot = path.resolve('app/macos');
assert.equal(core.defaultSettings().selection_shortcut, 'Cmd+Alt+T');
assert.equal(core.defaultSettings().activation_shortcut, 'Cmd+Alt+I');
assert.equal(core.defaultSettings().clipboard_shortcut, 'Cmd+Alt+V');
assert.equal(core.defaultSettings().minimize_shortcut, 'Cmd+Alt+M');
assert.equal(core.canonicalShortcut('Command+Option+K'), 'Cmd+Alt+K');
assert.deepEqual(core.normalizeSettings({}), core.defaultSettings());
assert.equal(core.normalizeSettings({ selection_shortcut: 'Cmd+Alt+V' }).clipboard_shortcut,
  'Cmd+Ctrl+Alt+V', 'Legacy shortcut settings migrate to a non-conflicting clipboard key');
assert.throws(() => core.normalizeSettings({ target_lang: 'bad' }), /语言/);
assert.throws(() => core.normalizeSettings({ auto_start: 'yes' }), /开关/);
assert.throws(() => core.normalizeSettings({
  selection_shortcut: 'Cmd+Alt+I', activation_shortcut: 'cmd+alt+i'
}), /不能重复/);
assert.throws(() => core.normalizeSettings({
  selection_shortcut: 'Cmd+Alt+V', clipboard_shortcut: 'cmd+alt+v'
}), /不能重复/);
assert.throws(() => core.normalizeSettings({ clipboard_shortcut: 'Cmd+Alt+V',
  minimize_shortcut: 'cmd+alt+v' }), /不能重复/);
assert.equal(core.normalizeSettings({ selection_shortcut: 'Cmd+Alt+M' }).minimize_shortcut,
  'Cmd+Ctrl+Alt+M', 'Legacy shortcut settings migrate to a non-conflicting minimize key');
assert.equal(core.normalizeSettings({ clipboard_shortcut: 'Cmd+Alt+M' }).minimize_shortcut,
  'Cmd+Ctrl+Alt+M', 'Legacy settings avoid the clipboard shortcut when choosing a minimize key');
const input = { preferences: { version: 3, updates: { autoCheck: false } } };
const normalized = core.normalizeSettings(input);
input.preferences.updates.autoCheck = true;
assert.equal(normalized.preferences.updates.autoCheck, false, 'settings must keep an independent JSON snapshot');
assert.equal(core.resolveResource(core.MAIN_URL, webRoot, shellRoot), path.join(webRoot, 'index.html'));
assert.equal(core.resolveResource('jian://app/theme.css?v=19', webRoot, shellRoot), path.join(webRoot, 'theme.css'));
assert.equal(core.resolveResource(core.POPUP_URL, webRoot, shellRoot), path.join(shellRoot, 'popup.html'));
assert.equal(core.resolveResource('jian://app/__popup/bootstrap.js', webRoot, shellRoot),
  path.join(shellRoot, '.generated/popup-bootstrap.js'));
for (const url of [
  'file:///etc/passwd', 'https://app/index.html', 'jian://app.evil/index.html',
  'jian://app:123/index.html', 'jian://user@app/index.html',
  'jian://app/%2f..%2fsecret.js', 'jian://app/%5c..%5csecret.js',
  'jian://app/a%00.js', 'jian://app/__popup/secret.js', 'jian://app/local.properties'
]) assert.equal(core.resolveResource(url, webRoot, shellRoot), null, url);
function windowFixture(url) {
  const frame = { url };
  return {
    isDestroyed: () => false,
    webContents: { mainFrame: frame }
  };
}
const main = windowFixture(core.MAIN_URL);
const popup = windowFixture(core.POPUP_URL);
const event = window => ({ sender: window.webContents, senderFrame: window.webContents.mainFrame });
assert.equal(core.authorizeCommand(event(main), 'it_get_settings', main, popup), 'main');
assert.equal(core.authorizeCommand(event(main), 'it_read_clipboard_text', main, popup), 'main');
assert.equal(core.authorizeCommand(event(popup), 'it_write_clipboard_text', main, popup), 'popup');
assert.throws(() => core.authorizeCommand(event(main), 'it_write_clipboard_text', main, popup), /悬浮窗/);
assert.throws(() => core.authorizeCommand(event(popup), 'it_list_system_fonts', main, popup), /主窗口/);
assert.throws(() => core.authorizeCommand(event(popup), 'it_read_clipboard_text', main, popup), /主窗口/);
assert.throws(() => core.authorizeCommand(event(main), 'arbitrary-command', main, popup), /来源/);
assert.throws(() => core.authorizeCommand({
  sender: main.webContents, senderFrame: { url: core.MAIN_URL }
}, 'it_get_settings', main, popup), /来源/);
main.webContents.mainFrame.url = 'https://github.com/jiuxina/jian-translator';
assert.throws(() => core.authorizeCommand(event(main), 'it_get_settings', main, popup), /主窗口/);
const source = await readFile('desktop/patch/setup.rs', 'utf8');
const marker = 'const POPUP_BOOTSTRAP: &str = r#"';
const start = source.indexOf(marker) + marker.length;
const end = source.indexOf('"#;', start);
const shared = source.slice(start, end);
assert.equal(await readFile('app/macos/.generated/popup-bootstrap.js', 'utf8'), shared);
assert.ok(shared.includes("window.__JIAN_DESKTOP__.invoke('it_write_clipboard_text'"));

const mainSource = await readFile('app/macos/main.cjs', 'utf8');
const hotkeyStart = mainSource.indexOf('function shortcutHandlers(');
const hotkeyEnd = mainSource.indexOf('\nfunction registerShortcuts(', hotkeyStart);
assert.ok(hotkeyStart >= 0 && hotkeyEnd > hotkeyStart, 'Clipboard shortcut logic is independently testable');
function clipboardFixture() {
  const popupFinishes = [];
  const popupRequests = [];
  const windowEvents = [];
  const main = { visible: false, minimized: false, destroyed: false,
    minimizeCalls: 0, restoreCalls: 0, focusCalls: 0,
    isDestroyed() { return this.destroyed; }, isVisible() { return this.visible; }, isFocused: () => false,
    isMinimized() { return this.minimized; },
    minimize() { this.minimized = true; this.minimizeCalls++; windowEvents.push('minimize'); },
    restore() { this.minimized = false; this.restoreCalls++; windowEvents.push('restore'); },
    show() { this.visible = true; context.shown++; windowEvents.push('show'); },
    focus() { this.focusCalls++; windowEvents.push('focus'); } };
  const context = vm.createContext({
    canonicalShortcut: core.canonicalShortcut,
    clipboard: {
      read: async () => {
        context.reads++;
        return [{ types: ['text/plain'], getType: async () => new Blob(['synthetic clipboard']) }];
      },
      readText: async () => { context.textReads++; return 'synthetic clipboard'; }
    },
    hotkeysEnabled: true,
    mainWindow: main,
    notifyAction: action => context.actions.push(action),
    beginPopup: async (_operation, kind) => {
      const request = { window: { id: popupRequests.length + 1 }, kind };
      popupRequests.push(request);
      context.currentPopup = request;
      context.popupRequest = request;
      return request;
    },
    isCurrentPopup: request => context.currentPopup === request,
    finishPopup: async (request, text, notice) => popupFinishes.push({ request, text, notice }),
    closePopup: () => {
      windowEvents.push('close-popup');
      context.popupClosed++; context.currentPopup = null; context.popupRequest = null;
    },
    dialog: { showErrorBox: (...args) => context.errors.push(args) },
    translateSelection() {},
    cancelSelectionCapture: operation => {
      if (operation) { operation.canceled = true; windowEvents.push('cancel-selection'); }
    }, activeSelectionOperation: null, popupWindow: null,
    popupRequest: null,
    clipboardTranslationSequence: 0,
    reads: 0, textReads: 0, shown: 0, actions: [], errors: [], popupClosed: 0,
    popupRequests, popupFinishes,
    Buffer, JSON, globalShortcut: { register() {}, unregister() {} }
  });
  const showMainStart = mainSource.indexOf('function showMain(');
  const showMainEnd = mainSource.indexOf('\nfunction showSettings(', showMainStart);
  assert.ok(showMainStart >= 0 && showMainEnd > showMainStart, 'The main-window restore helper is extractable');
  vm.runInContext(`${mainSource.slice(showMainStart, showMainEnd)}\n${mainSource.slice(hotkeyStart, hotkeyEnd)}\nglobalThis.handlers = shortcutHandlers({
    activation_shortcut: 'Cmd+Alt+I', selection_shortcut: 'Cmd+Alt+T', clipboard_shortcut: 'Cmd+Alt+V',
    minimize_shortcut: 'Cmd+Alt+M'
  });`, context);
  return {
    context, windowEvents,
    trigger: key => context.handlers.find(([accelerator]) => accelerator === key)[1](),
    actions: () => JSON.parse(JSON.stringify(context.actions)),
    popupResults: () => JSON.parse(JSON.stringify(context.popupFinishes.map(({ request, text, notice }) =>
      ({ requestId: request.window.id, text, notice }))))
  };
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
{
  const test = clipboardFixture();
  const main = test.context.mainWindow;
  test.trigger('Cmd+Alt+M');
  assert.equal(main.minimizeCalls, 0, 'A hidden main window is not minimized');
  assert.equal(main.visible, true, 'The shared shortcut reveals a hidden main window');
  assert.equal(test.context.shown, 1);
  assert.equal(main.focusCalls, 1, 'A revealed window receives focus');
  test.trigger('Cmd+Alt+M');
  assert.equal(main.minimizeCalls, 1, 'The shared shortcut minimizes a visible main window');
  assert.equal(main.minimized, true);
  test.trigger('Cmd+Alt+M');
  assert.equal(main.restoreCalls, 1, 'The same shortcut restores an already minimized window');
  assert.equal(main.minimized, false);
  assert.equal(test.context.shown, 2);
  assert.equal(main.focusCalls, 2, 'A restored window receives focus');
  main.visible = false;
  main.minimized = true;
  test.trigger('Cmd+Alt+M');
  assert.equal(main.restoreCalls, 2, 'A hidden minimized window is restored before being shown');
  assert.equal(main.visible, true);
  assert.equal(main.minimized, false);
  test.context.hotkeysEnabled = false;
  test.trigger('Cmd+Alt+M');
  assert.equal(main.minimizeCalls, 1, 'Shortcut recording suppresses the shared window hotkey');
  assert.equal(test.context.shown, 3, 'Shortcut recording cannot show the main window');
  assert.equal(test.context.reads, 0, 'Switching window visibility never reads the clipboard');
}
for (const minimized of [false, true]) {
  const test = clipboardFixture();
  const main = test.context.mainWindow;
  main.visible = true;
  main.minimized = minimized;
  test.context.activeSelectionOperation = { canceled: false };
  test.context.popupRequest = { window: {}, kind: 'selection' };
  test.trigger('Cmd+Alt+M');
  assert.deepEqual(test.windowEvents, minimized
    ? ['cancel-selection', 'close-popup', 'restore', 'show', 'focus']
    : ['cancel-selection', 'close-popup', 'minimize'],
  'The shared shortcut cancels pending capture and closes its popup before minimizing or restoring');
  assert.equal(test.context.activeSelectionOperation.canceled, true);
}
for (const missing of [false, true]) {
  const test = clipboardFixture();
  const main = test.context.mainWindow;
  if (missing) test.context.mainWindow = null;
  else main.destroyed = true;
  test.trigger('Cmd+Alt+M');
  assert.equal(main.minimizeCalls, 0, 'An unavailable main window cannot be minimized');
  assert.equal(test.context.shown, 0, 'An unavailable main window cannot be revealed');
}
{
  const test = clipboardFixture();
  assert.equal(test.context.reads, 0, 'Registering shortcuts never reads the clipboard');
  await test.trigger('Cmd+Alt+V');
  assert.equal(test.context.reads, 1, 'The shortcut reads a clipboard snapshot only when invoked');
  assert.equal(test.context.shown, 0, 'Text clipboard translation does not reveal the main window');
  assert.deepEqual(test.popupResults(), [{ requestId: 1, text: 'synthetic clipboard', notice: '' }],
    'Text from the clipboard is translated in the floating popup');
  test.context.hotkeysEnabled = false;
  await test.trigger('Cmd+Alt+V');
  assert.equal(test.context.reads, 1, 'Disabled hotkeys never read clipboard contents');
}
{
  const test = clipboardFixture();
  test.context.clipboard.read = async () => [{
    types: ['text/plain', 'image/png'],
    getType: async type => {
      assert.equal(type, 'image/png', 'Images take precedence over text in one clipboard snapshot');
      return new Blob(['synthetic png'], { type });
    }
  }];
  await test.trigger('Cmd+Alt+V');
  assert.deepEqual(test.actions(), [
    { type: 'clipboard-translation-start', id: 1 },
    { type: 'translate-clipboard', text: '',
      image: `data:image/png;base64,${Buffer.from('synthetic png').toString('base64')}`, id: 1 }
  ]);
  assert.equal(test.context.shown, 1, 'Image clipboard translation retains the main-window image workflow');
  assert.equal(test.context.popupClosed, 1, 'An image clipboard request closes its temporary popup');
  assert.equal(test.context.textReads, 0, 'Image translation never reads unrelated clipboard text');
}
{
  const test = clipboardFixture();
  test.context.clipboard.read = async () => [{
    types: ['text/plain'], getType: async () => new Blob(['snapshot text'], { type: 'text/plain' })
  }];
  await test.trigger('Cmd+Alt+V');
  assert.equal(test.popupResults()[0].text, 'snapshot text');
  assert.equal(test.context.shown, 0);
  assert.equal(test.context.textReads, 0, 'Plain text uses the same clipboard snapshot');
}
{
  const test = clipboardFixture();
  test.context.clipboard.read = async () => [];
  await test.trigger('Cmd+Alt+V');
  assert.deepEqual(test.popupResults(), [{ requestId: 1, text: '', notice: '剪贴板是空的' }],
    'An empty clipboard displays a notice in the floating popup');
}
{
  const test = clipboardFixture();
  const oldRead = deferred();
  const started = deferred();
  test.context.clipboard.read = () => { started.resolve(); return oldRead.promise; };
  const older = test.trigger('Cmd+Alt+V');
  await started.promise;
  assert.equal(test.context.popupRequests.length, 1,
    'The floating popup begins before asynchronous clipboard access finishes');
  test.context.clipboard.read = async () => [];
  await test.trigger('Cmd+Alt+V');
  oldRead.resolve([]);
  await older;
  assert.deepEqual(test.popupResults(), [{ requestId: 2, text: '', notice: '剪贴板是空的' }],
    'A newer clipboard shortcut discards the previous read');
  assert.equal(test.context.shown, 0, 'Late clipboard completion never reveals the window again');
}
{
  const test = clipboardFixture();
  const oldBytes = deferred();
  const started = deferred();
  test.context.clipboard.read = async () => [{ types: ['image/png'], getType: async () => ({
    size: 10, arrayBuffer() { started.resolve(); return oldBytes.promise; }
  }) }];
  const older = test.trigger('Cmd+Alt+V');
  await started.promise;
  await test.trigger('Cmd+Alt+I');
  oldBytes.resolve(Buffer.from('stale image'));
  await older;
  assert.equal(test.actions().filter(action => action.type === 'translate-clipboard').length, 0,
    'Another desktop shortcut discards delayed image decoding');
}
for (const [mainVisible, mainMinimized] of [[true, false], [false, false], [true, true], [false, true]]) {
  const test = clipboardFixture();
  test.context.mainWindow.visible = mainVisible;
  test.context.mainWindow.minimized = mainMinimized;
  const oldBytes = deferred();
  const started = deferred();
  test.context.clipboard.read = async () => [{ types: ['image/png'], getType: async () => ({
    size: 10, arrayBuffer() { started.resolve(); return oldBytes.promise; }
  }) }];
  const older = test.trigger('Cmd+Alt+V');
  await started.promise;
  assert.deepEqual(test.actions(), [{ type: 'clipboard-translation-start', id: 1 }],
    'The editor revision is captured before an asynchronous clipboard image read');
  await test.trigger('Cmd+Alt+M');
  oldBytes.resolve(Buffer.from('stale image'));
  await older;
  const shouldMinimize = mainVisible && !mainMinimized;
  assert.equal(test.context.shown, shouldMinimize ? 0 : 1,
    'Only the explicit shared shortcut can show the window; a delayed image cannot reveal it again');
  assert.equal(test.actions().filter(action => action.type === 'translate-clipboard').length, 0,
    'A delayed image read cannot translate after minimize');
  assert.equal(test.popupResults().length, 0, 'A delayed image read cannot populate its dismissed popup');
  assert.equal(test.context.popupClosed, 1, 'Minimize cancels the pending clipboard popup');
  assert.equal(test.context.mainWindow.minimizeCalls, shouldMinimize ? 1 : 0,
    'The shared shortcut cancels pending popup work in every main-window state');
}
{
  const test = clipboardFixture();
  const oldRead = deferred();
  const started = deferred();
  test.context.clipboard.read = () => { started.resolve(); return oldRead.promise; };
  const pending = test.trigger('Cmd+Alt+V');
  await started.promise;
  test.context.hotkeysEnabled = false;
  oldRead.resolve([]);
  await pending;
  assert.equal(test.actions().filter(action => action.type === 'translate-clipboard').length, 0,
    'Disabling hotkeys also suppresses an already pending read');
  assert.equal(test.popupResults().length, 0, 'Disabling hotkeys suppresses pending popup text too');
}
{
  const test = clipboardFixture();
  test.context.clipboard.read = async () => { throw new Error('synthetic read failure'); };
  await test.trigger('Cmd+Alt+V');
  assert.deepEqual(test.popupResults(), [{ requestId: 1, text: '', notice: '读取剪贴板失败' }]);
  const delayedFailure = deferred();
  const started = deferred();
  test.context.clipboard.read = () => { started.resolve(); return delayedFailure.promise; };
  const older = test.trigger('Cmd+Alt+V');
  await started.promise;
  test.context.clipboard.read = async () => [];
  await test.trigger('Cmd+Alt+V');
  delayedFailure.reject(new Error('stale failure'));
  await older;
  assert.deepEqual(test.popupResults(), [
    { requestId: 1, text: '', notice: '读取剪贴板失败' },
    { requestId: 3, text: '', notice: '剪贴板是空的' }
  ], 'A stale read failure never reports against the latest request');
}
{
  const test = clipboardFixture();
  const pendingRead = deferred();
  const started = deferred();
  test.context.clipboard.read = () => { started.resolve(); return pendingRead.promise; };
  const pending = test.trigger('Cmd+Alt+V');
  await started.promise;
  test.context.currentPopup = null;
  pendingRead.resolve([]);
  await pending;
  assert.equal(test.popupResults().length, 0, 'Dismissing a pending popup prevents a late clipboard result');
  assert.equal(test.context.shown, 0, 'Dismissing a pending popup cannot later reveal the main window');
}
{
  const test = clipboardFixture();
  test.context.clipboard.read = async () => [{ types: ['image/png'], getType: async () => ({
    size: 32 * 1024 * 1024 + 1, arrayBuffer() { throw new Error('must reject before materializing an oversized image'); }
  }) }];
  await test.trigger('Cmd+Alt+V');
  assert.equal(test.popupResults()[0].notice, '读取剪贴板失败',
    'Oversized clipboard images produce a visible popup failure');
}
console.log('macOS native IPC boundaries, resource paths, settings and shared popup passed.');
