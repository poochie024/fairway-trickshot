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
    this.shotOrigin = null; this.padLatch = false; this.rideId = null; this.stick = null; this.relSp = 0;
    this.onLoop = false; this.loopA = 0; this.loopSpeed = 0;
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
      const d = (part.k === 'cyl'
        ? R.ColliderDesc.cylinder((part.sy || 0.2) / 2, part.r)
        : R.ColliderDesc.cuboid(part.sx / 2, part.sy / 2, part.sz / 2))
        .setTranslation(part.ox || 0, part.oy || 0, part.oz || 0)
        .setRotation(yawPitchQuat(part.rot || 0, part.pitch || 0, part.roll || 0))
        .setFriction(part.fric ?? 0.05).setRestitution(k.ride ? 0 : (part.rest ?? 0.6))
        .setFrictionCombineRule(R.CoefficientCombineRule.Min);
      if (k.ride) d.setRestitutionCombineRule(R.CoefficientCombineRule.Min);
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
    else if (this.stick) this._carryStick();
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
      let hit = null;
      for (const o of this.overlays) {
        const dx = pos.x - o.x, dz = pos.z - o.z, c = Math.cos(o.rot || 0), sn = Math.sin(o.rot || 0);
        const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
        if (Math.abs(lx) <= o.sx / 2 && Math.abs(lz) <= o.sz / 2 && Math.abs(pos.y - BALL_R - (o.y + o.sy / 2)) < 0.25) hit = o;
      }
      if (hit) this.surf = hit;   // later overlays win, so a pad painted on sand stays a pad
    }
    if (this._loopStep(b, pos, v)) return;
    // Wind is an airborne acceleration only. On the ground it used to stack
    // every tick against rolling friction and could stall or reverse a putt.
    const wind = !g && this.def.wind;
    let nv = { x: v.x, y: v.y, z: v.z };
    const ride = g && this.surf && this.surf.kin && this.surf.k && this.surf.k.ride ? this.surf.k : null;
    this.rideId = ride;
    if (g && ride) {
      const spin = ride.motion && ride.motion.type === 'spin' && ride.motion.axis === 'y';
      if (spin) {
        const m = ride.motion;
        const dx = pos.x - m.cx, dz = pos.z - m.cz;
        const tx = m.w * dz, tz = -m.w * dx;
        let rx = nv.x - tx, rz = nv.z - tz;
        const sp = Math.hypot(rx, rz);
        const a0 = ride.loose ? 0.2 : SURF.turf.a0;
        const a1 = ride.loose ? 0.02 : SURF.turf.a1;
        if (sp > 1e-6) {
          const dec = (a0 + a1 * sp) * DT;
          const f = Math.max(0, sp - dec) / sp;
          rx *= f; rz *= f;
        }
        const ang = m.w * DT, c = Math.cos(ang), s = Math.sin(ang);
        const ndx = dx * c + dz * s, ndz = -dx * s + dz * c;
        const rx2 = rx * c + rz * s, rz2 = -rx * s + rz * c;
        b.setTranslation({ x: m.cx + ndx, y: pos.y, z: m.cz + ndz }, true);
        nv.x = rx2 + m.w * ndz; nv.z = rz2 - m.w * ndx;
        this.relSp = Math.hypot(rx2, rz2);
      } else {
        const plat = this._platVel(ride);
        let rx = nv.x - plat.x, rz = nv.z - plat.z;
        const sp = Math.hypot(rx, rz);
        const s = SURF.turf;
        if (sp > 1e-6) {
          const dec = (s.a0 + s.a1 * sp) * DT;
          const f = Math.max(0, sp - dec) / sp;
          rx *= f; rz *= f;
        }
        nv.x = rx + plat.x; nv.z = rz + plat.z;
        this.relSp = Math.hypot(rx, rz);
      }
      b.setLinvel(nv, true);
    } else if (g) {
      const p = this.surf || {};
      const s = SURF[p.surf || 'turf'] || SURF.turf;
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
      if (p.surf === 'belt' && p.push) {
        const tx = p.push[0], tz = p.push[1];
        const bsp = Math.hypot(tx, tz) || 1;
        const dx = tx / bsp, dz = tz / bsp;
        const along = nv.x * dx + nv.z * dz;
        const k = Math.min(1, (p.beltGain ?? 7) * DT);
        const na = along + (bsp - along) * k;
        nv.x += (na - along) * dx; nv.z += (na - along) * dz;
      }
      if (p.surf === 'bounce') {
        if (!this.padLatch && p.kick) {
          this.padLatch = true;
          const k = p.kick;
          const sp = Math.hypot(nv.x, nv.z);
          const base = Math.hypot(k.x, k.z) || 1;
          const launch = base + sp * (k.carry ?? 0.4);
          nv.x = k.x / base * launch;
          nv.z = k.z / base * launch;
          nv.y = (k.y || 0) + sp * (k.yup ?? 0.1);
        }
      } else this.padLatch = false;
      b.setLinvel(nv, true);
    } else if (wind) {
      nv.x += wind.x * DT;
      nv.z += wind.z * DT;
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
    // Rest uses speed relative to a ferry, so a ball can sit on the deck and ride.
    const restSp = this.rideId ? (this.relSp ?? sp) : sp;
    if (restSp < REST_V && this.grounded) {
      if (++this.restCount >= REST_TICKS) {
        if (this.rideId) {
          const pose = kinPose(this.rideId, this.clock * DT);
          this.stick = { k: this.rideId, dx: pos.x - pose.pos.x, dy: pos.y - pose.pos.y, dz: pos.z - pose.pos.z };
        } else this.stick = null;
        return this._finish('miss-rest', 'rest');
      }
    } else this.restCount = 0;
    if (this.shotTicks > MAX_TICKS) return this._finish('miss-rest', 'timeout');
  }

  _finish(outcome, reason) {
    this.state = 'done'; this.outcome = outcome; this.reason = reason;
    const t = this.ballBody.translation(), v = this.ballBody.linvel();
    this.finalPos = { x: t.x, y: t.y, z: t.z }; this.finalVel = { x: v.x, y: v.y, z: v.z };
    if (reason === 'rest') this.shotOrigin = { x: t.x, y: t.y - BALL_R, z: t.z };
    this.ballBody.setEnabled(false);
  }
  setClock(t) { this.clock = t; this._syncKin(t, true); }

  /** Where the next stroke is struck from. Defaults to the tee. */
  origin() { return this.shotOrigin || this.def.tee; }
  /** Park the ball for another stroke without rebuilding the world (the obstacle clock stays). */
  place(x, y, z) {
    const b = this.ballBody;
    b.setTranslation({ x, y: y + BALL_R + 0.002, z }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.setEnabled(false);
    this.shotOrigin = { x, y, z };
    this.state = 'aim'; this.outcome = null; this.reason = null;
    this.padLatch = false; this.rideId = null; this.restCount = 0; this.stick = null; this.onLoop = false;
  }
  /** Step the obstacle clock while the ball waits (aiming). A ferry lie keeps moving. */
  wait(ticks) {
    if (this.state === 'done') this.state = 'aim';
    for (let i = 0; i < ticks; i++) this.step();
  }
  _carryStick() {
    const pose = kinPose(this.stick.k, this.clock * DT);
    const p = { x: pose.pos.x + this.stick.dx, y: pose.pos.y + this.stick.dy, z: pose.pos.z + this.stick.dz };
    this.finalPos = p;
    this.ballBody.setTranslation(p, true);
    this.shotOrigin = { x: p.x, y: p.y - BALL_R, z: p.z };
  }
  /** Scripted vertical loop. Only holes that set def.loop use it. A full turn exits at the bottom, still moving forward. */
  _loopStep(b, pos, v) {
    const L = this.def.loop;
    if (!L) return false;
    const r = L.r;
    if (this.onLoop) {
      this.loopSpeed += GRAVITY * Math.sin(this.loopA) * DT;
      this.loopSpeed *= Math.max(0, 1 - 0.12 * DT);
      if (this.loopSpeed < (L.bail ?? 2.2) && this.loopA < Math.PI) {
        const ty = Math.sin(this.loopA), tz = -Math.cos(this.loopA);
        this.onLoop = false;
        b.setLinvel({ x: 0, y: ty * Math.max(0, this.loopSpeed), z: tz * Math.max(0, this.loopSpeed) }, true);
        return false;
      }
      this.loopA += (Math.max(0, this.loopSpeed) / r) * DT;
      if (this.loopA >= Math.PI * 2) {
        this.onLoop = false;
        b.setTranslation({ x: L.cx, y: L.y0 + BALL_R + 0.02, z: L.cz - r - 0.35 }, true);
        b.setLinvel({ x: 0, y: 0.4, z: -Math.max(3, this.loopSpeed) }, true);
        return true;
      }
      const a = this.loopA;
      b.setTranslation({ x: L.cx, y: L.cy - r * Math.cos(a), z: L.cz - r * Math.sin(a) }, true);
      b.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.grounded = true;
      return true;
    }
    const dx = pos.x - L.cx, dz = pos.z - L.cz, dy = pos.y - (L.y0 + BALL_R);
    if (Math.hypot(dx, dz) < 0.7 && Math.abs(dy) < 0.45 && v.z < -(L.min ?? 8) && Math.abs(v.x) < 2.2) {
      this.onLoop = true;
      this.loopA = 0.04;
      this.loopSpeed = Math.hypot(v.x, v.y, v.z);
      return true;
    }
    return false;
  }
  _platVel(k) {
    const t1 = this.clock * DT, t0 = (this.clock - 1) * DT;
    const a = kinPose(k, t1).pos, b = kinPose(k, t0).pos;
    return { x: (a.x - b.x) / DT, y: (a.y - b.y) / DT, z: (a.z - b.z) / DT };
  }

  /** Launch the one shot. yaw 0 = toward -Z, positive = toward +X. */
  shoot(yaw, power, origin) {
    const t = origin || this.shotOrigin || this.def.tee;
    const b = this.ballBody;
    b.setEnabled(true);
    b.setTranslation({ x: t.x, y: t.y + BALL_R + 0.002, z: t.z }, true);
    const sp = VMAX * Math.max(0, Math.min(1, power));
    const d = headingDir(yaw);
    b.setLinvel({ x: d[0] * sp, y: 0, z: d[1] * sp }, true);
    this.state = 'rolling'; this.shotTicks = 0; this.restCount = 0; this.prevV = { x: d[0] * sp, y: 0, z: d[1] * sp };
    this.bounces = []; this.lastHit = null; this.padLatch = false; this.rideId = null; this.stick = null; this.onLoop = false;
    this.shotOrigin = { x: t.x, y: t.y, z: t.z };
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
