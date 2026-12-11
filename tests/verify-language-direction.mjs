/* Exercises the production language-direction helper with synthetic model replies. */
import assert from 'node:assert/strict';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const app = new TextDecoder('utf-8', { fatal: true }).decode(
  await readFile(new URL('../web/app.js', import.meta.url))).replace(/\r\n/g, '\n');
const helperStart = app.indexOf('  /* ---------------- Smart language direction ---------------- */');
assert.notEqual(helperStart, -1, 'The shared production direction helper is available');
const helperEnd = app.indexOf('  function runText()', helperStart);
assert.notEqual(helperEnd, -1, 'The direction helper is kept separate from the text handler');
const productionHelper = app.slice(helperStart, helperEnd);

const sampleHandler = (name) => {
  const start = app.indexOf(`  function ${name}()`);
  const end = app.indexOf('\n  function ', start + 4);
  return app.slice(start, end < 0 ? app.length : end);
};
for (const handler of ['runText', 'runSyllable', 'runDoc']) {
  assert.match(sampleHandler(handler), /withSmartDirection\s*\(/,
    `${handler} uses the production direction classifier`);
}
assert.match(sampleHandler('runDoc'), /withSmartDirection[\s\S]*?next\(\)/,
  'A document direction is fixed before translating its chunks');
assert.match(app, /var languageEditRevision\s*=\s*0/);
assert.match(app, /activePreferences\.translation\.targetLanguage/,
  'Auto-source swaps read the configured default translation target');
assert.match(productionHelper, /index-mt-9b/);
assert.match(productionHelper, /payload\.stream\s*=\s*false/);
assert.match(productionHelper, /detected !== 'YES'/,
  'Only an exact positive model confirmation can switch the direction');

function fixture(options = {}) {
  const pending = [];
  const notices = [];
  const received = [];
  let current = options.current !== false;
  const state = { src: options.src || 'auto', tgt: options.tgt || 'zh', image: null };
  const languageSelects = {
    'src-lang': { value: state.src, dispatchEvent() {
      this.dispatched = true;
      state.src = this.value;
      context.languageEditRevision++;
    } },
    'tgt-lang': { value: state.tgt, dispatchEvent() {
      this.dispatched = true;
      state.tgt = this.value;
      context.languageEditRevision++;
    } },
  };
  const inputs = { src: { value: '' }, 'syl-src': { value: '' }, 'doc-src': { value: '' } };
  const context = vm.createContext({
    activePreferences: { translation: { targetLanguage: options.defaultTarget || 'zh' } },
    languageEditRevision: 0,
    textEditRevision: 0,
    syllableEditRevision: 0,
    docEditRevision: 0,
    imageSeq: 0,
    state,
    Event: class Event { constructor(type, init) { this.type = type; this.bubbles = init.bubbles; } },
    $: (id) => languageSelects[id] || inputs[id],
    langName: (code) => ({ zho_Hans: '中文', eng_Latn: '英语', ja: '日语', fr: '法语' })[code] || code,
    taskCurrent: () => current,
    basePayload: (model, prompt, maxTokens) => ({ model, prompt, maxTokens }),
    chatStream: (payload, onDelta, signal, sourceText) => new Promise((resolve, reject) => {
      pending.push({ payload, onDelta, signal, sourceText, resolve, reject });
    }),
    toast: (message) => notices.push(message),
  });
  vm.runInContext(productionHelper, context);

  function snapshot(text, overrides = {}) {
    const mode = overrides.mode || 'text';
    const inputId = overrides.inputId || (mode === 'doc' ? 'doc-src' : mode === 'syllable' ? 'syl-src' : 'src');
    const revisionName = `${mode}EditRevision`;
    inputs[inputId].value = text;
    return {
      mode, src: state.src, tgt: state.tgt,
      defaultTarget: context.activePreferences.translation.targetLanguage,
      languageRevision: context.languageEditRevision,
      revision: context[revisionName], getRevision: () => context[revisionName], inputId,
      image: null, imageSeq: 0, ...overrides,
    };
  }
  const task = { controller: { signal: 'synthetic signal' } };
  return { context, languageSelects, inputs, notices, pending, received, state, task, snapshot,
    cancel() { current = false; }, start(text, overrides) {
    const taskSnapshot = snapshot(text, overrides);
    context.withSmartDirection(task, taskSnapshot, text, (direction) => received.push(direction));
    return taskSnapshot;
  } };
}

const nextTurn = async () => { for (let index = 0; index < 6; index++) await Promise.resolve(); };
const receivedDirections = (test) => Array.from(test.received,
  (direction) => ({ src: direction.src, tgt: direction.tgt }));

{
  const test = fixture();
  const snapshot = test.start('你好', { tgt: 'zh' });
  assert.equal(test.pending.length, 0, 'The configured default target prevents an auto/zh no-op switch');
  assert.deepEqual(receivedDirections(test), [{ src: 'auto', tgt: 'zh' }]);
  assert.equal(snapshot.src, 'auto');
}
{
  const test = fixture({ src: 'auto', tgt: 'en', defaultTarget: 'zh' });
  test.start('This feature automatically switches the translation direction.');
  assert.equal(test.pending.length, 1, 'Eligible English source is classified separately before translation');
  assert.equal(test.pending[0].payload.model, 'index-mt-9b');
  assert.equal(test.pending[0].payload.prompt.includes('不要翻译'), true);
  assert.equal(test.pending[0].signal, test.task.controller.signal,
    'Classification uses the translation task cancellation signal');
  assert.deepEqual(test.received, [], 'Classification output does not enter translation output');
  test.pending[0].resolve({ text: 'YES', ms: 4 });
  await nextTurn();
  assert.deepEqual(receivedDirections(test), [{ src: 'en', tgt: 'zh' }]);
  assert.deepEqual([test.languageSelects['src-lang'].value, test.languageSelects['tgt-lang'].value], ['en', 'zh']);
  assert.equal(test.languageSelects['src-lang'].dispatched, true, 'Programmatic swap dispatches change events');
  assert.deepEqual(test.state, { src: 'en', tgt: 'zh', image: null }, 'Both change listeners receive the new pair');
}
{
  const test = fixture({ src: 'auto', tgt: 'zh', defaultTarget: 'en' });
  test.start('请在明天上午确认会议安排。');
  assert.equal(test.pending.length, 1);
  test.pending[0].resolve({ text: 'YES', ms: 4 });
  await nextTurn();
  assert.deepEqual(receivedDirections(test), [{ src: 'zh', tgt: 'en' }],
    'An auto-source swap uses the configured default target');
}
{
  const test = fixture({ src: 'auto', tgt: 'eng_Latn', defaultTarget: 'ja' });
  test.start('Please confirm the meeting time tomorrow morning.');
  test.pending[0].resolve({ text: 'YES', ms: 4 });
  await nextTurn();
  assert.deepEqual(receivedDirections(test), [{ src: 'eng_Latn', tgt: 'ja' }],
    'Auto-source swaps honor non-bilingual configured default targets');
}
{
  const test = fixture({ src: 'fr', tgt: 'eng_Latn', defaultTarget: 'zh' });
  test.start('This sentence is clearly written in the English language.');
  test.pending[0].resolve({ text: 'YES', ms: 4 });
  await nextTurn();
  assert.deepEqual(receivedDirections(test), [{ src: 'eng_Latn', tgt: 'fr' }],
    'Alias language codes and manually selected source targets preserve their original codes');
}
{
  const test = fixture({ src: 'zh', tgt: 'en', defaultTarget: 'zh' });
  test.start('A clear English sentence has two words and enough evidence.');
  test.pending[0].resolve({ text: 'YES', ms: 4 });
  await nextTurn();
  assert.deepEqual(receivedDirections(test), [{ src: 'en', tgt: 'zh' }]);
}
for (const text of ['gift', 'chat', 'die', 'no', 'https://example.org/docs', '12345', 'const value = 42;']) {
  const test = fixture({ src: 'zh', tgt: 'en' });
  test.start(text);
  assert.equal(test.pending.length, 0, `${JSON.stringify(text)} skips unreliable or non-language input`);
  assert.deepEqual(receivedDirections(test), [{ src: 'zh', tgt: 'en' }]);
}
for (const tgt of ['zh', 'en']) {
  for (const text of [
    '请 review 这个 API 的错误信息。',
    '请在明天上午确认会议安排，版本标记为 A。',
    'The parameter 中文名称 is required.',
    '请在明天上午确认会议安排，然后 review the results.',
    '明日の朝、会議の時間を確認してください。 Please confirm the meeting time.',
    'const value = "请在明天上午确认会议安排，并自动切换翻译方向。";',
  ]) {
    const src = tgt === 'zh' ? 'en' : 'zh';
    const test = fixture({ src, tgt });
    test.start(text);
    assert.equal(test.pending.length, 0, 'Known mixed scripts and code never rely on a model YES');
    assert.deepEqual(receivedDirections(test), [{ src, tgt }]);
  }
}
{
  const test = fixture({ src: 'zh', tgt: 'en' });
  test.start('Bitte bestätigen Sie morgen früh die Uhrzeit des Treffens.');
  test.pending[0].resolve({ text: '德语', ms: 4 });
  await nextTurn();
  assert.deepEqual(receivedDirections(test), [{ src: 'zh', tgt: 'en' }], 'Other-language labels preserve the user direction');
  assert.deepEqual(test.notices, [], 'An unsupported language is not presented as a classification error');
}
{
  const test = fixture({ src: 'auto', tgt: 'en', defaultTarget: 'zh' });
  test.start('English sentence with enough words for a direction check.');
  const error = new Error('synthetic connectivity failure');
  test.pending[0].reject(error);
  await nextTurn();
  assert.deepEqual(receivedDirections(test), [{ src: 'auto', tgt: 'en' }],
    'A classification service error preserves and continues the original translation');
  assert.equal(test.notices.length, 1, 'A service error produces one actionable notice');
}
{
  const test = fixture({ src: 'auto', tgt: 'en', defaultTarget: 'zh' });
  test.start('English sentence with enough words for a direction check.');
  const abort = new Error('cancelled'); abort.name = 'AbortError';
  test.pending[0].reject(abort);
  await nextTurn();
  assert.deepEqual(receivedDirections(test), [], 'Cancellation does not fall through to a translation request');
}
{
  const test = fixture({ src: 'auto', tgt: 'en', defaultTarget: 'zh' });
  const submittedText = 'English sentence with enough words for a direction check.';
  test.start(submittedText);
  test.inputs.src.value = 'new manual input now owns the field';
  test.context.textEditRevision = 1;
  test.pending[0].resolve({ text: 'YES', ms: 4 });
  await nextTurn();
  assert.deepEqual(receivedDirections(test), [{ src: 'en', tgt: 'zh' }],
    'The original request keeps the detected translation direction when the editor changes');
  assert.deepEqual([test.languageSelects['src-lang'].value, test.languageSelects['tgt-lang'].value], ['auto', 'en'],
    'A late classification never changes the current language controls');
}

for (const reply of ['NO', '英语', 'YES.', 'YES\nNO', '', '不确定']) {
  const test = fixture({ src: 'zh', tgt: 'en' });
  test.start('This English sentence contains enough words to classify safely.');
  test.pending[0].resolve({ text: reply, ms: 4 });
  await nextTurn();
  assert.deepEqual(receivedDirections(test), [{ src: 'zh', tgt: 'en' }],
    `${JSON.stringify(reply)} does not authorize an automatic swap`);
  assert.equal(test.languageSelects['src-lang'].dispatched, undefined);
  assert.deepEqual(test.notices, [], 'A negative or malformed reply is a conservative fallback');
}
for (const overrides of [{ image: 'data:image/png;base64,synthetic' }, { tgt: 'ja' }, { src: 'en', tgt: 'en' }]) {
  const test = fixture({ src: 'zh', tgt: 'en' });
  test.start('This English sentence contains enough words to classify safely.', overrides);
  assert.equal(test.pending.length, 0, 'Images, unsupported targets and identical language pairs skip classification');
  assert.equal(test.received.length, 1);
}
{
  const test = fixture({ src: 'zho_Hans', tgt: 'zh' });
  test.start('请在明天上午确认会议安排。');
  assert.equal(test.pending.length, 0, 'Alias codes for the same language cannot trigger a no-op swap');
}
for (const mode of ['text', 'syllable', 'doc']) {
  for (const change of ['input revision', 'source', 'target', 'language revision', 'default target']) {
    const test = fixture({ src: 'auto', tgt: 'en', defaultTarget: 'zh' });
    test.start('This English sentence contains enough words to classify safely.', { mode });
    if (change === 'input revision') test.context[`${mode}EditRevision`]++;
    if (change === 'source') test.languageSelects['src-lang'].value = 'fr';
    if (change === 'target') test.languageSelects['tgt-lang'].value = 'ja';
    if (change === 'language revision') test.context.languageEditRevision++;
    if (change === 'default target') test.context.activePreferences.translation.targetLanguage = 'ja';
    const expectedControls = [test.languageSelects['src-lang'].value, test.languageSelects['tgt-lang'].value];
    test.pending[0].resolve({ text: 'YES', ms: 4 });
    await nextTurn();
    assert.deepEqual(receivedDirections(test), [{ src: 'en', tgt: 'zh' }],
      `${mode} preserves the submitted direction after a later ${change} change`);
    assert.deepEqual([test.languageSelects['src-lang'].value, test.languageSelects['tgt-lang'].value], expectedControls,
      `${mode} does not overwrite controls after a later ${change} change`);
    assert.equal(test.languageSelects['src-lang'].dispatched, undefined);
  }
}
for (const change of ['image revision', 'attached image']) {
  const test = fixture({ src: 'auto', tgt: 'en', defaultTarget: 'zh' });
  test.start('This English sentence contains enough words to classify safely.');
  if (change === 'image revision') test.context.imageSeq++;
  else test.state.image = 'new image';
  test.pending[0].resolve({ text: 'YES', ms: 4 });
  await nextTurn();
  assert.deepEqual(receivedDirections(test), [{ src: 'en', tgt: 'zh' }]);
  assert.deepEqual([test.languageSelects['src-lang'].value, test.languageSelects['tgt-lang'].value], ['auto', 'en'],
    `A later ${change} prevents stale control updates`);
}
for (const response of ['success', 'failure']) {
  const test = fixture({ src: 'zh', tgt: 'en' });
  test.start('This English sentence contains enough words to classify safely.');
  test.cancel();
  if (response === 'success') test.pending[0].resolve({ text: 'YES', ms: 4 });
  else test.pending[0].reject(new Error('late synthetic failure'));
  await nextTurn();
  assert.deepEqual(test.received, [], `A cancelled task ignores a late classification ${response}`);
  assert.equal(test.languageSelects['src-lang'].dispatched, undefined);
  assert.deepEqual(test.notices, [], 'Cancelled tasks do not report stale service failures');
}
for (const mode of ['text', 'syllable', 'doc']) {
  const test = fixture({ src: 'zh', tgt: 'en' });
  const mixedText = 'An English opening sentence with enough evidence. '.repeat(45) +
    '正文采用中文，不能只看英文开头就切换整篇的翻译方向。'.repeat(100);
  test.start(mixedText, { mode });
  assert.equal(test.pending.length, 0, `${mode} never classifies only a prefix of a longer input`);
  assert.deepEqual(receivedDirections(test), [{ src: 'zh', tgt: 'en' }]);
}
{
  const test = fixture({ src: 'zh', tgt: 'en' });
  const text = 'A complete English sentence. '.repeat(100).slice(0, 2000);
  test.start(text);
  assert.equal(test.pending.length, 1, 'A complete input at the classification limit can still switch');
  assert.equal(test.pending[0].sourceText, text, 'Classification covers the entire submitted input');
  assert.ok(test.pending[0].payload.prompt.endsWith(text));
  test.pending[0].resolve({ text: 'YES', ms: 4 });
  await nextTurn();
  assert.deepEqual(receivedDirections(test), [{ src: 'en', tgt: 'zh' }]);
}

console.log('Model-driven bilingual direction, fallback, cancellation and input-safety checks passed.');

const recordedReports = process.argv.slice(2);
if (recordedReports.length) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const resolvedRoot = await realpath(root);
  const sourceReports = [];
  const results = [];
  const metrics = {
    rowCount: 0, classificationCount: 0, knownPositiveCount: 0,
    skippedKnownPositiveCount: 0, actualSwapCount: 0, unsafeFalseSwapCount: 0,
  };
  for (const filename of recordedReports) {
    const resolved = path.resolve(root, filename);
    const relative = path.relative(root, resolved);
    assert.ok(relative && relative !== '..' && !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative), 'Recorded probe reports must be inside this repository');
    const resolvedReport = await realpath(resolved);
    const resolvedRelative = path.relative(resolvedRoot, resolvedReport);
    assert.ok(resolvedRelative && resolvedRelative !== '..' && !resolvedRelative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(resolvedRelative), 'Recorded probe reports cannot link outside this repository');
    const sourceReport = relative.split(path.sep).join('/');
    const report = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readFile(resolvedReport)));
    assert.ok(Array.isArray(report.results) && report.results.length,
      `${sourceReport} must contain recorded synthetic probe results`);
    sourceReports.push({ path: sourceReport, model: report.model,
      recordedAt: report.recordedAt, rawModelMetrics: report.metrics });
    for (const [index, result] of report.results.entries()) {
      const label = `${sourceReport} row ${index + 1}`;
      assert.ok(result && typeof result === 'object', `${label}: invalid recorded result`);
      assert.ok(!result.error, `${label}: recorded probe error: ${String(result.error)}`);
      assert.ok(result.targetCode === 'zh' || result.targetCode === 'en',
        `${label}: targetCode must identify Chinese or English`);
      assert.equal(typeof result.code, 'string', `${label}: missing expected language code`);
      assert.equal(typeof result.text, 'string', `${label}: missing synthetic source text`);
      assert.equal(typeof result.output, 'string', `${label}: missing recorded model reply`);
      const source = result.targetCode === 'zh' ? 'en' : 'zh';
      const test = fixture({ src: source, tgt: result.targetCode, defaultTarget: source });
      test.start(result.text);
      assert.ok(test.pending.length <= 1, `${label}: classification runs at most once`);
      const classified = test.pending.length === 1;
      if (classified) {
        metrics.classificationCount++;
        test.pending[0].resolve({ text: result.output, ms: result.ms || 0 });
        await nextTurn();
      }
      const directions = receivedDirections(test);
      assert.equal(directions.length, 1, `${label}: translation receives exactly one direction`);
      const swapped = directions[0].src === result.targetCode && directions[0].tgt === source;
      assert.ok(swapped || (directions[0].src === source && directions[0].tgt === result.targetCode),
        `${label}: the result must be the original pair or its swap`);
      const knownPositive = result.code === result.targetCode;
      const skippedKnownPositive = knownPositive && !classified;
      metrics.rowCount++;
      if (knownPositive) metrics.knownPositiveCount++;
      if (skippedKnownPositive) metrics.skippedKnownPositiveCount++;
      if (swapped) metrics.actualSwapCount++;
      if (swapped && !knownPositive) metrics.unsafeFalseSwapCount++;
      results.push({ sourceReport, row: index + 1, code: result.code,
        targetCode: result.targetCode, recordedOutput: result.output, classified,
        skippedKnownPositive, swapped });
    }
  }
  const recordedAt = new Date().toISOString();
  const reportName = `language-direction-application-replay-${recordedAt.replace(/[:.]/g, '-')}.json`;
  const output = new URL(`../.build/${reportName}`, import.meta.url);
  await mkdir(new URL('../.build/', import.meta.url), { recursive: true });
  await writeFile(output, JSON.stringify({
    recordedAt,
    scope: 'Actual production direction helper replay with synthetic DOM/transport and recorded live-model replies; excludes live translation, browser and native-device acceptance.',
    sourceReports, metrics, results,
  }, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  console.log(`Production direction replay: ${metrics.rowCount} rows; ` +
    `${metrics.classificationCount} classifications; ${metrics.skippedKnownPositiveCount} skipped known positives; ` +
    `${metrics.actualSwapCount} actual swaps; ${metrics.unsafeFalseSwapCount} unsafe false swaps. ` +
    `Report: .build/${reportName}`);
  assert.equal(metrics.unsafeFalseSwapCount, 0,
    'The production helper may swap only when the known source language matches the selected target');
}
