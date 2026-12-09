import { prepareProgress } from './ledger.js';

const bar = document.getElementById('loadbar'), msg = document.getElementById('loadmsg');
const errors = [];
window.addEventListener('error', (e) => { errors.push(String(e.message)); });
window.addEventListener('unhandledrejection', (e) => { errors.push(String(e.reason)); });

prepareProgress();

const { Game } = await import('./game.js');

(async () => {
  const game = new Game();
  try {
    await game.init((p, m) => { bar.style.width = `${Math.round(p * 100)}%`; if (m) msg.textContent = m; });
    if (window.__FAIRWAY_INTERNAL__) {
      try {
        const mod = await import('./internal.js');
        mod.attachInternal(game);
      } catch (e) {
        window.__FAIRWAY_INTERNAL__ = false;
        globalThis.__fairwayInternalOk = false;
      }
    }
    const q = new URLSearchParams(location.search);
    if (q.get('nodes') === 'show') { game.showNodes = true; if (!q.get('hole')) game.loadView(game.hole || 1); }
    if (q.get('gather') === 'debug') game.enableGatherDebug();
    if (q.get('mode')) game.setMode(q.get('mode'));
    const course = q.get('course');
    if (course) {
      const id = { 1: 'training', training: 'training', 2: 'course2', course2: 'course2', 3: 'course3', course3: 'course3' }[course] || course;
      game.setCourse(id);
    }
    document.getElementById('loading').classList.remove('on');
    if (q.get('fps')) document.getElementById('fpsdbg').style.display = 'block';
    const h = q.get('hole');
    if (h) game.startHole(+h, { intro: q.get('intro') === '1', kind: game.mode.kind });
    else game.openCounter();
  } catch (e) {
    console.error(e); msg.textContent = 'Load failed: ' + (e && e.message ? e.message : e); msg.style.color = '#ffb4a8';
  }
})();
