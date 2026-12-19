// localStorage persistence. Progress is kept per course so a cleared course stays cleared.
const KEY = 'fairway.trickshot.v1';
const N = 9;
const defSettings = { sound: true, follow: true, ghost: true, haptics: true, intros: true, timingView: true, unlockAll: false, mode: 'hard', course: 'training' };

const blankHole = () => ({ cleared: false, best: 0, stars: 0, makes: 0, near: 0, tries: 0 });
const blankHC = () => ({ bestReached: 0, bestCleared: 0, clears: 0, runs: 0 });
const blankNormal = () => ({ card: Array(N).fill(null), best: null, bestCard: null, rounds: 0 });
const blankTrack = () => ({ holes: Array(N).fill(false), cleared: false });
const blankCourse = () => ({ ch: Array.from({ length: N }, blankHole), hardcore: blankHC(), normal: blankNormal(), tracks: { par3: blankTrack(), trick: blankTrack() } });

function mergeCourse(raw) {
  const b = blankCourse();
  if (!raw) return b;
  if (Array.isArray(raw.ch)) {
    for (let i = 0; i < N; i++) b.ch[i] = { ...blankHole(), ...(raw.ch[i] || {}) };
  }
  b.hardcore = { ...blankHC(), ...(raw.hardcore || {}) };
  const card = Array.isArray(raw.normal && raw.normal.card) ? raw.normal.card.slice(0, N) : [];
  while (card.length < N) card.push(null);
  b.normal = { ...blankNormal(), ...(raw.normal || {}), card };
  b.tracks = inferTracks(b, raw && raw.tracks);
  return b;
}

/** Map an older save onto the two tracks. A clear with no recorded mode counts as Par 3. */
function inferTracks(c, saved) {
  if (saved && saved.par3 && saved.trick && saved._migrated) {
    const par3 = { ...blankTrack(), ...saved.par3, holes: Array(N).fill(false).map((_, i) => !!(saved.par3.holes && saved.par3.holes[i])) };
    const trick = { ...blankTrack(), ...saved.trick, holes: Array(N).fill(false).map((_, i) => !!(saved.trick.holes && saved.trick.holes[i])) };
    return { par3, trick, _migrated: true };
  }
  const par3 = blankTrack();
  const trick = blankTrack();
  (c.normal.card || []).forEach((s, i) => { if (s != null) par3.holes[i] = true; });
  if ((c.normal.rounds || 0) > 0) { par3.cleared = true; par3.holes.fill(true); }
  c.ch.forEach((h, i) => { if ((h.stars || 0) > 0 || (h.best || 0) > 0) trick.holes[i] = true; });
  if (c.ch.filter((h) => (h.stars || 0) > 0 || (h.best || 0) > 0).length >= N) { trick.cleared = true; trick.holes.fill(true); }
  const hc = c.hardcore || {};
  const reached = Math.max(hc.bestCleared || 0, 0);
  for (let i = 0; i < Math.min(N, reached); i++) trick.holes[i] = true;
  if ((hc.clears || 0) > 0 || reached >= N) { trick.cleared = true; trick.holes.fill(true); }
  const known = par3.cleared || trick.cleared || par3.holes.some(Boolean) || trick.holes.some(Boolean);
  if (!known && c.ch.every((h) => h.cleared)) { par3.cleared = true; par3.holes.fill(true); }
  return { par3, trick, _migrated: true };
}

const COURSE_ORDER = ['training', 'course2', 'course3'];
function trackOf(mode) { return mode === 'normal' ? 'par3' : 'trick'; }

let active = 'training';
let data = { settings: { ...defSettings }, courses: { training: blankCourse(), course2: blankCourse(), course3: blankCourse() } };

function readStored() {
  const next = { settings: { ...defSettings }, courses: { training: blankCourse(), course2: blankCourse(), course3: blankCourse() } };
  let nextActive = 'training';
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const j = JSON.parse(raw);
      if (j && j.courses) {
        next.settings = { ...defSettings, ...(j.settings || {}) };
        next.courses = {
          training: mergeCourse(j.courses.training),
          course2: mergeCourse(j.courses.course2),
          course3: mergeCourse(j.courses.course3),
        };
      } else if (j && Array.isArray(j.ch)) {
        // Older saves were the Training Course only.
        next.settings = { ...defSettings, ...(j.settings || {}) };
        next.courses.training = mergeCourse({ ch: j.ch, hardcore: j.hardcore });
      }
    }
  } catch (e) { /* ignore */ }
  if (next.courses[next.settings.course]) nextActive = next.settings.course;
  return { data: next, active: nextActive };
}

{
  const loaded = readStored();
  data = loaded.data;
  active = loaded.active;
}

function persist() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* ignore */ } }
function course() { return data.courses[active] || data.courses.training; }

export const starsFor = (attempts) => attempts <= 1 ? 3 : attempts <= 4 ? 2 : 1;

export function courseCleared(id) {
  const c = data.courses[id];
  if (!c) return false;
  if (c.ch.every((h) => h.cleared)) return true;
  if ((c.hardcore.bestCleared || 0) >= N || (c.hardcore.clears || 0) > 0) return true;
  if ((c.normal.rounds || 0) > 0) return true;
  return false;
}

export const Save = {
  N,
  get settings() { return data.settings; },
  get courseId() { return active; },
  use(id) { if (data.courses[id]) active = id; },
  ch: (n) => course().ch[n - 1],
  all: () => course().ch,
  save: persist,
  track() { return trackOf(data.settings.mode || 'hard'); },
  isUnlocked(n) {
    if (n === 1) return true;
    if (globalThis.__fairwayInternalOk && data.settings.unlockAll) return true;
    const holes = (course().tracks[this.track()] || blankTrack()).holes;
    return !!holes[n - 2];
  },
  /** Next course opens on a track only after the previous course is cleared on that same track. */
  isCourseUnlocked(id, mode = data.settings.mode || 'hard') {
    if ((globalThis.__fairwayInternalOk && data.settings.unlockAll) || id === 'training') return true;
    const i = COURSE_ORDER.indexOf(id);
    if (i <= 0) return false;
    const prev = data.courses[COURSE_ORDER[i - 1]];
    if (!prev || !prev.tracks) return false;
    return !!prev.tracks[trackOf(mode)].cleared;
  },
  trackHoles(name) { const tr = course().tracks && course().tracks[name]; return tr ? tr.holes : []; },
  trickHole(n) { return !!(course().tracks && course().tracks.trick.holes[n - 1]); },
  trickDone() { return !!(course().tracks && course().tracks.trick.cleared); },
  trackOpen(id) {
    return { par3: this.isCourseUnlocked(id, 'normal'), trick: this.isCourseUnlocked(id, 'hard') };
  },
  courseCleared,
  recordMake(n, attempts) {
    const c = course().ch[n - 1]; const s = starsFor(attempts);
    c.cleared = true; c.makes++; c.tries += attempts;
    if (!c.best || attempts < c.best) c.best = attempts;
    if (s > c.stars) c.stars = s;
    const tr = course().tracks.trick;
    tr.holes[n - 1] = true;
    if (tr.holes.every(Boolean)) tr.cleared = true;
    persist(); return s;
  },
  /** A hole was finished (hardcore make, or a Normal score). Does not change stars. */
  markCleared(n) {
    const c = course().ch[n - 1];
    if (c) c.cleared = true;
    const tr = course().tracks.trick;
    tr.holes[n - 1] = true;
    if (tr.holes.every(Boolean)) tr.cleared = true;
    persist();
  },
  recordMiss(n, near) { const c = course().ch[n - 1]; if (near) c.near++; persist(); },
  recordShots() {},
  totals() {
    let stars = 0, best = 0, first = 0, cleared = 0, near = 0;
    for (const c of course().ch) { stars += c.stars; best += c.best; if (c.stars === 3) first++; if (c.cleared) cleared++; near += c.near; }
    return { stars, attempts: best, first, cleared, near };
  },
  ratingTitle() {
    const t = this.totals();
    if (t.cleared < 9) return t.cleared === 0 ? 'Parking-Lot Pup' : 'Roadside Rookie';
    if (t.stars >= 25) return "Pete's Prodigy";
    if (t.stars >= 20) return 'Putt-Putt Pro';
    if (t.stars >= 14) return 'Boardwalk Hustler';
    return 'Roadside Rookie';
  },
  resetProgress() {
    const s = data.settings;
    data = { settings: s, courses: { training: blankCourse(), course2: blankCourse(), course3: blankCourse() } };
    persist();
  },
  /** Re-read after a cloud restore wrote fairway.trickshot.v1. */
  reload() {
    const loaded = readStored();
    data = loaded.data;
    active = loaded.active;
  },
  set(k, v) { data.settings[k] = v; persist(); },
  hardcore: () => course().hardcore,
  hardcoreReach(n) {
    const h = course().hardcore;
    h.bestReached = Math.max(h.bestReached || 0, n);
    persist();
    return h;
  },
  hardcoreClear(n) {
    const h = course().hardcore;
    h.bestCleared = Math.max(h.bestCleared || 0, n);
    h.bestReached = Math.max(h.bestReached || 0, n);
    if (n >= N) { h.clears = (h.clears || 0) + 1; const tr = course().tracks.trick; tr.cleared = true; tr.holes.fill(true); }
    persist();
    return h;
  },
  hardcoreBumpRun() { const h = course().hardcore; h.runs = (h.runs || 0) + 1; persist(); return h; },
  normal: () => course().normal,
  recordNormal(n, strokes) {
    const c = course();
    const wasFull = c.normal.card.every((s) => s != null);
    c.normal.card[n - 1] = strokes;
    c.ch[n - 1].cleared = true;
    c.tracks.par3.holes[n - 1] = true;
    const nowFull = c.normal.card.every((s) => s != null);
    const justFinished = nowFull && !wasFull;
    if (justFinished) {
      const total = c.normal.card.reduce((a, b) => a + b, 0);
      c.normal.rounds = (c.normal.rounds || 0) + 1;
      const tr = c.tracks.par3;
      tr.cleared = true;
      if (c.normal.best == null || total < c.normal.best) {
        c.normal.best = total;
        c.normal.bestCard = c.normal.card.slice();
      }
    }
    persist();
    return { ...c.normal, justFinished };
  },
  newRound() {
    course().normal.card = Array(N).fill(null);
    persist();
  },
};

