// Course-building DSL with a local-frame transform stack. Pure data out (no three / rapier).
import { BALL_R } from './consts.js';

const rot2 = (x, z, th) => [x * Math.cos(th) + z * Math.sin(th), -x * Math.sin(th) + z * Math.cos(th)];

export class Builder {
  constructor(name) {
    this.def = { name, pieces: [], kins: [], water: [], decor: [], killY: -3, ringRadii: [0.8, 1.6, 2.5] };
    this.stack = [{ x: 0, z: 0, th: 0 }];
  }
  get T() { return this.stack[this.stack.length - 1]; }
  push(x = 0, z = 0, th = 0) { const T = this.T; const [wx, wz] = rot2(x, z, T.th); this.stack.push({ x: T.x + wx, z: T.z + wz, th: T.th + th }); return this; }
  pop() { this.stack.pop(); return this; }
  pt(x, z) { const T = this.T; const [wx, wz] = rot2(x, z, T.th); return [T.x + wx, T.z + wz]; }
  add(p) { this.def.pieces.push(p); return p; }

  /** Flat slab: centre (cx,cz) size w(x) × d(z), top surface at `top`. */
  slab(cx, cz, w, d, top, o = {}) {
    const [x, z] = this.pt(cx, cz);
    const overlay = o.overlay ?? !!(o.surf && o.surf !== 'turf');   // special surfaces sit 4 mm above the base slab (no seams)
    const t0 = overlay ? top + 0.001 : top; const thick = o.thick ?? (overlay ? 0.2 : 0.7);
    return this.add({ k: 'box', x, z, y: t0 - thick / 2, sx: w, sy: thick, sz: d, rot: this.T.th + (o.rot || 0), mat: o.mat || 'turf', surf: o.surf || 'turf', push: o.push ? this._vec(o.push) : undefined, rest: o.rest ?? 0.2, fric: o.fric, role: 'floor', stripe: o.stripe, bevel: overlay ? 0.02 : o.bevel, overlay });
  }
  _vec(v) { const [x, z] = rot2(v[0], v[1], this.T.th); return [x, z]; }
  /** Flat green patch (heightfield) with optional bowls {cx,cz,R,depth} in LOCAL coords of the patch centre offset. */
  hf(cx, cz, w, d, top, o = {}) {
    const [x, z] = this.pt(cx, cz);
    const bowls = (o.bowls || []).map(b => ({ cx: b.cx - cx, cz: b.cz - cz, R: b.R, depth: b.depth }));
    return this.add({ k: 'hf', x, y: top, z, w, d, bowls, tilt: o.tilt || null, rot: this.T.th, mat: o.mat || 'turf', surf: o.surf || 'turf', rest: 0.2, role: 'floor', groundSkirt: true });
  }
  /**
   * Bounce pad. `kick` is a world-ish launch in LOCAL axes: x,z horizontal base velocity, y upward.
   * A harder incoming shot adds `carry` of its speed along the launch and `yup` of it upward.
   */
  pad(cx, cz, w, d, top, kick, o = {}) {
    const [kx, kz] = this._vec([kick.x || 0, kick.z || 0]);
    const p = this.slab(cx, cz, w, d, top, { surf: 'bounce', mat: o.mat || 'boost', overlay: true });
    p.kick = { x: kx, z: kz, y: kick.y || 0, carry: kick.carry ?? 0.4, yup: kick.yup ?? 0.1 };
    return p;
  }
  /** Conveyor. push x,z is the belt velocity in local metres/second (not an acceleration). */
  belt(cx, cz, w, d, top, vx, vz, o = {}) {
    const [px, pz] = this._vec([vx, vz]);
    const p = this.slab(cx, cz, w, d, top, { surf: 'belt', mat: 'belt', overlay: true });
    p.push = [px, pz];
    p.beltGain = o.gain ?? 7;
    return p;
  }
  /**
   * Ferry: a kinematic deck the ball can ride. (cx,cz) is the local centre, `cy` is the deck centre height.
   * It shuttles along local (ax, az) with a sine period. `pitch` tips the deck (negative lowers local -Z).
   */
  platform(name, cx, cy, cz, w, d, ax, ay, az, period, o = {}) {
    const thick = o.thick ?? 0.24;
    const parts = [{ sx: w, sy: thick, sz: d, oy: 0, mat: o.mat || 'wood', bevel: 0.05, pitch: o.pitch || 0, rest: 0, fric: 0.15 }];
    const k = this.slider(name, parts, cx, cy, cz, ax, ay, az, period, o.phase || 0);
    k.ride = true;
    return k;
  }
  /** Rail between two local points. base = y of floor it stands on. */
  wall(x0, z0, x1, z1, base, o = {}) {
    const [ax, az] = this.pt(x0, z0), [bx, bz] = this.pt(x1, z1);
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    const h = o.h ?? 0.5, t = o.t ?? 0.3, ext = o.ext ?? t / 2;
    const L = len + (o.noExt ? 0 : ext * 2);
    const th = Math.atan2(-dz, dx);
    const p = this.add({ k: 'box', x: (ax + bx) / 2, z: (az + bz) / 2, y: base + h / 2 - (o.sink ?? 0), sx: L, sy: h + (o.sink ?? 0), sz: t, rot: th, mat: o.mat || 'wood', surf: 'turf', rest: o.rest ?? 0.7, fric: 0.02, wallish: true, role: 'rail', bevel: o.bevel ?? 0.07, hidden: o.hidden });
    return p;
  }
  /** Knobby wall: wall + row of rock knobs to scatter the ball. */
  bumpyWall(x0, z0, x1, z1, base, o = {}) {
    this.wall(x0, z0, x1, z1, base, { ...o, mat: o.mat || 'rock' });
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.round(len / 0.36));
    const nx = -(z1 - z0) / len, nz = (x1 - x0) / len; const side = o.side ?? 1; // inner face side
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      const lx = x0 + (x1 - x0) * f + nx * side * ((o.t ?? 0.3) / 2 + 0.01), lz = z0 + (z1 - z0) * f + nz * side * ((o.t ?? 0.3) / 2 + 0.01);
      const [x, z] = this.pt(lx, lz);
      this.add({ k: 'cyl', x, z, y: base + (o.h ?? 0.5) / 2, r: 0.1, h: o.h ?? 0.5, mat: 'rock', rest: 0.8, fric: 0.05, wallish: true, role: 'knob' });
    }
  }
  /** Rail outline of a local rectangle; omit sides with letters in `skip` (l r t b; t = -z side). */
  rails(x0, z0, x1, z1, base, o = {}) {
    const skip = o.skip || '';
    const t = o.t ?? 0.3;
    if (!skip.includes('l')) this.wall(x0, z0, x0, z1, base, o);
    if (!skip.includes('r')) this.wall(x1, z0, x1, z1, base, o);
    if (!skip.includes('t')) this.wall(x0, Math.min(z0, z1), x1, Math.min(z0, z1), base, { ...o, ext: 0 });
    if (!skip.includes('b')) this.wall(x0, Math.max(z0, z1), x1, Math.max(z0, z1), base, { ...o, ext: 0 });
  }
  bumper(x, z, base, r = 0.45, o = {}) {
    const [wx, wz] = this.pt(x, z); const h = o.h ?? 0.55;
    return this.add({ k: 'cyl', x: wx, z: wz, y: base + h / 2, r, h, mat: o.mat || 'rubber', rest: o.rest ?? 1.25, fric: 0.02, wallish: true, bouncy: true, role: 'bumper' });
  }
  /** Triangular reflector block: local XZ points. */
  prism(pts, base, o = {}) {
    return this.add({ k: 'prism', pts: pts.map(([x, z]) => this.pt(x, z)), y: base, h: o.h ?? 0.5, mat: o.mat || 'rock', rest: o.rest ?? 0.8, fric: 0.02, wallish: true, role: 'prism' });
  }
  /** Speed bump: horizontal half-buried capsule across the lane. */
  bump(cx, cz, len, top, o = {}) {
    const [x, z] = this.pt(cx, cz); const r = o.r ?? 0.25; const hb = o.h ?? 0.05;
    return this.add({ k: 'bump', x, z, y: top + hb - r, len, r, rot: this.T.th, mat: o.mat || 'bumpY', rest: 0.3, fric: 0.5, role: 'bump' });
  }
  /** Ramp from a profile along local -Z starting at (cx,cz) with start height y0. */
  ramp(cx, cz, y0, w, prof, o = {}) {
    const [x, z] = this.pt(cx, cz);
    // start 2 cm below the neighbouring slab so a (6 mm-sunk) ball never meets the ramp's start face
    const len = prof[prof.length - 1][0];
    prof = prof.map(([s, h]) => [s, +(h - 0.02 * Math.max(0, 1 - s / Math.min(len, 1.0))).toFixed(4)]);
    return this.add({ k: 'ramp', x, y: y0, z, rot: this.T.th, w, prof, mat: o.mat || 'turf', surf: o.surf || 'turf', rest: o.rest ?? 0.2, fric: o.fric, role: 'floor', depth: o.depth });
  }
  /** Decorative box without collider. */
  deco(p) { return this.add({ deco: true, ...p }); }
  water(x0, z0, x1, z1, y) {
    const a = this.pt(x0, z0), b = this.pt(x1, z1);
    this.def.water.push({ x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]), y });
  }
  /** Windmill across the lane (local -Z forward): blocks with a tunnel, lintel, tower decor and spinning sails. */
  windmill(zFront, base, o = {}) {
    const hw = o.halfW ?? 1.2, tun = (o.tunnel ?? 0.86) / 2, depth = 1.5, H = 1.7, w = o.w ?? 1.2, hubY = base + (o.hubY ?? 1.55), sailZ = zFront + (o.gap ?? 0.9);
    const mid = (hw + tun) / 2;
    this.wall(-hw, zFront - depth / 2, -tun, zFront - depth / 2, base, { h: H, t: depth, mat: 'white', noExt: true, bevel: 0.05 });
    this.wall(tun, zFront - depth / 2, hw, zFront - depth / 2, base, { h: H, t: depth, mat: 'white', noExt: true, bevel: 0.05 });
    // lintel over the tunnel
    const [lx, lz] = this.pt(0, zFront - depth / 2);
    this.add({ k: 'box', x: lx, z: lz, y: base + (0.8 + H) / 2, sx: tun * 2, sy: H - 0.8, sz: depth, rot: this.T.th, mat: 'red', surf: 'turf', rest: 0.5, fric: 0.02, wallish: true, role: 'rail', bevel: 0.04 });
    // tower & roof & door arch decor
    const toLocal = (x, z) => this.pt(x, z);
    const [tx, tz] = toLocal(0, zFront - depth / 2);
    this.def.decor.push({ k: 'box', x: tx, z: tz, y: base + H + 1.1, sx: hw * 2 - 0.3, sy: 2.2, sz: depth - 0.2, rot: this.T.th, mat: 'white' });
    this.def.decor.push({ k: 'cone', x: tx, z: tz, y: base + H + 2.2 + 0.8, r: hw * 1.05, h: 1.6, rot: this.T.th + Math.PI / 4, mat: 'red' });
    const arms = [];
    for (let i = 0; i < 4; i++) {
      const ph = i * Math.PI / 2, c = Math.cos(ph), s = Math.sin(ph);
      arms.push({ sx: 1.5, sy: 0.12, sz: 0.14, ox: c * 0.78, oy: s * 0.78, roll: ph, mat: 'woodPlain' });
      const off = 0.3, dd = 1.0;   // sail panel offset sideways from the beam
      arms.push({ sx: 0.95, sy: 0.5, sz: 0.1, ox: c * dd - s * off, oy: s * dd + c * off, roll: ph, mat: 'red' });
    }
    const [cx, cz] = this.pt(0, sailZ);
    const k = this.kin({ name: 'windmill', parts: arms, hub: { r: 0.14, len: 0.5, z: -0.15 }, motion: { type: 'spin', cx, cy: hubY, cz, axis: 'z', w: o.omega ?? 1.2, phase: o.phase ?? 0, baseYaw: this.T.th } });
    // axle visual: decor cylinder from sails to tower
    return k;
  }
  /** Sliding obstacle: box parts moving along a local vector. */
  slider(name, parts, cx, cy, cz, ax, ay, az, period, phase = 0) {
    const [wx, wz] = this.pt(cx, cz); const [dx, dz] = this._vec([ax, az]);
    return this.kin({ name, parts, motion: { type: 'slide', cx: wx, cy, cz: wz, ax: dx, ay, az: dz, period, phase, baseYaw: this.T.th } });
  }
  /** Spinning disc the ball can ride. omega is radians per second around world Y. */
  turntable(name, cx, cy, cz, radius, omega) {
    const [wx, wz] = this.pt(cx, cz);
    const k = this.kin({
      name,
      ride: true,
      loose: true,
      parts: [{ k: 'cyl', r: radius, sy: 0.16, oy: 0, mat: 'wood', bevel: 0 }],
      motion: { type: 'spin', cx: wx, cy, cz: wz, axis: 'y', w: omega, phase: 0, baseYaw: this.T.th },
    });
    return k;
  }
  spinner(name, parts, cx, cy, cz, w, phase = 0) {
    const [wx, wz] = this.pt(cx, cz);
    return this.kin({ name, parts, motion: { type: 'spin', cx: wx, cy, cz: wz, axis: 'y', w, phase, baseYaw: this.T.th } });
  }
  kin(k) { k.parts.forEach(p => p.rot = p.rot || 0); this.def.kins.push(k); return k; }
  /** Candidate gathering spots. Local x,z. Not colliders — data for a later feature. */
  spots(list) {
    if (!this.def.nodes) this.def.nodes = [];
    for (const s of list) {
      const [x, z] = this.pt(s.x, s.z);
      const node = { x: +x.toFixed(3), z: +z.toFixed(3), zone: s.zone, radius: s.radius ?? 0.6 };
      if (s.ride) node.ride = { name: s.ride.name, lx: s.ride.lx, lz: s.ride.lz };
      this.def.nodes.push(node);
    }
    return this;
  }
  tee(x, y, z, camYaw) { const [wx, wz] = this.pt(x, z); this.def.tee = { x: wx, y, z: wz }; this.def.camYaw = camYaw ?? -this.T.th; }
  cup(x, y, z) { const [wx, wz] = this.pt(x, z); this.def.cup = { x: wx, y, z: wz }; }
  done(meta) { Object.assign(this.def, meta); return this.def; }
}

/** Profile helper: angle ramps linearly a0→a1 (degrees) over length len. */
export function curveProfile(len, a0, a1, n = 16, h0 = 0) {
  const out = [[0, h0]]; let s = 0, h = h0; const ds = len / n;
  for (let i = 1; i <= n; i++) {
    const ang = (a0 + (a1 - a0) * ((i - 0.5) / n)) * Math.PI / 180;
    s += ds; h += Math.tan(ang) * ds; out.push([+s.toFixed(4), +h.toFixed(4)]);
  }
  return out;
}
