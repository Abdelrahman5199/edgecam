// Offline agent: every answer is computed from the log, never invented.
const T = {
  ar: { none: 'لسه مفيش عربيات متسجلة.', count: (n, o) => `عدّى ${n} عربية${o}.`, fast: (v, c) => `أسرع عربية كانت ${v} كم/س الساعة ${c}.`, avg: v => `متوسط السرعة ${v} كم/س.`,
    over: (n, l) => `${n} عربية عدّت حد السرعة (${l} كم/س).`, inc: (n, k, c) => `اتسجل ${n} حادثة. آخرها ${k} الساعة ${c}.`, noinc: 'مفيش حوادث متسجلة.', stopped: 'عربية واقفة على الحلبة', person: 'شخص جنب الحلبة',
    acc: (a, b, e) => `الـ AI عدّ ${a} من ${b} عربية${e === null ? '' : `، ومتوسط خطأ السرعة ${e} كم/س`}.`, ok: 'الكاميرا شغالة طبيعي.', loss: 'إشارة الكاميرا مقطوعة.', frozen: 'الصورة مجمّدة على نفس الكادر.', bad: n => `${n} فريم تالف اتشال.`, last: n => ` في آخر ${n} دقيقة`,
    help: 'اسألني عن أسرع عربية، العدد، متوسط السرعة، المخالفات، الحوادث، دقة الـ AI، أو حالة الكاميرا.' },
  en: { none: 'No cars recorded yet.', count: (n, o) => `${n} cars passed${o}.`, fast: (v, c) => `The fastest car did ${v} km/h at ${c}.`, avg: v => `Average speed is ${v} km/h.`,
    over: (n, l) => `${n} cars broke the ${l} km/h limit.`, inc: (n, k, c) => `${n} incidents recorded. Latest: ${k} at ${c}.`, noinc: 'No incidents recorded.', stopped: 'car stopped on track', person: 'person beside the track',
    acc: (a, b, e) => `The AI counted ${a} of ${b} cars${e === null ? '' : `, with an average speed error of ${e} km/h`}.`, ok: 'The camera is working normally.', loss: 'The camera signal is lost.', frozen: 'The image is frozen.', bad: n => ` ${n} corrupt frames were dropped.`, last: n => ` in the last ${n} min`,
    help: 'Ask me about the fastest car, the count, average speed, violations, incidents, AI accuracy or camera health.' },
};
export function ask(question, ctx) {
  const q = question.toLowerCase().replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[\u064b-\u0652]/g, '');
  const lang = /[\u0600-\u06ff]/.test(q) ? 'ar' : 'en', t = T[lang], has = r => r.test(q);
  const m = q.match(/(?:اخر|last)\s+(\d+)\s*(?:دقي|دقا|min)/), mins = m ? Math.min(+m[1], 1440) : has(/اخر دقي|last min/) ? 1 : 0;
  const log = mins ? ctx.log.filter(e => e.wall >= ctx.now - mins * 60000) : ctx.log;
  const clock = e => new Date(e.wall).toLocaleTimeString('en-GB'), pass = log.filter(e => e.kind === 'pass' && e.label === 'vehicle'), timed = pass.filter(e => e.speed >= 0), over = mins ? t.last(mins) : '';
  if (has(/دقه|دقيق ال|خطا|accura|error/) && !m) return t.acc(ctx.score.ai, ctx.score.real, ctx.score.err);
  if (has(/كاميرا|فريم|اشاره|camera|signal|health/)) return (ctx.health === 'ok' ? t.ok : ctx.health === 'loss' ? t.loss : t.frozen) + (ctx.corrupt ? ' ' + t.bad(ctx.corrupt).trim() : '');
  if (has(/حادث|حوادث|واقف|عطل|شخص|مشكل|incident|crash|stopp|person|problem/)) { const i = log.filter(e => e.kind !== 'pass'); return i.length ? t.inc(i.length, t[i[0].kind], clock(i[0])) : t.noinc; }
  if (has(/مخالف|حد السرع|limit|violat|speeding/)) return t.over(timed.filter(e => e.speed > ctx.limit).length, ctx.limit);
  if (has(/اسرع|fastest|top speed|quickest/)) { if (!timed.length) return t.none; const b = timed.reduce((a, e) => e.speed > a.speed ? e : a); return t.fast(Math.round(b.speed), clock(b)); }
  if (has(/متوسط|average|mean/)) return timed.length ? t.avg(Math.round(timed.reduce((a, e) => a + e.speed, 0) / timed.length)) : t.none;
  if (has(/كام|عدد|how many|count|عدت|عدي/)) return t.count(pass.length, over);
  return t.help;
}
