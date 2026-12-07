import { Game } from './game.js';

const bar = document.getElementById('loadbar'), msg = document.getElementById('loadmsg');
const errors = [];
window.addEventListener('error', (e) => { errors.push(String(e.message)); });
window.addEventListener('unhandledrejection', (e) => { errors.push(String(e.reason)); });
window.__fairwayErrors = errors;

(async () => {
  const game = new Game();
  try {
    await game.init((p, m) => { bar.style.width = `${Math.round(p * 100)}%`; if (m) msg.textContent = m; });
    window.__fairway = game.api(); window.__game = game;
    const q = new URLSearchParams(location.search);
    if (q.get('nodes') === 'show') { game.showNodes = true; if (!q.get('hole')) game.loadView(game.hole || 1); }
    if (q.get('gather') === 'debug') game.enableGatherDebug();
    if (q.get('unlock') === 'all') window.__fairway.unlockAll();
    if (q.get('mode')) game.setMode(q.get('mode'));
    const course = q.get('course');
    if (course) {
      const id = { 2: 'course2', course2: 'course2', 3: 'course3', course3: 'course3' }[course] || course;
      game.setCourse(id);
    }
    document.getElementById('loading').classList.remove('on');
    document.getElementById('title').classList.add('on'); game.screen = 'title';
    if (q.get('fps')) document.getElementById('fpsdbg').style.display = 'block';
    const h = q.get('hole'); if (h) window.__fairway.loadHole(+h, { intro: q.get('intro') === '1', kind: game.mode.kind });
  } catch (e) {
    console.error(e); msg.textContent = 'Load failed: ' + (e && e.message ? e.message : e); msg.style.color = '#ffb4a8';
  }
})();
