// Speaks and plays everything in order, using the voices already on the visitor's device.
const LOOK = {
  control: { name: 'Control', emoji: '🎙️', want: ['Jamie', 'Daniel', 'Google UK English Male', 'Ryan', 'George', 'Arthur'], pitch: 0.95, rate: 1 },
  gary: { name: 'Gary the intern', emoji: '🗺️', want: ['Eddy', 'Reed', 'Rishi', 'Thomas'], pitch: 1.35, rate: 1.08 },
  nan: { name: 'Your nan', emoji: '🧶', want: ['Grandma', 'Shelley', 'Moira', 'Libby', 'Hazel', 'Google UK English Female'], pitch: 1.2, rate: 0.93 },
  baron: { name: 'Baron Von Bap', emoji: '🥖', want: ['Grandpa', 'Rocko', 'George', 'Daniel'], pitch: 0.55, rate: 0.9 },
  brenda: { name: 'Brenda the sat nav', emoji: '🛰️', want: ['Serena', 'Kate', 'Martha', 'Flo', 'Karen', 'Samantha', 'Sonia', 'Google UK English Female'], pitch: 1.05, rate: 1.02 },
};
export const cast = LOOK;

export class Audio {
  constructor(onLine) { this.onLine = onLine; this.queue = []; this.busy = false; this.gen = 0; this.buffers = {}; }
  get idle() { return !this.busy && !this.queue.length; }

  /** Must be called from a tap: phones only allow sound after one. */
  unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!this.ctx && AC) {
      this.ctx = new AC();
      for (const n of ['radio', 'alarm', 'ease', 'win', 'fail', 'tick'])
        fetch(`sounds/${n}.wav`).then(r => r.arrayBuffer()).then(b => this.ctx.decodeAudioData(b)).then(b => { this.buffers[n] = b; }).catch(e => console.warn('[LegIt][audio]', n, e.message));
    }
    this.ctx?.resume?.();
    if ('speechSynthesis' in window && !this.primed) { this.primed = true; const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); }
  }
  say(lines, radio = true) { if (!lines.length) return; if (radio) this.queue.push({ sound: 'radio' }); this.queue.push(...lines); this.pump(); }
  play(sound) { this.queue.push({ sound }); this.pump(); }
  clear() { this.queue = []; }
  stop() { this.queue = []; this.gen++; this.busy = false; window.speechSynthesis?.cancel(); this.onLine(null); }

  pump() {
    if (this.busy) return;
    const item = this.queue.shift(); if (!item) { this.onLine(null); return; }
    this.busy = true; const g = ++this.gen;
    const next = () => { if (g === this.gen && this.busy) { clearTimeout(this.guard); this.busy = false; this.pump(); } };
    clearTimeout(this.guard);
    if (item.sound) {
      const b = this.buffers[item.sound]; if (!b || this.ctx.state !== 'running') { this.ctx?.resume?.(); this.guard = setTimeout(next, 50); return; }
      const s = this.ctx.createBufferSource(), v = this.ctx.createGain(); v.gain.value = 0.5; s.buffer = b; s.connect(v).connect(this.ctx.destination); s.onended = next; s.start();
      this.guard = setTimeout(next, b.duration * 1000 + 600); return;
    }
    this.onLine(item);
    // Browsers sometimes never say that a line has ended, so every line gets a time limit too.
    const limit = 3500 + item.text.length * 110;
    if (!('speechSynthesis' in window)) { this.guard = setTimeout(next, 1200 + item.text.length * 55); return; }
    const u = this.utterance = new SpeechSynthesisUtterance(item.text), c = LOOK[item.who], v = this.voice(item.who); // kept on `this` so it isn't garbage collected mid-line
    if (v) u.voice = v; u.lang = v?.lang || 'en-GB'; u.pitch = c.pitch; u.rate = c.rate; u.onend = u.onerror = next;
    speechSynthesis.resume(); speechSynthesis.speak(u);
    this.guard = setTimeout(() => { if (g === this.gen) { speechSynthesis.cancel(); next(); } }, limit);
  }
  voice(who) {
    const all = speechSynthesis.getVoices().filter(v => v.lang.replace('_', '-').startsWith('en')), gb = all.filter(v => /en[-_]GB/.test(v.lang));
    for (const pool of [gb, all]) for (const w of LOOK[who].want) { const v = pool.find(v => v.name.includes(w)); if (v) return v; }
    return gb[0] || all[0];
  }
}

export class Script {
  constructor(book) { this.book = book; try { this.heard = JSON.parse(localStorage.getItem('legit.heard')) || []; } catch { this.heard = []; } }
  /** Prefers lines not heard yet, then whichever was heard longest ago. */
  lines(key, fill = {}, away = false) {
    if (key === 'chase') {
      const all = Object.keys(this.book).filter(k => k.startsWith('chase_') && k !== this.lastChase), fresh = all.filter(k => !this.book[k].some(v => this.heard.includes(v.id)));
      key = this.lastChase = pick(fresh.length ? fresh : all);
    }
    const options = this.book[key]; if (!options) return [];
    const fresh = options.filter(o => !this.heard.includes(o.id));
    const v = fresh.length ? pick(fresh) : options.reduce((a, b) => this.heard.indexOf(a.id) < this.heard.indexOf(b.id) ? a : b);
    this.heard = [...this.heard.filter(h => h !== v.id), v.id];
    try { localStorage.setItem('legit.heard', JSON.stringify(this.heard)); } catch {}
    return v.parts.map(p => {
      let t = p.text.replace(/\{(\w+)\}/g, (_, k) => fill[k] ?? '');
      if (away) t = t.replace('every cob in Nottingham', 'every cob in the world').replace('Nottingham is safe', 'The world is safe');
      return { who: p.who, text: t.replace(/(^|[.!?] )([a-z])/g, (_, a, b) => a + b.toUpperCase()) };
    });
  }
}
const pick = a => a[Math.floor(Math.random() * a.length)];
