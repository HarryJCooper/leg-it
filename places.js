// Finds targets and walking routes. Nottingham's are hand-written; anywhere else gets real places from OpenStreetMap.
import { dist, guessRoute } from './engine.js';

const KINDS = {
  fast_food: [
    ['the Last Uncounted Chip', 'The staff at {name} counted the chips. One extra. It has no paperwork. Get it out of there.', 'You have the chip. Do not eat it. I can hear you thinking about it.'],
    ['the Secret Sauce Formula', 'The secret sauce formula has leaked. Literally. It is all over a glovebox outside {name}.', 'Formula recovered. It just says, mayonnaise, but confident.'],
    ['the Forbidden Gherkin', 'A gherkin at {name} has become self aware. It is asking for you by name.', 'The gherkin is secure. It says you smell of effort.']],
  pub: [
    ['the Cursed Pint', 'There is a pint in {name} that nobody ordered and nobody will claim. It has started offering advice.', 'Pint located. Leave it. It has just introduced itself.'],
    ['the Lost Pub Quiz Answer', 'Question nine at {name}. Capital of Australia. The whole team said Sydney. Lives were ruined. Get the answer.', 'It is Canberra. It was always Canberra. Tell their families.'],
    ["the Landlord's Riddle", 'The landlord of {name} will ask you a riddle. The answer is, and a packet of scampi fries.', 'Riddle solved. You have also won a meat raffle you did not enter.']],
  library: [
    ['the Overdue Book', 'It was due back at {name} in nineteen seventy four. The fine is now larger than the building.', 'Book returned. The librarian has forgiven you. The librarian has not forgotten.'],
    ['the Quietest Whisper', 'Somebody whispered a password in {name}. It is still in there, somewhere near the large print.', 'Whisper recovered. It said, shhh. Millions of pounds, that cost us.']],
  stage: [
    ["the Understudy's Understudy", 'Everyone at {name} has lost their voice. You are the understudy to the understudy. Can you sing? Do not answer that.', 'You made it to {name}. We listened to you breathing. The part has gone to a mop.'],
    ['the Popcorn Kernel of Truth', 'One unpopped kernel, down the back of a seat in {name}, contains all human knowledge. The rest of the seat contains a sock.', "Kernel secured. The sock is somebody else's mission."]],
  park: [
    ['the Frisbee of Theseus', 'Every part of this frisbee has been chewed off and replaced. Is it the same frisbee? The dogs of {name} say yes.', 'Frisbee acquired. It is damp. Do not think about why it is damp.'],
    ["the Duck's Dossier", 'There is a duck in {name} who has worked for both sides. There may not even be a pond. That is how good he is.', 'Dossier recovered. It has been heavily quacked. Redacted. Sorry. Heavily redacted.'],
    ["the Squirrel's Ledger", 'Every nut. Every debt. Every squirrel in {name} who crossed him. It is all in the ledger.', 'Ledger acquired. You are in it. You owe him a hazelnut.'],
    ['the Lost Dog Walker', 'Eleven dogs came out of {name}. No walker. The dogs are saying nothing. The labrador is sweating.', 'Walker found. He is living as a dog now. He seems happy. We will leave it.']],
  museum: [
    ['the Priceless Teaspoon', 'Everyone looks at the big things in {name}. Nobody looks at the teaspoon. That is what the teaspoon wants.', 'Teaspoon secured. It is just a teaspoon. The best agents always are.'],
    ['the Gift Shop Rubber', 'The most powerful object in {name} is in the gift shop. It is a rubber shaped like a dinosaur. It can erase anything. Even Tuesday.', 'Rubber secured. What day is it? Oh no.']],
  artwork: [
    ["the Artist's Excuse", 'Somebody has to explain what {name} actually means. The artist has fled. Run there, stand in front of it, and nod slowly.', 'Lovely nodding. Very convincing. A man behind you is nodding now.'],
    ["the Statue's Spare Key", '{name} has not moved for years. That is either art, or excellent surveillance.', 'Key acquired. It blinked, didn\'t it. Do not run. Actually, do run.']],
  station: [
    ['the Punctual Train', 'One train at {name}, once, arrived early. The driver was never seen again. His hat was.', 'Hat secured. It is still warm. It is also, somehow, still early.'],
    ['the Announcement Lady', 'We are sorry to announce that she has gone missing from {name}. We are extremely sorry.', 'She is safe. She is sorry. She is always so sorry.']],
  shop: [
    ['the Trolley That Goes Straight', 'Every trolley has a wonky wheel. Except one, at {name}. The wheel industry wants it destroyed.', 'You have the chosen trolley. It is so smooth. I am a bit emotional.'],
    ['the Unexpected Item', 'There is an unexpected item in the bagging area at {name}. It has been there for six years. It has started a family.', 'Unexpected item secured. Please wait for assistance. Nobody is coming.']],
};
const kindOf = t => t.amenity === 'pub' ? 'pub' : t.amenity === 'fast_food' ? 'fast_food' : t.amenity === 'library' ? 'library'
  : /^(theatre|cinema)$/.test(t.amenity) ? 'stage' : t.leisure === 'park' ? 'park' : t.tourism === 'museum' ? 'museum'
  : t.tourism === 'artwork' ? 'artwork' : t.railway === 'station' ? 'station' : t.shop === 'supermarket' ? 'shop' : null;
const RADIUS = { park: 110, museum: 60, station: 70, shop: 70 };

let curated;
export async function nottingham() { return curated ??= await (await fetch('content/targets.json')).json(); }

export async function targetsNear(here) {
  const local = await nottingham(), close = m => local.filter(t => dist(t, here) < m).length;
  if (!close(6000)) return { targets: await osmNear(here), source: 'osm' };
  if (close(3000) >= 15) return { targets: local, source: 'nottingham' };
  // Edge of town: keep the hand-written missions and top them up with real places nearby.
  let extra = []; try { extra = await osmNear(here); } catch (e) { console.warn('[LegIt][places] no top-up:', e.message); }
  return { targets: [...local, ...extra.filter(x => !local.some(t => dist(t, x) < 80))], source: 'nottingham' };
}

async function osmNear(here) {
  // Rounded to about 1 km, so the exact starting point isn't sent to the place lookup.
  const lat = here.lat.toFixed(2), lon = here.lon.toFixed(2), key = `legit.places.${lat},${lon}`;
  try { const hit = JSON.parse(sessionStorage.getItem(key)); if (hit?.length) return hit; } catch {}
  const at = `(around:7000,${lat},${lon})`;
  const q = `[out:json][timeout:25];(nwr${at}[leisure=park][name];nwr${at}[tourism~"^(museum|artwork)$"][name];nwr${at}[amenity~"^(library|theatre|cinema)$"][name];node${at}[railway=station][name];nwr${at}[shop=supermarket][name];);out center tags 250;nwr${at}[amenity~"^(pub|fast_food)$"][name];out center tags 250;`;
  const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`places ${res.status}`);
  const targets = fromOSM((await res.json()).elements);
  try { sessionStorage.setItem(key, JSON.stringify(targets)); } catch {}
  return targets;
}

export function fromOSM(elements) {
  const out = [], count = {};
  for (const e of elements) {
    const t = e.tags || {}, kind = kindOf(t), lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
    if (!kind || !t.name || t.name.length > 50 || lat == null || /^(private|no)$/.test(t.access || '')) continue;
    if (out.some(o => o.name === t.name && dist(o, { lat, lon }) < 400)) continue;
    const n = count[kind] = (count[kind] ?? -1) + 1, [item, brief, win] = KINDS[kind][n % KINDS[kind].length], fill = s => s.replaceAll('{name}', t.name);
    out.push({ id: `osm-${e.type}-${e.id}`, name: t.name, spoken: t.name, lat, lon, radius: RADIUS[kind] || 45, area: '', item, brief: fill(brief), win: fill(win) });
  }
  return out;
}

const TURN = { left: 'Turn left', right: 'Turn right', 'slight left': 'Bear left', 'slight right': 'Bear right', 'sharp left': 'Turn sharp left', 'sharp right': 'Turn sharp right', uturn: 'Turn around', straight: 'Go straight on' };
export function stepText(s) {
  const m = s.maneuver, onto = s.name ? ` onto ${s.name}` : '';
  if (m.type === 'arrive') return null;
  if (m.type === 'depart') return s.name ? `Start along ${s.name}.` : null;
  if (/roundabout|rotary/.test(m.type)) return m.exit ? `At the roundabout, take exit ${m.exit}${onto}.` : null;
  if (/^(new name|continue|notification)$/.test(m.type) && (!m.modifier || /straight|slight/.test(m.modifier))) return null;
  if (m.modifier === 'straight') return null;
  return TURN[m.modifier] ? `${TURN[m.modifier]}${onto}.` : null;
}

export async function walkingRoute(a, b) {
  const p = c => `${c.lon.toFixed(5)},${c.lat.toFixed(5)}`;
  try {
    const res = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${p(a)};${p(b)}?overview=full&geometries=geojson&steps=true`, { signal: AbortSignal.timeout(12000) });
    const r = (await res.json()).routes?.[0];
    if (!r || r.geometry.coordinates.length < 2) throw new Error('no route');
    const pt = ([lon, lat]) => ({ lat, lon });
    const steps = r.legs.flatMap(l => l.steps).map(s => ({ at: pt(s.maneuver.location), text: stepText(s) })).filter(s => s.text);
    return { points: r.geometry.coordinates.map(pt), distance: r.distance, steps, isReal: true };
  } catch (e) { console.warn('[LegIt][route] using a guess:', e.message); return guessRoute(a, b); }
}
