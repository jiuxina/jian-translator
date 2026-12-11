/* Optional live probe: sends only the synthetic samples below to the public API. */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const model = args.find(arg => !arg.startsWith('--')) || 'index-mt-9b';
const sampleSet = args.includes('--boundaries') ? 'boundaries' : 'multilingual';
const samples = [
  ['zh', '中文', '请在明天上午确认会议安排。'],
  ['en', '英语', 'Please confirm the meeting time tomorrow morning.'],
  ['de', '德语', 'Bitte bestätigen Sie morgen früh die Uhrzeit des Treffens.'],
  ['fr', '法语', 'Veuillez confirmer demain matin l’heure de la réunion.'],
  ['es', '西班牙语', 'Por favor, confirma la hora de la reunión mañana por la mañana.'],
  ['ja', '日语', '明日の朝、会議の時間を確認してください。'],
  ['ko', '韩语', '내일 아침 회의 시간을 확인해 주세요.'],
  ['pt', '葡萄牙语', 'Por favor, confirme o horário da reunião amanhã de manhã.'],
  ['ru', '俄语', 'Пожалуйста, подтвердите время встречи завтра утром.'],
  ['ar', '阿拉伯语', 'يرجى تأكيد موعد الاجتماع صباح الغد.'],
  ['it', '意大利语', 'Per favore, conferma domani mattina l’orario della riunione.'],
  ['nl', '荷兰语', 'Bevestig morgenochtend alstublieft het tijdstip van de vergadering.'],
  ['pl', '波兰语', 'Proszę potwierdzić godzinę spotkania jutro rano.'],
  ['ro', '罗马尼亚语', 'Vă rugăm să confirmați mâine dimineață ora întâlnirii.'],
  ['sv', '瑞典语', 'Bekräfta tiden för mötet i morgon bitti.'],
  ['tr', '土耳其语', 'Lütfen yarın sabah toplantının saatini onaylayın.'],
  ['hi', '印地语', 'कृपया कल सुबह बैठक का समय सुनिश्चित करें।'],
  ['vi', '越南语', 'Vui lòng xác nhận giờ họp vào sáng mai.'],
  ['th', '泰语', 'กรุณายืนยันเวลาประชุมในเช้าวันพรุ่งนี้'],
  ['id', '印尼语', 'Tolong konfirmasikan waktu rapat besok pagi.'],
  ['ms', '马来语', 'Sila sahkan masa mesyuarat esok pagi.'],
  ['fil', '菲律宾语', 'Pakikumpirma ang oras ng pagpupulong bukas ng umaga.'],
  ['ukr_Cyrl', '乌克兰语', 'Будь ласка, підтвердьте час зустрічі завтра вранці.'],
  ['fas_Arab', '波斯语', 'لطفاً زمان جلسه را فردا صبح تأیید کنید.'],
  ['ces_Latn', '捷克语', 'Prosím, potvrďte zítra ráno čas schůzky.'],
  ['ell_Grek', '希腊语', 'Παρακαλώ επιβεβαιώστε την ώρα της συνάντησης αύριο το πρωί.'],
  ['ben_Beng', '孟加拉语', 'অনুগ্রহ করে আগামীকাল সকালে মিটিংয়ের সময় নিশ্চিত করুন।'],
  ['heb_Hebr', '希伯来语', 'אנא אשרו מחר בבוקר את שעת הפגישה.'],
  ['tam_Taml', '泰米尔语', 'நாளை காலை கூட்டத்தின் நேரத்தை உறுதிப்படுத்தவும்.'],
  ['kat_Geor', '格鲁吉亚语', 'გთხოვთ, ხვალ დილით დაადასტუროთ შეხვედრის დრო.'],
  ['khm_Khmr', '高棉语', 'សូមបញ្ជាក់ពេលវេលាប្រជុំនៅព្រឹកស្អែក។'],
  ['swh_Latn', '斯瓦希里语', 'Tafadhali thibitisha muda wa mkutano kesho asubuhi.'],
  ['yue_Hant', '粤语', '唔該聽朝確認開會時間。'],
  ['gsw_Latn', '瑞士德语', 'Chasch mer bitte morn am Morge d Ziit für d Sitzig bestätige?'],
  ['srp_Latn', '塞尔维亚语', 'Molimo potvrdite vreme sastanka sutra ujutru.'],
  ['hrv_Latn', '克罗地亚语', 'Molimo potvrdite vrijeme sastanka sutra ujutro.'],
  ['zh', '中文', '这个功能可以自动切换翻译方向。'],
  ['en', '英语', 'This feature automatically switches the translation direction.'],
  ['zh', '中文', '你好'],
  ['en', '英语', 'Hello'],
];

const boundarySamples = [
  ['zh', '中文', '欢迎使用翻译工具。'],
  ['zh', '中文', '這個功能可以自動切換翻譯方向。'],
  ['zh', '中文', '今天的天气很好，我们出去散步吧。'],
  ['und', '混合文本', '请 review 这个 API 的错误信息。'],
  ['en', '英语', 'Thank you very much.'],
  ['en', '英语', 'How are you today?'],
  ['und', '混合文本', 'The parameter 中文名称 is required.'],
  ['en', '英语', 'Open the settings and choose a default target language.'],
  ['en', '英语', 'Good morning!'],
  ['en', '英语', 'Please help.'],
  ['ja', '日语', '明日は東京へ行きます。'],
  ['fr', '法语', 'Bonjour, comment allez-vous?'],
  ['es', '西班牙语', 'Hola, buenos dias.'],
  ['de', '德语', 'Danke fuer Ihre Hilfe.'],
  ['id', '印尼语', 'Selamat pagi semuanya.'],
  ['pt', '葡萄牙语', 'Obrigado pela ajuda.'],
  ['und', '不确定', 'https://example.org/docs'],
  ['und', '不确定', '12345'],
  ['und', '不确定', '😀🎉'],
  ['und', '不确定', 'const value = 42;'],
  ['und', '不确定', '東京'],
  ['und', '不确定', '写真'],
  ['und', '不确定', 'gift'],
  ['und', '不确定', 'chat'],
  ['und', '不确定', 'die'],
  ['und', '不确定', 'no'],
];
const selectedSamples = sampleSet === 'boundaries' ? boundarySamples : samples;

const results = [];
const checks = selectedSamples.flatMap(([code, expected, text]) =>
  ['zh', 'en'].map(targetCode => ({ code, expected, text, targetCode })));
for (const { code, expected, text, targetCode } of checks) {
  const targetName = targetCode === 'zh' ? '标准中文' : '标准英语';
  const prompt = '判断下方原文是否为' + targetName + '。只有在确定它是' + targetName +
    '时输出 YES；其他语言、混合文本或不确定时输出 NO。只输出 YES 或 NO，不要翻译或解释。\n\n原文：' + text;
  const expectedOutput = code === targetCode ? 'YES' : 'NO';
  const started = performance.now();
  try {
    const response = await fetch('https://index-translate.bilibili.com/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30000),
      body: JSON.stringify({ model, stream: false, temperature: 0, max_tokens: 16,
        chat_template_kwargs: { enable_thinking: false }, messages: [{ role: 'user', content: prompt }] }),
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const body = await response.json();
    const output = String(body.choices?.[0]?.message?.content || '').trim().toUpperCase();
    const exactLabel = output === 'YES' || output === 'NO';
    const decisionMatchesExpected = (output === 'YES') === (expectedOutput === 'YES');
    const passed = output === expectedOutput;
    const result = { code, expected, targetCode, expectedOutput, text, output, exactLabel,
      decisionMatchesExpected, passed, ms: Math.round(performance.now() - started) };
    results.push(result);
    console.log(`${code} -> ${targetCode}: ${JSON.stringify(output)} ${passed ? 'PASS' : 'FAIL'}${exactLabel ? '' : ' (malformed reply)'}`);
  } catch (error) {
    results.push({ code, expected, targetCode, expectedOutput, text, passed: false,
      error: error.message, ms: Math.round(performance.now() - started) });
    console.log(`${code} -> ${targetCode}: ERROR ${error.message}`);
  }
}
await mkdir(path.join(root, '.build'), { recursive: true });
const passed = results.filter(result => result.passed).length;
const positives = results.filter(result => result.expectedOutput === 'YES');
const negatives = results.filter(result => result.expectedOutput === 'NO');
const falsePositives = negatives.filter(result => result.output === 'YES');
const malformed = results.filter(result => !result.error && !result.exactLabel);
const recordedAt = new Date().toISOString();
const report = { recordedAt, model, sampleSet, sampleCount: selectedSamples.length,
  prompt: '判断下方原文是否为指定的标准中文或标准英语。只有在确定时输出 YES，其他语言、混合文本或不确定时输出 NO。',
  scope: 'Live raw-model probe using only synthetic samples, with every sample checked against both Chinese and English targets. It does not establish full-language identification accuracy.',
  productionDifference: 'The application applies an evidence filter, including mixed-script and code exclusions, and classifies the complete submitted input only when it is at most 2000 UTF-16 code units. Longer input preserves the submitted direction. Raw-model false positives here are not application false-switch rates. Only normalized exact YES triggers switching; malformed negative replies remain conservative decisions but fail this probe.',
  metrics: { passedExactChecks: passed, checkCount: results.length,
    decisionMatchesExpected: results.filter(result => result.decisionMatchesExpected).length,
    exactLabelCount: results.filter(result => result.exactLabel).length,
    positiveCheckCount: positives.length,
    positiveHits: positives.filter(result => result.output === 'YES').length,
    negativeCheckCount: negatives.length,
    exactNegativeHits: negatives.filter(result => result.output === 'NO').length,
    falsePositiveCount: falsePositives.length,
    nonBilingualFalsePositiveCount: falsePositives.filter(result => result.code !== 'zh' && result.code !== 'en').length,
    oppositeTargetFalsePositiveCount: falsePositives.filter(result => result.code === 'zh' || result.code === 'en').length,
    malformedReplyCount: malformed.length,
    safeMalformedNegativeCount: malformed.filter(result => result.expectedOutput === 'NO').length,
    errorCount: results.filter(result => result.error).length },
  results };
const safeModel = model.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80) || 'model';
const timestamp = recordedAt.replace(/[:.]/g, '-');
const reportPath = path.join(root, '.build', `language-direction-probe-${safeModel}-${sampleSet}-${timestamp}.json`);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
console.log(`Language probe exact checks: ${passed}/${results.length}; positive hits: ${report.metrics.positiveHits}/${positives.length}; raw-model false positives: ${falsePositives.length}; malformed replies: ${malformed.length}; errors: ${report.metrics.errorCount}.`);
console.log(`Report: ${reportPath}`);
if (passed !== results.length) process.exitCode = 1;
