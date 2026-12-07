// localStorage persistence. Progress is kept per course so a cleared course stays cleared.
const KEY = 'fairway.trickshot.v1';
const N = 9;
const defSettings = { sound: true, follow: true, ghost: true, haptics: true, intros: true, timingView: true, unlockAll: false, mode: 'hard', course: 'training' };

const blankHole = () => ({ cleared: false, best: 0, stars: 0, makes: 0, near: 0, tries: 0 });
const blankHC = () => ({ bestReached: 0, bestCleared: 0, clears: 0, runs: 0 });
const blankNormal = () => ({ card: Array(N).fill(null), best: null, bestCard: null, rounds: 0 });
const blankCourse = () => ({ ch: Array.from({ length: N }, blankHole), hardcore: blankHC(), normal: blankNormal() });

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
  return b;
}

let active = 'training';
let data = { settings: { ...defSettings }, courses: { training: blankCourse(), course2: blankCourse() } };

try {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    const j = JSON.parse(raw);
    if (j && j.courses) {
      data = {
        settings: { ...defSettings, ...(j.settings || {}) },
        courses: { training: mergeCourse(j.courses.training), course2: mergeCourse(j.courses.course2) },
      };
    } else if (j && Array.isArray(j.ch)) {
      // Older saves were the Training Course only.
      data.settings = { ...defSettings, ...(j.settings || {}) };
      data.courses.training = mergeCourse({ ch: j.ch, hardcore: j.hardcore });
    }
  }
} catch (e) { /* ignore */ }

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
  isUnlocked(n) {
    if (data.settings.unlockAll || n === 1) return true;
    return !!course().ch[n - 2] && course().ch[n - 2].cleared;
  },
  isCourseUnlocked(id) {
    if (data.settings.unlockAll || id === 'training') return true;
    if (id === 'course2') return courseCleared('training');
    return false;
  },
  courseCleared,
  recordMake(n, attempts) {
    const c = course().ch[n - 1]; const s = starsFor(attempts);
    c.cleared = true; c.makes++; c.tries += attempts;
    if (!c.best || attempts < c.best) c.best = attempts;
    if (s > c.stars) c.stars = s;
    persist(); return s;
  },
  /** A hole was finished (hardcore make, or a Normal score). Does not change stars. */
  markCleared(n) {
    const c = course().ch[n - 1];
    if (c) c.cleared = true;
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
    data = { settings: s, courses: { training: blankCourse(), course2: blankCourse() } };
    persist();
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
    if (n >= N) h.clears = (h.clears || 0) + 1;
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
    const nowFull = c.normal.card.every((s) => s != null);
    const justFinished = nowFull && !wasFull;
    if (justFinished) {
      const total = c.normal.card.reduce((a, b) => a + b, 0);
      c.normal.rounds = (c.normal.rounds || 0) + 1;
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

if (data.courses[data.settings.course]) active = data.settings.course;
