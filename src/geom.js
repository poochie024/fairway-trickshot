// Pure-math geometry helpers shared by physics and rendering.
export function headingDir(yaw) { return [Math.sin(yaw), -Math.cos(yaw)]; }

/**
 * CSS degrees for a right-pointing glyph (→) so it points with `wind`.
 * `right` and `up` are the camera's world axes. CSS Y grows downward, so the
 * camera-up component is negated. 0° points screen-right, -90° points screen-up.
 */
export function windArrowDegrees(right, up, wind) {
  const wx = wind.x || 0, wy = wind.y || 0, wz = wind.z || 0;
  const x = wx * right.x + wy * right.y + wz * right.z;
  const y = wx * up.x + wy * up.y + wz * up.z;
  return Math.atan2(-y, x) * 180 / Math.PI;
}
export function yawTo(fromX, fromZ, toX, toZ) { return Math.atan2(toX - fromX, -(toZ - fromZ)); }

/** Ramp: profile [[s,h],...] along local -Z (s = distance forward), width w. Local origin = start, y = base height. */
export function rampMesh(p) {
  const prof = p.prof, hw = p.w / 2, depth = p.depth ?? 0.5;
  const pos = [], idx = [], uv = [];
  const n = prof.length;
  // top surface: two verts per profile point
  for (let i = 0; i < n; i++) {
    const [s, h] = prof[i];
    pos.push(-hw, h, -s, hw, h, -s);
    uv.push(0, s, p.w, s);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, c, b, b, c, d); // CCW seen from above (+Y)
  }
  // underside + sides: simple closed solid
  const base = pos.length / 3;
  const bottom = Math.min(...prof.map(q => q[1])) - depth;
  for (let i = 0; i < n; i++) { const [s] = prof[i]; pos.push(-hw, bottom, -s, hw, bottom, -s); uv.push(0, s, p.w, s); }
  for (let i = 0; i < n - 1; i++) {
    const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, b, c, b, d, c);
  }
  for (let i = 0; i < n - 1; i++) {
    // left side (x=-hw): top verts i*2, bottom base+i*2
    const t0 = i * 2, t1 = (i + 1) * 2, b0 = base + i * 2, b1 = base + (i + 1) * 2;
    idx.push(t0, b0, t1, t1, b0, b1);
    // right side (x=+hw)
    const r0 = t0 + 1, r1 = t1 + 1, rb0 = b0 + 1, rb1 = b1 + 1;
    idx.push(r0, r1, rb0, r1, rb1, rb0);
  }
  // end caps
  idx.push(0, 1, base, 1, base + 1, base);
  const e = (n - 1) * 2;
  idx.push(e, base + (n - 1) * 2, e + 1, e + 1, base + (n - 1) * 2, base + (n - 1) * 2 + 1);
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } // flip winding: outward-facing
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx), uvs: new Float32Array(uv) };
}

/** World xz of a gather node riding a moving part. `ride` is { name, lx, lz } in the part's local frame. */
export function ridingPoint(motion, ride, t) {
  if (!motion || !ride) return null;
  if (motion.type === 'spin') {
    const ang = (motion.phase || 0) + motion.w * t;
    const c = Math.cos(ang), s = Math.sin(ang);
    return { x: motion.cx + ride.lx * c + ride.lz * s, z: motion.cz - ride.lx * s + ride.lz * c };
  }
  if (motion.type === 'slide') {
    const u = Math.sin((motion.phase || 0) + (2 * Math.PI * t) / motion.period);
    return { x: motion.cx + motion.ax * u + (ride.lx || 0), z: motion.cz + motion.az * u + (ride.lz || 0) };
  }
  return { x: motion.cx + (ride.lx || 0), z: motion.cz + (ride.lz || 0) };
}

/** Pose of a kinematic obstacle at time t (seconds). */
export function kinPose(k, t) {
  const m = k.motion;
  if (m.type === 'spin') {
    const ang = (m.phase || 0) + m.w * t;
    const h = ang / 2, s = Math.sin(h), c = Math.cos(h);
    const q = m.axis === 'y' ? { x: 0, y: s, z: 0, w: c } : m.axis === 'x' ? { x: s, y: 0, z: 0, w: c } : { x: 0, y: 0, z: s, w: c };
    // rot about local axis, composed after base yaw
    const by = m.baseYaw || 0; const bs = Math.sin(by / 2), bc = Math.cos(by / 2);
    // q_total = qBase * qSpin
    const a = { x: 0, y: bs, z: 0, w: bc };
    const r = {
      x: a.w * q.x + a.x * q.w + a.y * q.z - a.z * q.y,
      y: a.w * q.y - a.x * q.z + a.y * q.w + a.z * q.x,
      z: a.w * q.z + a.x * q.y - a.y * q.x + a.z * q.w,
      w: a.w * q.w - a.x * q.x - a.y * q.y - a.z * q.z,
    };
    return { pos: { x: m.cx, y: m.cy, z: m.cz }, quat: r, ang };
  }
  if (m.type === 'slide') {
    const u = Math.sin((m.phase || 0) + (2 * Math.PI * t) / m.period);
    const by = m.baseYaw || 0;
    return { pos: { x: m.cx + m.ax * u, y: m.cy + m.ay * u, z: m.cz + m.az * u }, quat: { x: 0, y: Math.sin(by / 2), z: 0, w: Math.cos(by / 2) }, u };
  }
  return { pos: { x: m.cx, y: m.cy, z: m.cz }, quat: { x: 0, y: 0, z: 0, w: 1 } };
}

/** Heightfield patch (flat with optional smooth bowls). Local space: x in [-w/2,w/2], z in [-d/2,d/2], y = height offset. */
/** Local height of a green. `tilt` is {ax, az}: metres of rise per metre of local x / z. */
export function bowlHeight(bowls, x, z, tilt) {
  let h = 0;
  if (tilt) h += (tilt.ax || 0) * x + (tilt.az || 0) * z;
  for (const b of bowls) { const r = Math.hypot(x - b.cx, z - b.cz) / b.R; if (r < 1) { const q = 1 - r * r; h -= b.depth * q * q; } }
  return h;
}
export function hfMesh(p, cell = 0.2) {
  const nx = Math.max(2, Math.round(p.w / cell)), nz = Math.max(2, Math.round(p.d / cell));
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3), uv = new Float32Array((nx + 1) * (nz + 1) * 2), idx = new Uint32Array(nx * nz * 6);
  let k = 0;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = -p.w / 2 + p.w * i / nx, z = -p.d / 2 + p.d * j / nz;
    pos[k * 3] = x; pos[k * 3 + 1] = bowlHeight(p.bowls, x, z, p.tilt); pos[k * 3 + 2] = z; uv[k * 2] = x; uv[k * 2 + 1] = z; k++;
  }
  let t = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + (nx + 1), d = c + 1;
    idx[t++] = a; idx[t++] = c; idx[t++] = b; idx[t++] = b; idx[t++] = c; idx[t++] = d;   // CCW seen from +Y
  }
  return { positions: pos, indices: idx, uvs: uv };
}
