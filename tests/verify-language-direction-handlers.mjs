/* Exercises submitted translation handlers with synthetic DOM, transport and writers. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const app = new TextDecoder('utf-8', { fatal: true }).decode(
  await readFile(new URL('../web/app.js', import.meta.url))).replace(/\r\n/g, '\n');
function section(start, end) {
  const first = app.indexOf(start);
  const last = app.indexOf(end, first + start.length);
  assert.ok(first >= 0 && last > first, `Production section exists: ${start}`);
  return app.slice(first, last);
}
function handler(name) {
  const start = `  function ${name}()`;
  return section(start, '\n  function ');
}
const production = [
  section('  /* ---------------- Translation tasks ---------------- */',
    '  /* ---------------- Smart language direction ---------------- */'),
  section('  /* ---------------- Smart language direction ---------------- */', '  function runText()'),
  handler('runText'), handler('runSyllable'),
  section('  function splitChunks(text, size)', '  function runDoc()'), handler('runDoc'),
].join('\n');

function fixture({ src = 'auto', tgt = 'en', defaultTarget = 'zh', image = null } = {}) {
  const requests = [];
  const notices = [];
  const nodes = new Map();
  const writers = new Map();
  const state = { src, tgt, image, model: {
    text: 'submitted-text-model', syllable: 'submitted-syllable-model', doc: 'submitted-doc-model',
  } };
  let context;
  function node(id) {
    if (!nodes.has(id)) nodes.set(id, {
      value: '', textContent: '', style: {}, disabled: false, hidden: true,
      classList: { remove() {} },
      dispatchEvent() {
        if (id === 'src-lang') state.src = this.value;
        if (id === 'tgt-lang') state.tgt = this.value;
        if (id === 'src-lang' || id === 'tgt-lang') context.languageEditRevision++;
      },
    });
    return nodes.get(id);
  }
  node('src-lang').value = src;
  node('tgt-lang').value = tgt;
  node('syl-count').value = '12';
  node('doc-chunk').value = '60';
  const prompt = (kind, values) => JSON.stringify({ kind, ...values });
  context = vm.createContext({
    state, activePreferences: { translation: { targetLanguage: defaultTarget } },
    imageSeq: 0, MAX_SRC: 8000, Bridge: { isDesktop: true }, AbortController,
    Event: class Event { constructor(type) { this.type = type; } },
    performance: { now: () => 0 }, $: node,
    langName: (code) => ({ zh: '中文', en: '英语', ja: '日语', fr: '法语' })[code] || code,
    stopTaskDockMotion() {},
    startWriter(out) {
      const writer = {
        closed: false, stopped: false,
        push(text) { if (!this.closed) out.textContent += text; },
        commit(text, final) { out.textContent = text; this.closed = Boolean(final); },
        stop() { this.stopped = true; this.closed = true; },
      };
      writers.set(out, writer);
      return writer;
    },
    setBusy(button, busy) { button.disabled = busy; },
    outText(out, text) { out.textContent = text; },
    fmtSeconds: (ms) => `${ms} ms`,
    toast: (message) => notices.push(message),
    maxTokensFor: () => 512,
    basePayload: (model, content, maxTokens) => ({
      model, messages: [{ role: 'user', content }], max_tokens: maxTokens,
    }),
    plainPrompt: (text, source, target) => prompt('plain', { text, source, target }),
    buildInstructionPrompt: (text, instruction, source, target) =>
      prompt('instruction', { text, instruction, source, target }),
    buildImagePrompt: (text, instruction, source, target) =>
      prompt('image', { text, instruction, source, target }),
    buildSyllablePrompt: (text, syllables, target) => prompt('syllable', { text, syllables, target }),
    chatStream: (payload, onDelta, signal, sourceText) => new Promise((resolve, reject) => {
      requests.push({ payload, onDelta, signal, sourceText, resolve, reject });
    }),
  });
  vm.runInContext(production, context);
  return { context, requests, notices, node, state, writers };
}

const settle = async () => { for (let turn = 0; turn < 20; turn++) await Promise.resolve(); };
const translationPrompt = (request) => JSON.parse(request.payload.messages[0].content);
const reply = (request, text) => request.resolve({ text, ms: 2 });
let checks = 0;

{
  const test = fixture({ defaultTarget: 'ja' });
  const text = 'Please confirm the meeting time tomorrow morning.';
  test.node('src').value = text;
  test.node('instruct').value = 'Keep a polite tone.';
  test.context.runText();
  assert.equal(test.requests.length, 1, 'Text submission waits for classification');
  const classifier = test.requests[0];
  assert.equal(classifier.onDelta, null, 'Classification cannot stream into the translation writer');
  assert.equal(classifier.payload.model, 'index-mt-9b');
  assert.equal(classifier.sourceText, text);
  assert.equal(test.node('out-text').textContent, '');
  test.state.model.text = 'newly-selected-model';
  reply(classifier, 'YES');
  await settle();
  assert.equal(test.requests.length, 2);
  const translation = test.requests[1];
  assert.deepEqual(translationPrompt(translation), {
    kind: 'instruction', text, instruction: 'Keep a polite tone.', source: 'en', target: 'ja',
  }, 'The submitted instruction uses the detected source and configured default target');
  assert.equal(translation.payload.model, 'submitted-text-model');
  assert.equal(translation.signal, classifier.signal, 'Both requests belong to one cancellable task');
  assert.equal(test.state.src, 'en');
  assert.equal(test.state.tgt, 'ja');
  reply(translation, '合成译文');
  await settle();
  assert.equal(test.context.taskFor('text').result, '合成译文');
  assert.equal(test.context.taskFor('text').current, null);
  assert.equal(test.node('out-text').textContent, '合成译文');
  checks++;
}
{
  const test = fixture({ src: 'zh' });
  const text = 'This ordinary sentence has enough evidence for a language check.';
  test.node('src').value = text;
  test.context.runText();
  reply(test.requests[0], 'NO');
  await settle();
  assert.equal(test.requests.length, 2);
  assert.deepEqual(translationPrompt(test.requests[1]), {
    kind: 'plain', text, source: 'zh', target: 'en',
  }, 'A negative classification continues translation in the submitted direction');
  reply(test.requests[1], 'synthetic result');
  await settle();
  assert.equal(test.context.taskFor('text').current, null);
  checks++;
}
{
  const test = fixture({ src: 'zh' });
  const text = 'Please translate this English sentence with the requested syllable count.';
  test.node('syl-src').value = text;
  test.context.runSyllable();
  assert.equal(test.requests.length, 1, 'Syllable translation waits for classification');
  test.node('syl-count').value = '99';
  test.state.model.syllable = 'newly-selected-model';
  reply(test.requests[0], 'YES');
  await settle();
  assert.equal(test.requests.length, 2);
  assert.deepEqual(translationPrompt(test.requests[1]), {
    kind: 'syllable', text, syllables: '12', target: 'zh',
  }, 'The submitted count and switched target survive later UI edits');
  assert.equal(test.requests[1].payload.model, 'submitted-syllable-model');
  reply(test.requests[1], '已完成');
  await settle();
  assert.equal(test.context.taskFor('syllable').result, '已完成');
  assert.equal(test.context.taskFor('syllable').current, null);
  checks++;
}
{
  const test = fixture({ src: 'zh' });
  test.node('syl-src').value = 'Please translate this English sentence after checking its language.';
  test.context.runSyllable();
  const classifier = test.requests[0];
  test.context.cancelTask('syllable', false);
  assert.equal(classifier.signal.aborted, true);
  reply(classifier, 'YES');
  await settle();
  assert.equal(test.requests.length, 1, 'A late classification cannot translate a cancelled syllable task');
  assert.equal(test.context.taskFor('syllable').current, null);
  assert.equal(test.state.src, 'zh');
  assert.equal(test.state.tgt, 'en');
  checks++;
}

const documentText = 'First English paragraph describes an ordinary morning.\n\n' +
  'Second English paragraph describes the planned meeting.\n\n' +
  'Third English paragraph confirms all the details.';
{
  const test = fixture();
  test.node('doc-src').value = documentText;
  test.context.runDoc();
  assert.equal(test.requests.length, 1, 'Document submission classifies before its first chunk');
  assert.equal(test.requests[0].sourceText, documentText, 'Classification receives the submitted document');
  reply(test.requests[0], 'YES');
  await settle();
  test.state.model.doc = 'newly-selected-model';
  test.node('src-lang').value = 'fr';
  test.node('src-lang').dispatchEvent();
  test.node('tgt-lang').value = 'ja';
  test.node('tgt-lang').dispatchEvent();
  test.node('doc-chunk').value = '2000';
  test.context.activePreferences.translation.targetLanguage = 'ja';
  const translated = [];
  for (let index = 1; test.context.taskFor('doc').current && index < 10; index++) {
    const request = test.requests[index];
    assert.ok(request, 'Each document chunk starts after the previous one finishes');
    const prompt = translationPrompt(request);
    assert.equal(prompt.kind, 'plain');
    assert.equal(prompt.source, 'en');
    assert.equal(prompt.target, 'zh', 'Every chunk keeps the direction fixed at submission');
    assert.equal(request.payload.model, 'submitted-doc-model');
    translated.push(prompt.text);
    reply(request, `chunk ${index}`);
    await settle();
  }
  assert.ok(translated.length >= 3, 'The synthetic document exercises several chunks');
  assert.equal(translated.join(''), documentText, 'The chunk requests cover the complete submitted document');
  assert.equal(test.requests.filter(request => request.onDelta === null).length, 1,
    'The document is classified once, independently of its chunk count');
  assert.equal(test.context.taskFor('doc').current, null);
  assert.equal(test.context.taskFor('doc').result,
    translated.map((text, index) => `chunk ${index + 1}`).join('\n\n'));
  assert.equal(test.node('doc-bar').style.width, '100%');
  checks++;
}
{
  const test = fixture();
  test.node('doc-src').value = documentText;
  test.context.runDoc();
  reply(test.requests[0], 'YES');
  await settle();
  reply(test.requests[1], 'completed first chunk');
  await settle();
  assert.equal(test.requests.length, 3);
  test.requests[2].reject(new Error('synthetic chunk failure'));
  await settle();
  assert.equal(test.context.taskFor('doc').result, 'completed first chunk');
  assert.equal(test.node('out-doc').textContent, 'completed first chunk',
    'A failed later chunk preserves completed translation');
  assert.match(test.node('meta-doc').textContent, /第 2 块失败：synthetic chunk failure/);
  assert.equal(test.context.taskFor('doc').current, null);
  assert.equal(test.writers.get(test.node('out-doc')).stopped, true);
  checks++;
}
{
  const test = fixture();
  const text = 'This English introduction should not decide the entire document. '.repeat(35) +
    '\n\n' + '后半部分是需要保留原始翻译方向的中文正文。'.repeat(150);
  assert.ok(text.length > 2000);
  test.node('doc-src').value = text;
  test.node('doc-chunk').value = '1200';
  test.context.runDoc();
  const translated = [];
  for (let index = 0; test.context.taskFor('doc').current && index < 20; index++) {
    const request = test.requests[index];
    assert.ok(request);
    assert.equal(typeof request.onDelta, 'function',
      'An oversized mixed document bypasses partial classification');
    const prompt = translationPrompt(request);
    assert.equal(prompt.source, 'auto');
    assert.equal(prompt.target, 'en', 'Oversized input preserves the submitted direction for every chunk');
    translated.push(prompt.text);
    reply(request, `preserved chunk ${index + 1}`);
    await settle();
  }
  assert.equal(translated.join(''), text);
  assert.equal(test.requests.filter(request => request.onDelta === null).length, 0);
  assert.equal(test.context.taskFor('doc').current, null);
  assert.equal(test.state.src, 'auto');
  assert.equal(test.state.tgt, 'en');
  checks++;
}
{
  const image = 'data:image/png;base64,c3ludGhldGlj';
  const test = fixture({ src: 'zh', image });
  const text = 'English reference text must not determine the language of an image.';
  test.node('src').value = text;
  test.context.runText();
  assert.equal(test.requests.length, 1);
  const translation = test.requests[0];
  assert.equal(typeof translation.onDelta, 'function', 'Image translation bypasses classification');
  assert.deepEqual(JSON.parse(translation.payload.messages[0].content[0].text), {
    kind: 'image', text, instruction: '', source: 'zh', target: 'en',
  });
  assert.equal(translation.payload.messages[0].content[1].image_url.url, image);
  reply(translation, 'synthetic image translation');
  await settle();
  assert.equal(test.context.taskFor('text').result, 'synthetic image translation');
  assert.equal(test.context.taskFor('text').current, null);
  checks++;
}

console.log(`Language-direction handler integration: ${checks}/${checks} synthetic checks passed.`);
