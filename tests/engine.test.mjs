// node --test web/tests/*.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { Engine, Plan, GRACE, dist, splits, DIFFICULTY, WORKOUT } from '../engine.js';
import { fromOSM, stepText } from '../places.js';
const S = { lat: 52.95303, lon: -1.15021 }, up = m => ({ lat: S.lat + m / 111194.9, lon: S.lon });
function mission({ metres = 2500, workout = 'chase', difficulty = 'proper', back = false } = {}) {
  const end = up(metres), mid = up(metres / 2), d = dist(S, end);
  return { target: { ...end, radius: 45 }, difficulty, workout, fiveK: 1800, out: { points: [S, mid, end], distance: d, steps: [{ at: mid, text: 'Turn left' }], isReal: true },
    home: back ? { points: [end, mid, S], distance: d, steps: [], isReal: true } : null };
}
function run(m, { effort = 1, noise = 0, stopAt = null, stopFor = 0 } = {}) {
  const e = new Engine(m, 0), ev = e.start(); let pos = 0, stopped = 0;
  for (let now = 1; now < 20000 && e.phase !== 'finished'; now++) {
    if (stopAt != null && pos >= stopAt && stopped < stopFor) stopped++;
    else if (e.phase !== 'cooldown') pos += (e.phase === 'home' ? -1 : 1) * 1000 / (e.targetPace * effort);
    ev.push(...e.tick(now, { ...up(pos + (Math.random() * 2 - 1) * noise), time: now, accuracy: 8 }));
  }
  return { e, ev };
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);
const said = (ev, k) => ev.filter(x => x.key === k).length;

test('following the plan beats every deadline, and deadlines are reasonable', () => {
  for (const difficulty in DIFFICULTY) for (const workout in WORKOUT) for (const metres of [700, 1500, 4000, 9000]) {
    const l = `${difficulty} ${workout} ${metres}`, m = mission({ metres, workout, difficulty }), { e } = run(m), plan = new Plan({ distance: m.out.distance, ...m });
    assert.equal(e.phase, 'finished', l); assert.ok(e.arrivalTime <= plan.deadline + 3, l); assert.equal(e.caught, 0, l);
    const pace = plan.deadline / (metres / 1000); assert.ok(pace > 360 && pace < 600, l + pace);
  }
});
test('matches the deadline the iPhone app gives', () => assert.equal(new Plan({ distance: 2133, workout: 'chase', difficulty: 'proper', fiveK: 1800 }).deadline, 935));
test('slow runner is late and caught but finishes', () => {
  const { e, ev } = run(mission(), { effort: 1.4 }); assert.ok(e.arrivalTime > 1000); assert.ok(e.caught > 0 && e.dignity < 100); assert.equal(said(ev, 'timeout'), 1); assert.equal(said(ev, 'minute'), 1);
});
test('crossings are free up to the limit', () => {
  const t = o => run(mission(), o).e.arrivalTime, clean = t(); near(t({ stopAt: 1000, stopFor: 90 }), clean, 6); near(t({ stopAt: 1000, stopFor: 400 }) - clean, 400 - GRACE, 10);
});
test('there and back', () => { const { e, ev } = run(mission({ back: true })); assert.ok(e.gotHome); near(e.distance, 5000, 200); assert.equal(ev.filter(x => x.type === 'navigate').length, 1); near(splits(e.track, 1000).length, 4, 1); });
test('noisy GPS does not inflate distance', () => { const { e } = run(mission({ metres: 3000 }), { noise: 4 }); near(e.distance, 3000, 240); });
test('pause, jumps and GPS loss', () => {
  const e = new Engine(mission(), 0), at = (m, time) => ({ ...up(m), time, accuracy: 8 });
  for (let i = 1; i <= 60; i++) e.tick(i, at(i * 3, i));
  const d = e.distance, c = e.clock; e.pause(); e.tick(660, at(900, 660)); assert.deepEqual([e.distance, e.clock], [d, c]);
  e.resume(660); e.tick(661, at(900, 661)); e.tick(662, at(1500, 662)); assert.equal(e.distance, d);
  const g = new Engine(mission(), 0), ev = [];
  for (let i = 1; i <= 200; i++) ev.push(...g.tick(i, i >= 60 && i <= 120 ? null : at(i * 2.6, i)));
  assert.equal(said(ev, 'gps'), 1); assert.equal(said(ev, 'gpsok'), 1); near(g.distance, 520, 20); near(g.clock, 200, 1);
});
test('places and directions', () => {
  const el = (id, tags) => ({ type: 'node', id, lat: 1 + id / 100, lon: 1, tags });
  const t = fromOSM([el(1, { amenity: 'pub', name: 'The Fox' }), el(2, { amenity: 'pub' }), el(3, { leisure: 'park', name: 'Big Park' }), el(4, { amenity: 'pub', name: 'Club', access: 'private' })]);
  assert.deepEqual(t.map(x => x.name), ['The Fox', 'Big Park']); assert.ok(!JSON.stringify(t).includes('{name}'));
  assert.equal(stepText({ name: 'High Street', maneuver: { type: 'turn', modifier: 'left' } }), 'Turn left onto High Street.');
  assert.equal(stepText({ name: 'X', maneuver: { type: 'new name', modifier: 'straight' } }), null);
});
test('every line the app asks for exists', () => {
  const book = JSON.parse(readFileSync(new URL('../content/script.json', import.meta.url))), src = ['engine.js', 'app.js'].map(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join();
  for (const [, k] of src.matchAll(/(?:say|lines|nag)\('(\w+)'/g)) if (k !== 'chase') assert.ok(book[k], k);
});
