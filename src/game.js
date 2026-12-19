import * as THREE from 'three';
import RAPIER from 'rapier';
import { DT, BALL_R, VMAX, CUP_CAPTURE_R } from './consts.js';
import { Sim } from './sim.js';
import { COURSES, HOLE_COUNT, courseById, buildCourseHole } from './courses.js';
import { loadMaterials } from './materials.js';
import { buildView, makeLights, followSun, makeBall } from './view.js';
import { Particles } from './fx.js';
import { CamRig, angDiff } from './camrig.js';
import { Audio } from './audio.js';
import { Save } from './save.js';
import { modeById, STROKE_CAP, PAR, scoreName } from './modes.js';
import { MATERIALS, GATHER } from './gather.js';
import { GatherSave } from './gatherSave.js';
import { headingDir, ridingPoint, windArrowDegrees } from './geom.js';
import { Ledger } from './ledger.js';
import { paintSeed } from './attempt.js';
import { bindCounter, paintCounter } from './counter.js';

const $ = (id) => document.getElementById(id);
// Same stops as #gauge .fill. Sampled in sRGB so the line matches the bar at the same power.
const POWER_RAMP = [[0, [0x3f, 0xd3, 0x5a]], [0.35, [0xa8, 0xe0, 0x3a]], [0.60, [0xff, 0xd4, 0x2a]], [0.80, [0xff, 0x8a, 0x1f]], [1, [0xff, 0x2b, 0x2b]]];
function powerColor(t) {
  const u = Math.max(0, Math.min(1, t));
  let i = 1; while (i < POWER_RAMP.length - 1 && POWER_RAMP[i][0] < u) i++;
  const [a, ca] = POWER_RAMP[i - 1], [b, cb] = POWER_RAMP[i];
  const k = (u - a) / ((b - a) || 1);
  return `rgb(${ca.map((v, j) => Math.round(v + (cb[j] - v) * k)).join(',')})`;
}
const EMOJI = {
  training: ['⛳', '↪️', '🌀', '🚀', '🏜️', '🔴', '🧊', '🕳️', '🎪'],
  course2: ['↘️', '🌬️', '🛝', '➡️', '⛴️', '🥣', '🌀', '🚪', '🎪'],
  course3: ['🏖️', '🐢', '↪️', '💿', '🌀', '💨', '⛴️', '🕳️', '🏆'],
};
const ZONE_LABEL = { rough: 'Rough', bunker: 'Bunker', water_edge: 'Water edge', rock: 'Rock', fringe: 'Fringe' };
const MAKE_QUIPS = ["Now THAT'S roadside engineering!", "Pete would've framed that one.", "Smooth as a fresh-poured parking lot.", "Hot dog! Right in the cup!", "Don't tell the other kids I said 'nice'."];
const MISS_QUIPS = ['Shake it off, kid.', "Pete's seen worse. Not much worse.", 'The cup moved. I swear.', 'Go again. Pete believes.'];

export class Game {
  constructor() {
    this.state = 'loading';  // loading|title|select|intro|aim|rolling|make|miss|results
    this.hole = 0; this.attempts = 0; this.def = null; this.view = null;
    this.audio = new Audio(); this.timeScale = 1; this.acc = 0; this.tAbs = 0;
    this.lastShot = null; this.lastPath = null; this.curPath = []; this.ghostPts = null;
    this.aim = { active: false, yaw: 0, power: 0 };
    this.fpsAvg = 60; this.frames = 0; this.pendingShot = null; this.shotWaiters = [];
    this.menuReturn = 'title'; this.introT = 0; this.titleOrbit = 0; this.missTimer = 0; this.makeT = 0;
    this.mode = modeById(Save.settings.mode); this.rulesKind = this.mode.kind; this.run = { active: false, shots: 0 };
    this.courseId = Save.courseId || 'training'; this.strokes = 0; this.lie = null; this.showNodes = false; this.gatherDebug = false; this.selectView = 'courses'; this.penaltyT = 0;
    this.activeNodes = [];
    this.ballPrev = new THREE.Vector3(); this.ballCur = new THREE.Vector3(); this.ballVel = { x: 0, y: 0, z: 0 };
    this.timeouts = [];
  }

  async init(onProgress) {
    const canvas = $('gl');
    const lowEnd = (navigator.hardwareConcurrency || 4) <= 4;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.dprMax = Math.min(window.devicePixelRatio || 1, lowEnd ? 1.5 : 2);
    this.dpr = this.dprMax;
    r.setPixelRatio(this.dpr);
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.1, 400);
    this.pipCam = new THREE.PerspectiveCamera(42, 150 / 106, 0.08, 80);
    this.rig = new CamRig(this.camera);
    this.pipDismissed = false;
    onProgress(0.05, 'Physics…');
    await RAPIER.init();
    this.sim = new Sim(RAPIER);
    onProgress(0.15, 'Textures & sky…');
    this.M = await loadMaterials(r, (p) => onProgress(0.15 + p * 0.7, 'Textures & sky…'));
    this.scene.environment = this.M.env; this.scene.background = this.M.sky; this.scene.backgroundIntensity = 1.0;
    this.scene.environmentIntensity = 0.85;
    this.scene.fog = new THREE.Fog(0xc4dcf0, 70, 230);
    this.lights = makeLights(this.scene);
    this.ball = makeBall(this.M); this.scene.add(this.ball.group, this.ball.blob);
    this.fx = new Particles(this.scene);
    this.makeAimObjects();
    this.fx2d = $('fx'); this.fxc = this.fx2d.getContext('2d');
    onProgress(0.9, 'Building the course…');
    this.audio.setEnabled(Save.settings.sound);
    Ledger.boot(new URLSearchParams(location.search));
    Ledger.onVerified = () => { if (this.screen === 'counter' || this.screen === 'results') this.refreshScoreNote(); };
    Ledger.onDevice = () => {
      if (this.screen !== 'counter') return;
      const el = document.activeElement;
      if (el && el.closest && el.closest('#fcSave')) return;
      paintCounter(this);
    };
    this.bindUI(); this.bindInput();
    const fit = () => this.resize();
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', () => setTimeout(fit, 200));
    if (window.visualViewport) { visualViewport.addEventListener('resize', fit); visualViewport.addEventListener('scroll', fit); }
    this.resize();
    this.loadView(1, true);   // background scene for title
    this.state = 'title';
    onProgress(1, 'Ready');
    this.last = performance.now();
    const loop = (t) => { requestAnimationFrame(loop); this.frame(t); };
    requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------- setup helpers
  resize() {
    const vv = window.visualViewport;
    const w = Math.max(1, Math.round(vv && vv.width ? vv.width : window.innerWidth));
    const h = Math.max(1, Math.round(vv && vv.height ? vv.height : window.innerHeight));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.fov = w / h < 0.8 ? 62 : 52; this.camera.updateProjectionMatrix();
    this.fx2d.width = w * Math.min(2, this.dpr); this.fx2d.height = h * Math.min(2, this.dpr); this.fxScale = this.fx2d.width / w;
    this.fx && this.fx.setScale(h * this.dpr * 0.9);
    this.W = w; this.H = h;
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);
    this.renderer.setScissor(0, 0, w, h);
  }

  makeAimObjects() {
    const geo = new THREE.CircleGeometry(0.075, 16); geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    const mk = (n, op) => { const m = new THREE.InstancedMesh(geo, mat.clone(), n); m.material.opacity = op; m.count = 0; m.frustumCulled = false; m.renderOrder = 5; this.scene.add(m); return m; };
    this.aimDots = mk(40, 0.95); this.ghostDots = mk(40, 0.38);
    const tri = new THREE.ConeGeometry(0.2, 0.42, 3); tri.rotateX(-Math.PI / 2); // points toward -Z
    tri.scale(1, 0.15, 1);
    this.arrow = new THREE.Mesh(tri, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
    this.arrow.visible = false; this.arrow.renderOrder = 5; this.scene.add(this.arrow);
    this.ghostArrow = new THREE.Mesh(tri, this.arrow.material.clone()); this.ghostArrow.material.opacity = 0.38; this.ghostArrow.visible = false; this.scene.add(this.ghostArrow);
    // ghost trail
    const dot = document.createElement('canvas'); dot.width = dot.height = 32; const g = dot.getContext('2d'); const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
    this.trail = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ map: new THREE.CanvasTexture(dot), size: 0.14, transparent: true, opacity: 0.55, depthWrite: false, color: 0xfff2b0 }));
    this.trail.frustumCulled = false; this.scene.add(this.trail);
    // miss marker
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.3, 40), new THREE.MeshBasicMaterial({ color: 0xff4b3a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    this.marker.rotation.x = -Math.PI / 2; this.marker.visible = false; this.scene.add(this.marker);
  }

  setDots(mesh, arrow, origin, yaw, power, colorByPower) {
    const dir = headingDir(yaw); const len = 1.0 + power * 7.5; const sp = 0.42; const n = Math.min(40, Math.floor(len / sp));
    const m = new THREE.Matrix4(), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const d = 0.55 + i * sp; const s = 1 - i / (n * 1.4) * 0.5;
      m.makeScale(s, 1, s); m.setPosition(origin.x + dir[0] * d, origin.y + 0.03, origin.z + dir[1] * d); mesh.setMatrixAt(i, m);
      if (colorByPower) { c.setHSL((1 - Math.min(1, (i + 1) / Math.max(1, n)) * power) * 0.33, 0.95, 0.55); mesh.setColorAt(i, c); }
    }
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    const d = 0.55 + n * sp + 0.1;
    arrow.position.set(origin.x + dir[0] * d, origin.y + 0.03, origin.z + dir[1] * d); arrow.rotation.y = -yaw; arrow.visible = true;
    if (colorByPower) arrow.material.color.setHSL((1 - power) * 0.33, 0.95, 0.55);
  }

  // ---------------------------------------------------------------- view / hole management
  loadView(n, background = false) {
    if (this.view) { this.view.dispose(); this.view = null; }
    this.def = buildCourseHole(this.courseId, n); this.def.id = n; this.hole = n;
    const seed = Ledger.attemptSeed(n, this.shotOrdinal());
    if (seed != null) paintSeed(this.def, seed, { tee: true });
    this.def.showNodes = !!this.showNodes;
    this.view = buildView(this.def, this.M, this.scene);
    this.refreshNodes();
    this.pipDismissed = false;
    const th = this.def.theme || {};
    this.scene.fog.color.set(th.fog ?? 0xc4dcf0);
    this.sim.build(this.def);
    this.resetBall();
    const t = this.def.tee;
    this.rig.snapTo(new THREE.Vector3(t.x, t.y + BALL_R, t.z), this.def.camYaw ?? 0);
    this.rig.mode = 'aim';
    this.clearTrail();
  }

  shotOrigin() {
    if (this.sim && this.sim.stick && this.sim.finalPos) {
      const p = this.sim.finalPos;
      return { x: p.x, y: p.y - BALL_R, z: p.z };
    }
    return this.lie || (this.def && this.def.tee) || { x: 0, y: 0, z: 0 };
  }
  isStroke() { return this.rulesKind === 'stroke'; }
  setCourse(id) {
    const cid = courseById(id).id;
    if (!Save.isCourseUnlocked(cid, this.mode && this.mode.id)) return false;
    this.courseId = cid;
    Save.use(cid);
    Save.set('course', cid);
    return true;
  }
  frameAtLie() {
    const o = this.shotOrigin();
    const c = this.def.cup;
    const yaw = Math.atan2(c.x - o.x, -(c.z - o.z));
    this.rig.yawT = yaw;
    this.rig.snapTo(new THREE.Vector3(o.x, o.y + BALL_R, o.z), yaw);
    this.rig.pitchT = 0.42; this.rig.distT = 4.6;
  }

  resetBall() {
    const t = this.def.tee; this.lie = { x: t.x, y: t.y, z: t.z }; this.sim.build(this.def);
    this.ballCur.set(t.x, t.y + BALL_R, t.z); this.ballPrev.copy(this.ballCur); this.ballVel = { x: 0, y: 0, z: 0 };
    this.ball.group.visible = true; this.ball.group.position.copy(this.ballCur); this.ball.group.scale.setScalar(1);
    this.ball.blob.visible = true; this.marker.visible = false;
    this.curPath = []; this.sunk = false; this.view && this.view.cup.reset();
  }

  clearTrail() { this.trail.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3)); this.lastPath = null; this.lastShot = null; this.ghostDots.count = 0; this.ghostArrow.visible = false; }

  setTrailFromPath(path) {
    const pts = []; let acc = 0, px = null, pz = null;
    for (const p of path) { if (px !== null) { acc += Math.hypot(p[0] - px, p[2] - pz); } px = p[0]; pz = p[2]; if (pts.length === 0 || acc > 0.35) { pts.push(p[0], p[1] - BALL_R + 0.05, p[2]); acc = 0; } }
    this.trail.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
  }

  isRun() { return this.rulesKind === 'run'; }
  setMode(id) { this.mode = modeById(id); this.rulesKind = this.mode.kind; Save.set('mode', this.mode.id); this.paintModes(); }
  paintModes() {
    const id = this.mode && this.mode.id;
    const trick = id !== 'normal';
    document.querySelectorAll('.gamepick').forEach((btn) => btn.classList.toggle('on', (btn.dataset.game === 'trick') === trick));
    document.querySelectorAll('.mode').forEach((btn) => btn.classList.toggle('on', btn.dataset.mode === id));
    for (const el of [document.getElementById('trickpick'), document.getElementById('seltrick')]) {
      if (el) el.style.display = trick ? 'flex' : 'none';
    }
  }
  pickGame(which) {
    if (which === 'par3' && !Ledger.par3Playable()) {
      this.toast('Par 3 is members-only right now.');
      this.paintModes();
      return;
    }
    if (which === 'par3') this.setMode('normal');
    else if (this.mode.id === 'normal') this.setMode('hard');
    else this.paintModes();
    if (this.screen === 'select') this.buildSelect();
  }
  async startHole(n, { intro = true, kind = null, force = false } = {}) {
    if (kind) this.rulesKind = kind;
    if (this.isStroke() && !force && !Ledger.par3Playable()) {
      this.toast('Par 3 is members-only right now.');
      this.openCounter();
      return;
    }
    const card = Ledger.openRound();
    if (card) {
      const cont = (n === card.nextHole && card.holeClosed) || (n === card.hole && !card.holeClosed) || (card.shots.length === 0 && n === 1);
      if (!cont) this.leaveCard('skipped');
    }
    Save.use(this.courseId);
    if (this.isRun()) Save.hardcoreReach(n);
    this.audio.init();
    this.hole = n; this.attempts = 0; this.strokes = 0; this.lie = null;
    this.loadView(n);
    this.showScreen('hud'); this.updateHud();
    this.hideBanner(); $('makepanel').classList.remove('on'); $('retrybtn').style.display = 'none';
    const runend = $('runend'); if (runend) runend.classList.remove('on');
    this.timeScale = 1;
    if (intro && Save.settings.intros) this.beginIntro(); else this.setState('aim');
  }

  fillClue() {
    const d = this.def; if (!d) return;
    $('iName').textContent = `${this.hole}. ${d.title}`;
    $('iPete').textContent = `“${d.pete}”`;
  }
  /** Initial fly-over keeps the clue up until the player closes it. Reopening mid-hole does not move the camera. */
  openClue() {
    if (!this.def) return;
    this.fillClue();
    $('intro').classList.add('on');
    this.clueOpen = true;
    if ($('hint')) $('hint').style.display = 'none';
    this.refreshClue();
  }
  refreshClue() {
    const wait = this.state === 'intro' && this.introT < 1.6;
    const btn = $('bIntroOk');
    if (btn) { btn.disabled = wait; }
    const tap = $('iTap');
    if (tap) tap.textContent = this.state === 'intro' ? (wait ? '' : 'or tap anywhere') : 'tap the card or OK to close';
  }
  closeClue(force = false) {
    if (!force && this.state === 'intro' && this.introT < 1.6) return;
    $('intro').classList.remove('on');
    this.clueOpen = false;
    if ($('hint')) $('hint').style.display = '';
    if (this.state !== 'intro') return;
    const t = this.def.tee; this.rig.override = null; this.rig.snapTo(new THREE.Vector3(t.x, t.y + BALL_R, t.z), this.rig.yawT);
    this.setState('aim');
  }

  setState(s) { this.state = s; this.updateHint(); }

  // ---------------------------------------------------------------- intro fly-over
  beginIntro() {
    this.setState('intro'); this.introT = 0;
    this.openClue();
    const d = this.def;
    const pts = [new THREE.Vector3(d.cup.x, d.cup.y, d.cup.z)];
    for (const [x, z, y] of (d.path || []).slice().reverse()) pts.push(new THREE.Vector3(x, y ?? d.tee.y, z));
    const fwd = headingDir(d.camYaw ?? 0); const t = d.tee;
    pts.push(new THREE.Vector3(t.x - fwd[0] * 0.2, t.y, t.z - fwd[1] * 0.2));
    this.introCurve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    this.introLen = 3.6 + Math.min(2.5, this.introCurve.getLength() * 0.04);
    const cupV = new THREE.Vector3(d.cup.x, d.cup.y + 0.3, d.cup.z); this.introCup = cupV;
    this.rig.override = (cam, dt) => this.introCam(cam, dt);
  }
  introCam(cam, dt) {
    const e0 = Math.min(1, this.introT / this.introLen); const e = e0 * e0 * (3 - 2 * e0);
    const p = this.introCurve.getPointAt(e);
    const h = 1.6 + Math.sin(Math.min(1, e * 1.15) * Math.PI) * 5.5;
    const target = new THREE.Vector3(p.x, p.y + h + 0.9, p.z);
    // looking back toward the cup, ending on the real aim camera pose
    const fwd = headingDir(this.rig.yawT); const t = this.def.tee;
    const endPos = new THREE.Vector3(t.x - fwd[0] * this.rig.distT * Math.cos(this.rig.pitchT), t.y + BALL_R + 0.25 + this.rig.distT * Math.sin(this.rig.pitchT), t.z - fwd[1] * this.rig.distT * Math.cos(this.rig.pitchT));
    const endLook = new THREE.Vector3(t.x + fwd[0] * 3.1, t.y + BALL_R + 0.1, t.z + fwd[1] * 3.1);
    const blend = Math.max(0, (e0 - 0.7) / 0.3); const b = blend * blend * (3 - 2 * blend);
    const pos = target.lerp(endPos, b);
    const look = this.introCup.clone().lerp(endLook, b);
    cam.position.copy(pos); cam.lookAt(look);
  }
  endIntro() { this.closeClue(true); }

  // ---------------------------------------------------------------- shooting
  /** opts.t = obstacle clock tick to force at release (determinism for tests / recorded solutions) */
  fire(yaw, power, opts = {}) {
    if (this.state !== 'aim') return false;
    this.audio.init();
    if (opts.t !== undefined) this.sim.setClock(opts.t);
    const tick = this.sim.clock | 0;
    const i = this.shotOrdinal();
    this.attempts++;
    if (this.isStroke()) this.strokes++;
    if (this.isRun()) this.run.shots++;
    Ledger.noteShot({
      hole: this.hole,
      i,
      yaw, power, t: tick,
      courseId: this.courseId,
      mode: this.mode && this.mode.id,
    });
    this.lastShot = { yaw, power }; this.curPath = [];
    const o = this.shotOrigin();
    this.sim.shoot(yaw, power, o);
    this.setState('rolling');
    this.aim.active = false; this.aimDots.count = 0; this.arrow.visible = false;
    this.setGauge(false); $('retrybtn').style.display = this.isStroke() ? 'none' : 'inline-block';
    this.rig.mode = 'follow'; this.rig.snap = false;
    this.audio.hit(power); if (Save.settings.haptics && navigator.vibrate) navigator.vibrate(12);
    this.updateHud(); this.trail.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
    return true;
  }

  physTick() {
    const sim = this.sim;
    this.ballPrev.copy(this.ballCur);
    const nb0 = sim.bounces.length;
    sim.step();
    if (sim.state === 'rolling' || (sim.state === 'done' && this.state === 'rolling')) {
      if (this.state === 'rolling') {
        const p = sim.ballPos(), v = sim.ballVel();
        this.ballCur.set(p.x, p.y, p.z); this.ballVel = v;
        if (this.state === 'rolling') {
          if ((sim.shotTicks % 4) === 0) this.curPath.push([p.x, p.y, p.z]);
          for (let i = nb0; i < sim.bounces.length; i++) { const b = sim.bounces[i]; this.audio.bounce(b.power); if (sim.lastHit && b.power > 3) this.audio.bonk(); }
          if (sim.surf && sim.surf.surf === 'sand' && sim.grounded && (sim.shotTicks % 5) === 0 && Math.hypot(v.x, v.z) > 1) this.fx.dust(p.x, p.y - 0.05, p.z, [0.9, 0.78, 0.5], 2, 0.8);
          this.checkGather(p.x, p.z);
        }
      }
      if (sim.state === 'done' && this.state === 'rolling') this.resolve();
    }
  }

  resolve() {
    const sim = this.sim; const outcome = sim.outcome;
    Ledger.noteOutcome(outcome, sim.reason);
    this.curPath.push([this.ballCur.x, this.ballCur.y, this.ballCur.z]);
    this.lastPath = this.curPath.slice();
    $('retrybtn').style.display = outcome === 'make' || this.isRun() || this.isStroke() ? 'none' : 'inline-block';
    if (this.isStroke()) {
      if (outcome === 'make') this.onMake();
      else if (outcome === 'miss-oob') this.onPenalty();
      else this.onLie();
    } else if (outcome === 'make') this.onMake();
    else this.onMiss();
    const w = this.shotWaiters; this.shotWaiters = []; w.forEach(f => f(outcome));
  }

  onMake() {
    this.setState('make'); this.makeT = 0;
    const def = this.def, c = def.cup;
    const run = this.isRun();
    const stroke = this.isStroke();
    const trickWas = Save.trickHole(this.hole);
    const stars = (run || stroke) ? 0 : Save.recordMake(this.hole, this.attempts);
    if (!run && !stroke && !trickWas && Save.trickDone()) this.offerChest('hard');
    if (stroke) { const card = Save.recordNormal(this.hole, this.strokes); if (card.justFinished) this.offerChest('normal'); }
    if (run) { Save.hardcoreClear(this.hole); Save.markCleared(this.hole); }
    this.lastStars = stars; this.sunk = true;
    this.ballCur.set(c.x, c.y + BALL_R, c.z);
    this.timeScale = 0.4; this.later(900, () => { if (this.state === 'make') this.timeScale = 1; });
    this.view.cup.celebrate(); this.fx.confetti(c.x, c.y + 0.6, c.z, 190); this.fx.sparkle(c.x, c.y + 0.3, c.z, 50);
    this.audio.clunk(); this.audio.jingle(); if (Save.settings.haptics && navigator.vibrate) navigator.vibrate([20, 40, 30, 40, 60]);
    this.rig.mode = 'celebrate'; { const cp = this.curPath, q = cp[Math.max(0, cp.length - 8)] || [c.x, 0, c.z + 1]; let dx = q[0] - c.x, dz = q[2] - c.z; if (Math.hypot(dx, dz) < 0.3) { dx = 0; dz = 1; } this.rig.orbitBase = Math.atan2(dx, dz); this.rig.look.set(c.x, c.y + 0.6, c.z); } this.rig.orbitA = 0; this.rig.cut = true;
    if (run && this.hole >= HOLE_COUNT) { this.showRunMakeBanner(); this.offerChest('hardcore'); this.later(1200, () => { if (this.state === 'make') this.showRunEnd(true); }); }
    else if (run) this.showRunMakeBanner();
    else if (stroke) this.showStrokeBanner(false);
    else this.showMakeBanner(stars);
    Ledger.holeSettled({ hole: this.hole, made: true });
    this.updateHud();
    this.later(1500, () => {
      if (this.state !== 'make' || (run && this.hole >= HOLE_COUNT)) return;
      $('makepanel').classList.add('on');
      $('bNext').textContent = this.hole >= HOLE_COUNT ? (stroke ? 'SCORECARD' : 'SEE RESULTS ★') : (run || stroke ? 'NEXT HOLE ▶' : 'NEXT CHALLENGE ▶');
      $('bReplay').style.display = run ? 'none' : '';
      $('bToSel').textContent = run ? 'End run' : 'Courses';
    });
    this.later(1100, () => this.fx.confetti(c.x, c.y + 1.2, c.z, 80));
  }

  onMiss() {
    if (this.isRun()) return this.onRunFail();
    const sim = this.sim, def = this.def; this.setState('miss');
    const p = this.ballCur; const c = def.cup;
    const d = Math.hypot(p.x - c.x, p.z - c.z); const rr = def.ringRadii;
    let title, sub, near = false;
    const reason = sim.reason;
    if (reason === 'water') { title = 'Splash!'; sub = 'Pete: "Fish don\'t pay green fees."'; this.fx.splash(p.x, (def.water[0] ? def.water[0].y : p.y), p.z); this.audio.splash(); this.ball.group.visible = false; this.ball.blob.visible = false; }
    else if (reason === 'oob') { title = sim.lastHit ? `Bonked the ${sim.lastHit}!` : 'Out of bounds!'; sub = 'Pete: "That one left the property."'; this.audio.miss(); }
    else {
      this.audio.miss();
      if (d < rr[0]) { title = 'Inner ring! (almost)'; near = true; } else if (d < rr[1]) { title = 'So close!'; near = true; } else if (d < rr[2]) { title = 'So close!'; near = true; } else title = sim.lastHit ? `Bonked the ${sim.lastHit}!` : 'Rolled out!';
      sub = d < rr[2] ? `${d.toFixed(1)} m from the cup` : `${d.toFixed(0)} m from the cup`;
    }
    Save.recordMiss(this.hole, near);
    if (reason !== 'water' && reason !== 'oob') { this.marker.position.set(p.x, p.y - BALL_R + 0.03, p.z); this.marker.visible = true; this.markerT = 0; }
    this.showMissBanner(title, sub);
    this.missTimer = 1.25;
    this.updateHud();
  }
  onLie() {
    if (this.strokes >= STROKE_CAP) return this.onPickup();
    const p = this.sim.finalPos;
    const o = this.sim.shotOrigin || { x: p.x, y: p.y - BALL_R, z: p.z };
    this.lie = { x: o.x, y: o.y, z: o.z };
    this.ballCur.set(p.x, p.y, p.z); this.ballPrev.copy(this.ballCur);
    this.ball.group.visible = true; this.ball.blob.visible = true;
    this.frameAtLie();
    this.setState('aim');
    this.reseedStroke();
    this.updateHud();
    this.toast(`Lying ${this.strokes} of ${STROKE_CAP}`);
  }
  onPenalty() {
    const sim = this.sim;
    const p = this.ballCur;
    this.strokes = Math.min(STROKE_CAP, this.strokes + 1);
    if (sim.reason === 'water') {
      this.fx.splash(p.x, (this.def.water[0] ? this.def.water[0].y : p.y), p.z);
      this.audio.splash();
      this.ball.group.visible = false; this.ball.blob.visible = false;
    } else this.audio.miss();
    if (this.strokes >= STROKE_CAP) {
      this.showMissBanner(sim.reason === 'water' ? 'Water! +1' : 'Out of bounds! +1', 'That is 6. Picking it up.');
      this.later(700, () => { if (this.strokes >= STROKE_CAP) this.onPickup(); });
      return;
    }
    this.setState('penalty');
    this.penaltyT = 1.15;
    this.showMissBanner(sim.reason === 'water' ? 'Water! +1' : 'Out of bounds! +1', 'Back to where you hit it.');
    this.updateHud();
  }
  resumeLie() {
    const o = this.sim.shotOrigin || this.def.tee;
    this.lie = { x: o.x, y: o.y, z: o.z };
    this.sim.place(o.x, o.y, o.z);
    this.ballCur.set(o.x, o.y + BALL_R, o.z); this.ballPrev.copy(this.ballCur);
    this.ball.group.visible = true; this.ball.blob.visible = true; this.marker.visible = false;
    this.hideBanner();
    this.frameAtLie();
    this.reseedStroke();
    this.setState('aim');
    this.updateHud();
  }
  shotOrdinal() {
    const r = Ledger.openRound();
    if (!r) return 0;
    let n = 0;
    for (const s of r.shots) if (s.hole === this.hole) n++;
    return n;
  }
  reseedStroke() {
    const seed = Ledger.attemptSeed(this.hole, this.shotOrdinal());
    if (seed == null || !this.def) return;
    // tee: false keeps this hole's wind. Phase may still move.
    paintSeed(this.def, seed, { tee: false });
    if (this.sim) this.sim.setClock(this.sim.clock);
  }
  onPickup() {
    const card = Save.recordNormal(this.hole, STROKE_CAP);
    if (card.justFinished) this.offerChest('normal');
    Ledger.holeSettled({ hole: this.hole, made: false, pickedUp: true });
    this.strokes = STROKE_CAP;
    this.setState('make');
    this.makeT = 0;
    this.audio.miss();
    this.showStrokeBanner(true);
    this.updateHud();
    this.later(900, () => {
      if (this.state !== 'make') return;
      $('makepanel').classList.add('on');
      $('bNext').textContent = this.hole >= HOLE_COUNT ? 'SCORECARD' : 'NEXT HOLE ▶';
      $('bReplay').style.display = '';
      $('bToSel').textContent = 'Courses';
    });
  }
  showStrokeBanner(pickup) {
    const b = $('banner'); b.style.display = 'block';
    const name = pickup ? 'Picked up' : scoreName(this.strokes);
    const vs = this.strokes - PAR;
    const rel = vs === 0 ? 'even' : (vs > 0 ? `+${vs}` : `${vs}`);
    b.innerHTML = `<div class="big pop">${pickup ? 'PICKED UP' : 'IN THE CUP'}</div><div class="att">${name} · ${this.strokes} · ${rel}</div><div class="quip pop">${this.def.quipMake || ''}</div>`;
  }
  onRunFail() {
    this.setState('runend');
    const cleared = Math.max(0, this.hole - 1);
    Save.hardcoreClear(cleared);
    Save.hardcoreReach(this.hole);
    Ledger.holeSettled({ hole: this.hole, made: false });
    $('retrybtn').style.display = 'none';
    $('makepanel').classList.remove('on');
    this.hideBanner();
    this.showRunEnd(false);
    this.updateHud();
  }
  showRunEnd(win) {
    const h = Save.hardcore();
    $('runTitle').textContent = win ? 'HARDCORE CLEAR' : 'RUN OVER';
    $('runLead').textContent = win ? 'Nine holes. Nine shots.' : 'Back to hole 1';
    const cleared = Math.max(0, this.hole - 1);
    const far = win ? `This run: ${this.run.shots} shots.`
      : (cleared <= 0 ? 'Missed the first hole. Nothing cleared yet.'
        : `Cleared ${cleared} of ${HOLE_COUNT}, then missed on hole ${this.hole}.`);
    $('runFar').textContent = far;
    const best = (h.bestReached || 0) <= 0 ? 'Best run: none yet' : `Best run: ${h.bestCleared || 0} cleared · Reached hole ${h.bestReached}`;
    $('runBest').textContent = `${best} · Full clears ${h.clears || 0}`;
    $('bRunAgain').textContent = win ? 'RUN IT BACK' : 'RESTART RUN';
    $('runend').classList.add('on');
  }
  startRun() {
    this.run = { active: true, shots: 0 };
    Save.hardcoreBumpRun();
    this.rulesKind = 'run';
    this.startHole(1, { kind: 'run' });
  }

  retry() {
    if (this.isRun()) return;
    if (this.state === 'intro') { this.endIntro(); return; }
    if (this.isStroke()) { this.startHole(this.hole, { intro: false, kind: 'stroke' }); return; }
    if (this.state !== 'rolling' && this.state !== 'miss' && this.state !== 'make' && this.state !== 'aim') return;
    if (this.state === 'rolling') { this.curPath.push([this.ballCur.x, this.ballCur.y, this.ballCur.z]); this.lastPath = this.curPath.slice(); }
    this.timeouts.forEach(clearTimeout); this.timeouts = [];
    this.hideBanner(); $('makepanel').classList.remove('on'); $('retrybtn').style.display = 'none';
    this.timeScale = 1;
    if (Ledger.openRound()) { this.loadView(this.hole); this.showScreen('hud'); this.setState('aim'); this.updateHud(); return; }
    this.resetBall();
    this.rig.mode = 'aim'; this.rig.override = null;
    const t = this.def.tee;
    this.rig.yawT = this.lastShot && Save.settings.follow === false ? this.rig.yawT : (this.def.camYaw ?? 0);
    this.rig.focus.set(t.x, t.y + BALL_R, t.z); this.rig.snap = false;
    if (this.lastPath) this.setTrailFromPath(this.lastPath);
    this.setState('aim'); this.updateHud();
  }

  later(ms, f) { this.timeouts.push(setTimeout(f, ms)); }

  // ---------------------------------------------------------------- HUD / UI
  showScreen(name) {
    for (const id of ['title', 'select', 'hud', 'results', 'intro', 'loading', 'counter']) { const el = $(id); if (el) el.classList.toggle('on', id === name); }
    this.screen = name;
    if (name !== 'hud') this.clueOpen = false;
  }
  leaveCard(reason) {
    if (!Ledger.openRound()) return;
    Ledger.abandon(reason || 'left', this.hole);
    this.toast('Left the card. A score that counts starts from the counter.');
  }
  openCounter({ leave = false } = {}) {
    if (leave) this.leaveCard('menu');
    this.timeouts.forEach(clearTimeout); this.timeouts = [];
    this.timeScale = 1;
    const runend = $('runend'); if (runend) runend.classList.remove('on');
    this.hideBanner(); const panel = $('makepanel'); if (panel) panel.classList.remove('on');
    this.aimDots.count = 0; this.arrow.visible = false; this.ghostDots.count = 0; this.ghostArrow.visible = false; this.marker.visible = false;
    this.rig.override = null;
    this.showScreen('counter'); this.state = 'counter';
    paintCounter(this);
    Ledger.flush().then(() => {
      if (this.screen !== 'counter') return;
      const el = document.activeElement;
      if (el && (el.id === 'fcName' || (el.closest && el.closest('#fcSave')))) return;
      paintCounter(this);
    }).catch(() => {});
  }
  noteEconomy(detail) {
    Ledger.economy({ mode: this.mode && this.mode.id, courseId: this.courseId, ...detail });
  }
  async playOfficial(courseId, modeId) {
    if (modeId === 'normal' && !Ledger.par3Playable()) {
      this.toast('Par 3 is members-only right now.');
      return;
    }
    this.setMode(modeId);
    if (!this.setCourse(courseId)) { this.toast('That course is still locked on this track.'); this.openCounter(); return; }
    const go = $('fcPlayTrick'); if (go) go.disabled = true;
    try { await Ledger.beginRound({ courseId: this.courseId, mode: modeId }); }
    finally { if (go) go.disabled = false; }
    const kind = modeId === 'hardcore' ? 'run' : modeId === 'normal' ? 'stroke' : 'challenge';
    if (kind === 'run') { this.run = { active: true, shots: 0 }; Save.hardcoreBumpRun(); }
    if (kind === 'stroke') {
      const card = Save.normal().card;
      if (card.every((s) => s != null)) { Save.newRound(); this.rerollGather(); }
    }
    this.startHole(1, { kind });
  }
  refreshScoreNote() {
    if (this.screen === 'counter') paintCounter(this);
    const note = $('scoreNote');
    if (note && this.screen === 'results') {
      const latest = Ledger.latest();
      note.textContent = latest && latest.verification ? (latest.verification.status === 'verified' ? 'Verified. The replay matched this card.' : latest.verification.status === 'rejected' ? 'Rejected. The replay did not match this card.' : 'The scorebook has the card.') : '';
    }
  }
  toast(msg) { const t = $('toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(this._tt); this._tt = setTimeout(() => t.style.display = 'none', 1800); }
  updateHint() {
    const h = $('hint'); if (!h) return;
    const timed = this.state === 'aim' && this.def && this.def.kins.length;
    const again = this.isStroke() ? 'Play the next stroke from where it stopped' : 'Go again — one shot at a time';
    h.textContent = this.state === 'aim' ? (timed ? 'Watch the timing window, then drag back from the ball' : ((this.attempts === 0 && !this.isStroke()) || (this.isStroke() && this.strokes === 0) ? 'Drag back from the ball to aim · drag elsewhere to look around' : again)) : '';
    this.setGauge(false);
  }
  starsStr(n, total = 3) { return '★'.repeat(n) + '<span class="off">' + '☆'.repeat(total - n) + '</span>'; }
  paintWind() {
    const el = $('windpill');
    if (!el) return;
    const w = this.def && this.def.wind;
    const show = !!(w && (this.state === 'aim' || this.state === 'intro' || this.state === 'rolling') && this.screen === 'hud');
    el.style.display = show ? 'block' : 'none';
    if (!show) return;
    const cam = this.camera;
    cam.updateMatrixWorld();
    const right = this._windRight || (this._windRight = new THREE.Vector3());
    const up = this._windUp || (this._windUp = new THREE.Vector3());
    right.setFromMatrixColumn(cam.matrixWorld, 0);
    up.setFromMatrixColumn(cam.matrixWorld, 1);
    const ang = windArrowDegrees(right, up, w);
    const arrow = $('windarrow');
    if (arrow) arrow.style.transform = `rotate(${ang}deg)`;
  }
  roundVsPar() {
    const card = Save.normal().card;
    let sum = 0, holes = 0;
    for (let i = 0; i < this.hole - 1; i++) if (card[i] != null) { sum += card[i]; holes++; }
    sum += this.strokes;
    if (this.strokes > 0) holes++;
    if (!holes) return 'E';
    const vs = sum - holes * PAR;
    return vs === 0 ? 'E' : (vs > 0 ? `+${vs}` : `${vs}`);
  }
  updateHud() {
    if (!this.def) return;
    this.paintNodeLegend();
    this.updateBagButton();
    if (this.isRun()) {
      const h = Save.hardcore();
      $('hName').textContent = `Hole ${this.hole}/${HOLE_COUNT} · ${this.def.title}`;
      $('hAtt').textContent = `Run: ${this.run.shots} shot${this.run.shots === 1 ? '' : 's'}`;
      const best = (h.bestCleared || 0) > 0 ? `${h.bestCleared} cleared` : ((h.bestReached || 0) > 0 ? `reached ${h.bestReached}` : 'none yet');
      $('hStar').textContent = `Best: ${best}`;
      return;
    }
    if (this.isStroke()) {
      $('hName').textContent = `Hole ${this.hole}/${HOLE_COUNT} · ${this.def.title}`;
      $('hAtt').textContent = `Stroke ${this.strokes} of ${STROKE_CAP}`;
      $('hStar').textContent = `Round ${this.roundVsPar()}`;
      return;
    }
    const c = Save.ch(this.hole);
    $('hName').textContent = `${this.hole}/${HOLE_COUNT} · ${this.def.title}`;
    $('hAtt').textContent = `Attempts: ${this.attempts}`;
    $('hStar').innerHTML = c.stars ? `Best ${this.starsStr(c.stars)}` : 'Best ★ –';
  }
  paintNodeLegend() {
    const el = $('nodelegend');
    if (!el) return;
    const on = this.showNodes && this.def && this.def.nodes && this.screen === 'hud';
    el.style.display = on ? 'block' : 'none';
    if (!on || el.dataset.ready) { if (!on) delete el.dataset.ready; return; }
    const swatch = (c) => `<i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${c};margin-right:4px"></i>`;
    el.innerHTML = `<div style="margin-bottom:2px">Gather spots (preview)</div>`
      + `${swatch('#7dce4a')}Rough<br>${swatch('#e2c15a')}Bunker<br>${swatch('#3ec6e0')}Water edge<br>${swatch('#d07a45')}Rock<br>${swatch('#f4efe2')}Fringe`;
    el.dataset.ready = '1';
  }
  refreshNodes() {
    if (!this.def || !this.view || !this.view.setGather) { this.activeNodes = []; return; }
    const gather = this.isStroke() || this.gatherDebug;
    this.activeNodes = gather ? GatherSave.nodesFor(this.courseId, this.hole, this.def.nodes || [], !!this.gatherDebug) : [];
    this.view.setGather(this.activeNodes.filter((n) => !n.got));
    this.updateBagButton();
  }
  enableGatherDebug() {
    this.gatherDebug = true;
    GatherSave.debugFill();
    if (this.def) this.refreshNodes();
    this.updateBagButton();
  }
  rerollGather() {
    const spots = [];
    for (let n = 1; n <= HOLE_COUNT; n++) spots.push(buildCourseHole(this.courseId, n).nodes || []);
    GatherSave.beginRound(this.courseId, spots, !!this.gatherDebug);
    if (this.def) this.refreshNodes();
  }
  checkGather(x, z) {
    if (!this.isStroke() || !this.activeNodes) return;
    const time = this.sim ? this.sim.clock * DT : 0;
    for (const node of this.activeNodes) {
      if (node.got) continue;
      if (node.ride && this.sim) {
        const kin = this.sim.kin.find((k) => k.def.name === node.ride.name);
        if (kin) {
          const p = ridingPoint(kin.def.motion, node.ride, time);
          if (p) { node.x = p.x; node.z = p.z; }
        }
      }
      const d = Math.hypot(x - node.x, z - node.z);
      const hit = d < (node.radius || GATHER.nodeRadius) + BALL_R;
      if (!hit) { node._told = false; continue; }
      this.tryCollect(node);
    }
  }
  tryCollect(node) {
    const res = GatherSave.collect(this.courseId, this.hole, node.index);
    this.noteEconomy({ flow: 'gather', action: res.ok ? 'collect' : 'refuse', material: res.material || node.material, reason: res.ok ? null : res.reason });
    if (res.ok) {
      node.got = true;
      if (this.view && this.view.setGather) this.view.setGather(this.activeNodes.filter((n) => !n.got));
      this.showPickup(res.material);
      this.updateBagButton();
      return;
    }
    if (node._told) return;
    node._told = true;
    if (res.reason === 'full') this.toast('Bag is full. The node stays put.');
    else if (res.reason === 'cap') this.toast(`Daily gather cap (${GATHER.dailyNodeCap}). The node stays put.`);
  }
  showPickup(id) {
    const mat = MATERIALS[id];
    const el = $('pickup');
    if (!el) { this.toast(`+1 ${mat ? mat.name : id}`); return; }
    $('pickplus').textContent = `+${GATHER.unitsPerNode}`;
    $('pickname').textContent = mat ? mat.name : id;
    el.style.display = 'block';
    clearTimeout(this._pickT);
    this._pickT = setTimeout(() => { el.style.display = 'none'; }, 1600);
  }
  updateBagButton() {
    const b = $('bagbtn');
    if (!b) return;
    const used = GatherSave.used();
    const cap = GatherSave.capacity();
    b.innerHTML = `Bag<small>${used}/${cap}</small>`;
    b.setAttribute('aria-label', `Bag, ${used} of ${cap}`);
  }
  openBag() {
    this.noteEconomy({ flow: 'bag', action: 'open', gold: GatherSave.gold() });
    const rows = $('bagrows'); if (!rows) return;
    rows.innerHTML = '';
    $('baggold').textContent = `${GatherSave.gold()} play gold · ${GatherSave.used()}/${GatherSave.capacity()} · gathered today ${GatherSave.nodesToday()}/${GATHER.dailyNodeCap}`;
    for (const id of Object.keys(MATERIALS)) {
      const mat = MATERIALS[id];
      const n = GatherSave.bag()[id] || 0;
      const s = GatherSave.soul()[id] || 0;
      if (!n && !s) continue;
      const row = document.createElement('div');
      row.className = 'grow';
      row.innerHTML = `<div>${mat.name}<small>${mat.tier}</small></div><div>${n ? n : ''}${s ? `<span class="tag">Soulbound ${s}</span>` : ''}</div>`;
      rows.appendChild(row);
    }
    if (!rows.children.length) rows.innerHTML = '<div class="sub">Empty. Hit a node in Par 3, or finish a course.</div>';
    $('bag').classList.add('on');
  }
  openShop() {
    this.noteEconomy({ flow: 'shop', action: 'open', gold: GatherSave.gold() });
    const rows = $('shoprows'); if (!rows) return;
    rows.innerHTML = '';
    $('shopgold').textContent = `${GatherSave.gold()} play gold. Commons only. What Pete sells is soulbound.`;
    for (const id of Object.keys(MATERIALS)) {
      const mat = MATERIALS[id];
      if (!mat.shop) continue;
      const left = GATHER.shopAllowance - GatherSave.shopBought(id);
      const row = document.createElement('div');
      row.className = 'grow';
      row.innerHTML = `<div>${mat.name}<small>${GATHER.prices[id]} gold · ${Math.max(0, left)} of ${GATHER.shopAllowance} left</small></div>`;
      const btn = document.createElement('button');
      btn.className = 'btn small gold';
      btn.textContent = 'Buy';
      btn.disabled = left <= 0;
      btn.addEventListener('click', () => {
        const res = GatherSave.buy(id);
        this.noteEconomy({ flow: 'shop', action: res.ok ? 'buy' : 'refuse', material: id, gold: GatherSave.gold(), reason: res.ok ? null : res.reason });
        if (!res.ok) {
          const msg = res.reason === 'gold' ? 'Not enough gold.' : res.reason === 'full' ? 'Bag is full.' : res.reason === 'allowance' ? 'Daily allowance used up.' : 'Not for sale.';
          this.toast(msg);
        } else this.toast(`${mat.name} · soulbound`);
        this.openShop();
        this.updateBagButton();
      });
      row.appendChild(btn);
      rows.appendChild(row);
    }
    $('shop').classList.add('on');
  }
  offerChest(mode) {
    const drop = GatherSave.awardChest(mode);
    this.noteEconomy({ flow: 'chest', action: drop.ok ? 'award' : 'limit', gold: drop.ok ? drop.gold : GatherSave.gold(), reason: drop.ok ? null : drop.reason });
    if (!drop.ok) { const label = { normal: 'Par 3', hard: 'Retry', hardcore: 'Hardcore' }[mode] || mode; this.toast(`No ${label} chest today. The limit is ${GATHER.chestDailyLimit}.`); return; }
    const title = { normal: 'PAR 3 CHEST', hard: 'RETRY CHEST', hardcore: 'HARDCORE CHEST' }[mode] || 'CHEST';
    $('chestTitle').textContent = title;
    const counts = {};
    for (const id of drop.kept) counts[id] = (counts[id] || 0) + 1;
    const lines = Object.entries(counts).map(([id, n]) => `<p style="font-weight:900;margin:8px 0;font-size:18px">+${n} ${MATERIALS[id].name}</p>`).join('');
    const missed = drop.left.length ? `<p>Bag was full. Left behind: ${drop.left.map((id) => MATERIALS[id].name).join(', ')}.</p>` : '';
    $('chestLead').textContent = drop.gold ? `+${drop.gold} play gold` : 'No gold in this one.';
    const note = mode === 'hardcore' ? '<p>Same odds as a Retry chest. Twice the haul.</p>' : '';
    $('chestrows').innerHTML = note + lines + missed;
    $('chest').classList.add('on');
    this.updateBagButton();
  }
  showRunMakeBanner() {
    const b = $('banner'); b.style.display = 'block';
    b.innerHTML = `<div class="big pop">HOLE CLEAR</div><div class="att">Hole ${this.hole} of ${HOLE_COUNT} · shot ${this.run.shots}</div>`;
  }
  showMakeBanner(stars) {
    const first = this.attempts === 1; const b = $('banner'); b.style.display = 'block';
    const quip = this.def.quipMake || MAKE_QUIPS[(this.hole + this.attempts) % MAKE_QUIPS.length];
    b.innerHTML = `<div class="big pop">${first ? 'LUCKY SHOT!' : 'NAILED IT!'}</div><div class="stars pop" style="animation-delay:.25s">${this.starsStr(stars)}</div><div class="att">Made on attempt ${this.attempts}${first ? ' — first try!' : ''}</div><div class="quip pop" style="animation-delay:.45s">${quip}</div>`;
  }
  showMissBanner(title, sub) {
    const b = $('banner'); b.style.display = 'block';
    b.innerHTML = `<div class="big miss pop">${title}</div><div class="quip pop" style="animation-delay:.1s">${sub}</div>`;
  }
  hideBanner() { $('banner').style.display = 'none'; $('banner').innerHTML = ''; }

  courseProgressLine(id) {
    Save.use(id);
    if (this.mode.kind === 'stroke') {
      const n = Save.normal();
      return n.best == null ? 'No round yet' : `Best ${n.best} (${n.best - 27 >= 0 ? '+' : ''}${n.best - 27})`;
    }
    if (this.mode.kind === 'run') {
      const h = Save.hardcore();
      return `Best ${h.bestCleared || 0} cleared · ${h.clears || 0} full clear${h.clears === 1 ? '' : 's'}`;
    }
    const t = Save.totals();
    const cleared = (Save.trackHoles('trick') || []).filter(Boolean).length;
    return `★ ${t.stars}/27 · ${cleared}/9 cleared`;
  }
  buildCourseCards() {
    const box = $('courselist'); box.innerHTML = '';
    for (const c of COURSES) {
      const open = Save.isCourseUnlocked(c.id, this.mode && this.mode.id);
      const tracks = Save.trackOpen(c.id);
      const d = document.createElement('button');
      d.type = 'button';
      d.className = 'ccard' + (open ? '' : ' locked');
      Save.use(c.id);
      const pill = (on, label) => `<span class="${on ? '' : 'off'}">${on ? '' : '🔒 '}${label}</span>`;
      const locks = `${pill(tracks.par3, 'Par 3')} · ${pill(tracks.trick, 'Trick Shot')}`;
      const prog = open ? this.courseProgressLine(c.id) : `Locked on this track. Clear the previous course in ${this.mode.id === 'normal' ? 'Par 3' : 'Trick Shot'}.`;
      d.innerHTML = `<b>${open ? '' : '🔒 '}${c.name}</b><div class="bl">${c.blurb}</div><div class="pr">${locks}</div><div class="pr">${prog}</div>`;
      if (open) d.addEventListener('click', () => {
        this.audio.ui();
        this.setCourse(c.id);
        this.selectView = 'holes';
        this.buildSelect();
      });
      box.appendChild(d);
    }
    Save.use(this.courseId);
  }
  buildHoleGrid() {
    const g = $('grid'); g.innerHTML = '';
    const emoji = EMOJI[this.courseId] || EMOJI.training;
    Save.use(this.courseId);
    for (let n = 1; n <= HOLE_COUNT; n++) {
      const c = Save.ch(n), un = Save.isUnlocked(n); const meta = buildCourseHole(this.courseId, n);
      const d = document.createElement('div'); d.className = 'card' + (un ? '' : ' locked'); d.dataset.n = n;
      const score = this.mode.kind === 'stroke'
        ? (Save.normal().card[n - 1] != null ? `${Save.normal().card[n - 1]}` : (un ? '–' : ''))
        : (c.stars ? this.starsStr(c.stars) : (un ? '<span class="off">☆☆☆</span>' : ''));
      const sub = this.mode.kind === 'stroke'
        ? (Save.normal().card[n - 1] != null ? scoreName(Save.normal().card[n - 1]) : (un ? 'not played' : ''))
        : (c.best ? `best: ${c.best} ${c.best === 1 ? 'try' : 'tries'}` : (un ? 'not cleared' : ''));
      d.innerHTML = `<div class="num">${n}</div><div class="ic">${emoji[n - 1] || '⛳'}</div><div class="nm">${meta.title}</div><div class="st">${this.mode.kind === 'stroke' ? score : score}</div><div class="bt">${sub}</div>${un ? '' : '<div class="lock">🔒</div>'}`;
      if (un) d.addEventListener('click', () => { this.audio.init(); this.audio.ui(); this.startHole(n, { kind: this.mode.kind }); });
      g.appendChild(d);
    }
  }
  buildSelect() {
    const courses = this.selectView !== 'holes';
    const list = $('courselist'), grid = $('grid');
    if (list) list.style.display = courses ? 'flex' : 'none';
    if (grid) grid.style.display = courses ? 'none' : 'grid';
    if (courses) {
      $('selTitle').textContent = 'PICK A COURSE';
      $('selsub').textContent = 'Par 3 and Trick Shot each unlock the next course on their own.';
      if ($('bSelBack')) $('bSelBack').textContent = '◀ Title';
      this.buildCourseCards();
    } else {
      const c = courseById(this.courseId);
      $('selTitle').textContent = c.name;
      const t = Save.totals();
      $('selsub').textContent = this.mode.kind === 'stroke'
        ? `${c.name} · par 27 · round in progress`
        : (this.mode.kind === 'run' ? `${c.name} · Trick Shot · Hardcore` : `${c.name} · Trick Shot · Retry · ★ ${t.stars}/27`);
      if ($('bSelBack')) $('bSelBack').textContent = '◀ Courses';
      this.buildHoleGrid();
    }
  }
  openSelect() {
    if (this.screen === 'hud') this.leaveCard('menu');
    this.selectView = 'courses';
    this.buildSelect(); this.showScreen('select'); this.state = 'select'; this.menuReturn = 'select';
    this.aimDots.count = 0; this.arrow.visible = false; this.ghostDots.count = 0; this.ghostArrow.visible = false;
    if (this.def.id !== 1 || !this.view) this.loadView(1, true);
    this.rig.override = null; this.rig.mode = 'aim';
  }
  openTitle() {
    this.showScreen('title'); this.state = 'title'; this.timeouts.forEach(clearTimeout); this.timeScale = 1;
    this.aimDots.count = 0; this.arrow.visible = false; this.ghostDots.count = 0; this.ghostArrow.visible = false; this.marker.visible = false;
    this.rig.override = null; this.hideBanner(); $('makepanel').classList.remove('on');
    const runend = $('runend'); if (runend) runend.classList.remove('on');
    this.paintModes();
    if (this.def.id !== 1) this.loadView(1, true);
  }
  openResults() {
    this.timeouts.forEach(clearTimeout);
    Save.use(this.courseId);
    const body = $('rbody'); body.innerHTML = '';
    const head = document.querySelector('#results table.rt thead tr');
    const courseName = courseById(this.courseId).name;
    if (this.mode.kind === 'stroke') {
      if (head) head.innerHTML = '<th>#</th><th>Hole</th><th>Par</th><th>Strokes</th>';
      const card = Save.normal().card;
      let sum = 0, played = 0;
      for (let n = 1; n <= HOLE_COUNT; n++) {
        const m = buildCourseHole(this.courseId, n);
        const s = card[n - 1];
        if (s != null) { sum += s; played++; }
        const tr = document.createElement('tr');
        const vs = s == null ? '–' : (s - PAR === 0 ? 'E' : (s - PAR > 0 ? `+${s - PAR}` : `${s - PAR}`));
        tr.innerHTML = `<td>${n}</td><td>${m.title}</td><td>3</td><td class="s">${s == null ? '–' : `${s} (${vs})`}</td>`;
        body.appendChild(tr);
      }
      const best = Save.normal().best;
      const vs = played ? sum - played * PAR : 0;
      $('rtot').innerHTML = `<div><b>${played ? sum : '–'}</b>strokes</div><div><b>${played ? (vs === 0 ? 'E' : (vs > 0 ? '+' + vs : vs)) : '–'}</b>vs par</div><div><b>${best == null ? '–' : best}</b>best total</div><div><b>27</b>par</div>`;
      $('rtitle').textContent = best == null ? `${courseName} · no finished round yet` : `${courseName} · best ${best} (${best - 27 >= 0 ? '+' : ''}${best - 27})`;
    } else {
      if (head) head.innerHTML = '<th>#</th><th>Challenge</th><th>Tries</th><th>Stars</th>';
      for (let n = 1; n <= HOLE_COUNT; n++) { const c = Save.ch(n); const m = buildCourseHole(this.courseId, n); const tr = document.createElement('tr'); tr.innerHTML = `<td>${n}</td><td>${m.title}</td><td>${c.best || '–'}</td><td class="s">${c.stars ? '★'.repeat(c.stars) + '☆'.repeat(3 - c.stars) : '–'}</td>`; body.appendChild(tr); }
      const t = Save.totals();
      $('rtot').innerHTML = `<div><b>${t.stars}/27</b>stars</div><div><b>${t.attempts || '–'}</b>total attempts</div><div><b>${t.first}</b>first-try makes</div><div><b>${t.near}</b>near misses</div>`;
      $('rtitle').textContent = `${courseName} · “${Save.ratingTitle()}”`;
    }
    this.showScreen('results'); this.state = 'results'; this.hideBanner(); $('makepanel').classList.remove('on');
    this.refreshScoreNote();
  }
  openSettings() { this.syncSettings(); $('settings').classList.add('on'); this.prevAudio = true; }
  syncSettings() { document.querySelectorAll('#settings .tg').forEach(t => t.classList.toggle('on', !!Save.settings[t.dataset.k])); }

  bindUI() {
    const tap = (id, fn) => { const el = $(id); el.addEventListener('click', (e) => { e.preventDefault(); this.audio.init(); this.audio.ui(); fn(e); }); };
    tap('bPlay', () => {
      if (!Save.isCourseUnlocked(this.courseId, this.mode.id)) this.setCourse('training');
      Save.use(this.courseId);
      if (this.mode.kind === 'run') { this.run = { active: true, shots: 0 }; Save.hardcoreBumpRun(); this.startHole(1, { kind: 'run' }); return; }
      if (this.mode.kind === 'stroke') {
        const card = Save.normal().card;
        if (card.every((s) => s != null)) { Save.newRound(); this.rerollGather(); }
        let n = 1;
        const fresh = Save.normal().card;
        for (let i = 1; i <= HOLE_COUNT; i++) if (fresh[i - 1] == null) { n = i; break; }
        this.startHole(n, { kind: 'stroke' });
        return;
      }
      let n = 1; for (let i = 1; i <= HOLE_COUNT; i++) { if (Save.isUnlocked(i) && !Save.ch(i).cleared) { n = i; break; } n = i; }
      this.startHole(n, { kind: 'challenge' });
    });
    tap('bSelect', () => this.openSelect());
    tap('bResultsT', () => this.openResults()); tap('bBagT', () => this.openBag()); tap('bShopT', () => this.openShop()); tap('bSettingsT', () => this.openSettings());
    tap('bagbtn', () => this.openBag());
    tap('bBagClose', () => $('bag').classList.remove('on'));
    tap('bBagShop', () => { $('bag').classList.remove('on'); this.openShop(); });
    tap('bShopClose', () => $('shop').classList.remove('on'));
    tap('bChestOk', () => $('chest').classList.remove('on'));
    tap('bSelBack', () => { if (this.selectView === 'holes') { this.selectView = 'courses'; this.buildSelect(); } else this.openCounter(); });
    tap('bSelRes', () => this.openResults()); tap('bSelSet', () => this.openSettings());
    tap('bGear', () => this.openSettings()); tap('bMenu', () => { if (this.isRun()) this.openCounter({ leave: true }); else this.openSelect(); });
    document.querySelectorAll('.gamepick').forEach((btn) => btn.addEventListener('click', () => { this.audio.ui(); this.pickGame(btn.dataset.game); }));
    document.querySelectorAll('.mode').forEach(btn => btn.addEventListener('click', () => { if (btn.disabled) return; this.audio.ui(); this.setMode(btn.dataset.mode); if (this.screen === 'select') this.buildSelect(); }));
    tap('hudinfo', () => {
      if (this.state === 'intro' || this.clueOpen) this.closeClue();
      else if (this.def && (this.state === 'aim' || this.state === 'rolling' || this.state === 'miss' || this.state === 'make')) this.openClue();
    });
    tap('bIntroOk', () => this.closeClue());
    const card = $('introcard'); if (card) card.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#hudinfo')) return; this.closeClue(); });
    tap('piphide', () => { this.pipDismissed = true; });
    tap('pipshow', () => { this.pipDismissed = false; });
    tap('bRecenter', () => this.recenter());
    tap('retrybtn', () => this.retry());
    tap('bNext', () => {
      const kind = this.rulesKind;
      if (this.hole >= HOLE_COUNT && !this.isRun()) this.openResults();
      else this.startHole(this.hole + 1, { kind });
    });
    tap('bReplay', () => { if (!this.isRun()) this.startHole(this.hole, { intro: false, kind: this.rulesKind }); });
    tap('bToSel', () => { if (this.isRun()) this.openCounter({ leave: true }); else this.openSelect(); });
    tap('bRunAgain', () => { $('runend').classList.remove('on'); this.run = { active: true, shots: 0 }; Save.hardcoreBumpRun(); this.startHole(1, { kind: 'run' }); });
    tap('bRunTitle', () => this.openCounter());
    tap('bRCounter', () => this.openCounter());
    tap('bRSel', () => this.openSelect());
    tap('bRAgain', () => {
      if (this.mode.kind === 'stroke') { Save.newRound(); this.rerollGather(); this.startHole(1, { kind: 'stroke' }); }
      else this.startHole(1, { kind: this.mode.kind === 'run' ? 'run' : 'challenge' });
    });
    let armed = false; const rr = (id) => { const el = $(id); el.addEventListener('click', () => { if (!armed) { armed = true; el.textContent = 'Tap again to confirm'; setTimeout(() => { armed = false; el.textContent = 'Reset progress'; }, 2500); return; } armed = false; el.textContent = 'Reset progress'; Save.resetProgress(); this.toast('Progress reset'); this.syncSettings(); if (this.screen === 'results') this.openResults(); if (this.screen === 'select') this.buildSelect(); if (this.screen === 'hud') this.openSelect(); }); };
    rr('bResetProg'); rr('bRReset');
    tap('bSetClose', () => { $('settings').classList.remove('on'); if (this.screen === 'select') this.buildSelect(); if (this.screen === 'counter') paintCounter(this); });
    bindCounter(this);
    this.paintModes();
    document.querySelectorAll('#settings .tg').forEach(t => t.addEventListener('click', () => {
      const k = t.dataset.k; Save.set(k, !Save.settings[k]); this.syncSettings();
      if (k === 'sound') { this.audio.init(); this.audio.setEnabled(Save.settings.sound); }
      if (k === 'ghost') this.updateGhost();
      if (k === 'timingView' && Save.settings.timingView) this.pipDismissed = false;
    }));
  }

  recenter() {
    if (!this.def) return;
    const b = this.ballCur; const c = this.def.cup;
    this.rig.yawT = Math.atan2(c.x - b.x, -(c.z - b.z)); this.rig.pitchT = 0.42; this.rig.distT = 4.6;
    if (this.state === 'aim') this.rig.snap = false;
  }

  // ---------------------------------------------------------------- input
  bindInput() {
    const cv = $('gl'); this.ptrs = new Map(); this.pinch = null;
    const prevent = (e) => e.preventDefault();
    ['gesturestart', 'gesturechange', 'gestureend', 'contextmenu', 'dblclick'].forEach(ev => document.addEventListener(ev, prevent, { passive: false }));
    document.addEventListener('touchmove', (e) => {
      const t = e.target;
      if (t && t.closest && t.closest('#counter, #results, #bag, #shop, #settings, #select')) return;
      e.preventDefault();
    }, { passive: false });
    document.addEventListener('touchstart', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
    cv.addEventListener('pointerdown', (e) => this.onDown(e)); cv.addEventListener('pointermove', (e) => this.onMove(e));
    cv.addEventListener('pointerup', (e) => this.onUp(e)); cv.addEventListener('pointercancel', (e) => this.onUp(e, true));
    cv.addEventListener('wheel', (e) => { e.preventDefault(); this.rig.zoom(e.deltaY > 0 ? 1.08 : 0.92); }, { passive: false });
    window.addEventListener('blur', () => this.cancelAim());
  }
  canvasBox() {
    const el = this.fx2d || $('gl');
    const r = el && el.getBoundingClientRect();
    if (r && r.width > 1 && r.height > 1) return r;
    return { left: 0, top: 0, width: this.W || 1, height: this.H || 1 };
  }
  /** Pointer client coords → the 2D canvas draw space (the bitmap is stretched over the canvas CSS box). */
  toCanvas(clientX, clientY) {
    const r = this.canvasBox();
    return { x: (clientX - r.left) / r.width * this.W, y: (clientY - r.top) / r.height * this.H };
  }
  ballScreen() {
    this.camera.updateMatrixWorld();
    const v = this.ballCur.clone(); v.project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.W, y: (-v.y * 0.5 + 0.5) * this.H };
  }
  cancelAim() { this.aim.active = false; this.aimDots.count = 0; this.arrow.visible = false; this.setGauge(false); this.ptrs.forEach(p => { if (p.mode === 'aim') p.mode = 'dead'; }); }
  onDown(e) {
    e.preventDefault(); this.audio.init();
    try { e.target.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    if (this.state === 'intro') { this.endIntro(); return; }
    if (this.state === 'title' || this.state === 'select') return;
    const p = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, mode: 'orbit', id: e.pointerId, t: performance.now() };
    if (this.state === 'aim' && !this.aim.active && this.ptrs.size === 0) {
      const b = this.ballScreen(); const grab = Math.max(70, Math.min(110, this.H * 0.12));
      const at = this.toCanvas(e.clientX, e.clientY);
      if (Math.hypot(at.x - b.x, at.y - b.y) <= grab) { p.mode = 'aim'; p.bx = b.x; p.by = b.y; this.aim.active = true; this.aim.power = 0; this.aim.yaw = this.rig.yaw; this.aim.yawOff = 0; this.aim.yawTarget = 0; this.aim.x = e.clientX; this.aim.y = e.clientY; }
    }
    this.ptrs.set(e.pointerId, p);
    const orb = [...this.ptrs.values()].filter(q => q.mode === 'orbit');
    if (orb.length === 2) this.pinch = { d: Math.hypot(orb[0].x - orb[1].x, orb[0].y - orb[1].y) };
  }
  onMove(e) {
    const p = this.ptrs.get(e.pointerId); if (!p) return;
    e.preventDefault();
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (p.mode === 'orbit') {
      const orb = [...this.ptrs.values()].filter(q => q.mode === 'orbit');
      if (orb.length === 2 && this.pinch) { const d = Math.hypot(orb[0].x - orb[1].x, orb[0].y - orb[1].y); if (this.pinch.d > 0) this.rig.zoom(this.pinch.d / Math.max(10, d)); this.pinch.d = d; }
      else if (this.state === 'aim' || this.state === 'rolling' || this.state === 'miss' || this.state === 'make') { this.rig.orbit(-dx * 0.0062, dy * 0.0016); this.rig.mode === 'follow' && (this.manualOrbit = performance.now()); }
    } else if (p.mode === 'aim') this.updateAim(p);
  }
  updateAim(p) {
    const dx = p.x - p.sx, dy = p.y - p.sy; const len = Math.hypot(dx, dy);
    const dead = 14, max = Math.max(120, Math.min(210, this.H * 0.26));
    const pw = Math.max(0, Math.min(1, (len - dead) / (max - dead)));
    this.aim.yawTarget = len < dead ? 0 : this.aimOffset(dx, dy);
    this.aim.power = pw; this.aim.len = len; this.aim.sx = p.sx; this.aim.sy = p.sy; this.aim.x = p.x; this.aim.y = p.y;
    this.aim.cancel = len < dead;
  }
  /** Pull opposite the shot; straight down is dead ahead. Sideways aim is about half of atan2(-dx, dy), softer near the center line. */
  aimOffset(dx, dy) {
    const ang = Math.atan2(Math.abs(dx), Math.max(dy, 0));
    const near = Math.min(1, ang / 0.5);
    const scale = 0.5 * (0.7 + 0.3 * near);
    return Math.atan2(-dx * scale, dy);
  }
  setGauge(on) {
    const d = on ? 'block' : 'none';
    $('gauge').style.display = d; const pct = $('gpct'); if (pct) pct.style.display = d;
  }
  placePowerRead() {
    const el = $('gpct'); if (!el || el.style.display === 'none') return;
    const h = this.H || window.innerHeight, w = this.W || window.innerWidth;
    const slots = [Math.round(Math.max(72, h * 0.16)), Math.round(h * 0.38)];
    const fy = this.aim.y ?? h, fx = this.aim.x ?? w / 2;
    let best = slots[0], score = -1;
    for (const y of slots) {
      const dist = Math.abs(fy - (y + 28));
      const prefer = y === slots[0] && dist > 110 ? 50 : 0;
      if (dist + prefer > score) { score = dist + prefer; best = y; }
    }
    el.style.top = best + 'px';
    if (Math.abs(fx - w / 2) < 70 && Math.abs(fy - (best + 28)) < 80) el.style.top = (best === slots[0] ? slots[1] : slots[0]) + 'px';
  }
  onUp(e, cancelled = false) {
    const p = this.ptrs.get(e.pointerId); if (!p) return;
    this.ptrs.delete(e.pointerId);
    const orb = [...this.ptrs.values()].filter(q => q.mode === 'orbit'); if (orb.length < 2) this.pinch = null;
    if (p.mode === 'aim') {
      const a = this.aim; a.active = false; this.aimDots.count = 0; this.arrow.visible = false; this.setGauge(false);
      // Release uses the mapped angle, not the smoothed arrow, so a held aim is exact.
      if (!cancelled && this.state === 'aim' && a.power > 0.03 && !a.cancel) this.fire(this.rig.yaw + (a.yawTarget || 0), a.power);
      else this.updateGhost();
    }
  }

  updateGhost() {
    if (this.state !== 'aim' || !Save.settings.ghost || !this.lastShot) { this.ghostDots.count = 0; this.ghostArrow.visible = false; return; }
    const t = this.shotOrigin(); this.setDots(this.ghostDots, this.ghostArrow, { x: t.x, y: t.y, z: t.z }, this.lastShot.yaw, this.lastShot.power, false);
  }

  // ---------------------------------------------------------------- frame
  frame(now) {
    const raw = (now - this.last) / 1000; this.last = now; let dt = Math.max(0, Math.min(raw, 0.1)); this.tAbs += dt;
    this.frames++; if (raw > 0) this.fpsAvg += ((1 / raw) - this.fpsAvg) * 0.08;
    if (this.frames % 90 === 0 && this.fpsAvg < 40 && this.dpr > 1) { this.dpr = Math.max(1, this.dpr - 0.25); this.renderer.setPixelRatio(this.dpr); this.resize(); }
    this.update(dt);
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, this.W, this.H);
    this.renderer.setScissor(0, 0, this.W, this.H);
    this.renderer.render(this.scene, this.camera);
    this.renderPip();
    this.drawFx2d();
  }

  update(dt) {
    const sim = this.sim; if (!sim || !this.def) return;
    // fixed-step physics (obstacles keep running while aiming so timing matters)
    this.acc += dt * this.timeScale; let n = 0;
    while (this.acc >= DT && n < 24) { this.physTick(); this.acc -= DT; n++; }
    if (n === 24) this.acc = 0;
    const alpha = Math.min(1, this.acc / DT);

    // state timers
    if (this.state === 'intro') { this.introT += dt; this.refreshClue(); }
    if (this.state === 'miss') { this.missTimer -= dt; if (this.missTimer <= 0) this.retry(); }
    if (this.state === 'penalty') { this.penaltyT -= dt; if (this.penaltyT <= 0) this.resumeLie(); }
    if (this.state === 'make') this.makeT += dt;
    if (this.state === 'title' || this.state === 'select') { this.titleOrbit += dt * 0.12; this.titleCam(); }

    // ball visual
    const b = this.ball.group;
    if (this.state === 'rolling' || this.state === 'make' || this.state === 'miss') {
      b.position.lerpVectors(this.ballPrev, this.ballCur, this.state === 'rolling' ? alpha : 1);
    } else b.position.copy(this.ballCur);
    if (this.state === 'aim' && this.sim && this.sim.stick && this.sim.finalPos) {
      const p = this.sim.finalPos;
      this.ballCur.set(p.x, p.y, p.z); b.position.copy(this.ballCur);
    }
    if (this.sunk) { const k = Math.min(1, this.makeT / 0.35); const c = this.def.cup; b.position.set(c.x, c.y + BALL_R - k * 0.28, c.z); b.scale.setScalar(1 - k * 0.15); }
    const v = this.ballVel; const sp = Math.hypot(v.x, v.z);
    if (this.state === 'rolling' && sp > 0.01) { const ax = new THREE.Vector3(v.z, 0, -v.x).normalize(); this.ball.mesh.rotateOnWorldAxis(ax, sp * dt * this.timeScale / BALL_R); }
    // blob shadow follows the ground under the ball
    const g = this.groundBelow(b.position);
    this.ball.blob.position.set(b.position.x, g + 0.012, b.position.z); const hgt = Math.max(0, b.position.y - BALL_R - g);
    this.ball.blob.scale.setScalar(Math.max(0.5, 1 - hgt * 0.25)); this.ball.blob.material.opacity = Math.max(0.06, 0.26 - hgt * 0.08);
    this.ball.blob.visible = b.visible && !this.sunk;
    this.ball.blob.rotation.x = -Math.PI / 2;
    if (this.marker.visible) { this.markerT = (this.markerT || 0) + dt; const s = 1 + 0.25 * Math.sin(this.markerT * 9); this.marker.scale.setScalar(s); }
    // rolling audio
    this.audio.setRoll(this.state === 'rolling' && sim.grounded ? sp : 0, sim.surf && sim.surf.surf);

    // aim visuals
    if (this.state === 'aim' && this.aim.active) {
      const tgt = this.aim.yawTarget || 0;
      const k = 1 - Math.exp(-Math.min(dt, 0.05) * 28);
      this.aim.yawOff = (this.aim.yawOff || 0) + (tgt - (this.aim.yawOff || 0)) * k;
      this.aim.yaw = this.rig.yaw + this.aim.yawOff;
    }
    if (this.state === 'aim') {
      const t = this.shotOrigin();
      if (this.aim.active && !this.aim.cancel && this.aim.power > 0) {
        this.setDots(this.aimDots, this.arrow, { x: t.x, y: t.y, z: t.z }, this.aim.yaw, this.aim.power, true);
        this.setGauge(true); const pc = Math.round(this.aim.power * 100); $('gpct').textContent = `${pc}%`; $('gfill').style.width = `${pc}%`;
        this.placePowerRead();
      } else { this.aimDots.count = 0; this.arrow.visible = false; this.setGauge(!!this.aim.active); if (this.aim.active) { $('gpct').textContent = '0%'; $('gfill').style.width = '0%'; this.placePowerRead(); } }
      if (!this.aim.active) this.updateGhost();
    }

    // camera
    if (this.state !== 'title' && this.state !== 'select') {
      if (this.state === 'rolling' && !Save.settings.follow) this.rig.mode = 'aim';
      const o = this.shotOrigin();
      this.rig.update(dt, this.state === 'aim' ? new THREE.Vector3(o.x, o.y + BALL_R, o.z) : b.position, this.state === 'rolling' ? v : null, { follow: Save.settings.follow, cup: this.def.cup });
      this.paintWind();
      if (this.state === 'aim') this.guardAimFraming();
    }
    followSun(this.lights.sun, this.state === 'title' || this.state === 'select' ? new THREE.Vector3(this.def.tee.x, this.def.tee.y, this.def.tee.z - 8) : this.camera.position.clone().lerp(b.position, 0.6));
    if (this.view) this.view.update(this.tAbs, dt, sim);
    if (this.state === 'aim') this.timingBeat();
    this.fx.update(dt);
    // fog/sky follow
    this.camera.updateMatrixWorld();
  }

  /** Pull a broken aim camera back behind the ball. Ignores a deliberate orbit that is still a sane height. */
  guardAimFraming() {
    const r = this.rig, t = this.shotOrigin(), cam = this.camera;
    const finite = [cam.position.x, cam.position.y, cam.position.z, r.dist, r.pitch, r.yaw].every(Number.isFinite);
    const poseOk = finite && r.dist >= 2.5 && r.dist <= 11 && r.pitch >= 0.18 && r.pitch <= 1.02 && cam.position.y >= t.y + 0.9;
    const b = this.ballScreen();
    const fx = b.x / Math.max(1, this.W), fy = b.y / Math.max(1, this.H);
    const framed = fx > 0.18 && fx < 0.82 && fy > 0.12 && fy < 0.92;
    if (poseOk && framed) return;
    const orbiting = this.ptrs && [...this.ptrs.values()].some(p => p.mode === 'orbit');
    if (orbiting && poseOk) return;
    r.pitchT = 0.42; r.distT = 4.6; r.pitch = 0.42; r.dist = 4.6;
    const focus = new THREE.Vector3(t.x, t.y + BALL_R, t.z);
    this.lie = { x: t.x, y: t.y, z: t.z };
    r.snapTo(focus, this.def.camYaw ?? 0);
    r.update(0, focus, null, { follow: false, cup: this.def.cup });
  }

  /** Live inset of moving obstacles so a timed release can be judged by eye. The aim camera stays put. */
  renderPip() {
    const frame = $('pipframe'), showBtn = $('pipshow');
    const timed = !!(this.def && this.def.kins.length);
    const allow = timed && Save.settings.timingView !== false && this.state === 'aim';
    const show = allow && !this.pipDismissed;
    if (frame) frame.style.display = show ? 'block' : 'none';
    if (showBtn) showBtn.style.display = allow && this.pipDismissed ? 'block' : 'none';
    if (!show || !frame) return;
    const label = $('piplabel');
    if (label) label.textContent = this.def.kins.map(k => k.name).join(' · ');
    this.framePipCamera();
    const r = this.renderer;
    const box = frame.getBoundingClientRect();
    const host = this.canvasBox();
    const b = 3;
    // setViewport is in logical pixels; Three multiplies by the pixel ratio itself.
    const x = (box.left + b - host.left) / host.width * this.W;
    const yTop = (box.top + b - host.top) / host.height * this.H;
    const iw = Math.max(8, (box.width - b * 2) / host.width * this.W);
    const ih = Math.max(8, (box.height - b * 2) / host.height * this.H);
    const y = this.H - yTop - ih;
    this.pipCam.aspect = iw / ih; this.pipCam.updateProjectionMatrix();
    if (!this._clearHold) this._clearHold = new THREE.Color();
    const prevA = r.getClearAlpha();
    r.getClearColor(this._clearHold);
    r.autoClear = false;
    r.setScissorTest(true);
    r.setViewport(x, y, iw, ih); r.setScissor(x, y, iw, ih);
    r.setClearColor(0x102018, 1); r.clear(true, true);
    r.setClearColor(this._clearHold, prevA);
    r.render(this.scene, this.pipCam);
    r.setScissorTest(false);
    // Logical pixels. Three multiplies by the device pixel ratio itself; passing the drawing-buffer size zooms into the lower-left of the view on a phone.
    r.setViewport(0, 0, this.W, this.H);
    r.setScissor(0, 0, this.W, this.H);
    r.autoClear = true;
  }
  framePipCamera() {
    const cam = this.pipCam, ks = this.def.kins;
    if (this.def.pip) {
      const p = this.def.pip;
      cam.up.set(0, 1, 0);
      cam.fov = p.fov || 44;
      cam.position.set(p.x, p.y, p.z);
      cam.lookAt(p.lx, p.ly, p.lz);
      return;
    }
    const mid = new THREE.Vector3();
    for (const k of ks) mid.add(new THREE.Vector3(k.motion.cx, k.motion.cy, k.motion.cz));
    mid.multiplyScalar(1 / ks.length);
    const first = ks[0].motion;
    const yaw = first.baseYaw || 0;
    const dir = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const multi = ks.length > 1;
    const slide = ks.every(k => k.motion.type === 'slide');
    const spinY = ks.some(k => k.motion.axis === 'y');
    cam.up.set(0, 1, 0);
    if (multi) {
      // Dogleg: sit on the second leg, just before the windmill, so its face and the gate beyond are both readable.
      cam.position.set(first.cx - dir.x * 4.4 - dir.z * 0.2, first.cy + 1.45, first.cz - dir.z * 4.4 + dir.x * 0.2);
      cam.lookAt(mid.x + dir.x * 1.8, 1.15, mid.z + dir.z * 1.8);
      cam.fov = 46;
      return;
    }
    const back = slide ? 4.0 : 5.6;
    const lift = spinY ? 2.8 : 1.8;
    cam.position.copy(mid).addScaledVector(dir, -back).addScaledVector(side, 0.45);
    cam.position.y = mid.y + lift;
    cam.lookAt(mid.x, mid.y + (spinY ? 0.15 : 0.35), mid.z);
    cam.fov = spinY ? 46 : 38;
  }
  timingBeat() {
    if (!this.def || !this.sim) return;
    const t = this.sim.clock * DT;
    let beat = false;
    for (const k of this.def.kins) {
      const m = k.motion;
      let idx;
      if (m.type === 'spin') idx = Math.floor(((m.phase || 0) + m.w * t) / (Math.PI / 2));
      else if (m.type === 'slide') idx = Math.floor((((m.phase || 0) + (2 * Math.PI * t) / m.period) / Math.PI));
      else continue;
      if (k._beat == null) { k._beat = idx; continue; }
      if (k._beat !== idx) { k._beat = idx; beat = true; }
    }
    if (!beat) return;
    this.audio.tick();
    const el = $('pipframe');
    if (!el || el.style.display === 'none') return;
    el.classList.remove('beat'); void el.offsetWidth; el.classList.add('beat');
    clearTimeout(this._beatT); this._beatT = setTimeout(() => el.classList.remove('beat'), 140);
  }

  groundBelow(p) {
    const R = RAPIER; const ray = new R.Ray({ x: p.x, y: p.y, z: p.z }, { x: 0, y: -1, z: 0 });
    const h = this.sim.world.castRay(ray, 12, true, undefined, undefined, this.sim.ballCol);
    return h ? p.y - h.timeOfImpact : p.y - 3;
  }

  titleCam() {
    const d = this.def, cam = this.camera; const c = d.cup, t = d.tee;
    const mx = (c.x + t.x) / 2, mz = (c.z + t.z) / 2; const a = this.titleOrbit + 0.6; const r = 9;
    cam.position.set(mx + Math.sin(a) * r, 3.4 + Math.sin(this.titleOrbit * 1.7) * 0.4, mz + Math.cos(a) * r * 1.4); cam.lookAt(mx, 0.3, mz);
  }

  drawFx2d() {
    const g = this.fxc; const s = this.fxScale || 1;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.fx2d.width, this.fx2d.height);
    const a = this.aim;
    if (this.state === 'aim' && a.active && a.len > 4) {
      g.setTransform(s, 0, 0, s, 0, 0);
      // The gesture may begin anywhere in the grab radius, and the camera can move while dragging.
      // Re-project the ball every frame so the band starts on it, not at the first touch.
      const b = this.ballScreen(); const tip = this.toCanvas(a.x, a.y);
      const x0 = b.x, y0 = b.y, x1 = tip.x, y1 = tip.y;
      g.lineCap = 'round'; g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 9; g.beginPath(); g.moveTo(x0, y0 + 2); g.lineTo(x1, y1 + 2); g.stroke();
      const col = a.cancel ? 'rgba(255,255,255,.6)' : powerColor(a.power);
      let stroke = col;
      if (!a.cancel) {
        stroke = g.createLinearGradient(x0, y0, x1, y1);
        for (let i = 0; i <= 8; i++) stroke.addColorStop(i / 8, powerColor((i / 8) * a.power));
      }
      g.strokeStyle = stroke; g.lineWidth = 6; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      g.beginPath(); g.arc(x0, y0, 12, 0, 7); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 3; g.stroke();
      g.beginPath(); g.arc(x1, y1, 16, 0, 7); g.fillStyle = col; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke();
    }
  }

}

