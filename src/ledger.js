// Local account, round transcripts, and a queue. The game stays playable when the
// scorebook cannot be reached. Existing progress keys are never overwritten.
import { GatherSave } from './gatherSave.js';
import { setGatherRng } from './gather.js';
import { attemptSeed, isUuid, localDay, mulberry32, par3Playable, randomSeed, roadsideName, RULES, uid } from './model.js';
import { mergeGatherRaw, mergeTrickRaw } from './progress.js';
import { Save } from './save.js';
import { scoreRound } from './score.js';

const KEY = 'fairway.ledger.v1';
export const TRICK_KEY = 'fairway.trickshot.v1';
export const GATHER_KEY = 'fairway.gathering.v1';

const empty = () => ({
  account: null,
  rounds: [],
  sessions: [],
  buffer: [],
  cloud: null,
  remote: { leaderboard: [], mine: [], retention: null, lastOk: null, lastError: null, limited: false },
});

let state = empty();
let api = null;
let apiReady = Promise.resolve();
let flushing = null;
let device = {
  checked: false,
  offline: false,
  authenticated: false,
  protected: false,
  passkeys: 0,
  recoveryActive: false,
  recoveryExpires: null,
  needsSignIn: false,
};

function requestCreds() {
  if (api == null || typeof location === 'undefined') return 'same-origin';
  if (api === '') return 'include';
  try {
    if (new URL(api, location.origin).origin === location.origin) return 'include';
  } catch (e) { /* a bad api base stays cookie-less so a cross-origin scorebook still answers */ }
  return 'same-origin';
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const j = JSON.parse(raw);
    if (!j || typeof j !== 'object') return;
    state = {
      ...empty(),
      ...j,
      account: j.account || null,
      rounds: Array.isArray(j.rounds) ? j.rounds : [],
      sessions: Array.isArray(j.sessions) ? j.sessions : [],
      buffer: Array.isArray(j.buffer) ? j.buffer : [],
      cloud: j.cloud || null,
      remote: { ...empty().remote, ...(j.remote || {}) },
    };
  } catch (e) { /* ignore broken ledger; do not touch the game saves */ }
}

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* quota */ }
}

/** Fill empty game saves from a cloud copy. Never replaces a save that is already here. */
export function prepareProgress() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const j = JSON.parse(raw);
    const cloud = j && j.cloud;
    if (!cloud) return;
    if (!localStorage.getItem(TRICK_KEY) && typeof cloud.trick === 'string') localStorage.setItem(TRICK_KEY, cloud.trick);
    if (!localStorage.getItem(GATHER_KEY) && typeof cloud.gather === 'string') localStorage.setItem(GATHER_KEY, cloud.gather);
  } catch (e) { /* ignore */ }
}

function ensureAccount() {
  if (state.account && isUuid(state.account.id)) return state.account;
  const seed = randomSeed();
  state.account = {
    id: uid(),
    name: roadsideName(seed),
    createdAt: new Date().toISOString(),
    memberPreview: false,
    waitlist: null,
    tournament: null,
    wallet: { linked: false },
    memberTag: null,
  };
  return state.account;
}

function open() {
  return state.rounds.find((r) => r.status === 'open') || null;
}

function cap() {
  if (state.rounds.length > 40) {
    const keep = new Set(state.rounds.filter((r) => r.status === 'open' || r.status === 'finished' && !r.synced).map((r) => r.id));
    const rest = state.rounds.filter((r) => !keep.has(r.id));
    const dropped = rest.slice(0, Math.max(0, state.rounds.length - 40));
    const dropIds = new Set(dropped.map((r) => r.id));
    state.rounds = state.rounds.filter((r) => !dropIds.has(r.id) || keep.has(r.id));
  }
  if (state.sessions.length > 60) state.sessions = state.sessions.slice(-60);
  if (state.buffer.length > 500) state.buffer = state.buffer.slice(-500);
}

function publicAccount() {
  const a = state.account;
  return {
    id: a.id,
    name: a.name,
    createdAt: a.createdAt,
    waitlist: a.waitlist,
    tournament: a.tournament,
  };
}

function packBuffer() {
  const holes = {};
  const economy = [];
  let quit = null;
  let shotCount = 0;
  for (const e of state.buffer) {
    if (e.kind === 'shot') {
      shotCount++;
      const k = `${e.courseId || ''}|${e.mode || ''}|${e.hole}`;
      const row = holes[k] || { hole: e.hole, courseId: e.courseId || null, mode: e.mode || null, makes: 0, misses: 0, reached: e.hole };
      if (e.outcome === 'make') row.makes++;
      else row.misses++;
      row.reached = e.hole;
      holes[k] = row;
    } else if (e.kind === 'economy') {
      economy.push({
        flow: e.flow, action: e.action, material: e.material || null, gold: e.gold ?? null,
        reason: e.reason || null, mode: e.mode || null, courseId: e.courseId || null,
      });
    } else if (e.kind === 'quit') quit = { hole: e.hole || null, reason: e.reason || null, courseId: e.courseId || null, mode: e.mode || null };
  }
  const session = state.sessions[state.sessions.length - 1] || null;
  return {
    sessionId: session && session.id,
    day: session && session.day,
    startedAt: session && session.at,
    holes: Object.values(holes),
    economy,
    quit,
    quits: state.buffer.filter((e) => e.kind === 'quit').map((e) => ({ hole: e.hole || null, reason: e.reason || null, courseId: e.courseId || null, mode: e.mode || null })),
    shotCount,
  };
}

async function resolveApi(params) {
  const q = params.get('api');
  if (q === '0' || q === 'off') return null;
  if (q) return q.replace(/\/$/, '');
  try {
    const saved = localStorage.getItem('fairway.api');
    if (saved) return saved.replace(/\/$/, '');
  } catch (e) { /* ignore */ }
  const host = location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return 'http://127.0.0.1:8787';
  // A static host might be Pages with a function on the same origin. One probe, then stop.
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1500);
    const res = await fetch('/v1/health', { signal: ctrl.signal });
    clearTimeout(t);
    if (res.ok) return '';
  } catch (e) { /* stay local */ }
  return null;
}

function endpoint(path) {
  if (api == null) return null;
  return `${api}${path}`;
}

async function postSync(extra) {
  const url = endpoint('/v1/sync');
  if (!url) return { offline: true };
  const events = state.buffer.length ? [{
    id: uid(),
    kind: 'batch',
    at: new Date().toISOString(),
    payload: packBuffer(),
  }] : [];
  const body = {
    account: publicAccount(),
    progress: {
      rev: Date.now(),
      trick: localStorage.getItem(TRICK_KEY),
      gather: localStorage.getItem(GATHER_KEY),
    },
    begin: extra.begin || null,
    finish: extra.finish || null,
    events,
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      credentials: requestCreds(),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } finally { clearTimeout(timer); }
  let data = {};
  try { data = await res.json(); } catch (e) { data = { ok: false, error: 'bad response' }; }
  if (!res.ok || data.ok === false) {
    state.remote.lastError = data.protected
      ? 'This card is saved. Sign in on this phone to post it.'
      : (data.error || `HTTP ${res.status}`);
    state.remote.limited = !!data.limited;
    if (data.protected) device = { ...device, needsSignIn: true, protected: true, checked: true };
    persist();
    return data;
  }
  state.remote.lastOk = new Date().toISOString();
  state.remote.lastError = null;
  state.remote.limited = false;
  if (Array.isArray(data.leaderboard)) state.remote.leaderboard = data.leaderboard;
  if (Array.isArray(data.mine)) {
    state.remote.mine = data.mine;
    for (const row of data.mine) {
      const local = state.rounds.find((r) => r.id === row.id);
      if (local && row.verification) {
        local.verification = row.verification;
        local.status = row.verification.status === 'verified' ? 'verified'
          : row.verification.status === 'rejected' ? 'rejected'
            : local.status;
        local.synced = row.verification.status === 'verified' || row.verification.status === 'rejected';
      }
    }
  }
  if (data.retention) state.remote.retention = data.retention;
  if (data.account && data.account.tournament) state.account.tournament = data.account.tournament;
  if (data.account && data.account.waitlist) state.account.waitlist = data.account.waitlist;
  if (events.length && !extra.keepBuffer) state.buffer = [];
  state.cloud = {
    trick: localStorage.getItem(TRICK_KEY),
    gather: localStorage.getItem(GATHER_KEY),
    rev: body.progress.rev,
  };
  persist();
  return data;
}

export const Ledger = {
  boot(params) {
    load();
    ensureAccount();
    const day = localDay();
    const session = { id: uid(), at: new Date().toISOString(), day };
    state.sessions.push(session);
    cap();
    persist();
    if (params.get('member') === '1') state.account.memberPreview = true;
    apiReady = resolveApi(params).then(async (base) => {
      api = base;
      persist();
      await this.refreshDevice();
      return base;
    });
    const end = () => { this.flush().catch(() => {}); };
    window.addEventListener('pagehide', end);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') end(); });
  },
  account: () => state.account,
  apiBase: () => api,
  whenReady: () => apiReady,
  requestCreds,
  deviceStatus: () => device,
  onDevice: null,
  async refreshDevice() {
    const url = endpoint('/v1/auth/me');
    if (!url) {
      device = { ...device, checked: true, offline: true };
      return device;
    }
    try {
      const res = await fetch(url, { credentials: requestCreds() });
      const data = await res.json();
      device = {
        checked: true,
        offline: false,
        authenticated: !!data.authenticated,
        protected: !!data.protected,
        passkeys: Array.isArray(data.passkeys) ? data.passkeys.length : 0,
        recoveryActive: !!(data.recovery && data.recovery.active),
        recoveryExpires: data.recovery && data.recovery.expiresAt || null,
        needsSignIn: false,
      };
      if (data.authenticated && data.account && isUuid(data.account.id) && state.account && data.account.id !== state.account.id) {
        this.adoptCloud(data.account, data.progress);
      }
    } catch (e) {
      device = { ...device, checked: true, offline: true };
    }
    if (typeof this.onDevice === 'function') this.onDevice();
    return device;
  },
  noteDevice(patch) {
    device = { ...device, ...patch, checked: true };
    if (typeof this.onDevice === 'function') this.onDevice();
  },
  /** Switch this phone onto a saved account and merge progress. Cloud rows stay put. */
  adoptCloud(account, progress) {
    if (!account || !isUuid(account.id)) return;
    if (!state.account) {
      load();
      ensureAccount();
    }
    const localTrick = localStorage.getItem(TRICK_KEY);
    const localGather = localStorage.getItem(GATHER_KEY);
    const trick = progress && typeof progress.trick === 'string' ? mergeTrickRaw(localTrick, progress.trick) : localTrick;
    const gather = progress && typeof progress.gather === 'string' ? mergeGatherRaw(localGather, progress.gather) : localGather;
    if (typeof trick === 'string') localStorage.setItem(TRICK_KEY, trick);
    if (typeof gather === 'string') localStorage.setItem(GATHER_KEY, gather);
    Save.reload();
    GatherSave.reload();
    state.account = {
      id: account.id,
      name: account.name || state.account.name,
      createdAt: account.createdAt || state.account.createdAt,
      memberPreview: !!state.account.memberPreview,
      waitlist: account.waitlist || null,
      tournament: account.tournament || null,
      wallet: state.account.wallet || { linked: false },
      memberTag: state.account.memberTag || null,
    };
    state.cloud = { trick, gather, rev: progress && progress.rev || Date.now() };
    device = { ...device, needsSignIn: false, authenticated: true };
    persist();
  },
  /**
   * A new guest on this phone. Cloud data is not deleted.
   * wipe clears the local course and bag only after a saved account signs out,
   * so the next person on the phone does not keep that card.
   */
  becomeGuest({ wipe = false } = {}) {
    const memberPreview = !!(state.account && state.account.memberPreview);
    state.account = null;
    state.rounds = [];
    state.sessions = [];
    state.buffer = [];
    state.cloud = null;
    state.remote = empty().remote;
    ensureAccount();
    state.account.memberPreview = memberPreview;
    device = {
      checked: true,
      offline: device.offline,
      authenticated: false,
      protected: false,
      passkeys: 0,
      recoveryActive: false,
      recoveryExpires: null,
      needsSignIn: false,
    };
    if (wipe) {
      Save.resetProgress();
      GatherSave.reset();
    }
    persist();
  },
  memberPreview: () => !!(state.account && state.account.memberPreview),
  /** Open for everyone until PAR3_MEMBERS_ONLY is flipped. Preview never unlocks it before that. */
  par3Playable() { return par3Playable(this.memberPreview()); },
  setMemberPreview(on) {
    ensureAccount();
    state.account.memberPreview = !!on;
    if (on) state.account.memberTag = 'preview';
    else state.account.memberTag = null;
    persist();
  },
  setName(name) {
    const clean = String(name || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24);
    if (!clean) return;
    state.account.name = clean;
    persist();
  },
  signWaitlist() {
    state.account.waitlist = { at: new Date().toISOString(), name: state.account.name };
    persist();
    this.flush();
    return state.account.waitlist;
  },
  enterTournament() {
    if (!this.qualifies()) return { ok: false, reason: 'need-verified' };
    state.account.tournament = { at: new Date().toISOString(), status: 'stub' };
    persist();
    this.flush();
    return { ok: true, tournament: state.account.tournament };
  },
  openRound: () => open(),
  attemptSeed(hole, index) {
    const r = open();
    if (!r || r.seed == null) return null;
    return attemptSeed(r.seed, hole, index);
  },
  async beginRound({ courseId, mode }) {
    if (open()) this.abandon('replaced', open().hole);
    const round = {
      id: uid(),
      courseId,
      mode,
      seed: randomSeed(),
      issued: false,
      rules: RULES,
      status: 'open',
      shots: [],
      claim: null,
      verification: null,
      official: true,
      hole: 1,
      nextHole: 1,
      holeClosed: false,
      startedAt: new Date().toISOString(),
      endedAt: null,
      quitHole: null,
      synced: false,
    };
    state.rounds.push(round);
    cap();
    setGatherRng(mulberry32(round.seed));
    persist();
    await apiReady;
    try {
      const data = await postSync({ begin: { id: round.id, courseId, mode }, keepBuffer: true });
      if (data && data.round && data.round.issued && Number.isInteger(data.round.seed)) {
        round.seed = data.round.seed;
        round.issued = true;
        setGatherRng(mulberry32(round.seed));
        persist();
      }
    } catch (e) {
      state.remote.lastError = String(e.message || e);
      persist();
    }
    return round;
  },
  noteShot(shot) {
    const r = open();
    if (r) {
      r.shots.push({ hole: shot.hole, i: shot.i, yaw: shot.yaw, power: shot.power, t: shot.t });
      r.hole = shot.hole;
    }
    state.buffer.push({
      kind: 'shot',
      hole: shot.hole,
      courseId: shot.courseId || (r && r.courseId) || null,
      mode: shot.mode || (r && r.mode) || null,
      outcome: null,
      at: Date.now(),
    });
    cap();
    persist();
  },
  noteOutcome(outcome, reason) {
    const r = open();
    if (r && r.shots.length) {
      const s = r.shots[r.shots.length - 1];
      if (s.outcome == null) { s.outcome = outcome; s.reason = reason || null; }
    }
    for (let i = state.buffer.length - 1; i >= 0; i--) {
      if (state.buffer[i].kind === 'shot' && state.buffer[i].outcome == null) {
        state.buffer[i].outcome = outcome;
        break;
      }
    }
    persist();
  },
  holeSettled(info) {
    const r = open();
    if (!r) return;
    r.hole = info.hole;
    r.holeClosed = true;
    r.nextHole = info.hole + 1;
    const done = r.mode === 'hardcore'
      ? (!info.made || info.hole >= 9)
      : (info.hole >= 9 && (info.made || r.mode === 'normal'));
    if (done) this.finish();
    else persist();
  },
  finish() {
    const r = open();
    if (!r) return null;
    const played = r.shots.map((s) => ({ ...s, outcome: s.outcome || 'miss-rest' }));
    r.claim = played.length ? scoreRound(r.mode, played) : null;
    r.status = 'finished';
    r.endedAt = new Date().toISOString();
    setGatherRng(null);
    persist();
    if (r.issued && r.claim && r.shots.length) {
      this.flushFinish(r);
    } else {
      r.verification = {
        status: 'local',
        reason: r.issued ? 'no shots' : 'kept on this phone. the scorebook did not stamp this card',
        qualifies: false,
      };
      persist();
      this.flush();
    }
    return r;
  },
  flushFinish(round) {
    const finish = {
      id: round.id,
      shots: round.shots.map((s) => ({ hole: s.hole, i: s.i, yaw: s.yaw, power: s.power, t: s.t })),
      claim: round.claim,
    };
    postSync({ finish }).then((data) => {
      if (data && data.verification) {
        round.verification = data.verification;
        if (data.verification.status === 'verified') round.status = 'verified';
        if (data.verification.status === 'rejected') round.status = 'rejected';
        if (data.verification.status === 'pending') round.status = 'pending';
        round.synced = data.verification.status === 'verified' || data.verification.status === 'rejected';
        persist();
        if (typeof this.onVerified === 'function') this.onVerified(round);
      }
    }).catch((e) => {
      state.remote.lastError = String(e.message || e);
      round.verification = { status: 'local', reason: 'waiting to post', qualifies: false };
      persist();
    });
  },
  abandon(reason, hole) {
    const r = open();
    if (!r) return;
    r.status = 'abandoned';
    r.quitHole = hole || r.hole || null;
    r.endedAt = new Date().toISOString();
    setGatherRng(null);
    state.buffer.push({
      kind: 'quit',
      reason: reason || 'left',
      hole: r.quitHole,
      courseId: r.courseId,
      mode: r.mode,
      at: Date.now(),
    });
    persist();
    this.flush();
  },
  economy(detail) {
    state.buffer.push({ kind: 'economy', at: Date.now(), ...detail });
    cap();
    persist();
  },
  async flush() {
    await apiReady;
    if (api == null) return { offline: true };
    if (flushing) return flushing;
    flushing = postSync({}).finally(() => { flushing = null; });
    return flushing;
  },
  retention() {
    const days = [];
    for (const s of state.sessions) if (s.day && !days.includes(s.day)) days.push(s.day);
    const remote = state.remote.retention;
    return {
      sessions: Math.max(state.sessions.length, remote && remote.sessions || 0),
      activeDays: Math.max(days.length, remote && remote.activeDays || 0),
      returned: days.length >= 2 || !!(remote && remote.returned),
      firstDay: days[0] || (remote && remote.firstDay) || null,
      lastDay: days[days.length - 1] || (remote && remote.lastDay) || null,
    };
  },
  verifiedRounds() {
    const local = state.rounds.filter((r) => r.verification && r.verification.status === 'verified');
    const mine = (state.remote.mine || []).filter((r) => r.verification && r.verification.status === 'verified' && !local.some((l) => l.id === r.id));
    return local.concat(mine);
  },
  qualifies() {
    return this.verifiedRounds().some((r) => r.verification.qualifies || (r.verification.score && r.courseId === 'training' && r.verification.qualifies !== false && r.verification.score.complete && (r.mode === 'hard' || r.mode === 'hardcore')));
  },
  bestVerified() {
    let retry = null;
    let anyRetry = null;
    let hardcore = null;
    for (const r of this.verifiedRounds()) {
      const score = r.verification && r.verification.score;
      if (!score || (r.courseId || r.course_id) !== 'training') continue;
      if (r.mode !== 'hard' && r.mode !== 'hardcore') continue;
      if (r.mode === 'hard') {
        const row = { total: score.total, stars: score.stars, at: r.endedAt || r.finished_at };
        if (anyRetry == null || score.total < anyRetry.total) anyRetry = row;
        if (score.complete && (retry == null || score.total < retry.total)) retry = row;
      }
      if (r.mode === 'hardcore' && score.complete) hardcore = { total: score.cleared, at: r.endedAt || r.finished_at };
    }
    return { retry, anyRetry, hardcore };
  },
  latest() {
    const locals = state.rounds.filter((r) => r.status !== 'open');
    const local = locals[locals.length - 1] || null;
    const mine = (state.remote.mine || [])[0] || null;
    return local || mine;
  },
  leaderboard() { return state.remote.leaderboard || []; },
  syncLabel() {
    if (state.remote.limited) return 'Scorebook is full for today. This card stays on the counter.';
    if (api == null) return 'On this phone. No scorebook from here, so nothing is verified yet.';
    if (state.remote.lastError) return `Waiting to post. ${state.remote.lastError}`;
    if (state.remote.lastOk) return 'Posted to the scorebook.';
    return 'Scorebook ready.';
  },
  onVerified: null,
};
