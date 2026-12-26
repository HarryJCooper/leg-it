// The game rules, ported from the iPhone app's Engine.swift and Planner.swift. No GPS, audio or page code in here.
const P = Math.PI / 180, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const dist = (a, b) => 6371000 * Math.hypot((b.lon - a.lon) * P * Math.cos((a.lat + b.lat) / 2 * P), (b.lat - a.lat) * P);

export const DIFFICULTY = {
  gentle: { title: 'Gentle', blurb: 'Room for a stitch and a sit down', push: 1.07, slack: 1.15, margin: 1.18 },
  proper: { title: 'Proper', blurb: 'A fair fight at your pace', push: 1, slack: 1.06, margin: 1.10 },
  ridiculous: { title: 'Ridiculous', blurb: 'Possible. Just.', push: 0.97, slack: 1, margin: 1.05 },
};
export const WORKOUT = {
  easy: { title: 'Undercover', training: 'Easy run, conversational pace' },
  tempo: { title: 'The Long Con', training: 'Tempo: 6 min comfortably hard, 90 s easy' },
  chase: { title: 'Hot Pursuit', training: 'Intervals: 2 min hard, 90 s easy' },
  sprint: { title: 'Goose Protocol', training: 'Sprints: 30 s fast, 75 s easy' },
};
export const EFFORT = {
  warmup: { title: 'Warm up', factor: 1.32 }, easy: { title: 'Cruise', factor: 1.28 }, tempo: { title: 'Tempo', factor: 1.09, push: true },
  hard: { title: 'RUN!', factor: 1, push: true }, sprint: { title: 'SPRINT!', factor: 0.88, push: true },
  recover: { title: 'Recover', factor: 1.5 }, final: { title: 'FINAL PUSH', factor: 1.03, push: true },
};

export class Plan {
  constructor({ distance, workout, difficulty, fiveK, openingWalk = false }) { Object.assign(this, { distance, workout, difficulty, fiveK, openingWalk }); }
  /** Seconds per km to aim for. Longer runs fade by Riegel's 1.06 exponent. */
  pace(e) {
    const fade = this.distance > 5000 ? (this.distance / 5000) ** 0.06 : 1;
    return this.fiveK / 5 * EFFORT[e].factor * (EFFORT[e].push ? DIFFICULTY[this.difficulty].push : 1) * fade;
  }
  get warmup() { return Math.min(300, this.distance * 0.2 / 1000 * this.pace('warmup')); }
  get finalDistance() { return this.workout === 'easy' ? 0 : Math.min(400, this.distance * 0.2); }
  segment(i) {
    if (i === 0) return this.openingWalk ? { effort: 'recover', duration: 150 } : { effort: 'warmup', duration: this.warmup };
    if (this.workout === 'easy') return { effort: 'easy', duration: 300 };
    const on = i % 2 === 1;
    return { tempo: on ? { effort: 'tempo', duration: 360 } : { effort: 'recover', duration: 90 },
             chase: on ? { effort: 'hard', duration: 120 } : { effort: 'recover', duration: 90 },
             sprint: on ? { effort: 'sprint', duration: 30 } : { effort: 'recover', duration: 75 } }[this.workout];
  }
  outline(metres = this.distance) {
    const out = [], fin = Math.min(this.finalDistance, metres * 0.2); let left = metres - fin;
    for (let i = 0; left > 0.01 && i < 2000; i++) {
      const s = this.segment(i), speed = 1000 / this.pace(s.effort), d = Math.min(s.duration * speed, left);
      out.push({ effort: s.effort, duration: d / speed }); left -= d;
    }
    if (fin > 0) out.push({ effort: 'final', duration: fin / 1000 * this.pace('final') });
    return out;
  }
  timeFor(metres) { return this.outline(metres).reduce((t, s) => t + s.duration, 0); }
  get plannedTime() { return this.timeFor(this.distance); }
  get deadline() { return Math.ceil(this.plannedTime * DIFFICULTY[this.difficulty].slack / 5) * 5; }
  /** Nudges the 5K estimate. Finishing between the plan and the deadline changes nothing. */
  updatedFiveK(covered, time) {
    if (covered < 800 || time <= 0) return this.fiveK;
    const r = time / this.timeFor(covered), err = r < 1 ? r : Math.max(1, r / DIFFICULTY[this.difficulty].slack);
    return clamp(this.fiveK * clamp(1 + 0.4 * (err - 1), 0.94, 1.04), 780, 3600);
  }
}

export const guessRoute = (a, b) => ({ points: [a, b], distance: dist(a, b) * 1.3, steps: [], isReal: false });

export class RouteTracker {
  constructor(route) {
    this.route = route; this.along = 0; this.off = 0; this.cum = [0];
    for (let i = 1; i < route.points.length; i++) this.cum.push(this.cum[i - 1] + dist(route.points[i - 1], route.points[i]));
  }
  remaining(c) {
    const pts = this.route.points, end = pts.at(-1), crow = dist(c, end), len = this.cum.at(-1);
    if (!this.route.isReal || !(len > 0)) return crow * 1.3;
    let b = this.nearest(c, this.along - 100, this.along + 500);
    if (!b || b.off > 50) b = this.nearest(c, 0, len) || b;
    if (!b) return crow * 1.3;
    this.off = b.off;
    if (b.off > 80) return crow * clamp(len / Math.max(1, dist(pts[0], end)), 1.15, 1.6);
    this.along = b.along;
    return (len - b.along) * this.route.distance / len + b.off;
  }
  nearest(c, lo, hi) {
    let best = null; const k = Math.cos(c.lat * P), pts = this.route.points;
    for (let i = 0; i < pts.length - 1; i++) {
      if (this.cum[i + 1] < lo || this.cum[i] > hi) continue;
      const a = pts[i], b = pts[i + 1], dx = (b.lon - a.lon) * k, dy = b.lat - a.lat, l2 = dx * dx + dy * dy;
      const f = l2 === 0 ? 0 : clamp(((c.lon - a.lon) * k * dx + (c.lat - a.lat) * dy) / l2, 0, 1);
      const off = dist(c, { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f });
      if (!best || off < best.off) best = { off, along: this.cum[i] + (this.cum[i + 1] - this.cum[i]) * f };
    }
    return best;
  }
}

/** How long the deadline waits at road crossings, per leg. */
export const GRACE = 180;

/** mission: { target, difficulty, workout, fiveK, out, home? }. Times are in seconds. Events are { type, ... }. */
export class Engine {
  constructor(mission, now) {
    this.mission = mission; this.phase = 'out'; this.paused = false;
    this.plan = new Plan({ distance: mission.out.distance, ...mission });
    this.clock = this.moving = this.distance = this.legDistance = 0;
    this.remaining = mission.out.distance; this.stationary = false; this.graceLeft = GRACE;
    this.dignity = 100; this.escaped = this.caught = 0; this.arrivalTime = this.arrivalDistance = null; this.gotHome = false;
    this.track = []; this.hasFix = this.gpsLost = false; this.tracker = new RouteTracker(mission.out);
    this.last = this.lastSample = this.lastMove = now;
    this.anchor = this.moveAnchor = this.position = null; this.gap = false; this.win = [];
    this.milestone = this.nextStep = 0; this.said = new Set(); this.lastChatter = 0; this.lastNag = -200; this.chatterGap = 60; this.offSince = null;
    this.begin(0);
  }
  get timeLeft() { return this.plan.deadline - this.clock; }
  get total() { return this.plan.distance; }
  get route() { return this.tracker.route; }
  get progress() { return clamp(1 - this.remaining / Math.max(1, this.total), 0, 1); }
  get aheadBy() { return this.timeLeft - this.plan.deadline * this.remaining / Math.max(1, this.total); }
  get targetPace() { return this.plan.pace(this.segment.effort); }
  get segmentLeft() { return Math.max(0, this.segment.duration - this.segmentElapsed); }
  get liveDistance() { return this.distance + (this.anchor && this.position ? dist(this.anchor, this.position) : 0); }
  get pace() {
    const a = this.win[0], b = this.win.at(-1);
    return a && b.t - a.t >= 8 && b.d - a.d >= 8 ? (b.t - a.t) / (b.d - a.d) * 1000 : null;
  }
  start() { return [say('open'), say('safety'), say('warmup')]; }
  pause() { this.paused = true; this.gap = true; }
  resume(now) {
    this.paused = false; this.last = this.lastMove = this.lastSample = now;
    this.anchor = this.moveAnchor = this.position = null; this.win = [];
  }
  finish() { this.phase = 'finished'; }

  /** sample: { time, lat, lon, accuracy } */
  tick(now, sample) {
    if (this.phase === 'finished' || this.paused) return [];
    const ev = [], dt = Math.max(0, now - this.last); this.last = Math.max(this.last, now);
    if (sample) this.take(sample, ev);
    if (this.hasFix && !this.gpsLost && now - this.lastSample > 20) { this.gpsLost = true; ev.push(say('gps')); }
    // No fresh fix means we don't know, so that never counts as standing still.
    const still = this.phase !== 'cooldown' && this.hasFix && now - this.lastSample < 5 && now - this.lastMove > 8;
    if (still && !this.stationary) {
      this.stationary = true;
      const refund = Math.min(8, this.graceLeft, this.clock);
      this.clock -= refund; this.moving = Math.max(0, this.moving - refund); this.graceLeft -= refund;
    } else if (!still) this.stationary = false;
    if (this.stationary && this.graceLeft > 0) { this.graceLeft = Math.max(0, this.graceLeft - dt); return ev; }
    const before = this.timeLeft;
    this.clock += dt; this.moving += dt;
    if (!this.stationary) this.segmentElapsed += dt;
    if (this.phase === 'cooldown') {
      if (this.segmentElapsed >= this.segment.duration) { this.phase = 'finished'; ev.push({ type: 'finished' }); }
      return ev;
    }
    this.win.push({ t: this.moving, d: this.liveDistance });
    while (this.moving - this.win[0].t > 20) this.win.shift();
    if (this.hasFix && this.arrived()) { this.arrive(ev); return ev; }
    if (this.phase === 'out') {
      if (before > 60 && this.timeLeft <= 60 && this.remaining > 150) ev.push(say('minute'));
      if (before > 0 && this.timeLeft <= 0) ev.push(say('timeout'));
    }
    this.advance(ev); this.milestones(ev); this.navigate(ev); this.chatter(ev);
    return ev;
  }

  take(s, ev) {
    if (!(s.accuracy >= 0 && s.accuracy <= 40)) return;
    this.lastSample = Math.max(this.lastSample, s.time);
    if (this.gpsLost) { this.gpsLost = false; ev.push(say('gpsok')); }
    this.hasFix = true;
    if (!this.moveAnchor) this.moveAnchor = s;
    else if (dist(this.moveAnchor, s) >= Math.max(5, s.accuracy * 0.4)) { this.moveAnchor = s; this.lastMove = s.time; }
    if (!this.anchor) { this.anchor = this.position = s; this.record(s); this.remaining = this.tracker.remaining(s); return; }
    const d = dist(this.anchor, s), dt = s.time - this.anchor.time;
    if (dt <= 0) return;
    if (d > 20 && d / dt > 10) { // teleported: accept the spot, not the distance
      if (dt > 5) { this.anchor = this.position = s; this.gap = true; }
      return;
    }
    this.position = s; this.remaining = this.tracker.remaining(s);
    if (d < Math.max(10, s.accuracy * 0.5)) return; // strides of 10 m, so GPS wobble doesn't add up
    this.anchor = s; this.distance += d; this.legDistance += d; this.record(s);
  }
  record(s) {
    this.track.push({ lat: +s.lat.toFixed(6), lon: +s.lon.toFixed(6), t: Math.round(this.moving), d: Math.round(this.distance), ...(this.gap && { gap: true }) });
    this.gap = false;
  }
  arrived() {
    const c = this.position, t = this.mission.target;
    if (!c || this.legDistance <= Math.min(150, this.total * 0.3)) return false;
    if (this.phase === 'home') return this.remaining < 40 || dist(c, this.mission.out.points[0]) < 40;
    if (dist(c, t) <= t.radius) return true;
    return this.tracker.route.isReal && this.remaining <= 25 && dist(c, t) < 250; // some targets are behind fences
  }
  arrive(ev) {
    if (this.phase === 'home') { this.gotHome = true; this.phase = 'finished'; ev.push(say('home_done'), { type: 'finished' }); return; }
    this.settle(ev);
    this.arrivalTime = this.clock; this.arrivalDistance = this.legDistance;
    const late = this.clock - this.plan.deadline;
    if (late > 0) this.dignity = Math.max(0, this.dignity - 20);
    ev.push({ type: 'arrived', late });
    const home = this.mission.home;
    if (home) {
      this.phase = 'home'; this.tracker = new RouteTracker(home); this.remaining = home.distance;
      this.plan = new Plan({ distance: home.distance, workout: 'easy', difficulty: 'gentle', fiveK: this.mission.fiveK, openingWalk: true });
      this.clock = this.legDistance = this.milestone = this.nextStep = 0; this.graceLeft = GRACE; this.said = new Set(); this.offSince = null;
      this.begin(0); this.lastChatter = this.moving + 40; ev.push({ type: 'home' });
    } else {
      this.phase = 'cooldown'; this.segment = { effort: 'recover', duration: 180 }; this.segmentElapsed = 0; ev.push(say('cooldown'));
    }
  }
  begin(i) { this.segmentIndex = i; this.segment = this.plan.segment(i); this.segmentElapsed = 0; this.segmentFrom = this.liveDistance; }
  settle(ev) {
    const e = this.segment.effort;
    if ((e !== 'hard' && e !== 'sprint') || this.segmentElapsed < Math.min(20, this.segment.duration)) return;
    const m = this.liveDistance - this.segmentFrom, got = m > 0 ? this.segmentElapsed / m * 1000 : Infinity;
    if (got <= this.targetPace * DIFFICULTY[this.mission.difficulty].margin * (e === 'sprint' ? 1.08 : 1)) {
      this.escaped++; this.dignity = Math.min(100, this.dignity + 5); ev.push(say('escaped'));
    } else { this.caught++; this.dignity = Math.max(0, this.dignity - 10); ev.push(say('caught')); }
  }
  advance(ev) {
    if (this.segment.effort === 'final') return;
    if (this.phase === 'out' && this.plan.finalDistance > 0 && this.remaining <= this.plan.finalDistance) {
      this.settle(ev);
      this.segment = { effort: 'final', duration: Infinity }; this.segmentElapsed = 0; this.segmentFrom = this.liveDistance;
      ev.push({ type: 'segment', effort: 'final' }, say('final')); this.lastChatter = this.moving; return;
    }
    if (this.segmentElapsed < this.segment.duration) return;
    const was = this.segment.effort; this.settle(ev); this.begin(this.segmentIndex + 1);
    const e = this.segment.effort; if (e === was) return;
    ev.push({ type: 'segment', effort: e });
    ev.push(say({ easy: 'steady', tempo: 'tempo', hard: 'chase', sprint: 'sprint', recover: was === 'sprint' ? 'sprint_done' : 'recover' }[e]));
    this.lastChatter = this.moving;
  }
  milestones(ev) {
    const q = Math.floor(this.progress * 4);
    if (q > this.milestone && q < 4) {
      this.milestone = q;
      if (q === 2 && this.phase === 'out') ev.push(say('halfway'));
      ev.push({ type: 'status', aheadBy: this.aheadBy }); this.lastChatter = this.moving;
    }
    if (this.phase === 'out' && this.remaining <= 130 && this.total > 500 && !this.said.has('near')) { this.said.add('near'); ev.push(say('near')); }
  }
  navigate(ev) {
    if (!this.position) return;
    const steps = this.route.steps;
    for (let i = this.nextStep; i < Math.min(steps.length, this.nextStep + 3); i++) {
      if (dist(this.position, steps[i].at) < 35) {
        this.nextStep = i + 1; ev.push({ type: 'navigate', text: steps[i].text }); this.lastChatter = Math.max(this.lastChatter, this.moving - 20); break;
      }
    }
    if (this.route.isReal && this.tracker.off > 90) {
      this.offSince ??= this.moving;
      if (this.moving - this.offSince > 25 && !this.said.has('offroute')) { this.said.add('offroute'); ev.push(say('offroute')); }
    } else this.offSince = null;
  }
  chatter(ev) {
    const e = this.segment.effort;
    if (ev.length || this.segmentLeft <= 18 || ['final', 'hard', 'sprint'].includes(e)) return;
    const p = this.pace, quiet = this.moving - this.lastChatter;
    if (p && this.segmentElapsed > 40 && this.moving - this.lastNag > 100 && quiet > 20) {
      const nag = k => { this.lastNag = this.lastChatter = this.moving; ev.push(say(k)); };
      if (e !== 'recover' && e !== 'warmup' && p > this.targetPace * 1.2 && this.aheadBy < 15) return nag('slow');
      if (e !== 'recover' && p < this.targetPace * 0.8 && !this.said.has('fast')) { this.said.add('fast'); return nag('fast'); }
    }
    if (quiet > this.chatterGap) {
      this.lastChatter = this.moving; this.chatterGap = 50 + Math.random() * 30;
      ev.push(say(this.phase === 'home' && Math.random() < 0.5 ? 'home_mid' : 'banter'));
    }
  }
}
const say = key => ({ type: 'say', key });

export function splits(track, unit) {
  const out = []; let next = unit, last = 0;
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1], b = track[i];
    while (b.d > a.d && next <= b.d) { const t = a.t + (b.t - a.t) * (next - a.d) / (b.d - a.d); out.push(t - last); last = t; next += unit; }
  }
  return out;
}
