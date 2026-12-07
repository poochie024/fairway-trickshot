// localStorage persistence (progress + settings). Failure-safe (private mode etc.).
const KEY = 'fairway.trickshot.v1';
const N = 9;
const defSettings = { sound: true, follow: true, ghost: true, haptics: true, intros: true, timingView: true, unlockAll: false, mode: 'hard' };
const blankHC = () => ({ bestReached: 0, bestCleared: 0, clears: 0, runs: 0 });
const blank = () => ({ ch: Array.from({ length: N }, () => ({ cleared: false, best: 0, stars: 0, makes: 0, near: 0, tries: 0 })), settings: { ...defSettings }, plays: 0, hardcore: blankHC() });
let data = blank();
try {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    const j = JSON.parse(raw);
    if (j && Array.isArray(j.ch) && j.ch.length === N) {
      data = { ...blank(), ...j, settings: { ...defSettings, ...(j.settings || {}) }, hardcore: { ...blankHC(), ...(j.hardcore || {}) } };
    }
  }
} catch (e) { /* ignore */ }

function persist() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* ignore */ } }
export const starsFor = (attempts) => attempts <= 1 ? 3 : attempts <= 4 ? 2 : 1;

export const Save = {
  N,
  settings: data.settings,
  ch: (n) => data.ch[n - 1],
  all: () => data.ch,
  save: persist,
  isUnlocked(n) {
    if (data.settings.unlockAll || n === 1) return true;
    return data.ch[n - 2].cleared;
  },
  recordMake(n, attempts) {
    const c = data.ch[n - 1]; const s = starsFor(attempts);
    c.cleared = true; c.makes++; c.tries += attempts;
    if (!c.best || attempts < c.best) c.best = attempts;
    if (s > c.stars) c.stars = s;
    persist(); return s;
  },
  recordMiss(n, near) { const c = data.ch[n - 1]; if (near) c.near++; persist(); },
  recordShots(n, k) { /* tries tracked on make */ },
  totals() {
    let stars = 0, best = 0, first = 0, cleared = 0, near = 0;
    for (const c of data.ch) { stars += c.stars; best += c.best; if (c.stars === 3) first++; if (c.cleared) cleared++; near += c.near; }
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
  resetProgress() { const s = data.settings; data = blank(); data.settings = s; Save.ch = (n) => data.ch[n - 1]; Save.all = () => data.ch; persist(); },
  set(k, v) { data.settings[k] = v; persist(); },
  hardcore: () => data.hardcore,
  /** Furthest hole a hardcore run has faced. Does not touch challenge stars. */
  hardcoreReach(n) {
    const h = data.hardcore;
    h.bestReached = Math.max(h.bestReached || 0, n);
    persist();
    return h;
  },
  hardcoreClear(n) {
    const h = data.hardcore;
    h.bestCleared = Math.max(h.bestCleared || 0, n);
    h.bestReached = Math.max(h.bestReached || 0, n);
    if (n >= N) h.clears = (h.clears || 0) + 1;
    persist();
    return h;
  },
  hardcoreBumpRun() { data.hardcore.runs = (data.hardcore.runs || 0) + 1; persist(); return data.hardcore; },
};
