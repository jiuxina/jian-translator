/* Shared Web / desktop popup transport. No UI state lives in this module. */
(function (root) {
  'use strict';

  // Track adjacent periods incrementally so chunk boundaries cannot hide a
  // loop, and a large delta cannot hide one behind a non-repeating suffix.
  function repetitionTracker() {
    var maxPeriod = 512, history = [], runs = [], position = 0, meaningfulAt = -1;
    var formatting = /[\s\u0021-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u007e\u2000-\u206f\u2500-\u257f\u3000-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/;
    var tracker = {
      copies: 1,
      push: function (text, limit) {
        for (var index = 0; index < text.length; index++) {
          var character = text.charAt(index);
          if (!formatting.test(character)) meaningfulAt = position;
          var available = Math.min(maxPeriod, position);
          for (var period = 1; period <= available; period++) {
            var run = character === history[(position - period) % maxPeriod] ? (runs[period] || 0) + 1 : 0;
            runs[period] = run;
            if (run < period || meaningfulAt < position - period + 1) continue;
            if (run >= tracker.copies * period) tracker.copies = Math.floor(run / period) + 1;
            if (limit && run >= (limit - 1) * period && run + period >= 64) return true;
          }
          // The longest period still needs this slot's old value above.
          history[position % maxPeriod] = character;
          position++;
        }
        return false;
      }
    };
    return tracker;
  }

  function repetitionGuard(sourceText) {
    var source = repetitionTracker(), output = repetitionTracker();
    // Bound synchronous source analysis, including unrestricted syllable input.
    if (typeof sourceText === 'string') source.push(sourceText.slice(0, 16000));
    // Translation can change a repeated unit's length. Allow room for source
    // repetition without trusting it as an unlimited output exemption.
    var limit = Math.max(8, source.copies * 2 + 2);
    return function (delta) {
      if (!output.push(delta, limit)) return;
      var error = new Error('检测到译文异常重复，已停止输出，请重试');
      error.name = 'TranslationRepetitionError';
      error.code = 'repetitive_output';
      throw error;
    };
  }

  async function request(url, payload, options) {
    options = options || {};
    var checkRepetition = repetitionGuard(options.sourceText);
    var started = performance.now(), firstAt = 0, collected = '', usage = null;
    var finishReason = null, terminal = false, timer = 0, reader = null, timedOut = false;
    var controller = new AbortController();
    var signal = options.signal;
    var cancellationError = null, rejectPending = null;
    function abortError() { var error = new Error('已取消'); error.name = 'AbortError'; return error; }
    function interrupt(error) {
      if (cancellationError) return;
      cancellationError = error;
      controller.abort();
      if (rejectPending) rejectPending(error);
    }
    function abort() { interrupt(abortError()); }
    if (signal) signal.addEventListener('abort', abort, { once: true });
    if (signal && signal.aborted) abort();
    function arm(ms) {
      clearTimeout(timer);
      timer = setTimeout(function () {
        timedOut = true;
        interrupt(new Error('请求超时，请重试'));
      }, ms);
    }
    // Only the current fetch/body read needs a cancellation callback. Reusing
    // one pending Promise in a race would retain a reaction for every chunk.
    function wait(promise) {
      return new Promise(function (resolve, reject) {
        function finish(error, value) {
          if (rejectPending === cancel) rejectPending = null;
          if (error) reject(error);
          else resolve(value);
        }
        function cancel(error) { finish(error); }
        rejectPending = cancel;
        Promise.resolve(promise).then(function (value) { finish(null, value); }, cancel);
        if (cancellationError) cancel(cancellationError);
      });
    }
    function accept(json) {
      if (json.error) throw new Error(json.error.message || String(json.error) || '服务返回错误');
      var choice = json.choices && json.choices[0];
      if (choice && choice.finish_reason != null) {
        finishReason = choice.finish_reason;
        if (finishReason === 'length') throw new Error('译文已截断（length），请缩短原文后重试');
        if (finishReason !== 'stop') throw new Error('翻译未正常完成：' + finishReason);
      }
      var delta = choice && ((choice.delta && choice.delta.content) || (choice.message && choice.message.content));
      if (typeof delta === 'string' && delta) {
        checkRepetition(delta);
        if (!firstAt) firstAt = performance.now();
        collected += delta;
        if (options.onDelta) options.onDelta(delta);
      }
      if (json.usage) usage = json.usage;
    }
    function result() {
      if (finishReason !== 'stop') throw new Error('响应中断，未收到完整结束信息，请重试');
      if (!collected.trim()) throw new Error('服务返回空译文，请重试');
      return { text: collected, usage: usage, ms: performance.now() - started,
        firstMs: firstAt ? firstAt - started : 0, finishReason: finishReason };
    }
    try {
      if (cancellationError) throw cancellationError;
      arm(options.connectTimeoutMs || 30000);
      var response = await wait(fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload), signal: controller.signal }));
      arm(options.idleTimeoutMs || 60000);
      if (!response.ok) {
        var body = await wait(response.text());
        throw new Error(options.describeError ? options.describeError(response.status, body) : 'HTTP ' + response.status);
      }
      var contentType = response.headers && response.headers.get('content-type') || '';
      if (/application\/json/i.test(contentType) || !response.body || typeof response.body.getReader !== 'function') {
        accept(await wait(response.json()));
        return result();
      }
      reader = response.body.getReader();
      var decoder = new TextDecoder(), buffer = '', data = [], eventName = '';
      function dispatch() {
        if (!data.length) { eventName = ''; return; }
        var raw = data.join('\n'); data = [];
        var kind = eventName; eventName = '';
        if (raw.trim() === '[DONE]') {
          if (finishReason !== 'stop') throw new Error('响应中断，缺少完整结束原因');
          terminal = true;
          return;
        }
        var json;
        try { json = JSON.parse(raw); } catch (_) { throw new Error('流式响应格式解析失败'); }
        if (kind === 'error') throw new Error(json.error && json.error.message || json.message || '服务返回错误');
        accept(json);
      }
      function line(value) {
        if (terminal) return;
        if (!value) { dispatch(); return; }
        if (value.charAt(0) === ':') return;
        var colon = value.indexOf(':');
        var key = colon === -1 ? value : value.slice(0, colon);
        var val = colon === -1 ? '' : value.slice(colon + 1);
        if (val.charAt(0) === ' ') val = val.slice(1);
        if (key === 'data') data.push(val);
        if (key === 'event') eventName = val;
      }
      function drain(eof) {
        var begin = 0;
        for (var index = 0; index < buffer.length; index++) {
          var ch = buffer.charAt(index);
          if (ch !== '\r' && ch !== '\n') continue;
          if (ch === '\r' && index === buffer.length - 1 && !eof) break;
          line(buffer.slice(begin, index));
          if (ch === '\r' && buffer.charAt(index + 1) === '\n') index++;
          begin = index + 1;
        }
        buffer = buffer.slice(begin);
        if (eof) { if (buffer) line(buffer); buffer = ''; dispatch(); }
      }
      while (true) {
        var chunk = await wait(reader.read());
        if (chunk.done) { buffer += decoder.decode(); drain(true); return result(); }
        arm(options.idleTimeoutMs || 60000);
        buffer += decoder.decode(chunk.value, { stream: true });
        drain(false);
        if (terminal) return result();
      }
    } catch (error) {
      if (timedOut) throw new Error('请求超时，请重试');
      throw error;
    } finally {
      clearTimeout(timer);
      rejectPending = null;
      if (signal) signal.removeEventListener('abort', abort);
      if (reader) {
        try { var cancelled = reader.cancel(); if (cancelled && cancelled.catch) cancelled.catch(function () {}); } catch (_) {}
      }
      controller.abort();
    }
  }
  root.ItTranslationStream = Object.freeze({ request: request });
})(typeof window !== 'undefined' ? window : globalThis);
