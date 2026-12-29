import { Race, TEAMS, NUMBERS, CCTV, calibration, V } from './sim.js';
import { Renderer } from './gl.js';
import { loadVision } from './vision.js';
import { ask } from './agent.js';

const TXT = {
  ar: { by: 'تصميم', title: 'معمل EdgeCam للسباقات', yellow: 'علم أصفر: هدّي السرعة', brakeBtn: 'فرامل', kmh: 'كم/س', loading: 'بنجهّز الحلبة…', eye: 'كاميرا الـ AI', replay: 'إعادة', counted: 'عدّها الـ AI', real: 'العدد الحقيقي', error: 'خطأ السرعة (كم/س)',
    time: 'وقت السباق', weather: 'الجو', speed: 'سرعة المحاكاة', cars: 'عدد العربيات', driver: 'مين اللي بيسوق؟', driveHelp: 'سوق العربية الحمرا رقم 7. البنزين تلقائي، وعليك الاتجاه والفرامل: من أزرار الشاشة أو أسهم الكيبورد.',
    onTrack: 'حوادث على الحلبة', stopCar: 'وقّف عربية', walk: 'شخص جنب الحلبة', testHelp: 'اعمل حادثة وشوف الـ AI هيكتشفها ولا لأ.', faults: 'أعطال الكاميرا', noise: 'تشويش الصورة', limit: 'حد السرعة (كم/س)', auto: 'العلم الأصفر التلقائي', autoHelp: 'لو الـ AI شاف عربية واقفة أو شخص، كل العربيات بتهدّي لوحدها.', log: 'السجل', askBtn: 'اسأل', clips: 'تسجيلات الجهاز',
    left: 'شمال', right: 'يمين', tabs: { scene: 'السباق', test: 'اختبار', ai: 'النتائج', ask: 'اسأل', device: 'الجهاز' }, cams: { tv: 'بث تلفزيوني', chase: 'ورا العربية', hood: 'من جوه', heli: 'هليكوبتر', cctv: 'كاميرا الـ AI' },
    light: { day: 'نهار', sunset: 'غروب', night: 'ليل' }, wet: { no: 'ناشف', yes: 'مطر' }, rate: { 0: 'إيقاف', .25: 'بطيء ¼', 1: 'عادي' }, drive: { no: 'الكمبيوتر', yes: 'أنا' }, fault: { none: 'سليمة', loss: 'قطع الإشارة', freeze: 'تجميد', corrupt: 'فريمات تالفة' }, onoff: { yes: 'شغال', no: 'مقفول' },
    h: { ok: 'شغالة', loss: 'مفيش إشارة', frozen: 'الصورة مجمّدة', learn: 'بتتعلم المشهد' }, ev: { pass: 'عربية عدّت', stopped: 'عربية واقفة', person: 'شخص جنب الحلبة', over: 'تعدّت السرعة' }, play: 'إعادة', empty: 'لسه مفيش أحداث. أول عربية هتظهر هنا.', bad: n => `${n} فريم تالف اتشال`,
    page: 'بيشتغل كله جوه المتصفح', dev: 'متوصل ببرنامج الجهاز nvrd', hold: 'العربية هتقف قدام الكاميرا بعد ثواني.', walkGo: 'الشخص داخل قدام الكاميرا.', busy: 'فيه حادثة شغالة دلوقتي. استنى لما تخلص.', nogl: 'المتصفح ده مش بيدعم WebGL2. جرّب Chrome أو Safari حديث.', cut: 'اقطع الكهرباء', on: 'رجّع الكهرباء', off: 'الجهاز مطفي',
    dstat: s => `${s.fps.toFixed(1)} فريم/ثانية، ${s.corrupt} فريم تالف، ${(s.used_bytes / 1048576).toFixed(1)} MB تسجيلات`, clip: { ready: 'شغّل', recovered: 'شغّل (مسترجع)', recording: 'بيتسجل', failed: 'فشل', expired: 'اتمسح' }, ph: 'اكتب سؤالك', hello: 'اسألني عن أي حاجة الكاميرا سجلتها.', chips: ['أسرع عربية؟', 'كام عربية عدّت؟', 'كام مخالفة؟', 'فيه حوادث؟', 'دقة الـ AI؟', 'حالة الكاميرا؟'], other: 'English' },
  en: { by: 'By', title: 'EdgeCam race lab', yellow: 'Yellow flag: slow down', brakeBtn: 'Brake', kmh: 'km/h', loading: 'Preparing the circuit…', eye: 'AI camera', replay: 'Replay', counted: 'Counted by AI', real: 'Actual count', error: 'Speed error (km/h)',
    time: 'Time of day', weather: 'Weather', speed: 'Simulation speed', cars: 'Number of cars', driver: 'Who is driving?', driveHelp: 'Drive the red number 7. Throttle is automatic: you steer and brake, with the on-screen buttons or the arrow keys.',
    onTrack: 'Track incidents', stopCar: 'Stop a car', walk: 'Person by the track', testHelp: 'Cause an incident and see whether the AI catches it.', faults: 'Camera faults', noise: 'Image noise', limit: 'Speed limit (km/h)', auto: 'Automatic yellow flag', autoHelp: 'When the AI sees a stopped car or a person, every car slows down by itself.', log: 'Log', askBtn: 'Ask', clips: 'Device recordings',
    left: 'Left', right: 'Right', tabs: { scene: 'Race', test: 'Test', ai: 'Results', ask: 'Ask', device: 'Device' }, cams: { tv: 'TV broadcast', chase: 'Chase', hood: 'On board', heli: 'Helicopter', cctv: 'AI camera' },
    light: { day: 'Day', sunset: 'Sunset', night: 'Night' }, wet: { no: 'Dry', yes: 'Rain' }, rate: { 0: 'Pause', .25: 'Slow ¼', 1: 'Normal' }, drive: { no: 'Computer', yes: 'Me' }, fault: { none: 'Healthy', loss: 'Signal loss', freeze: 'Freeze', corrupt: 'Corrupt frames' }, onoff: { yes: 'On', no: 'Off' },
    h: { ok: 'Working', loss: 'No signal', frozen: 'Image frozen', learn: 'Learning the scene' }, ev: { pass: 'Car passed', stopped: 'Car stopped', person: 'Person by the track', over: 'Over the limit' }, play: 'Replay', empty: 'No events yet. The first car will appear here.', bad: n => `${n} corrupt frames dropped`,
    page: 'Runs entirely in this browser', dev: 'Connected to the nvrd device service', hold: 'A car will stop in front of the camera in a few seconds.', walkGo: 'A person is walking into view.', busy: 'An incident is already running. Wait for it to finish.', nogl: 'This browser does not support WebGL2. Try a recent Chrome or Safari.', cut: 'Cut the power', on: 'Restore power', off: 'The device is off',
    dstat: s => `${s.fps.toFixed(1)} frames/s, ${s.corrupt} corrupt frames, ${(s.used_bytes / 1048576).toFixed(1)} MB of clips`, clip: { ready: 'Play', recovered: 'Play (recovered)', recording: 'Recording', failed: 'Failed', expired: 'Deleted' }, ph: 'Type a question', hello: 'Ask me about anything the camera recorded.', chips: ['Fastest car?', 'How many cars passed?', 'Speed violations?', 'Any incidents?', 'AI accuracy?', 'Camera health?'], other: 'عربي' },
};
const $ = i => document.getElementById(i), el = (t, x, c) => { const e = document.createElement(t); if (x != null) e.textContent = x; if (c) e.className = c; return e; };
const S = { lang: /^ar/i.test(navigator.language) ? 'ar' : 'en', light: 'day', wet: 'no', rate: '1', drive: 'no', fault: 'none', auto: 'yes', cam: 'tv', cars: 8, noise: 4, limit: 200, tab: 'scene' };
const KEEP = ['lang', 'light', 'wet', 'auto', 'cam', 'cars', 'noise', 'limit'];
try { const o = JSON.parse(localStorage.getItem('edgecam-lab') || '{}'); for (const k of KEEP) if (typeof o[k] === typeof S[k]) S[k] = o[k]; } catch { /* storage may be unavailable */ }
const save = () => { try { localStorage.setItem('edgecam-lab', JSON.stringify(Object.fromEntries(KEEP.map(k => [k, S[k]])))); } catch { /* same */ } };
if (!TXT[S.lang]) S.lang = 'ar';
const t = () => TXT[S.lang];
if (matchMedia('(prefers-reduced-motion:reduce)').matches) { S.rate = '0'; S.cam = 'cctv'; }

const race = new Race(S.cars);
const warm = () => { for (let i = 0; i < 60 * 26; i++) race.step(1 / 60); race.truth = []; };
warm();
const W = CCTV.w, H = CCTV.h, FPS = 15;
let R, vis, device = null, dev = { power: true }, tracks = [], log = [], aiCount = 0, errs = [], health = 'learn', corrupt = 0, frames = 0, lastCrc = 0, same = 0, pending = false, feedAt = 0, scoreFrom = race.t, flagHold = 0, incidentSeen = 0, inflight = 0, replay = null, ring = [], evId = 0, settle = 0;
const rgba = new Uint8ClampedArray(W * H * 4), img = new ImageData(W, H), feed = $('feed').getContext('2d'), raw = Object.assign(document.createElement('canvas'), { width: W, height: H }), rawX = raw.getContext('2d');
const grain = Int8Array.from({ length: 65536 }, () => { let s = 0; for (let i = 0; i < 6; i++) s += Math.random(); return Math.max(-127, Math.min(127, (s - 3) * 1.42 * 30)); });

// --- texts and controls ---
const SEG = { light: ['light', ['day', 'sunset', 'night']], wet: ['wet', ['no', 'yes']], rate: ['rate', ['0', '.25', '1']], drive: ['drive', ['no', 'yes']], fault: ['fault', ['none', 'loss', 'freeze', 'corrupt']], auto: ['onoff', ['yes', 'no']] };
const label = (g, k) => t()[g][g === 'rate' ? +k : k];
function buttons(box, keys, name, now, pick, attr = 'aria-pressed') { box.replaceChildren(...keys.map(k => { const b = el('button', name(k)); b.type = 'button'; b.dataset.k = k; b.setAttribute(attr, String(k === now)); if (attr === 'aria-selected') b.setAttribute('role', 'tab'); b.onclick = () => { pick(k); }; return b; })); }
const mark = (box, k, attr = 'aria-pressed') => { for (const b of box.children) b.setAttribute(attr, String(b.dataset.k === k)); };
function set(k, v) {
  S[k] = v; save();
  if (k === 'light' || k === 'wet') { race.wet = S.wet === 'yes'; settle = race.t + 1.2; }
  if (k === 'drive') { race.drive = v === 'yes'; $('pad').hidden = v !== 'yes'; if (v === 'yes') { set('cam', 'chase'); race.cars[0].stopAt = null; } }
  if (k === 'fault' && device) post('/lab/set', { fault: { none: 'none', loss: 'signal_loss', freeze: 'freeze', corrupt: 'corrupt' }[v] });
  const box = document.querySelector(`[data-seg=${k}]`); if (box) mark(box, v);
  if (k === 'cam') { mark($('cams'), v); snap = true; }
  if (k === 'tab') { mark($('tabs'), v, 'aria-selected'); for (const p of document.querySelectorAll('[role=tabpanel]')) p.hidden = p.id !== 'p-' + v; }
}
function texts() {
  const x = t(); document.documentElement.lang = S.lang; document.documentElement.dir = S.lang === 'ar' ? 'rtl' : 'ltr';
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = x[e.dataset.t];
  for (const e of document.querySelectorAll('[data-l]')) e.setAttribute('aria-label', x[e.dataset.l]);
  $('lang').textContent = x.other; $('lang').lang = S.lang === 'ar' ? 'en' : 'ar'; $('mode').textContent = device ? x.dev : x.page; $('by').replaceChildren(`${x.by} `, Object.assign(el('bdi', 'Abdelrahman Kotb'), { lang: 'en' })); $('q').placeholder = x.ph; $('q').setAttribute('aria-label', x.ph); $('ans').textContent = x.hello;
  for (const [k, [g, keys]] of Object.entries(SEG)) buttons(document.querySelector(`[data-seg=${k}]`), keys, i => label(g, i), S[k], v => set(k, v));
  buttons($('cams'), Object.keys(x.cams), k => x.cams[k], S.cam, v => set('cam', v));
  buttons($('tabs'), Object.keys(x.tabs).filter(k => k !== 'device' || device), k => x.tabs[k], S.tab, v => set('tab', v), 'aria-selected');
  $('chips').replaceChildren(...x.chips.map(c => { const b = el('button', c); b.type = 'button'; b.onclick = () => { $('q').value = c; reply(c); }; return b; }));
  drawLog(); set('tab', S.tab); showHealth(); lastClips = '';
}
for (const k of ['cars', 'noise', 'limit']) { const i = $(k), show = () => { $(k + 'O').textContent = i.value; }; i.value = S[k]; show(); i.oninput = () => { S[k] = +i.value; show(); save(); if (k === 'cars') { race.reset(S.cars); warm(); resetAi(); snap = true; } if (k === 'limit') drawLog(); }; }
$('lang').onclick = () => { S.lang = S.lang === 'ar' ? 'en' : 'ar'; save(); texts(); };
const note = m => { $('tnote').textContent = m; };
$('stop').onclick = () => note(race.stopCar() ? t().hold : t().busy);
$('walk').onclick = () => note(race.sendPerson() ? t().walkGo : t().busy);
const score = () => ({ ai: aiCount, real: race.truth.filter(e => e.t > scoreFrom && e.t < race.t - 0.5).length, err: errs.length ? +(errs.reduce((a, b) => a + b, 0) / errs.length).toFixed(1) : null });
const reply = q => { $('ans').textContent = ask(q, { log, limit: S.limit, now: Date.now(), health: health === 'learn' ? 'ok' : health, corrupt, score: score() }); };
$('ask').onsubmit = e => { e.preventDefault(); if ($('q').value.trim()) reply($('q').value); };
const KEYS = { ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowDown: 'brake', s: 'brake', ' ': 'brake' };
for (const [e, v] of [['keydown', true], ['keyup', false]]) addEventListener(e, k => { const a = KEYS[k.key]; if (!a || !race.drive || /INPUT|BUTTON/.test(document.activeElement?.tagName) && k.key === ' ' || document.activeElement?.tagName === 'INPUT') return; race.input[a] = v; k.preventDefault(); });
for (const [i, a] of [['pl', 'left'], ['pr', 'right'], ['pb', 'brake']]) { const b = $(i); b.onpointerdown = e => { b.setPointerCapture(e.pointerId); race.input[a] = true; }; b.onpointerup = b.onpointercancel = () => { race.input[a] = false; }; b.oncontextmenu = e => e.preventDefault(); }

// --- AI camera ---
function resetAi() { aiCount = 0; errs = []; scoreFrom = race.t; tracks = []; vis?.reset(); }
function showHealth() {
  const h = $('health'); h.textContent = t().h[health] + (corrupt && S.fault === 'corrupt' ? ` · ${t().bad(corrupt)}` : ''); h.className = health === 'ok' || health === 'learn' ? '' : 'bad';
  $('over').hidden = health !== 'loss' || !!replay; $('over').textContent = t().h.loss;
}
function processFeed() {
  if (S.fault === 'loss') { if (health !== 'loss') { health = 'loss'; resetAi(); scoreFrom = 1e9; showHealth(); } return; }
  if (health === 'loss') { health = 'learn'; settle = race.t + 1.2; scoreFrom = race.t + 1.5; aiCount = 0; errs = []; showHealth(); }
  if (S.fault !== 'freeze' || !frames) {
    const d = img.data, k = S.noise / 30; let g = Math.random() * 65536 | 0;
    for (let y = 0; y < H; y++) for (let x = 0, s = (H - 1 - y) * W * 4, o = y * W * 4; x < W; x++, s += 4, o += 4) { const n = grain[g = (g + 1) & 65535] * k; d[o] = rgba[s] + n; d[o + 1] = rgba[s + 1] + n; d[o + 2] = rgba[s + 2] + n; d[o + 3] = 255; }
  }
  frames++;
  const f = vis.frame(), d = img.data;
  for (let i = 0, o = 0; i < W * H; i++, o += 4) f[i] = (66 * d[o] + 129 * d[o + 1] + 25 * d[o + 2] + 4224) >> 8;
  if (frames === 1) f.fill(128, W * H);
  const crc = vis.crc();
  if (S.fault === 'corrupt' && Math.random() < .3) f[Math.random() * W * H | 0] ^= 64;   // damaged in transit
  if (vis.crc() !== crc) { corrupt++; showHealth(); return; }
  same = crc === lastCrc ? same + 1 : 0; lastCrc = crc;
  const now = same >= FPS ? 'frozen' : race.t < settle ? 'learn' : 'ok';
  if (now !== health) { health = now; showHealth(); }
  const r = vis.process(race.t * 1000);
  tracks = race.t < settle ? [] : r.tracks;
  rawX.putImageData(img, 0, 0);
  raw.toBlob(b => { if (!b) return; ring.push(b); if (ring.length > 60) ring.shift(); if (device && dev.power && inflight < 3) { inflight++; fetch('/lab/frame', { method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'X-Timestamp': String(device + race.t * 1000) }, body: b }).catch(() => {}).finally(() => { inflight--; }); } }, 'image/jpeg', .88);
  if (race.t < settle) return;
  for (const e of r.events) {
    if (e.kind === 'pass') {
      if (e.label !== 'vehicle') continue;
      aiCount++;
      const real = race.truth.filter(x => !x.used && Math.abs(x.t - race.t) < 1.6).sort((a, b) => Math.abs(a.kmh - e.speed) - Math.abs(b.kmh - e.speed))[0];
      if (real && e.speed >= 0) { real.used = true; errs.push(Math.abs(real.kmh - e.speed)); if (errs.length > 100) errs.shift(); }
    } else { incidentSeen = race.t; if (S.auto === 'yes') { race.yellow = true; flagHold = race.t + 6; } }
    const item = { id: ++evId, wall: Date.now(), ...e };
    log.unshift(item); if (log.length > 300) log.pop();
    setTimeout(() => { item.clip = ring.slice(e.kind === 'pass' ? -32 : -45); for (const o of log.slice(24)) delete o.clip; }, e.kind === 'pass' ? 60 : 1000);
    drawLog();
  }
  if (tracks.some(k => k.stopped || k.label === 'person')) flagHold = Math.max(flagHold, race.t + 4);
  if (race.yellow && race.t > flagHold) race.yellow = false;
}
function overlay() {
  if (replay) return;
  feed.direction = S.lang === 'ar' ? 'rtl' : 'ltr';
  feed.drawImage(raw, 0, 0); feed.font = '700 17px Alexandria, sans-serif'; feed.lineWidth = 3; feed.textBaseline = 'bottom';
  for (const k of tracks) {
    const hot = k.stopped || k.label === 'person' || k.speed > S.limit, c = hot ? '#ff3b4e' : '#ffd400'; feed.strokeStyle = c; feed.strokeRect(k.x, k.y, k.w, k.h);
    const s = k.stopped ? t().ev.stopped : k.label === 'person' ? t().ev.person : k.speed >= 0 ? `${Math.round(k.speed)} ${t().kmh}` : ''; if (!s) continue;
    const w = feed.measureText(s).width + 12, x = Math.min(W - w, k.x - 1.5), y = Math.max(24, k.y - 2); feed.fillStyle = c; feed.fillRect(x, y - 23, w, 23); feed.fillStyle = hot ? '#fff' : '#1b1a19'; feed.textAlign = 'center'; feed.fillText(s, x + w / 2, y - 1);
  }
}
async function play(clip) {
  const me = replay = {}; $('rtag').hidden = false; $('over').hidden = true; $('feedbox').scrollIntoView({ block: 'nearest' });
  for (const b of clip) { if (replay !== me) return; const i = await createImageBitmap(b); feed.drawImage(i, 0, 0); i.close(); await new Promise(r => setTimeout(r, 110)); }
  if (replay === me) { replay = null; $('rtag').hidden = true; showHealth(); }
}
function drawLog() {
  const x = t(); if (!log.length) { $('log').replaceChildren(el('li', x.empty, 'm')); return; }
  $('log').replaceChildren(...log.slice(0, 24).map(e => {
    const over = e.kind === 'pass' && e.speed > S.limit, li = el('li', null, over || e.kind !== 'pass' ? 'hot' : ''), s = el('span'); s.append(el('span', x.ev[over ? 'over' : e.kind]), ' '); if (e.kind === 'pass' && e.speed >= 0) s.append(el('b', `${Math.round(e.speed)} ${x.kmh}`));
    li.append(s, el('span', new Date(e.wall).toLocaleTimeString('en-GB'), 'm')); const b = el('button', x.play); b.onclick = () => e.clip && play(e.clip); li.append(b); return li;
  }));
}

// --- cameras for the big view ---
let snap = true, eye = [0, 0, 0], at = [0, 0, 0], tv = 0;
const TV = [];
{ const T = race.track; for (let s = 0; s < T.len; s += T.len / 11) { const k = T.lerp(T.k, s), p = T.pose(s, (k > 0 ? -1 : 1) * 15.5); TV.push({ s, p: [p.x, 3.2 + TV.length % 3 * 1.6, p.z] }); } }
function camera(dt) {
  const T = race.track, ord = race.order(), c = race.drive ? race.cars[0] : ord[0], p = T.pose(c.s, c.d), a = p.a + c.psi * .5, f = [Math.cos(a), 0, Math.sin(a)], P = [p.x, .7, p.z]; let e, l, fov = 50, k = 1;
  if (S.cam === 'cctv') return { c, eye: CCTV.eye, at: CCTV.at, fov: R.view.w / R.view.h < 1.5 ? 50 : CCTV.fov, focus: [0, 0, 0] };
  if (S.cam === 'chase') { e = V.add(P, [-f[0] * 7.2, 1.75, -f[2] * 7.2]); l = V.add(P, [f[0] * 9, .35, f[2] * 9]); fov = 54 + c.v * .16; k = 1 - Math.exp(-dt * 9); }
  else if (S.cam === 'hood') { e = V.add(P, [f[0] * .2, .82, f[2] * .2]); l = V.add(P, [f[0] * 20, .1, f[2] * 20]); fov = 66; }
  else if (S.cam === 'heli') { const w = race.t * .07; e = V.add(P, [Math.cos(w) * 34, 27, Math.sin(w) * 34]); l = V.add(P, V.mul(f, 7)); fov = 44; k = 1 - Math.exp(-dt * 4); }
  else {
    let b = 0, m = 1e9; TV.forEach((q, i) => { const g = race.gap(c.s, q.s + 18), d = Math.min(g, T.len - g + 60); if (d < m) { m = d; b = i; } });
    if (b !== tv) { tv = b; snap = true; } e = TV[b].p; l = V.add(P, V.mul(f, 2.5)); const d = Math.hypot(...V.sub(e, P)); fov = Math.max(12, Math.min(52, 680 / d)); k = 1 - Math.exp(-dt * 14);
  }
  if (snap) { eye = e; at = l; snap = false; } else {
    // Follow in the moving frame, so speed does not turn into lag.
    const m = V.mul([Math.cos(p.a), 0, Math.sin(p.a)], c.v * dt); eye = S.cam === 'tv' ? e : V.mix(V.add(eye, m), e, k); at = V.mix(V.add(at, m), l, k);
  }
  return { c, eye, at, fov, focus: V.add(P, V.mul(f, S.cam === 'heli' ? 0 : 22)) };
}
const map = $('map').getContext('2d');
function hud(c) {
  const ord = race.order(); $('order').replaceChildren(...ord.slice(0, 8).map((q, i) => { const li = el('li'), s = el('i'); s.style.background = TEAMS[q.i][1]; li.append(el('b', i + 1), s, `${NUMBERS[q.i]} ${TEAMS[q.i][0]}`); return li; }));
  $('kmh').firstElementChild.textContent = Math.round(c.v * 3.6); $('flag').hidden = !race.yellow;
  const T = race.track, X = x => 14 + (x + 235) / 465 * 228, Z = z => 172 - (z + 180) / 185 * -0 - (5 - z) / 185 * 0 - (-z) / 180 * 150; map.clearRect(0, 0, 256, 184); map.beginPath(); for (let i = 0; i <= T.n; i += 6) map.lineTo(X(T.x[i % T.n]), Z(T.z[i % T.n])); map.closePath(); map.strokeStyle = race.yellow ? '#ffc400' : '#fff'; map.lineWidth = 7; map.stroke();
  map.fillStyle = '#ffd400'; map.fillRect(X(0) - 5, Z(0) - 13, 10, 26);
  for (const q of race.cars) { const p = T.pose(q.s, q.d); map.beginPath(); map.arc(X(p.x), Z(p.z), q === c ? 10 : 7, 0, 7); map.fillStyle = TEAMS[q.i][1]; map.fill(); map.strokeStyle = '#fff'; map.lineWidth = 2; map.stroke(); }
  const s = score(); $('nAi').textContent = s.ai; $('nReal').textContent = s.real; $('err').textContent = s.err ?? '–';
}

// --- loop, with resolution that adapts to the device ---
let scale = Math.min(1.5, devicePixelRatio || 1), slow = 0, last = 0, hudAt = 0;
function size() { const b = $('stage').getBoundingClientRect(); R.resize(Math.max(64, Math.round(b.width * scale / 2) * 2), Math.max(64, Math.round(b.height * scale / 2) * 2)); }
function step(dt) {
  for (let r = dt; r > 1e-6; r -= 1 / 60) race.step(Math.min(r, 1 / 60));
  R.light = S.light; R.wet = race.wet; R.clock += dt; if (dt) R.particles(dt);
  if (pending) { R.feedRead(rgba); pending = false; processFeed(); overlay(); }
  if (dt && race.t >= feedAt) { feedAt = Math.max(feedAt + 1 / FPS, race.t); R.feedDraw(); pending = true; }
  const cam = camera(dt); R.draw(cam); if ((hudAt += dt || .02) > .12) { hudAt = 0; hud(cam.c); }
}
function frame(ms) {
  requestAnimationFrame(frame); const real = Math.min(.1, (ms - last) / 1000); last = ms; if (document.hidden) return;
  if (real > .03) slow++; else slow = Math.max(0, slow - .5); if (slow > 40 && scale > .6) { scale *= .8; slow = 0; size(); }
  step(Math.min(real, .066) * +S.rate);
}

// --- optional link to the real device service ---
const post = (u, b) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).catch(() => {});
let lastClips = '';
async function poll() {
  try {
    dev = await (await fetch('/lab/state')).json(); $('power').textContent = dev.power ? t().cut : t().on;
    if (!dev.power) $('dstat').textContent = t().off; else {
      const s = await (await fetch('/api/status')).json(); $('dstat').textContent = `${t().h[s.health === 'no_signal' ? 'loss' : s.health === 'frozen' ? 'frozen' : 'ok']}. ${t().dstat(s)}`;
      const e = await (await fetch('/api/events?limit=20')).json(), k = JSON.stringify(e) + S.lang;
      if (k !== lastClips) { lastClips = k; $('clips').replaceChildren(...e.map(x => { const li = el('li'); li.append(el('span', new Date(x.start_ms).toLocaleTimeString('en-GB'))); const ok = ['ready', 'recovered'].includes(x.clip_status), b = el(ok ? 'button' : 'span', t().clip[x.clip_status], ok ? '' : 'm'); if (ok) b.onclick = () => { const v = $('vid'); v.hidden = false; v.src = '/api/clip/' + x.id; v.play().catch(() => {}); }; li.append(b); return li; })); }
    }
  } catch { /* the device is restarting */ }
  setTimeout(poll, 1000);
}
$('power').onclick = () => post('/lab/power', { on: !dev.power });

async function main() {
  texts(); race.wet = S.wet === 'yes';
  if (/^(localhost|127\.0\.0\.1)$|\.app\.github\.dev$/.test(location.hostname)) try { const r = await fetch('/lab/state'); if (r.ok) { device = Date.now() - race.t * 1000; poll(); texts(); } } catch { /* page only */ }
  await new Promise(r => setTimeout(r, 30));
  try { R = new Renderer($('gl'), race); } catch (e) { $('load').textContent = e.message === 'WebGL2' ? t().nogl : e.message; return; }
  vis = await loadVision(W, H, calibration()); settle = race.t + 1.2; scoreFrom = race.t + 1.2; feedAt = race.t;
  size(); new ResizeObserver(size).observe($('stage'));
  $('gl').addEventListener('webglcontextlost', e => { e.preventDefault(); location.reload(); });
  step(1 / 60); $('load').hidden = true;
  globalThis.lab = { step, race, S, set, log, score, R, get health() { return health; }, get corrupt() { return corrupt; }, get tracks() { return tracks; } };
  if (!globalThis.manual) requestAnimationFrame(m => { last = m; requestAnimationFrame(frame); });
}
main();
