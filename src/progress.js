// Merge a cloud save with the one already on this phone.
// Unlocks are unioned. Best scores stay with whoever did better.
// A phone with no progress takes the cloud save. A cloud save with no
// progress does not wipe the phone.

const COURSES = ['training', 'course2', 'course3'];
const N = 9;

function parse(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return null;
  try {
    const j = JSON.parse(raw);
    return j && typeof j === 'object' ? j : null;
  } catch (e) {
    return null;
  }
}

function blankHole() {
  return { cleared: false, best: 0, stars: 0, makes: 0, near: 0, tries: 0 };
}

function holesOf(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return Array.from({ length: N }, (_, i) => ({ ...blankHole(), ...(list[i] || {}) }));
}

function trackOf(raw) {
  const holes = Array.from({ length: N }, (_, i) => !!(raw && raw.holes && raw.holes[i]));
  return { holes, cleared: !!(raw && raw.cleared) || holes.every(Boolean) };
}

function courseHasProgress(c) {
  if (!c) return false;
  if (holesOf(c.ch).some((h) => h.cleared || h.best || h.stars || h.makes || h.near || h.tries)) return true;
  const hc = c.hardcore || {};
  if ((hc.bestReached || 0) > 0 || (hc.bestCleared || 0) > 0 || (hc.clears || 0) > 0 || (hc.runs || 0) > 0) return true;
  const normal = c.normal || {};
  if (normal.best != null || (normal.rounds || 0) > 0 || (Array.isArray(normal.card) && normal.card.some((s) => s != null))) return true;
  const tracks = c.tracks || {};
  for (const name of ['par3', 'trick']) {
    const t = tracks[name];
    if (t && (t.cleared || (t.holes || []).some(Boolean))) return true;
  }
  return false;
}

function betterAttempts(a, b) {
  const aa = a | 0;
  const bb = b | 0;
  if (!aa) return bb;
  if (!bb) return aa;
  return Math.min(aa, bb);
}

function betterTotal(a, b) {
  if (a == null) return b == null ? null : b;
  if (b == null) return a;
  return Math.min(a, b);
}

function mergeHoles(left, right) {
  const a = holesOf(left);
  const b = holesOf(right);
  return a.map((h, i) => ({
    cleared: !!(h.cleared || b[i].cleared),
    best: betterAttempts(h.best, b[i].best),
    stars: Math.max(h.stars || 0, b[i].stars || 0),
    makes: Math.max(h.makes || 0, b[i].makes || 0),
    near: Math.max(h.near || 0, b[i].near || 0),
    tries: Math.max(h.tries || 0, b[i].tries || 0),
  }));
}

function mergeTrack(left, right) {
  const a = trackOf(left);
  const b = trackOf(right);
  const holes = a.holes.map((h, i) => !!(h || b.holes[i]));
  return { holes, cleared: a.cleared || b.cleared || holes.every(Boolean) };
}

function mergeNormal(left, right) {
  const a = left || {};
  const b = right || {};
  const ac = Array.isArray(a.card) ? a.card : [];
  const bc = Array.isArray(b.card) ? b.card : [];
  const card = Array.from({ length: N }, (_, i) => {
    const x = ac[i] == null ? null : ac[i];
    const y = bc[i] == null ? null : bc[i];
    if (x == null) return y;
    if (y == null) return x;
    return Math.min(x, y);
  });
  const best = betterTotal(a.best == null ? null : a.best, b.best == null ? null : b.best);
  let bestCard = null;
  if (best != null && best === a.best && Array.isArray(a.bestCard)) bestCard = a.bestCard.slice(0, N);
  else if (best != null && best === b.best && Array.isArray(b.bestCard)) bestCard = b.bestCard.slice(0, N);
  else if (best != null && Array.isArray(a.bestCard)) bestCard = a.bestCard.slice(0, N);
  return {
    card,
    best,
    bestCard,
    rounds: Math.max(a.rounds || 0, b.rounds || 0),
  };
}

function mergeHardcore(left, right) {
  const a = left || {};
  const b = right || {};
  return {
    bestReached: Math.max(a.bestReached || 0, b.bestReached || 0),
    bestCleared: Math.max(a.bestCleared || 0, b.bestCleared || 0),
    clears: Math.max(a.clears || 0, b.clears || 0),
    runs: Math.max(a.runs || 0, b.runs || 0),
  };
}

function mergeCourse(left, right) {
  const tracks = {
    par3: mergeTrack(left.tracks && left.tracks.par3, right.tracks && right.tracks.par3),
    trick: mergeTrack(left.tracks && left.tracks.trick, right.tracks && right.tracks.trick),
    _migrated: true,
  };
  return {
    ch: mergeHoles(left.ch, right.ch),
    hardcore: mergeHardcore(left.hardcore, right.hardcore),
    normal: mergeNormal(left.normal, right.normal),
    tracks,
  };
}

export function trickHasProgress(raw) {
  const data = parse(raw);
  if (!data) return false;
  const courses = data.courses || (Array.isArray(data.ch) ? { training: data } : null);
  if (!courses) return false;
  return Object.values(courses).some(courseHasProgress);
}

function asCourses(data) {
  if (!data) return {};
  if (data.courses) return data.courses;
  if (Array.isArray(data.ch)) return { training: data };
  return {};
}

export function mergeTrickRaw(localRaw, remoteRaw) {
  const local = parse(localRaw);
  const remote = parse(remoteRaw);
  if (!remote) return typeof localRaw === 'string' ? localRaw : local ? JSON.stringify(local) : null;
  if (!local || !trickHasProgress(local)) {
    const settings = { ...(remote.settings || {}), ...(local && local.settings || {}) };
    const courses = asCourses(remote);
    return JSON.stringify({ ...remote, settings, courses });
  }
  if (!trickHasProgress(remote)) return typeof localRaw === 'string' ? localRaw : JSON.stringify(local);
  const lc = asCourses(local);
  const rc = asCourses(remote);
  const courses = {};
  for (const id of COURSES) {
    const l = lc[id];
    const r = rc[id];
    if (l && r && courseHasProgress(l) && courseHasProgress(r)) courses[id] = mergeCourse(l, r);
    else if (l && courseHasProgress(l)) courses[id] = l;
    else if (r) courses[id] = r;
    else if (l) courses[id] = l;
  }
  for (const id of Object.keys(lc)) if (!courses[id]) courses[id] = lc[id];
  for (const id of Object.keys(rc)) if (!courses[id]) courses[id] = rc[id];
  return JSON.stringify({
    ...local,
    settings: { ...(remote.settings || {}), ...(local.settings || {}) },
    courses,
  });
}

const STARTING_GOLD = 50;

function numMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) out[k] = typeof v === 'number' ? v : 0;
  return out;
}

function mapHas(raw) {
  return Object.values(numMap(raw)).some((n) => n > 0);
}

export function gatherHasProgress(raw) {
  const data = parse(raw);
  if (!data) return false;
  if (mapHas(data.bag) || mapHas(data.soul)) return true;
  if (typeof data.gold === 'number' && data.gold !== STARTING_GOLD) return true;
  if (data.chests && Array.isArray(data.chests.log) && data.chests.log.length) return true;
  if (data.daily && (data.daily.nodes || 0) > 0) return true;
  if (data.shopDaily && data.shopDaily.bought && mapHas(data.shopDaily.bought)) return true;
  if (data.round && typeof data.round === 'object' && Object.keys(data.round).length) return true;
  if ((data.capacity || 0) > 20) return true;
  return false;
}

function maxMap(a, b) {
  const out = { ...numMap(a) };
  for (const [k, v] of Object.entries(numMap(b))) out[k] = Math.max(out[k] || 0, v || 0);
  return out;
}

function laterDaily(a, b, fields) {
  if (!a) return b || null;
  if (!b) return a;
  if (a.date !== b.date) return String(a.date || '') > String(b.date || '') ? a : b;
  const out = { ...a };
  for (const f of fields) out[f] = Math.max(a[f] || 0, b[f] || 0);
  return out;
}

function mergeShop(a, b) {
  const daily = laterDaily(a, b, []);
  if (!daily) return a || b || null;
  if (!a || !b || a.date !== b.date) return daily;
  return { ...daily, bought: maxMap(a.bought, b.bought) };
}

function mergeChests(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  const log = [...(a.log || []), ...(b.log || [])].slice(-30);
  if (a.date !== b.date) {
    const later = String(a.date || '') > String(b.date || '') ? { ...a } : { ...b };
    later.log = log;
    return later;
  }
  return {
    ...a,
    normal: Math.max(a.normal || 0, b.normal || 0),
    hard: Math.max(a.hard || 0, b.hard || 0),
    hardcore: Math.max(a.hardcore || 0, b.hardcore || 0),
    log,
  };
}

function roundHas(round) {
  if (!round || typeof round !== 'object') return false;
  return Object.values(round).some((pack) => pack && pack.holes && Object.keys(pack.holes).length);
}

export function mergeGatherRaw(localRaw, remoteRaw) {
  const local = parse(localRaw);
  const remote = parse(remoteRaw);
  if (!remote) return typeof localRaw === 'string' ? localRaw : local ? JSON.stringify(local) : null;
  if (!local || !gatherHasProgress(local)) return JSON.stringify(remote);
  if (!gatherHasProgress(remote)) return typeof localRaw === 'string' ? localRaw : JSON.stringify(local);
  return JSON.stringify({
    ...local,
    gold: Math.max(local.gold || 0, remote.gold || 0),
    bag: maxMap(local.bag, remote.bag),
    soul: maxMap(local.soul, remote.soul),
    capacity: Math.max(local.capacity || 0, remote.capacity || 0),
    daily: laterDaily(local.daily, remote.daily, ['nodes']),
    shopDaily: mergeShop(local.shopDaily, remote.shopDaily),
    chests: mergeChests(local.chests, remote.chests),
    round: roundHas(local.round) ? local.round : (remote.round || local.round || {}),
  });
}
