// Internal debug hook. Loaded only from dev.html. The public build does not ship this file.
import RAPIER from 'rapier';
import { Sim } from './sim.js';
import { Save } from './save.js';
import { HOLE_COUNT, buildCourseHole } from './courses.js';
import { SOL } from './solutions.js';
import { SOL2 } from './solutions2.js';
import { SOL3 } from './solutions3.js';

const BOOKS = { training: SOL, course2: SOL2, course3: SOL3 };

function book(courseId) {
  return BOOKS[courseId] || SOL;
}

function hero(courseId, n) {
  const row = book(courseId)[n];
  if (!row) return null;
  return row.hero || row;
}

export function attachInternal(game) {
  globalThis.__fairwayInternalOk = true;
  const q = new URLSearchParams(location.search);
  if (q.get('unlock') === 'all') Save.set('unlockAll', true);

  const panel = document.querySelector('#settings .panel');
  if (panel && !document.getElementById('bUnlockRow')) {
    const row = document.createElement('div');
    row.className = 'set';
    row.id = 'bUnlockRow';
    row.innerHTML = '<span>Unlock all challenges</span><div class="tg" data-k="unlockAll"></div>';
    const actions = panel.querySelector('.row');
    panel.insertBefore(row, actions);
    row.querySelector('.tg').addEventListener('click', () => {
      Save.set('unlockAll', !Save.settings.unlockAll);
      game.syncSettings();
      if (game.screen === 'select') game.buildSelect();
    });
    game.syncSettings();
  }

  const clockTick = (o) => (o && o.t !== undefined ? o.t : undefined);
  const api = {
    state() {
      const sv = Save.ch(game.hole || 1);
      return {
        screen: game.screen, state: game.state, hole: game.hole, course: game.courseId, mode: game.mode && game.mode.id,
        attempts: game.attempts, outcome: game.sim && game.sim.outcome, reason: game.sim && game.sim.reason,
        ball: { x: game.ballCur.x, y: game.ballCur.y, z: game.ballCur.z },
        stars: sv.stars, best: sv.best, cleared: Save.all().map((c) => c.cleared),
        totals: Save.totals(), clock: game.sim && game.sim.clock, last: game.lastShot, ready: true, internal: true,
      };
    },
    async loadHole(n, o = {}) {
      await game.startHole(n, { intro: !!o.intro, kind: o.kind || game.mode.kind, force: true });
      if (!o.intro) game.hideBanner();
      return game.state;
    },
    shoot(yaw, power, o = {}) {
      return new Promise((res) => {
        if (game.state === 'intro') game.endIntro();
        if (game.state !== 'aim') game.retry();
        if (!game.fire(yaw, power, { t: clockTick(o) })) { res('blocked'); return; }
        game.shotWaiters.push(res);
        if (!o.realtime) { let g = 0; while (game.state === 'rolling' && g++ < 120 * 60) game.physTick(); }
      });
    },
    /** Headless shot on the active course, authored layout (no server seed). */
    simulate(n, yaw, power, t = 0) {
      const s = new Sim(RAPIER);
      const def = buildCourseHole(game.courseId, n);
      s.clock = t;
      s.build(def);
      s.shoot(yaw, power);
      const r = s.run();
      try { s.world.free(); } catch (e) { /* ignore */ }
      return { outcome: r.outcome, reason: r.reason, x: r.x, y: r.y, z: r.z, ticks: r.ticks, course: game.courseId };
    },
    holeInfo(n) {
      const d = buildCourseHole(game.courseId, n);
      const sol = hero(game.courseId, n);
      return {
        n, course: game.courseId, title: d.title, pete: d.pete, tee: d.tee, cup: d.cup,
        wind: d.wind || null, kins: (d.kins || []).map((k) => ({ name: k.name, motion: k.motion })),
        solution: sol,
      };
    },
    solution(n) {
      const s = hero(game.courseId, n);
      return s ? { course: game.courseId, yaw: s.yaw, power: s.power, t: s.t || 0 } : null;
    },
    setCourse(id) { return game.setCourse(id); },
    unlockAll() { Save.set('unlockAll', true); game.syncSettings(); if (game.screen === 'select') game.buildSelect(); return true; },
    finishRound() {
      Save.use(game.courseId);
      for (let n = 1; n <= HOLE_COUNT; n++) { const c = Save.ch(n); if (!c.cleared) Save.recordMake(n, 1); }
      game.openResults();
      return Save.totals();
    },
    resetProgress() { Save.resetProgress(); return true; },
    openSelect() { game.openSelect(); },
    openResults() { game.openResults(); },
    openCounter() { game.openCounter(); },
    dismissIntro() { game.endIntro(); return game.state; },
    retry() { game.retry(); },
    fps() { return Math.round(game.fpsAvg); },
  };
  window.__fairway = api;
  if (q.get('unlock') === 'all' && game.screen === 'select') game.buildSelect();
}
