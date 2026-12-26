import { Engine, Plan, DIFFICULTY, WORKOUT, EFFORT, dist, splits } from './engine.js';
import { targetsNear, nottingham, walkingRoute } from './places.js';
import { Audio, Script, cast } from './audio.js';

// ---------- small helpers ----------
const app = document.getElementById('app');
/** Builds an element. Text always goes in as text, never as HTML, because place names come from the public map. */
function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.'), el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else if (v != null && v !== false) el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false)); return el;
}
const show = (...kids) => { app.className = ''; app.replaceChildren(...kids.flat().filter(Boolean)); scrollTo(0, 0); };
const read = (k, d) => { try { return JSON.parse(localStorage.getItem('legit.' + k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem('legit.' + k, JSON.stringify(v)); return true; } catch (e) { console.warn('[LegIt][store]', e.message); return false; } };
const set = Object.assign({ fiveK: 1800, miles: /^en-(GB|US)/.test(navigator.language), directions: true, onboarded: false, difficulty: 'proper', workout: 'chase', back: true, range: 'short' }, read('settings', {}));
const save = patch => { Object.assign(set, patch); write('settings', set); };
let runs = read('runs', []);
const saveRuns = () => {
  // If the browser's storage fills up, drop the oldest route lines before losing any times.
  while (!write('runs', runs)) { const r = runs.findLast(r => r.track.length); if (!r) break; r.track = []; }
};

const clock = s => { const n = Math.round(Math.abs(s)), p = x => String(x).padStart(2, '0'), g = s <= -0.5 ? '-' : ''; return n >= 3600 ? `${g}${Math.floor(n / 3600)}:${p(Math.floor(n / 60) % 60)}:${p(n % 60)}` : `${g}${Math.floor(n / 60)}:${p(n % 60)}`; };
const unit = () => set.miles ? 1609.344 : 1000;
const short = m => !set.miles && m < 995 ? `${Math.round(m / 10) * 10} m` : `${(m / unit()).toFixed(1)} ${set.miles ? 'mi' : 'km'}`;
const pace = p => p && p < 1800 ? clock(p * unit() / 1000) : '–:––';
const sayTime = s => { const n = Math.round(Math.abs(s)), m = Math.floor(n / 60), r = n % 60, a = `${m} minute${m === 1 ? '' : 's'}`, b = `${r} second${r === 1 ? '' : 's'}`; return !m ? b : !r ? a : `${a} and ${b}`; };
const sayDist = m => { if (m < (set.miles ? 320 : 950)) return `${Math.max(1, Math.round(m / 50)) * 50} metres`; const v = Math.round(m / unit() * 10) / 10; return `${v} ${set.miles ? 'mile' : 'kilometre'}${v === 1 ? '' : 's'}`; };
const COLOR = { warmup: '#a3c4ab', recover: '#a3c4ab', easy: '#e3cc85', tempo: '#faad4d', hard: '#ff7a3a', final: '#ff7a3a', sprint: '#f54d3d' };
const HEIGHT = { recover: 25, warmup: 35, easy: 45, tempo: 70, hard: 85, final: 90, sprint: 100 };
const stats = (...pairs) => h('div.stats', {}, pairs.map(([v, l, hot]) => h('div', {}, h(hot ? 'b.hot' : 'b', {}, v), h('span', {}, l))));
const seg = (label, options, value, pick) => h('div.seg', { role: 'group', 'aria-label': label }, options.map(([v, t]) => h('button', { 'aria-pressed': String(v === value), onclick: () => pick(v) }, t)));
const fiveKPicker = () => {
  const out = h('div.poster', { style: 'font-size:56px' }, clock(set.fiveK)), note = h('p.soft.small');
  const word = () => note.textContent = set.fiveK < 1200 ? 'Are you being chased already?' : set.fiveK < 1500 ? 'Annoyingly good.' : set.fiveK < 1800 ? 'Quick. The geese will need to train.' : set.fiveK < 2160 ? 'Very respectable.' : set.fiveK < 2520 ? 'Steady. Hard to spook.' : 'The scenic route. Excellent spy work.';
  word();
  return h('div', {}, out, h('input', { type: 'range', min: '960', max: '3300', step: '30', value: String(set.fiveK), 'aria-label': '5K time', oninput: e => { save({ fiveK: +e.target.value }); out.textContent = clock(set.fiveK); e.target.setAttribute('aria-valuetext', sayTime(set.fiveK)); word(); } }), note);
};
const unitsPicker = redraw => seg('Units', [[true, 'Miles'], [false, 'Kilometres']], set.miles, v => { save({ miles: v }); redraw(); });

function drawMap(el, { route, track, target, me }) {
  if (!window.L) { el.append(h('p.soft.small', { style: 'padding:16px' }, "The map didn't load. The mission still works.")); return null; }
  const map = L.map(el, { zoomControl: false, attributionControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  map.attributionControl.setPrefix(false);
  const ll = p => [p.lat, p.lon], box = [];
  if (route?.length) { L.polyline(route.map(ll), { color: '#e4561a', weight: 6 }).addTo(map); box.push(...route.map(ll)); }
  if (track?.length) {
    const parts = []; track.forEach((p, i) => { if (!i || p.gap) parts.push([]); parts.at(-1).push(ll(p)); });
    L.polyline(parts, { color: '#0e2a1e', weight: 5 }).addTo(map); box.push(...track.map(ll));
  }
  if (target) { L.circleMarker(ll(target), { radius: 9, color: '#172119', weight: 3, fillColor: '#ff7a3a', fillOpacity: 1 }).addTo(map); box.push(ll(target)); }
  if (me) { L.circleMarker(ll(me), { radius: 8, color: '#fff', weight: 3, fillColor: '#1c6fe0', fillOpacity: 1 }).addTo(map); box.push(ll(me)); }
  if (box.length) map.fitBounds(box, { padding: [22, 22], maxZoom: 16 });
  return map;
}
function dialog(cls, ...kids) {
  const d = h('dialog' + cls, {}, ...kids); d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal(); return d;
}

// ---------- GPS ----------
const gps = { here: null, error: null, watch: null, listeners: new Set() };
function startGPS() {
  if (!navigator.geolocation) { gps.error = 'none'; return; }
  if (gps.watch != null) navigator.geolocation.clearWatch(gps.watch);
  gps.watch = navigator.geolocation.watchPosition(p => {
    const now = Date.now() / 1000, t = p.timestamp / 1000;
    gps.error = null; gps.here = { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, time: Math.abs(now - t) < 30 ? t : now };
    gps.listeners.forEach(f => f(gps.here));
  }, e => {
    gps.error = e.code === 1 ? 'denied' : 'weak';
    if (e.code === 1) { navigator.geolocation.clearWatch(gps.watch); gps.watch = null; }
    gps.listeners.forEach(f => f(null));
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
}
function onGPS(f) { gps.listeners.clear(); if (f) gps.listeners.add(f); }

let lineShown = () => {};
const audio = new Audio(l => lineShown(l));
const script = new Script(await (await fetch('content/script.json')).json());

// ---------- first visit ----------
function welcome(page = 0) {
  onGPS(null);
  if (page === 0) return show(
    h('h1.logo.push', { style: 'font-size:88px' }, 'LEG IT'),
    h('p', { style: 'font-size:20px' }, 'Baron Von Bap wants every cob in the world to be called a bap. You have legs. You are our only hope.'),
    h('p.soft', {}, 'Pick a real place near you, put your headphones in, and run there before the deadline. The chases are real interval training. The geese are not real. Probably.'),
    h('p.soft', {}, 'Look where you are going. Stop at every road, because the clock stops when you do.'),
    h('button.big.push', { onclick: () => welcome(1) }, "I'm in"));
  show(h('h1.push', {}, 'How fast is your 5K?'), h('p.soft', {}, 'A rough guess is fine. It sets your first deadlines, and every run after that makes them more accurate.'),
    fiveKPicker(), unitsPicker(() => welcome(1)),
    h('p.soft.small', {}, 'Next, your browser will ask for your location. Your runs are saved only in this browser. To find places and plan routes, your location goes to OpenStreetMap services.'),
    h('button.big.push', { onclick: () => { save({ onboarded: true }); startGPS(); home(); } }, 'Allow GPS and pick a mission'));
}

const rank = () => { const n = runs.filter(r => r.outcome === 'success' || r.outcome === 'late').length; return n < 1 ? 'Civilian' : n < 3 ? 'Trainee Yomper' : n < 6 ? 'Agent, Bronze Cob' : n < 11 ? 'Agent, Silver Cob' : n < 21 ? 'Agent, Golden Cob' : 'Legend'; };
const tabs = on => h('nav', { 'aria-label': 'Sections' }, [['Missions', home], ['Case files', files], ['Settings', settings]].map(([t, f]) => h('button', { 'aria-current': t === on ? 'page' : null, onclick: () => f() }, t)));

// ---------- mission list ----------
const RANGES = { short: ['Nip out', 500, 2000], medium: ['Proper run', 2000, 4500], long: ['Big one', 4500, 10000] };
let places = null, seed = Math.floor(Math.random() * 1e4), placesError = null, loading = null;
async function loadPlaces() {
  if (!gps.here || loading || (places && dist(places.at, gps.here) < 1500)) return;
  loading = gps.here; placesError = null;
  try { places = { ...await targetsNear(loading), at: loading }; } catch (e) { console.warn('[LegIt][places]', e.message); placesError = e; }
  loading = null; if (view === 'home') home(true);
}
let view = '', redrawn = null;
function home(keep) {
  view = 'home'; const y = scrollY;
  onGPS(p => { if (!p) return home(true); loadPlaces(); if (!redrawn || dist(redrawn, p) > 60) home(true); });
  redrawn = gps.here; if (gps.watch == null && gps.error !== 'denied') startGPS();
  loadPlaces();
  const head = [h('div.row', {}, h('h1.logo', {}, 'LEG IT'), h('b.soft.small', {}, rank())), tabs('Missions')];
  let body;
  if (gps.error === 'denied' || gps.error === 'none') body = [h('h2', {}, 'We need to know where you are'),
    h('p.soft', {}, "Location is blocked for this site. Allow it in your browser's settings for this page, then try again. On an iPhone, also check Settings, Privacy & Security, Location Services, Safari Websites."),
    h('button.big', { onclick: () => { startGPS(); gps.error = null; home(); } }, 'Try again')];
  else if (!gps.here) body = [h('p.soft', { role: 'status' }, gps.error === 'weak' ? "Can't get a GPS fix. Try outside, away from tall buildings." : 'Finding you…')];
  else if (placesError) body = [h('h2', {}, "Couldn't find any targets"), h('p.soft', {}, 'The map service is busy or you have no signal.'), h('button.big', { onclick: () => { placesError = null; loadPlaces(); home(); } }, 'Try again')];
  else if (!places) body = [h('p.soft', { role: 'status' }, 'Asking around for targets near you…')];
  else {
    // Streets are longer than straight lines. 1.3 is a fair average until the real route is known.
    const all = places.targets.map(t => ({ t, m: dist(t, gps.here) * 1.3 })).sort((a, b) => a.m - b.m), [, lo, hi] = RANGES[set.range], rows = all.filter(r => r.m >= lo && r.m < hi);
    const pick = rows[seed % rows.length];
    body = [seg('Distance each way', Object.entries(RANGES).map(([k, v]) => [k, v[0]]), set.range, v => { save({ range: v }); home(); }),
      pick ? h('section.card', {}, h('div.row', {}, h('b.small', {}, 'Control suggests'), h('button', { onclick: () => { seed = Math.floor(Math.random() * 1e4); home(true); } }, 'Another one')),
        h('h2', {}, `Retrieve ${pick.t.item}`), h('p.small', {}, `${pick.t.name}, about ${short(pick.m)} each way`), h('button.big.dark', { onclick: () => briefing(pick.t) }, 'Take the job'))
        : h('p.soft', {}, 'Nothing at this distance. Try another one.'),
      h('div.stack', {}, rows.slice(0, 60).map(({ t, m }) => h('button.item', { onclick: () => briefing(t) }, h('div.row', {}, h('div.grow', {}, h('b', {}, t.name), h('span.soft.small', {}, t.item)), h('b.num', {}, short(m))))))];
  }
  show(head, body, h('p.soft.small', {}, 'Places © OpenStreetMap contributors. The people, geese and baked goods are made up, and none of the places are involved.'));
  if (keep === true) scrollTo(0, y);
}

// ---------- briefing ----------
async function briefing(target) {
  view = 'briefing'; onGPS(() => {});
  const here = { lat: gps.here.lat, lon: gps.here.lon };
  let out = null, back = null, mapEl = h('div.map', { 'aria-hidden': 'true' });
  const mission = () => ({ target, difficulty: set.difficulty, workout: set.workout, fiveK: set.fiveK, out, home: set.back ? back : null });
  const lower = h('div', { style: 'display:contents' });
  const draw = () => {
    const plan = out && new Plan({ distance: out.distance, ...mission() });
    const opt = patch => { save(patch); draw(); };
    lower.replaceChildren(...[
      plan ? h('section.stack', {}, stats([short(out.distance), 'to target'], [clock(plan.deadline), 'deadline', true], [set.back ? short(out.distance + back.distance) : '', set.back ? 'in total' : '']),
        h('div.bars', { 'aria-hidden': 'true' }, plan.outline().map(s => h('i', { style: `flex:${s.duration} 0 0;height:${HEIGHT[s.effort]}%;background:${COLOR[s.effort]}` }))),
        h('p.soft.small', {}, `Based on a ${clock(set.fiveK)} 5K. The clock waits for you at road crossings.`),
        !out.isReal && h('p.warn', {}, "Couldn't get a walking route, so this distance is a guess and there are no directions."))
        : h('p.soft', { role: 'status' }, 'Plotting a route…'),
      h('h3', {}, 'Difficulty'), seg('Difficulty', Object.entries(DIFFICULTY).map(([k, v]) => [k, v.title]), set.difficulty, v => opt({ difficulty: v })), h('p.soft.small', {}, DIFFICULTY[set.difficulty].blurb),
      h('h3', {}, 'Training'), h('div.stack', {}, Object.entries(WORKOUT).map(([k, w]) => h('button.item', { 'aria-pressed': String(k === set.workout), onclick: () => opt({ workout: k }) }, h('b', {}, w.title), h('span.soft.small', {}, w.training)))),
      h('label.row', {}, h('span', {}, h('b', {}, 'Escape home afterwards'), h('br'), h('span.soft.small', {}, 'An easy run back to where you started')), h('input', { type: 'checkbox', checked: set.back, onchange: e => opt({ back: e.target.checked }) })),
      h('p.warn', {}, 'Keep this page open while you run. Browsers stop GPS when the screen locks, so Leg It keeps the screen on. Turn silent mode off, or you may not hear anything.'),
      h('button.big.moss', { onclick: () => { audio.unlock(); audio.stop(); audio.say([{ who: 'control', text: 'Control here. If you can hear me, agent, nod. I cannot see you. But nod.' }]); } }, 'Sound check'),
      h('button.big', { disabled: !out, onclick: () => startRun(mission()) }, 'Start mission')].filter(Boolean));
  };
  show(h('div', {}, h('button', { onclick: () => home() }, '← Missions')), mapEl,
    h('section.card', {}, h('h2', {}, `Retrieve ${target.item}`), h('p', {}, target.brief), h('b.small', {}, target.area ? `${target.name}, ${target.area}` : target.name)), lower);
  draw();
  const [a, b] = [await walkingRoute(here, target), await walkingRoute(target, here)];
  if (!mapEl.isConnected) return;
  out = a; back = b; drawMap(mapEl, { route: out.points, target, me: here }); draw();
}

// ---------- running ----------
const wake = { lock: null, wanted: false };
async function keepAwake() {
  if (!wake.wanted || wake.lock || document.visibilityState !== 'visible') return;
  try { wake.lock = await navigator.wakeLock.request('screen'); wake.lock.addEventListener('release', () => { wake.lock = null; }); wake.failed = false; }
  catch (e) { if (!wake.failed) console.warn('[LegIt][wake]', e.message); wake.failed = true; }
}
let hiddenDuringRun = false;
document.addEventListener('visibilitychange', () => {
  if (!wake.wanted) return;
  if (document.visibilityState === 'hidden') hiddenDuringRun = true;
  else { keepAwake(); startGPS(); audio.ctx?.resume?.(); }
});
addEventListener('beforeunload', e => { if (wake.wanted) e.preventDefault(); });

function startRun(mission) {
  view = 'run'; audio.unlock(); audio.stop(); wake.wanted = true; hiddenDuringRun = false; keepAwake();
  const id = Date.now(), away = places?.source !== 'nottingham', deadline = new Plan({ distance: mission.out.distance, ...mission }).deadline;
  let e = null, count = 3, beats = 0, over = false, line = null, dismissed = false;
  const now = () => Date.now() / 1000;
  const fill = () => ({ target: mission.target.spoken, item: mission.target.item, time: sayTime(e.timeLeft), dist: sayDist(e.remaining) });
  const speak = (key, f) => audio.say(script.lines(key, f ?? fill(), away));
  const brenda = text => audio.say([{ who: 'brenda', text }], false);
  const reached = () => e.arrivalTime == null ? null : e.arrivalTime <= deadline ? 'success' : 'late';
  const record = outcome => ({ id, name: mission.target.name, item: mission.target.item, target: { lat: mission.target.lat, lon: mission.target.lon }, outcome, distance: e.distance, moving: e.moving, deadline,
    arrival: e.arrivalTime, dignity: e.dignity, escaped: e.escaped, caught: e.caught, gotHome: e.gotHome, fiveK: set.fiveK, track: e.track });

  function handle(events) {
    // A change of effort or an arrival has to be heard now, not after a joke.
    if (events.some(x => x.type === 'segment' || x.type === 'arrived')) audio.clear();
    for (const x of events) {
      if (x.type === 'segment') audio.play(['hard', 'sprint', 'final'].includes(x.effort) ? 'alarm' : 'ease');
      else if (x.type === 'say') { if (['banter', 'home_mid', 'slow', 'fast'].includes(x.key) && !audio.idle) continue; speak(x.key); }
      else if (x.type === 'status') { audio.say(script.lines('status', fill()), false); audio.say(script.lines(Math.abs(x.aheadBy) < 6 ? 'ontime' : x.aheadBy > 0 ? 'ahead' : 'behind', { time: sayTime(x.aheadBy) }), false); }
      else if (x.type === 'navigate') { if (set.directions) brenda(x.text); }
      else if (x.type === 'arrived') {
        audio.play(x.late > 0 ? 'fail' : 'win'); speak('arrive');
        if (x.late > 0) speak('arrive_late', { time: sayTime(x.late) }); else if (x.late > -30) speak('arrive_close', { time: sayTime(x.late) });
        audio.say([{ who: 'control', text: mission.target.win }], false); speak('baron_lose');
      } else if (x.type === 'home') { speak('home_open'); if (set.directions && mission.home.steps[0]) brenda(mission.home.steps[0].text); }
      else if (x.type === 'finished') complete();
    }
  }
  function complete() {
    if (over) return; const r = record(reached() ?? 'aborted');
    const plan = new Plan({ distance: mission.out.distance, ...mission });
    r.fiveK = plan.updatedFiveK(e.arrivalDistance ?? e.legDistance, e.arrivalTime ?? e.clock); save({ fiveK: r.fiveK });
    runs.unshift(r); saveRuns(); localStorage.removeItem('legit.live'); teardown(); debrief(r, () => { audio.stop(); home(); });
  }
  function teardown() { over = true; clearInterval(timer); onGPS(null); wake.wanted = false; wake.lock?.release?.(); lineShown = () => {}; document.querySelectorAll('.pocket,dialog').forEach(x => x.remove()); }
  function stop() {
    if (over) return;
    const aborting = e.arrivalTime == null; e.finish();
    if (aborting) { audio.stop(); speak('abort'); } else audio.clear();
    complete();
  }
  function toggle() { if (e.paused) { e.resume(now()); speak('resume'); } else { audio.clear(); e.pause(); speak('pause'); } paint(); }

  // The parts of the screen that change every second.
  const ui = { title: h('b.small'), clock: h('div.clock'), cap: h('p.small'), effort: h('span.poster', { style: 'font-size:40px' }), left: h('span.poster.num', { style: 'font-size:40px' }), bar: h('progress', { max: 1, 'aria-label': 'Progress to target' }), stats: h('div'), warn: h('div'), line: h('div', { 'aria-live': 'off' }),
    pause: h('button.big.cream', { onclick: toggle }, 'Pause'), stop: h('button.big.moss', { onclick: () => {
      const a = e.arrivalTime == null, d = dialog('', h('h2', {}, a ? 'Abort the mission?' : 'Finish the run?'), h('button.big', { onclick: () => { d.close(); stop(); } }, a ? 'Abort and save the run' : 'Finish and save'), h('button.big.dark', { onclick: () => d.close() }, 'Keep running'));
    } }, 'Stop') };
  function openMap() { const m = h('div.map'), d = dialog('.full', m, h('button.big.dark', { onclick: () => d.close() }, 'Close')); drawMap(m, { route: e.route.points, track: e.track, target: mission.target, me: gps.here }); }
  function pocket() {
    let hold; const t = h('div.poster.num', { style: 'font-size:64px' }), b = h('button', {}, 'Hold to unlock'), box = h('div.pocket', { role: 'dialog', 'aria-label': 'Pocket mode' }, t, b, h('p.small', {}, wake.lock ? 'The screen stays on so GPS keeps working. Safe to pocket.' : "Pocket it, but your phone might still switch the screen off, and that stops GPS."));
    const down = ev => { ev.preventDefault(); b.classList.add('held'); hold = setTimeout(() => { box.remove(); ui.pocketClock = null; }, 1200); }, up = () => { clearTimeout(hold); b.classList.remove('held'); };
    b.addEventListener('pointerdown', down); for (const x of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(x, up); b.addEventListener('contextmenu', ev => ev.preventDefault());
    b.addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.repeat) { box.remove(); ui.pocketClock = null; } });
    ui.pocketClock = t; document.body.append(box); b.focus(); paint();
  }
  function paint() {
    if (over || !e) return;
    const cool = e.phase === 'cooldown', push = ['hard', 'sprint', 'final'].includes(e.segment.effort) && e.phase === 'out';
    app.className = push ? 'run pushing' : 'run';
    ui.title.textContent = e.phase === 'out' ? mission.target.name : e.phase === 'home' ? 'Escaping home' : 'Target reached';
    ui.clock.textContent = clock(cool ? e.segmentLeft : e.timeLeft); if (ui.pocketClock) ui.pocketClock.textContent = ui.clock.textContent;
    ui.cap.textContent = !e.hasFix ? 'Waiting for GPS' : e.gpsLost ? 'GPS lost. Keep going.' : e.stationary && e.graceLeft > 0 && !e.paused ? "Clock's waiting for you" : cool ? 'of walking it off' : e.timeLeft < 0 ? 'over the deadline, keep going' : 'left on the clock';
    ui.effort.textContent = e.paused ? 'Paused' : cool ? 'Act natural' : EFFORT[e.segment.effort].title;
    ui.left.textContent = e.segment.effort === 'final' || cool ? '' : clock(e.segmentLeft); ui.bar.value = e.progress;
    ui.stats.replaceChildren(stats([short(e.remaining), 'to go'], [pace(e.pace), `aim ${pace(e.targetPace)}`], [`${e.dignity}%`, 'dignity']));
    const w = !dismissed && (hiddenDuringRun ? 'The screen went off, so GPS stopped for a bit. Keep this page open while you run.' : wake.failed || !('wakeLock' in navigator) ? "This browser can't keep the screen on. Set your phone's auto-lock to Never for this run." : null);
    if (ui.warn.dataset.w !== String(w)) { ui.warn.dataset.w = String(w); ui.warn.replaceChildren(...(w ? [h('div.warn.row', {}, h('span', {}, w), h('button', { onclick: () => { dismissed = true; paint(); } }, 'OK'))] : [])); }
    ui.pause.textContent = e.paused ? 'Resume' : 'Pause'; ui.stop.textContent = e.arrivalTime == null ? 'Stop' : 'Finish';
    ui.line.replaceChildren(...(line ? [h('div.caption', {}, h('b', {}, `${cast[line.who].emoji} ${cast[line.who].name}`), line.text)] : []));
  }
  lineShown = l => { line = l; paint(); };

  const big = h('div.poster.hot', { style: 'font-size:220px' }, '3');
  show(h('div.push', { style: 'text-align:center' }, big), h('p.push', { style: 'text-align:center' }, 'Headphones in. Eyes up.'));
  audio.play('tick');
  if (gps.watch == null) startGPS();
  const timer = setInterval(() => {
    if (count > 1) { big.textContent = --count; return; }
    if (count === 1) {
      count = 0; e = new Engine(mission, now()); app.className = 'run';
      app.replaceChildren(h('div.row', {}, ui.title, h('button', { onclick: openMap }, 'Map')), h('div', {}, ui.clock, ui.cap), h('div.row', {}, ui.effort, ui.left), ui.bar, ui.stats, ui.warn, h('div.push', {}, ui.line), h('div.controls', {}, h('button.big.dark', { onclick: pocket }, 'Pocket'), ui.pause, ui.stop));
      onGPS(p => { if (p && !over) { handle(e.tick(now(), p)); paint(); } });
      const t = mission.target;
      audio.say([{ who: 'control', text: `Your target is ${t.spoken}.` }, { who: 'control', text: `Your objective: ${t.item}. ${t.brief}` }, { who: 'brenda', text: `${sayDist(mission.out.distance)}. You have ${sayTime(deadline)}.` }]);
      handle(e.start()); if (set.directions && mission.out.steps[0]) brenda(mission.out.steps[0].text);
      paint(); return;
    }
    if (beats % 10 === 0) keepAwake(); handle(e.tick(now()));
    if (!over) { paint(); if (++beats % 15 === 0) write('live', record(reached() ?? 'interrupted')); }
  }, 1000);
}

// ---------- after the run ----------
const TITLE = { success: 'Mission accomplished', late: 'Accomplished, technically', aborted: 'Mission aborted', interrupted: 'Signal lost' };
const verdict = r => ({
  success: r.dignity >= 95 ? `You have ${r.item}, and you looked good doing it. Suspiciously good.` : r.dignity >= 60 ? `You have ${r.item}. A few people saw things they can't unsee.` : `You have ${r.item}. Your dignity is still out there somewhere.`,
  late: `You got ${r.item}. The deadline was more of a vibe.`, aborted: `The Baron keeps ${r.item}, for now. He's already being insufferable about it.`, interrupted: 'The page closed mid-mission. We saved what we could.' })[r.outcome];
function debrief(r, done) {
  view = 'debrief'; const m = r.track.length > 1 ? h('div.map', { 'aria-hidden': 'true' }) : null, sp = splits(r.track, unit());
  const text = `${TITLE[r.outcome]}: ${r.item}. ${short(r.distance)} in ${clock(r.moving)}, ${r.dignity}% dignity left. ${location.origin}${location.pathname}`;
  show(h('h1', { class: r.outcome === 'success' ? 'hot push' : 'push', style: 'margin-top:8px' }, TITLE[r.outcome]), h('p', {}, verdict(r)), m,
    stats([short(r.distance), 'distance'], [clock(r.moving), 'moving time'], [pace(r.distance > 100 ? r.moving / r.distance * 1000 : null), set.miles ? 'per mile' : 'per km']),
    stats([r.arrival == null ? '–' : clock(r.arrival), `to target (${clock(r.deadline)})`], [`${r.escaped}/${r.escaped + r.caught}`, 'escapes'], [`${r.dignity}%`, 'dignity left']),
    sp.length ? h('table', {}, h('caption', { style: 'text-align:left;font-weight:600' }, 'Splits'), sp.map((s, i) => h('tr', {}, h('td', {}, `${set.miles ? 'Mile' : 'Km'} ${i + 1}`), h('td.num', {}, clock(s))))) : null,
    h('p.soft.small', {}, `Your deadlines are now based on a ${clock(r.fiveK)} 5K.`),
    navigator.share ? h('button.big.moss', { onclick: () => navigator.share({ text }).catch(() => {}) }, 'Brag about it') : null,
    h('button.big', { onclick: done }, 'Done'));
  if (m) drawMap(m, { track: r.track, target: r.target });
}
function files() {
  view = 'files'; onGPS(null); const total = runs.reduce((s, r) => s + r.distance, 0);
  show(h('h1', {}, 'Case files'), tabs('Case files'),
    runs.length ? [stats([String(runs.filter(r => /success|late/.test(r.outcome)).length), 'completed'], [short(total), 'in total'], [clock(set.fiveK), '5K estimate']),
      h('div.stack', {}, runs.map(r => h('button.item', { onclick: () => debrief(r, files) }, h('div.row', {}, h('div.grow', {}, h('b', {}, r.name), h('span.soft.small', {}, `${TITLE[r.outcome]}, ${new Date(r.id).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`)), h('b.num', {}, clock(r.arrival ?? r.moving))))))]
      : h('p.soft', {}, 'No missions yet. Run one and your times turn up here.'));
}
function settings() {
  view = 'settings'; onGPS(null);
  show(h('h1', {}, 'Settings'), tabs('Settings'), h('h3', {}, 'Your 5K time'), fiveKPicker(), h('p.soft.small', {}, 'Sets your deadlines. It adjusts itself after every run of half a mile or more.'),
    h('h3', {}, 'Units'), unitsPicker(settings),
    h('label.row', {}, h('b', {}, 'Spoken directions'), h('input', { type: 'checkbox', checked: set.directions, onchange: e => save({ directions: e.target.checked }) })),
    h('button.big.moss', { onclick: () => { audio.unlock(); audio.stop(); audio.say([['control', 'Control here. Can you hear me, agent?'], ['gary', "Hiya. It's Gary."], ['nan', 'Have you got a coat on, love?'], ['baron', 'I am Baron Von Bap, and I hate cobs.'], ['brenda', "Turn left. Or don't. I'm a satellite."]].map(([who, text]) => ({ who, text }))); } }, 'Hear the cast'),
    h('p.soft.small', {}, 'The voices come from your phone or computer, so they sound different on each one.'),
    h('h3', {}, 'Your data'), h('p.soft.small', {}, 'Your runs are saved only in this browser, and clearing its data deletes them. There is no account and no tracking. Your location is sent to OpenStreetMap services to find places, plan routes and draw maps.'),
    h('button.big.moss', { onclick: () => { const d = dialog('', h('h2', {}, 'Delete all your runs?'), h('p', {}, "This can't be undone."), h('button.big', { onclick: () => { runs = []; saveRuns(); d.close(); files(); } }, 'Delete them'), h('button.big.dark', { onclick: () => d.close() }, 'Keep them')); } }, 'Delete my runs'),
    h('p.soft.small', {}, 'Places and routes © ', h('a', { href: 'https://www.openstreetmap.org/copyright' }, 'OpenStreetMap contributors'), '. The people, geese and baked goods in this game are made up, and none of the places are involved.'));
}

// ---------- start ----------
const left = read('live', null); // still here means the page closed mid-run
if (left) { if (left.distance > 100 && !runs.some(r => r.id === left.id)) { runs.unshift(left); saveRuns(); } localStorage.removeItem('legit.live'); }
set.onboarded ? home() : welcome();
