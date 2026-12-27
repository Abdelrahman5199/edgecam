// node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Race, calibration } from '../lab/web/sim.js';
import { loadVision } from '../lab/web/vision.js';
import { ask } from '../lab/web/agent.js';

test('nvrd and the page share one calibration', () => {
  assert.equal(fs.readFileSync(new URL('../lab/calib.txt', import.meta.url), 'utf8').trim(), calibration().map(r => r.join(',')).join(';'));
});
test('cars stay on track and keep lapping', () => {
  const r = new Race(10);
  for (let i = 0; i < 60 * 90; i++) { r.step(1 / 60); for (const c of r.cars) assert.ok(Math.abs(c.d) < 7 && c.v >= 0 && c.v < 75); }
  assert.ok(r.cars.every(c => c.lap >= 3) && r.truth.length > 20);
});
test('a stopped car halts in view of the camera, then leaves', () => {
  const r = new Race(8);
  for (let i = 0; i < 60 * 30; i++) r.step(1 / 60);
  assert.ok(r.stopCar());
  assert.ok(!r.stopCar(), 'one incident at a time');
  let halted = false;
  for (let i = 0; i < 60 * 80; i++) { r.step(1 / 60); const c = r.cars.find(c => c.stopAt !== null); if (c && c.v < 0.1) halted ||= Math.abs(r.gap(r.track.sCam, c.s) - 6) < 3; }
  assert.ok(halted && r.cars.every(c => c.stopAt === null));
});
test('WebAssembly CRC detects a flipped bit', async () => {
  const v = await loadVision(640, 360, calibration());
  v.frame().fill(100);
  const a = v.crc();
  v.frame()[1234] ^= 64;
  assert.notEqual(v.crc(), a);
});
test('agent answers from the log in the language of the question', () => {
  const now = Date.now(), e = (kind, speed, ago) => ({ kind, speed, label: 'vehicle', wall: now - ago });
  const c = { now, limit: 200, health: 'ok', corrupt: 0, score: { ai: 3, real: 3, err: 4.2 }, log: [e('pass', 190, 1000), e('pass', 231, 5000), e('stopped', 0, 9000), e('pass', 150, 600000)] };
  assert.match(ask('أسرع عربية؟', c), /231/);
  assert.match(ask('كام عربية عدّت في آخر ٥ دقايق؟', c), /عدّى 2/);
  assert.match(ask('How many cars passed?', c), /^3 cars/);
  assert.match(ask('كام مخالفة؟', c), /^1 /);
  assert.match(ask('فيه حوادث؟', c), /واقفة/);
  assert.match(ask('دقة الـ AI؟', c), /3 من 3.*4\.2/);
  assert.match(ask('Camera health?', c), /working normally/);
  assert.match(ask('Fastest car?', { ...c, log: [] }), /No cars/);
});
