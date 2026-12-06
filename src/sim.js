// Deterministic fixed-step Rapier simulation of one course. No DOM / three here.
import { DT, BALL_R, GRAVITY, VMAX, CUP_CAPTURE_R, CUP_CAPTURE_V, CUP_WELL_R, REST_V, REST_TICKS, MAX_TICKS, SURF } from './consts.js';
import { rampMesh, hfMesh, kinPose, headingDir } from './geom.js';

export class Sim {
  constructor(R) { this.R = R; this.clock = 0; this.world = null; }

  /** (Re)build a fresh world for a course def. Called on every attempt so results are reproducible. */
  build(def) {
    const R = this.R;
    this.def = def;
    if (this.world) this.world.free();
    const world = this.world = new R.World({ x: 0, y: GRAVITY, z: 0 });
    world.timestep = DT;
    this.surfByHandle = new Map();
    this.kin = [];
    this.overlays = [];
    for (const p of def.pieces) this._addPiece(p);
    for (const k of def.kins) this._addKin(k);
    // ball
    const t = def.tee;
    this.ballBody = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(t.x, t.y + BALL_R + 0.002, t.z)
      .setCcdEnabled(true).setCanSleep(false).setLinearDamping(0).lockRotations());
    const cd = R.ColliderDesc.ball(BALL_R).setDensity(8).setFriction(0).setRestitution(0.35)
      .setFrictionCombineRule(R.CoefficientCombineRule.Min);
    this.ballCol = world.createCollider(cd, this.ballBody);
    this.ballBody.setEnabled(false);
    this.state = 'aim';  // aim | rolling | done
    this.outcome = null; this.reason = null; this.shotTicks = 0; this.restCount = 0;
    this.lastHit = null; this.bounces = [];
    this._syncKin(this.clock);
    this.prevV = { x: 0, y: 0, z: 0 };
  }

  _surf(col, p) { this.surfByHandle.set(col.handle, p); }

  _addPiece(p) {
    const R = this.R, w = this.world;
    if (p.deco) return;
    if (p.overlay) { this.overlays.push(p); return; }   // surface zones (sand/ice/river) are logic-only: no collider, so no seams to snag the ball
    let desc;
    const fr = p.fric ?? 0.9, rs = p.rest ?? 0.25;
    const q = yawPitchQuat(p.rot || 0, p.pitch || 0);
    switch (p.k) {
      case 'box':
        desc = R.ColliderDesc.cuboid(p.sx / 2, p.sy / 2, p.sz / 2).setTranslation(p.x, p.y, p.z).setRotation(q);
        break;
      case 'cyl':
        desc = R.ColliderDesc.cylinder(p.h / 2, p.r).setTranslation(p.x, p.y, p.z);
        break;
      case 'prism': {
        const v = [];
        for (const [x, z] of p.pts) { v.push(x, p.y, z, x, p.y + p.h, z); }
        desc = R.ColliderDesc.convexHull(new Float32Array(v));
        break;
      }
      case 'ramp': {
        const m = rampMesh(p);
        desc = R.ColliderDesc.trimesh(m.positions, m.indices, R.TriMeshFlags.FIX_INTERNAL_EDGES);
        desc.setTranslation(p.x, p.y, p.z).setRotation(q);
        break;
      }
      case 'hf': {
        const m = hfMesh(p);
        desc = R.ColliderDesc.trimesh(m.positions, m.indices, R.TriMeshFlags.FIX_INTERNAL_EDGES);
        desc.setTranslation(p.x, p.y, p.z).setRotation(q);
        break;
      }
      case 'bump':
        desc = R.ColliderDesc.capsule(p.len / 2 - p.r, p.r).setTranslation(p.x, p.y, p.z)
          .setRotation(yawPitchQuat(p.rot || 0, 0, Math.PI / 2)); // capsule axis (Y) -> lies along local X
        break;
      default: return;
    }
    desc.setFriction(fr).setRestitution(rs);
    if (p.mat === 'rubber' || p.wallish) desc.setFrictionCombineRule(R.CoefficientCombineRule.Min);
    if (p.rest > 1 || p.bouncy) desc.setRestitutionCombineRule(R.CoefficientCombineRule.Max);
    if (p.surf === 'sand') { desc.setRestitution(0).setRestitutionCombineRule(R.CoefficientCombineRule.Min); }
    const col = w.createCollider(desc);
    this.surfByHandle.set(col.handle, p);
  }

  _addKin(k) {
    const R = this.R, w = this.world;
    const body = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
    for (const part of k.parts) {
      if (part.deco) continue;
      const d = R.ColliderDesc.cuboid(part.sx / 2, part.sy / 2, part.sz / 2)
        .setTranslation(part.ox || 0, part.oy || 0, part.oz || 0)
        .setRotation(yawPitchQuat(part.rot || 0, 0, part.roll || 0))
        .setFriction(0.05).setRestitution(0.6).setFrictionCombineRule(R.CoefficientCombineRule.Min);
      const c = w.createCollider(d, body);
      this.surfByHandle.set(c.handle, { kin: true, k });
    }
    this.kin.push({ def: k, body });
  }

  _syncKin(clock, hard = true) {
    const t = clock * DT;
    for (const k of this.kin) {
      const pose = kinPose(k.def, t);
      k.pose = pose;
      if (hard) { k.body.setTranslation(pose.pos, true); k.body.setRotation(pose.quat, true); }
      else { k.body.setNextKinematicTranslation(pose.pos); k.body.setNextKinematicRotation(pose.quat); }
    }
  }

  /** Advance the world one tick (also advances the obstacle clock while aiming). */
  step() {
    const R = this.R;
    this.clock++;
    this._syncKin(this.clock, false);
    if (this.state === 'rolling') this._ballForces();
    this.world.step();
    if (this.state === 'rolling') this._afterStep();
  }

  ballPos() { return this.state === 'done' && this.finalPos ? this.finalPos : this.ballBody.translation(); }
  ballVel() { return this.state === 'done' && this.finalVel ? this.finalVel : this.ballBody.linvel(); }

  _groundInfo(pos) {
    const R = this.R;
    const ray = new R.Ray({ x: pos.x, y: pos.y, z: pos.z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRayAndGetNormal(ray, BALL_R + 0.04, true, undefined, undefined, this.ballCol);
    if (!hit) return null;
    const p = this.surfByHandle.get(hit.collider.handle);
    return { piece: p, normal: hit.normal, toi: hit.timeOfImpact };
  }

  _ballForces() {
    const b = this.ballBody, pos = b.translation(), v = b.linvel();
    const g = this._groundInfo(pos);
    this.grounded = !!g;
    this.surf = g && g.piece ? g.piece : null;
    if (g && this.overlays.length) {
      for (const o of this.overlays) {
        const dx = pos.x - o.x, dz = pos.z - o.z, c = Math.cos(o.rot || 0), sn = Math.sin(o.rot || 0);
        const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
        if (Math.abs(lx) <= o.sx / 2 && Math.abs(lz) <= o.sz / 2 && Math.abs(pos.y - BALL_R - (o.y + o.sy / 2)) < 0.25) { this.surf = o; break; }
      }
    }
    if (g) {
      const p = this.surf || {};
      const s = SURF[p.surf || 'turf'] || SURF.turf;
      let nv = { x: v.x, y: v.y, z: v.z };
      const sp = Math.hypot(v.x, v.z);
      if (p.surf === 'boost' || p.surf === 'current') {
        const a = p.push || [0, 0];
        nv.x += a[0] * DT; nv.z += a[1] * DT;
      }
      const sp2 = Math.hypot(nv.x, nv.z);
      if (sp2 > 1e-6) {
        const dec = (s.a0 + s.a1 * sp2) * DT;
        const f = Math.max(0, sp2 - dec) / sp2;
        nv.x *= f; nv.z *= f;
      }
      b.setLinvel(nv, true);
    }
    // soft well toward the cup so a slow ball "lips in"
    const c = this.def.cup;
    const dx = c.x - pos.x, dz = c.z - pos.z, d = Math.hypot(dx, dz);
    if (d < (this.def.wellR ?? CUP_WELL_R) && d > 1e-4 && Math.abs(pos.y - (c.y + BALL_R)) < 0.15) {
      const vv = b.linvel();
      if (Math.hypot(vv.x, vv.z) < (this.def.capV ?? CUP_CAPTURE_V) * 1.2) {
        const a = (4.5 + 7 * (1 - d / (this.def.wellR ?? CUP_WELL_R))) * DT;
        b.setLinvel({ x: vv.x + dx / d * a, y: vv.y, z: vv.z + dz / d * a }, true);
      }
    }
  }

  _afterStep() {
    const b = this.ballBody, pos = b.translation(), v = b.linvel();
    this.shotTicks++;
    const sp = Math.hypot(v.x, v.y, v.z);
    const hsp = Math.hypot(v.x, v.z);
    // bounce detection (for audio)
    const dvx = v.x - this.prevV.x, dvy = v.y - this.prevV.y, dvz = v.z - this.prevV.z;
    const dv = Math.hypot(dvx, dvy, dvz);
    if (dv > 1.6) this.bounces.push({ tick: this.shotTicks, power: dv, x: pos.x, y: pos.y, z: pos.z });
    this.prevV = { x: v.x, y: v.y, z: v.z };
    // cup capture
    const c = this.def.cup;
    const dx = c.x - pos.x, dz = c.z - pos.z;
    if (Math.hypot(dx, dz) < (this.def.capR ?? CUP_CAPTURE_R) && Math.abs(pos.y - (c.y + BALL_R)) < 0.2 && hsp < (this.def.capV ?? CUP_CAPTURE_V)) {
      return this._finish('make', 'cup');
    }
    // water / out of bounds
    for (const wr of this.def.water) {
      if (pos.x > wr.x0 && pos.x < wr.x1 && pos.z > wr.z0 && pos.z < wr.z1 && pos.y < wr.y + 0.05) return this._finish('miss-oob', 'water');
    }
    if (pos.y < this.def.killY) return this._finish('miss-oob', 'oob');
    // kinematic obstacle contact (for the "Bonked the windmill!" line)
    if ((this.shotTicks & 3) === 0 && this.kin.length) {
      this.world.contactPairsWith(this.ballCol, (other) => {
        const p = this.surfByHandle.get(other.handle);
        if (p && p.kin) this.lastHit = p.k.name || 'obstacle';
      });
    }
    // rest
    if (sp < REST_V && this.grounded) { if (++this.restCount >= REST_TICKS) return this._finish('miss-rest', 'rest'); }
    else this.restCount = 0;
    if (this.shotTicks > MAX_TICKS) return this._finish('miss-rest', 'timeout');
  }

  _finish(outcome, reason) {
    this.state = 'done'; this.outcome = outcome; this.reason = reason;
    const t = this.ballBody.translation(), v = this.ballBody.linvel();
    this.finalPos = { x: t.x, y: t.y, z: t.z }; this.finalVel = { x: v.x, y: v.y, z: v.z };
    this.ballBody.setEnabled(false);
  }
  setClock(t) { this.clock = t; this._syncKin(t, true); }

  /** Launch the one shot. yaw 0 = toward -Z, positive = toward +X. */
  shoot(yaw, power) {
    const t = this.def.tee;
    const b = this.ballBody;
    b.setEnabled(true);
    b.setTranslation({ x: t.x, y: t.y + BALL_R + 0.002, z: t.z }, true);
    const sp = VMAX * Math.max(0, Math.min(1, power));
    const d = headingDir(yaw);
    b.setLinvel({ x: d[0] * sp, y: 0, z: d[1] * sp }, true);
    this.state = 'rolling'; this.shotTicks = 0; this.restCount = 0; this.prevV = { x: d[0] * sp, y: 0, z: d[1] * sp };
    this.bounces = []; this.lastHit = null;
  }

  /** Headless: run to completion. Returns outcome + final position and path. */
  run(opts = {}) {
    const path = opts.path ? [] : null;
    let guard = 0;
    while (this.state === 'rolling' && guard++ < MAX_TICKS + 10) {
      this.step();
      if (path && (this.shotTicks % (opts.every || 6) === 0)) { const p = this.ballPos(); path.push([+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)]); }
    }
    const p = this.ballPos();
    return { outcome: this.outcome, reason: this.reason, x: p.x, y: p.y, z: p.z, ticks: this.shotTicks, lastHit: this.lastHit, path };
  }
}

export function yawPitchQuat(rot, pitch, roll = 0) {
  // q = qY(rot) * qX(pitch) * qZ(roll)
  const hy = rot / 2, hx = pitch / 2, hz = roll / 2;
  const qy = [0, Math.sin(hy), 0, Math.cos(hy)];
  const qx = [Math.sin(hx), 0, 0, Math.cos(hx)];
  const qz = [0, 0, Math.sin(hz), Math.cos(hz)];
  const m = qmul(qmul(qy, qx), qz);
  return { x: m[0], y: m[1], z: m[2], w: m[3] };
}
function qmul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
