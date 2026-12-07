import * as THREE from 'three';
import { rampMesh, hfMesh, bowlHeight, kinPose, ridingPoint } from './geom.js';
import { billboardTexture } from './materials.js';
import { BALL_R } from './consts.js';

function bevelBoxGeo(w, h, d, b) {
  b = Math.max(0.004, Math.min(b, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002));
  const x = (w - 2 * b) / 2, y = (d - 2 * b) / 2;
  const s = new THREE.Shape(); s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: h - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 1, steps: 1 });
  g.translate(0, 0, -(h - 2 * b) / 2); g.rotateX(-Math.PI / 2);
  return g;
}
function mulberry(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function noise2(x, z) { // cheap smooth value-ish noise
  return Math.sin(x * 1.7 + Math.sin(z * 1.3) * 1.5) * 0.5 + Math.sin(z * 2.1 - x * 0.9) * 0.3 + Math.sin((x + z) * 0.7) * 0.2;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function mergeGeos(list) {
  let vc = 0, ic = 0; for (const g of list) { vc += g.attributes.position.count; ic += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3), uv = new Float32Array(vc * 2), idx = new Uint32Array(ic);
  let vo = 0, io = 0;
  for (const g of list) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, vo * 3); nor.set(g.attributes.normal.array, vo * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array, vo * 2);
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.array[i] + vo; else for (let i = 0; i < n; i++) idx[io++] = vo + i;
    vo += n;
  }
  const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); m.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); m.setIndex(new THREE.BufferAttribute(idx, 1)); return m;
}

export function makeLights(scene) {
  const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x4a6a3a, 0.55); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  const c = sun.shadow.camera; c.left = -16; c.right = 16; c.top = 16; c.bottom = -16; c.near = 1; c.far = 80;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  scene.add(sun); scene.add(sun.target);
  sun.userData.dir = new THREE.Vector3(-0.45, 0.8, 0.4).normalize();
  return { hemi, sun };
}
export function followSun(sun, p) {
  const d = sun.userData.dir; const step = 32 / sun.shadow.mapSize.x; // snap to texels to avoid shimmering
  const tx = Math.round(p.x / step) * step, tz = Math.round(p.z / step) * step;
  sun.target.position.set(tx, p.y, tz); sun.position.set(tx + d.x * 40, p.y + d.y * 40, tz + d.z * 40); sun.target.updateMatrixWorld();
}

export function makeBall(M) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 40, 28), M.ball); m.castShadow = true;
  g.add(m);
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.16, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  blob.rotation.x = -Math.PI / 2; blob.renderOrder = 2;
  return { group: g, mesh: m, blob };
}

export function buildView(def, M, scene, opts = {}) {
  const root = new THREE.Group(); scene.add(root);
  const upd = [];
  const kinMeshes = [];
  const owned = [];   // geometries to dispose
  const track = (g) => { owned.push(g); return g; };
  const floorTops = []; const footprints = [];
  let minTop = Infinity;
  for (const p of def.pieces) if (p.role === 'floor') { const top = p.k === 'box' ? p.y + p.sy / 2 : p.y; minTop = Math.min(minTop, top); }
  const hasWater = def.water.length > 0;
  const groundY = def.groundY ?? (hasWater ? def.water[0].y - 1.0 : minTop - 1.4);
  def._groundY = groundY;

  const matFor = (p) => {
    if (p.surf === 'sand') return M.sand; if (p.surf === 'ice') return M.ice; if (p.surf === 'current') return M.river(p.push);
    if (p.surf === 'boost') return M.boost;
    return M[p.mat] || M.turf;
  };

  for (const p of def.pieces) {
    let mesh;
    if (p.hidden && p.k === 'box') { if (p.role === 'floor') footprints.push({ x: p.x, z: p.z, rot: p.rot || 0, hx: p.sx / 2, hz: p.sz / 2 }); continue; }
    if (p.k === 'box') {
      const geo = track(bevelBoxGeo(p.sx, p.sy, p.sz, p.bevel ?? (p.role === 'floor' ? 0.05 : 0.07)));
      mesh = new THREE.Mesh(geo, p.role === 'floor' ? matFor(p) : (M[p.mat] || M.wood));
      mesh.position.set(p.x, p.y, p.z); mesh.rotation.order = 'YXZ'; mesh.rotation.set(p.pitch || 0, p.rot || 0, 0);
      mesh.castShadow = p.role !== 'floor' || p.sy > 0.2; mesh.receiveShadow = true;
      if (p.role === 'floor') {
        const c = Math.cos(p.rot || 0), s = Math.sin(p.rot || 0); const hx = p.sx / 2, hz = p.sz / 2;
        footprints.push({ x: p.x, z: p.z, rot: p.rot || 0, hx, hz });
        const top = p.y + p.sy / 2, bottom = p.y - p.sy / 2;
        if (!p.pitch && !p.overlay && bottom > groundY + 0.05) { // plinth down to the ground
          const sk = new THREE.Mesh(track(bevelBoxGeo(p.sx - 0.06, bottom - groundY + 0.1, p.sz - 0.06, 0.03)), M.rockSkirt);
          sk.position.set(p.x, groundY + (bottom - groundY + 0.1) / 2 - 0.02, p.z); sk.rotation.y = p.rot || 0; sk.castShadow = true; sk.receiveShadow = true; root.add(sk);
        }
        if (p.surf === 'boost') {
          const ar = new THREE.Mesh(track(new THREE.PlaneGeometry(p.sx * 0.6, p.sz * 0.6)), new THREE.MeshBasicMaterial({ map: M.arrowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
          ar.rotation.x = -Math.PI / 2; ar.rotation.z = Math.atan2(-p.push[0], -p.push[1]); ar.position.set(p.x, top + 0.004, p.z); root.add(ar);
        }
        if (p.surf === 'belt' && p.push) {
          const ang = Math.atan2(p.push[0], p.push[1]);
          const mat = new THREE.MeshBasicMaterial({ map: M.arrowTex, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
          const ar = new THREE.Mesh(track(new THREE.PlaneGeometry(Math.min(p.sx, 1.4), Math.min(p.sz, 1.1))), mat);
          ar.rotation.x = -Math.PI / 2; ar.rotation.z = -ang; ar.position.set(p.x, top + 0.02, p.z); root.add(ar);
          upd.push((t) => { const dirx = p.push[0], dirz = p.push[1], L = Math.hypot(dirx, dirz) || 1; ar.position.x = p.x + (dirx / L) * ((t * 0.8) % 0.7); ar.position.z = p.z + (dirz / L) * ((t * 0.8) % 0.7); });
        }
        if (p.surf === 'bounce') {
          const pad = new THREE.Mesh(track(new THREE.CircleGeometry(Math.min(p.sx, p.sz) * 0.28, 20)), new THREE.MeshBasicMaterial({ color: 0xfff6c2, transparent: true, opacity: 0.85, depthWrite: false }));
          pad.rotation.x = -Math.PI / 2; pad.position.set(p.x, top + 0.02, p.z); root.add(pad);
        }
      }
    } else if (p.k === 'hf') {
      const m = hfMesh(p); const g = track(new THREE.BufferGeometry());
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3)); g.setAttribute('uv', new THREE.BufferAttribute(m.uvs, 2)); g.setIndex(new THREE.BufferAttribute(m.indices, 1)); g.computeVertexNormals();
      mesh = new THREE.Mesh(g, matFor(p)); mesh.position.set(p.x, p.y, p.z); mesh.rotation.y = p.rot || 0; mesh.receiveShadow = true; mesh.castShadow = false;
      footprints.push({ x: p.x, z: p.z, rot: p.rot || 0, hx: p.w / 2, hz: p.d / 2 });
      // perimeter skirt (4 thin walls) down to the ground
      const hgt = p.y - 0.03 - groundY; const c = Math.cos(p.rot || 0), s = Math.sin(p.rot || 0);
      for (const [lx, lz, sx, sz] of [[0, -p.d / 2 + 0.15, p.w, 0.3], [0, p.d / 2 - 0.15, p.w, 0.3], [-p.w / 2 + 0.15, 0, 0.3, p.d - 0.6], [p.w / 2 - 0.15, 0, 0.3, p.d - 0.6]]) {
        const sk = new THREE.Mesh(track(bevelBoxGeo(sx, hgt, sz, 0.03)), M.rockSkirt);
        sk.position.set(p.x + lx * c + lz * s, groundY + hgt / 2 - 0.02, p.z - lx * s + lz * c); sk.rotation.y = p.rot || 0; sk.castShadow = true; sk.receiveShadow = true; root.add(sk);
      }
    } else if (p.k === 'cyl') {
      if (p.role === 'bumper') {
        mesh = new THREE.Group();
        const body = new THREE.Mesh(track(new THREE.CylinderGeometry(p.r, p.r * 1.06, p.h, 40)), M.rubber); body.castShadow = true;
        const cap = new THREE.Mesh(track(new THREE.CylinderGeometry(p.r * 0.72, p.r * 0.8, 0.06, 32)), M.red); cap.position.y = p.h / 2 + 0.02; cap.castShadow = true;
        const ring = new THREE.Mesh(track(new THREE.TorusGeometry(p.r * 0.98, 0.035, 10, 40)), M.white); ring.rotation.x = Math.PI / 2; ring.position.y = p.h * 0.25;
        mesh.add(body, cap, ring);
      } else {
        mesh = new THREE.Mesh(track(new THREE.CylinderGeometry(p.r * 0.8, p.r, p.h, 14)), M.rock); mesh.castShadow = true;
      }
      mesh.position.set(p.x, p.y, p.z); mesh.receiveShadow = true;
    } else if (p.k === 'prism') {
      const s = new THREE.Shape(); p.pts.forEach(([x, z], i) => i ? s.lineTo(x, -z) : s.moveTo(x, -z));
      const geo = track(new THREE.ExtrudeGeometry(s, { depth: p.h - 0.08, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2, steps: 1 }));
      geo.rotateX(-Math.PI / 2); // shape y -> -z so use -z above; extrude z -> +y
      mesh = new THREE.Mesh(geo, M[p.mat] || M.rock); mesh.position.y = p.y + 0.04; mesh.castShadow = true; mesh.receiveShadow = true;
    } else if (p.k === 'bump') {
      mesh = new THREE.Mesh(track(new THREE.CylinderGeometry(p.r, p.r, p.len, 32)), M[p.mat] || M.bumpY);
      mesh.rotation.order = 'YXZ'; mesh.rotation.set(0, p.rot || 0, Math.PI / 2); mesh.position.set(p.x, p.y, p.z); mesh.castShadow = true; mesh.receiveShadow = true;
    } else if (p.k === 'ramp') {
      const m = rampMesh(p); const n = p.prof.length;
      const topCount = (n - 1) * 6;
      const tg = track(new THREE.BufferGeometry());
      tg.setAttribute('position', new THREE.BufferAttribute(m.positions.slice(0, n * 2 * 3), 3));
      tg.setAttribute('uv', new THREE.BufferAttribute(m.uvs.slice(0, n * 2 * 2), 2));
      tg.setIndex(new THREE.BufferAttribute(m.indices.slice(0, topCount), 1)); tg.computeVertexNormals();
      const sg0 = new THREE.BufferGeometry(); sg0.setAttribute('position', new THREE.BufferAttribute(m.positions, 3)); sg0.setAttribute('uv', new THREE.BufferAttribute(m.uvs, 2));
      sg0.setIndex(new THREE.BufferAttribute(m.indices.slice(topCount), 1));
      const sg = track(sg0.toNonIndexed()); sg.computeVertexNormals();
      mesh = new THREE.Group();
      const top = new THREE.Mesh(tg, matFor(p)); top.castShadow = true; top.receiveShadow = true;
      const side = new THREE.Mesh(sg, M.rock); side.castShadow = true; side.receiveShadow = true;
      mesh.add(top, side);
      mesh.position.set(p.x, p.y, p.z); mesh.rotation.y = p.rot || 0;
      const c = Math.cos(p.rot || 0), s = Math.sin(p.rot || 0), len = p.prof[n - 1][0];
      // footprint centre along -Z local
      const lx = 0, lz = -len / 2; footprints.push({ x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c, rot: p.rot || 0, hx: p.w / 2, hz: len / 2 });
    }
    if (mesh) root.add(mesh);
  }

  // kinematic obstacles
  for (const k of def.kins) {
    const g = new THREE.Group();
    for (const part of k.parts) {
      const geo = part.k === 'cyl'
        ? track(new THREE.CylinderGeometry(part.r, part.r, part.sy || 0.16, 32))
        : track(bevelBoxGeo(part.sx, part.sy, part.sz, part.bevel ?? 0.05));
      const mm = new THREE.Mesh(geo, M[part.mat] || M.red); mm.position.set(part.ox || 0, part.oy || 0, part.oz || 0);
      mm.rotation.order = 'YXZ'; mm.rotation.set(part.pitch || 0, part.rot || 0, part.roll || 0);
      mm.castShadow = true; mm.receiveShadow = true; g.add(mm);
    }
    if (k.hub) { const hub = new THREE.Mesh(track(new THREE.CylinderGeometry(k.hub.r, k.hub.r, k.hub.len, 24)), M.metal); hub.rotation.x = Math.PI / 2; hub.position.z = k.hub.z || 0; hub.castShadow = true; g.add(hub); }
    root.add(g); kinMeshes.push(g);
  }
  // static decor on the course (windmill body, arches, signs...)
  for (const d of def.decor) {
    let mesh;
    if (d.k === 'box') { mesh = new THREE.Mesh(track(bevelBoxGeo(d.sx, d.sy, d.sz, d.bevel ?? 0.06)), M[d.mat] || M.white); mesh.position.set(d.x, d.y, d.z); mesh.rotation.y = d.rot || 0; }
    else if (d.k === 'cone') { mesh = new THREE.Mesh(track(new THREE.ConeGeometry(d.r, d.h, 24)), M[d.mat] || M.red); mesh.position.set(d.x, d.y, d.z); mesh.rotation.y = d.rot || 0; }
    else if (d.k === 'cyl') { mesh = new THREE.Mesh(track(new THREE.CylinderGeometry(d.r1 ?? d.r, d.r, d.h, 28)), M[d.mat] || M.white); mesh.position.set(d.x, d.y, d.z); if (d.rx) mesh.rotation.x = d.rx; if (d.rz) mesh.rotation.z = d.rz; mesh.rotation.y = d.rot || 0; }
    else if (d.k === 'tube') { // translucent pipe
      mesh = new THREE.Mesh(track(new THREE.CylinderGeometry(d.r, d.r, d.len, 36, 1, true)), M.pipe); mesh.position.set(d.x, d.y, d.z); mesh.rotation.order = 'YXZ'; mesh.rotation.set(d.pitch || 0, d.rot || 0, 0); mesh.rotateX(Math.PI / 2);
    }
    if (mesh) { mesh.castShadow = d.shadow !== false; mesh.receiveShadow = true; root.add(mesh); }
  }

  if (def.loop) {
    const L = def.loop;
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(L.r, 0.28, 10, 28)), M.metal);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(L.cx, L.cy, L.cz);
    ring.castShadow = true;
    root.add(ring);
  }

  if (def.wind && def.tee) {
    const w = def.wind;
    const yaw = def.camYaw || 0;
    const wx = def.tee.x + Math.cos(yaw) * 3.3, wz = def.tee.z + Math.sin(yaw) * 3.3;
    const sock = new THREE.Group();
    const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.06, 0.08, 2.4, 10)), M.wood);
    pole.position.y = 1.2; pole.castShadow = true; sock.add(pole);
    const cap = new THREE.Mesh(track(new THREE.SphereGeometry(0.1, 10, 8)), M.red); cap.position.y = 2.45; sock.add(cap);
    const cloth = new THREE.Mesh(track(new THREE.ConeGeometry(0.28, 1.15, 12)), M.red);
    cloth.rotation.order = 'YXZ'; cloth.rotation.z = Math.PI / 2; cloth.position.set(0.7, 2.15, 0); cloth.castShadow = true; sock.add(cloth);
    sock.position.set(wx, (def.tee.y || 0), wz);
    const baseYaw = Math.atan2(-w.z, w.x);
    sock.rotation.y = baseYaw;
    root.add(sock);
    upd.push((t) => { sock.rotation.y = baseYaw + Math.sin(t * 2.4) * 0.08; cloth.rotation.z = Math.PI / 2 + Math.sin(t * 5.5) * 0.15; });
  }

  // water surfaces
  const waterMeshes = [];
  for (const w of def.water) {
    const ex = 22; const geo = track(new THREE.PlaneGeometry(w.x1 - w.x0 + ex * 2, w.z1 - w.z0 + ex * 2));
    const m = new THREE.Mesh(geo, M.water); m.rotation.x = -Math.PI / 2; m.position.set((w.x0 + w.x1) / 2, w.y - 0.15, (w.z0 + w.z1) / 2);
    m.receiveShadow = true; root.add(m); waterMeshes.push(m);
  }

  // cup, rings, flag
  // The capture point (def.cup.y) sits at the bottom of a heightfield bowl. A solid
  // floor slab can cover that bowl — physics still captures there, but the rim and
  // hole would be drawn under the turf. Sit the marker on the highest floor instead.
  const floorTopAt = (x, z) => {
    let y = -Infinity;
    for (const p of def.pieces) {
      if (p.role !== 'floor' || p.hidden || p.pitch) continue;
      const c = Math.cos(p.rot || 0), s = Math.sin(p.rot || 0);
      const dx = x - p.x, dz = z - p.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      let top = null;
      if (p.k === 'box') {
        if (Math.abs(lx) <= p.sx / 2 + 1e-4 && Math.abs(lz) <= p.sz / 2 + 1e-4) top = p.y + p.sy / 2;
      } else if (p.k === 'hf') {
        if (Math.abs(lx) <= p.w / 2 + 1e-4 && Math.abs(lz) <= p.d / 2 + 1e-4) top = p.y + bowlHeight(p.bowls, lx, lz, p.tilt);
      }
      if (top != null && top > y) y = top;
    }
    return y;
  };
  const coverY = floorTopAt(def.cup.x, def.cup.z);
  const cupVisY = coverY > def.cup.y + 0.008 ? coverY : def.cup.y;
  const cupBuried = cupVisY > def.cup.y + 0.008;
  const cupG = new THREE.Group(); cupG.position.set(def.cup.x, cupVisY, def.cup.z); root.add(cupG);
  const rr = def.ringRadii;
  const ringTex = M.makeRingTexture(rr);
  const ringGeo = track(new THREE.PlaneGeometry(rr[2] * 2 + 0.1, rr[2] * 2 + 0.1, 40, 40)); ringGeo.rotateX(-Math.PI / 2);
  { // drape the decal over a bowl if the cup sits in one that is not covered by a slab
    const hfp = !cupBuried && (def.pieces.find(q => q.k === 'hf' && q.bowls.length && Math.abs(q.x + q.bowls[0].cx - def.cup.x) < 1.5 && Math.abs(q.z + q.bowls[0].cz - def.cup.z) < 1.5) || def.pieces.find(q => q.k === 'hf' && q.bowls.length));
    if (hfp) {
      const pa = ringGeo.attributes.position, c = Math.cos(hfp.rot || 0), s = Math.sin(hfp.rot || 0);
      const base = bowlHeight(hfp.bowls, (def.cup.x - hfp.x) * c - (def.cup.z - hfp.z) * s, (def.cup.x - hfp.x) * s + (def.cup.z - hfp.z) * c, hfp.tilt);
      for (let i = 0; i < pa.count; i++) {
        const wx = def.cup.x + pa.getX(i), wz = def.cup.z + pa.getZ(i);
        const lx = (wx - hfp.x) * c - (wz - hfp.z) * s, lz = (wx - hfp.x) * s + (wz - hfp.z) * c;
        if (Math.abs(lx) < hfp.w / 2 + 1 && Math.abs(lz) < hfp.d / 2 + 1) pa.setY(i, bowlHeight(hfp.bowls, lx, lz, hfp.tilt) - base);
      }
    }
  }
  const rings = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  rings.position.y = 0.012; rings.renderOrder = 1; cupG.add(rings);
  const hole = new THREE.Mesh(track(new THREE.CircleGeometry(0.27, 40)), new THREE.MeshBasicMaterial({ color: 0x050403, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  const cupK = (def.capR ?? 0.27) / 0.27; hole.scale.set(cupK, cupK, 1); hole.rotation.x = -Math.PI / 2; hole.position.y = 0.016; hole.renderOrder = 3; cupG.add(hole);
  const rim = new THREE.Mesh(track(new THREE.TorusGeometry(0.285, 0.026, 12, 48)), M.metal); rim.rotation.x = Math.PI / 2; rim.position.y = 0.018; rim.scale.set(cupK, cupK, 1); rim.castShadow = true; cupG.add(rim);
  const glow = new THREE.Mesh(track(new THREE.RingGeometry(0.28, 0.5, 48)), new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = 0.03; glow.renderOrder = 4; cupG.add(glow);
  const flagG = new THREE.Group(); cupG.add(flagG);
  const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.014, 0.014, 1.5, 8)), M.white); pole.position.y = 0.75; pole.castShadow = true; flagG.add(pole);
  const fgeo = track(new THREE.PlaneGeometry(0.55, 0.34, 14, 4)); fgeo.translate(0.275, 0, 0);
  const fbase = fgeo.attributes.position.array.slice();
  const flag = new THREE.Mesh(fgeo, new THREE.MeshStandardMaterial({ map: M.flagTex, side: THREE.DoubleSide, roughness: 0.8 })); flag.position.set(0.012, 1.3, 0); flag.castShadow = true; flagG.add(flag);
  const tip = new THREE.Mesh(track(new THREE.SphereGeometry(0.03, 10, 8)), M.metal); tip.position.y = 1.5; flagG.add(tip);
  flagG.rotation.y = Math.atan2(def.tee.x - def.cup.x, -(def.tee.z - def.cup.z)) + 0.0; // flag faces toward the tee side
  const cup = { group: cupG, glow, flagG, popT: -1, glowT: -1 };
  upd.push((t, dt) => {
    const a = fgeo.attributes.position;
    const amp = 0.05 + (cup.popT >= 0 ? 0.12 : 0);
    for (let i = 0; i < a.count; i++) { const x = fbase[i * 3]; a.array[i * 3 + 2] = Math.sin(x * 9 - t * 6) * amp * (x / 0.55); a.array[i * 3 + 1] = fbase[i * 3 + 1] + Math.sin(x * 7 - t * 5) * 0.012 * x; }
    a.needsUpdate = true; fgeo.computeVertexNormals();
    if (cup.popT >= 0) { cup.popT += dt; const k = cup.popT; flagG.scale.setScalar(1 + Math.max(0, Math.sin(Math.min(k, 0.5) * Math.PI / 0.5)) * 0.25); flagG.position.y = Math.max(0, Math.sin(Math.min(k, 0.6) * Math.PI / 0.6)) * 0.35; if (k > 0.8) { flagG.position.y = 0; flagG.scale.setScalar(1); } }
    if (cup.glowT >= 0) { cup.glowT += dt; const k = cup.glowT; glow.material.opacity = Math.max(0, 0.9 * (1 - k / 1.6)) * (0.6 + 0.4 * Math.sin(k * 14)); const s = 1 + k * 1.8; glow.scale.set(s, s, s); if (k > 1.6) { glow.material.opacity = 0; cup.glowT = -1; } }
  });
  cup.celebrate = () => { cup.popT = 0; cup.glowT = 0; };
  cup.reset = () => { cup.popT = -1; cup.glowT = -1; flagG.position.y = 0; flagG.scale.setScalar(1); glow.material.opacity = 0; };

  // ---------- scenery ----------
  // distance field over footprints
  const bb = { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 };
  for (const f of footprints) { const r = Math.hypot(f.hx, f.hz); bb.x0 = Math.min(bb.x0, f.x - r); bb.x1 = Math.max(bb.x1, f.x + r); bb.z0 = Math.min(bb.z0, f.z - r); bb.z1 = Math.max(bb.z1, f.z + r); }
  def._bounds = bb;
  const CELL = 1, MARG = 70;
  const gx0 = Math.floor(bb.x0 - MARG), gz0 = Math.floor(bb.z0 - MARG), gw = Math.ceil(bb.x1 - bb.x0 + MARG * 2), gh = Math.ceil(bb.z1 - bb.z0 + MARG * 2);
  const occ = [];
  for (const f of footprints) {
    const c = Math.cos(f.rot), s = Math.sin(f.rot), r = Math.hypot(f.hx, f.hz);
    for (let x = Math.floor(f.x - r); x <= f.x + r; x += 0.5) for (let z = Math.floor(f.z - r); z <= f.z + r; z += 0.5) {
      const dx = x - f.x, dz = z - f.z; const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) <= f.hx && Math.abs(lz) <= f.hz) occ.push([x, z]);
    }
  }
  // thin out occupancy samples for speed
  const seen = new Set(), occ2 = [];
  for (const [x, z] of occ) { const k = Math.round(x) + ',' + Math.round(z); if (!seen.has(k)) { seen.add(k); occ2.push([Math.round(x), Math.round(z)]); } }
  const D = new Float32Array(gw * gh);
  const R2 = 55 * 55;
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const x = gx0 + i, z = gz0 + j; let best = R2;
    for (let q = 0; q < occ2.length; q++) { const dx = occ2[q][0] - x, dz = occ2[q][1] - z; const d2 = dx * dx + dz * dz; if (d2 < best) best = d2; }
    D[j * gw + i] = Math.sqrt(best);
  }
  const dist = (x, z) => {
    const fx = Math.min(gw - 1.001, Math.max(0, x - gx0)), fz = Math.min(gh - 1.001, Math.max(0, z - gz0));
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    return (D[j * gw + i] * (1 - tx) + D[j * gw + i + 1] * tx) * (1 - tz) + (D[(j + 1) * gw + i] * (1 - tx) + D[(j + 1) * gw + i + 1] * tx) * tz;
  };
  const theme = def.theme || {};
  const hillAmp = theme.hills ?? 7;
  const terrainH = (x, z) => {
    const d = dist(x, z);
    const far = smooth(9, 45, d), mid = smooth(3, 14, d);
    const base = groundY + (hasWater ? 0 : 0);
    return base + (noise2(x * 0.09, z * 0.09) * 0.5 + 0.5) * hillAmp * far * far * (0.6 + 0.4 * far) + noise2(x * 0.3, z * 0.3) * 0.18 * mid + 1.2 * mid * (noise2(x * 0.05 + 3, z * 0.05) * 0.5 + 0.5) * (hasWater ? 0.4 : 1);
  };
  const T = 300, TS = 150;
  const tg = track(new THREE.PlaneGeometry(T, T, TS, TS)); tg.rotateX(-Math.PI / 2);
  const tp = tg.attributes.position, uvs = tg.attributes.uv, cols = new Float32Array(tp.count * 3);
  const cx = (bb.x0 + bb.x1) / 2, cz = (bb.z0 + bb.z1) / 2;
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i) + cx, z = tp.getZ(i) + cz; const h = terrainH(x, z);
    tp.setXYZ(i, x, h, z); uvs.setXY(i, x, z);
    const v = 0.9 + 0.1 * noise2(x * 0.2, z * 0.2) + Math.min(0.25, (h - groundY) * 0.02);
    cols[i * 3] = v; cols[i * 3 + 1] = v; cols[i * 3 + 2] = v;
  }
  tg.setAttribute('color', new THREE.BufferAttribute(cols, 3)); tg.computeVertexNormals();
  const tmat = (theme.snow ? M.snowGround : M.turfBig);
  const terrain = new THREE.Mesh(tg, tmat); terrain.receiveShadow = true; root.add(terrain);
  if (!tmat.vertexColors) { tmat.vertexColors = true; tmat.needsUpdate = true; }

  const rnd = mulberry(def.id * 7919 + 13);
  const placeOK = (x, z, minD, maxD) => { const d = dist(x, z); if (d < minD || d > maxD) return false; if (hasWater) for (const w of def.water) if (x > w.x0 - 6 && x < w.x1 + 6 && z > w.z0 - 6 && z < w.z1 + 6) return false; return terrainH(x, z) >= groundY - 0.01; };
  // trees
  const pineGeo = mergeGeos([0, 1, 2].map(i => { const g = new THREE.ConeGeometry(1.5 - i * 0.28, 2.0, 14); g.translate(0, 2.2 + i * 1.15, 0); return g; }));
  const roundGeo = mergeGeos([[0, 3, 0, 1.6], [0.9, 2.6, 0.3, 1.1], [-0.8, 2.7, -0.4, 1.2]].map(([x, y, z, r]) => { const g = new THREE.IcosahedronGeometry(r, 2); g.translate(x, y, z); return g; }));
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 2.6, 8); trunkGeo.translate(0, 1.3, 0);
  owned.push(pineGeo, roundGeo, trunkGeo);
  const poplarGeo = mergeGeos([[0, 3.6, 0, 0.9, 2.6], [0.1, 5.4, 0, 0.7, 2.0], [0, 2.2, 0.1, 0.8, 1.2]].map(([x, y, z, r, sy]) => { const g = new THREE.IcosahedronGeometry(r, 2); g.scale(1, sy, 1); g.translate(x, y, z); return g; }));
  const bushGeo = mergeGeos([[0, 0.45, 0, 0.55], [0.5, 0.35, 0.2, 0.4], [-0.45, 0.32, -0.15, 0.38], [0.1, 0.3, -0.5, 0.35]].map(([x, y, z, r]) => { const g = new THREE.IcosahedronGeometry(r, 1); g.translate(x, y, z); return g; }));
  owned.push(poplarGeo, bushGeo);
  const nT = theme.trees ?? 90;
  const pines = [], rounds = [], poplars = [], bushes = [];
  for (let i = 0, tries = 0; i < nT && tries < 4000; tries++) {
    const x = cx + (rnd() - 0.5) * 220, z = cz + (rnd() - 0.5) * 220;
    if (!placeOK(x, z, 5.5, 120)) continue; i++;
    const kind = rnd(); (kind < (theme.pine ?? 0.55) ? pines : (kind > 0.8 ? poplars : rounds)).push({ x, z, y: terrainH(x, z), s: 0.8 + rnd() * 1.3, r: rnd() * 6.28, c: rnd() });
  }
  const tmpM = new THREE.Matrix4(), tmpC = new THREE.Color(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const mkInst = (geo, mat, arr, tint, cast = true) => {
    if (!arr.length) return;
    const im = new THREE.InstancedMesh(geo, mat, arr.length);
    arr.forEach((t, i) => { q.setFromAxisAngle(up, t.r); sc.set(t.s, t.s * (0.9 + t.c * 0.3), t.s); ps.set(t.x, t.y - 0.1, t.z); tmpM.compose(ps, q, sc); im.setMatrixAt(i, tmpM); tmpC.copy(tint).offsetHSL((t.c - 0.5) * 0.06, 0, (t.c - 0.5) * 0.12); im.setColorAt(i, tmpC); });
    im.castShadow = cast; im.receiveShadow = true; root.add(im);
  };
  const foliageMat = M.foliage.clone(); foliageMat.color.set(0xffffff);
  mkInst(pineGeo, foliageMat, pines, new THREE.Color(theme.pineColor ?? 0x2c7a45));
  mkInst(roundGeo, foliageMat, rounds, new THREE.Color(theme.leafColor ?? 0x58b043));
  mkInst(poplarGeo, foliageMat, poplars, new THREE.Color(theme.leafColor ?? 0x7fbf3a).offsetHSL(0.04, 0, -0.04));
  mkInst(trunkGeo, M.trunk, pines.concat(rounds, poplars), new THREE.Color(0xffffff));
  for (let i = 0, tries = 0; i < (theme.bushes ?? 70) && tries < 3000; tries++) {
    const x = cx + (rnd() - 0.5) * 90, z = cz + (rnd() - 0.5) * 90; if (!placeOK(x, z, 2.6, 36)) continue; i++;
    bushes.push({ x, z, y: terrainH(x, z) + 0.02, s: 0.7 + rnd() * 1.1, r: rnd() * 6.28, c: rnd() });
  }
  mkInst(bushGeo, foliageMat, bushes, new THREE.Color(theme.snow ? 0xcfe0e8 : 0x4a9a3c));
  // rocks
  const rockGeo = new THREE.IcosahedronGeometry(1, 3); { const p = rockGeo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const k = 1 + 0.22 * noise2(x * 2.1, z * 2.3 + y) ; p.setXYZ(i, x * k * 1.1, y * k * 0.7, z * k); } rockGeo.computeVertexNormals(); }
  owned.push(rockGeo);
  const rocks = [];
  for (let i = 0, tries = 0; i < (theme.rocks ?? 16) && tries < 2000; tries++) {
    const x = cx + (rnd() - 0.5) * 120, z = cz + (rnd() - 0.5) * 120; if (!placeOK(x, z, 3.5, 60)) continue; i++;
    rocks.push({ x, z, y: terrainH(x, z) + 0.15, s: 0.5 + rnd() * rnd() * 2.8, r: rnd() * 6.28, c: rnd() });
  }
  { // pebble clusters around some boulders, flatter and warmer-tinted, for variety
    const extra = [];
    for (const r of rocks) if (r.c > 0.45) for (let k = 0; k < 2 + (r.c * 3 | 0); k++) { const a = rnd() * 6.28, d = r.s * (1.1 + rnd()); const x = r.x + Math.cos(a) * d, z = r.z + Math.sin(a) * d; extra.push({ x, z, y: terrainH(x, z) + 0.08, s: r.s * (0.2 + rnd() * 0.3), r: rnd() * 6.28, c: rnd() }); }
    mkInst(rockGeo, M.rock, extra, new THREE.Color(0xe8dccb));
  }
  mkInst(rockGeo, M.rock, rocks, new THREE.Color(0xffffff));

  // Pete billboard
  if (def.billboard !== false) {
    const bgp = def.billboard || {};
    const tx = def.tee.x, tz = def.tee.z, ux = def.cup.x - tx, uz = def.cup.z - tz, L = Math.hypot(ux, uz) || 1;
    const px = bgp.x ?? (tx + ux * 0.3 + (-uz / L) * -1 * 12), pz = bgp.z ?? (tz + uz * 0.3 + (ux / L) * -1 * 12);
    const bx = bgp.x ?? px, bz = bgp.z ?? pz;
    const by = terrainH(bx, bz);
    const g = new THREE.Group(); g.position.set(bx, by, bz);
    const post = new THREE.BoxGeometry(0.35, 5, 0.35); owned.push(post);
    for (const dx of [-2.6, 2.6]) { const m = new THREE.Mesh(post, M.wood); m.position.set(dx, 2.5, 0); m.castShadow = true; g.add(m); }
    const bt = billboardTexture(def.billboardText || ["PETE'S ROADSIDE", 'PUTT-PUTT', def.billboardTag || 'ONE SHOT. NO EXCUSES.', 'EXIT 42  •  SINCE 1987  •  NEXT RIGHT']);
    const boardGeo = track(bevelBoxGeo(7, 3.6, 0.25, 0.08));
    const board = new THREE.Mesh(boardGeo, [M.wood].concat([])); // placeholder for material array
    board.material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
    const face = new THREE.Mesh(track(new THREE.PlaneGeometry(6.8, 3.4)), new THREE.MeshStandardMaterial({ map: bt, roughness: 0.55 }));
    board.position.set(0, 5.4, 0); board.castShadow = true; face.position.set(0, 5.4, 0.14); g.add(board, face);
    const back = new THREE.Mesh(track(new THREE.PlaneGeometry(6.8, 3.4)), new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: 0.9 })); back.rotation.y = Math.PI; back.position.set(0, 5.4, -0.14); g.add(back);
    // face the course centre
    g.rotation.y = Math.atan2(cx - bx, cz - bz);
    root.add(g);
  }

  const floorAt = (x, z) => {
    let y = -Infinity;
    for (const p of def.pieces) {
      if (p.role !== 'floor' || p.hidden) continue;
      const c = Math.cos(p.rot || 0), s = Math.sin(p.rot || 0);
      const dx = x - p.x, dz = z - p.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      let top = null;
      if (p.k === 'box' && Math.abs(lx) <= p.sx / 2 && Math.abs(lz) <= p.sz / 2) top = p.y + p.sy / 2;
      else if (p.k === 'hf' && Math.abs(lx) <= p.w / 2 && Math.abs(lz) <= p.d / 2) top = p.y + bowlHeight(p.bowls, lx, lz, p.tilt);
      else if (p.k === 'ramp') {
        const len = p.prof[p.prof.length - 1][0];
        if (Math.abs(lx) <= p.w / 2 && lz <= 0.15 && lz >= -len - 0.15) {
          let h = p.prof[0][1];
          for (let i = 1; i < p.prof.length; i++) { if (-lz >= p.prof[i - 1][0]) h = p.prof[i][1]; }
          top = p.y + h;
        }
      }
      if (top != null && top > y) y = top;
    }
    return Number.isFinite(y) ? y : (def.tee ? def.tee.y : 0);
  };
  const gatherRoot = new THREE.Group(); root.add(gatherRoot);
  const propMat = (color, glow = 0.35) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow, roughness: 0.45 });
  function gatherProp(material) {
    const g = new THREE.Group();
    const add = (mesh) => { g.add(mesh); return mesh; };
    if (material === 'silica_sand') {
      add(new THREE.Mesh(track(new THREE.SphereGeometry(0.28, 12, 8)), propMat(0xe2c15a, 0.2))).scale.set(1, 0.45, 1);
    } else if (material === 'iron') {
      add(new THREE.Mesh(track(new THREE.DodecahedronGeometry(0.22, 0)), propMat(0x8d939c, 0.25)));
    } else if (material === 'quartz' || material === 'rare_crystal') {
      const c = material === 'rare_crystal' ? 0xd56bff : 0xd7f4ff;
      const crystal = add(new THREE.Mesh(track(new THREE.OctahedronGeometry(0.22, 0)), propMat(c, 0.7)));
      crystal.position.y = 0.2;
    } else if (material === 'water_moss') {
      add(new THREE.Mesh(track(new THREE.SphereGeometry(0.26, 10, 8)), propMat(0x2f9d78, 0.3))).scale.set(1.2, 0.4, 1);
    } else if (material === 'rubber_composite') {
      add(new THREE.Mesh(track(new THREE.CylinderGeometry(0.16, 0.18, 0.22, 12)), propMat(0xe24b3a, 0.25))).position.y = 0.11;
    } else if (material === 'heritage_herb') {
      add(new THREE.Mesh(track(new THREE.ConeGeometry(0.08, 0.28, 6)), propMat(0x3d8f45, 0.3))).position.y = 0.14;
      add(new THREE.Mesh(track(new THREE.SphereGeometry(0.1, 8, 8)), propMat(0xc45ad4, 0.55))).position.y = 0.32;
    } else if (material === 'course_clover') {
      for (const a of [0, 2.1, 4.2]) {
        const leaf = add(new THREE.Mesh(track(new THREE.SphereGeometry(0.1, 8, 6)), propMat(0x49b85a, 0.35)));
        leaf.position.set(Math.cos(a) * 0.1, 0.08, Math.sin(a) * 0.1); leaf.scale.set(1, 0.45, 1);
      }
    } else {
      for (const dx of [-0.08, 0.02, 0.1]) {
        const blade = add(new THREE.Mesh(track(new THREE.ConeGeometry(0.045, 0.32, 5)), propMat(0x67c44a, 0.3)));
        blade.position.set(dx, 0.16, dx * 0.3); blade.rotation.z = dx * 1.2;
      }
    }
    const ring = add(new THREE.Mesh(track(new THREE.RingGeometry(0.26, 0.36, 18)), new THREE.MeshBasicMaterial({ color: 0xffe38a, transparent: true, opacity: 0.85, side: THREE.DoubleSide })));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03;
    return g;
  }
  const livePins = [];
  function setGather(nodes) {
    while (gatherRoot.children.length) gatherRoot.remove(gatherRoot.children[0]);
    livePins.length = 0;
    for (const n of nodes || []) {
      if (n.got) continue;
      const y = floorAt(n.x, n.z);
      const prop = gatherProp(n.material);
      prop.position.set(n.x, y, n.z);
      prop.userData.ride = n.ride || null;
      prop.userData.baseY = y;
      gatherRoot.add(prop);
      livePins.push(prop);
    }
  }
  upd.push((t) => { for (const p of livePins) p.rotation.y = t * 0.6; });

  if (def.showNodes && def.nodes && def.nodes.length) {
    const zoneColor = { rough: 0x7dce4a, bunker: 0xe2c15a, water_edge: 0x3ec6e0, rock: 0xd07a45, fringe: 0xf4efe2 };
    const pins = [];
    for (const n of def.nodes) {
      const y = floorAt(n.x, n.z);
      const col = zoneColor[n.zone] || 0xffffff;
      const mat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.45, roughness: 0.4 });
      const pin = new THREE.Group();
      const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.045, 0.045, 0.7, 8)), mat);
      pole.position.y = 0.35;
      const head = new THREE.Mesh(track(new THREE.SphereGeometry(0.16, 12, 10)), mat);
      head.position.y = 0.78;
      const ring = new THREE.Mesh(track(new THREE.RingGeometry(0.22, 0.32, 18)), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04;
      pin.add(pole, head, ring);
      pin.position.set(n.x, y, n.z);
      root.add(pin);
      pins.push({ pin, y });
    }
    upd.push((t) => { for (const p of pins) p.pin.position.y = p.y + Math.sin(t * 3 + p.pin.position.x) * 0.06; });
  }

  upd.push((t) => { for (const w of waterMeshes) { M.waterNormal.offset.set(t * 0.03, t * 0.021); M.waterNormal2.offset.set(-t * 0.021, t * 0.034); } if (M._riverTex) for (const r of M._riverTex) r.tex.offset.set(0, 0); });
  upd.push((t) => {
    if (M._rivers) for (const r of M._rivers) { r.tex.offset.x = (r.dir[0] * t * 0.35); r.tex.offset.y = (-r.dir[1] * t * 0.35); }
  });

  return {
    root, cup, kinMeshes, terrainH, groundY, setGather,
    update(t, dt, sim) {
      for (const f of upd) f(t, dt);
      if (sim) for (const prop of livePins) {
        const ride = prop.userData.ride;
        if (!ride) continue;
        const kin = sim.kin.find((k) => k.def.name === ride.name);
        if (!kin) continue;
        const p = ridingPoint(kin.def.motion, ride, sim.clock * (1 / 120));
        if (p) { prop.position.x = p.x; prop.position.z = p.z; }
      }
      if (sim) for (let i = 0; i < kinMeshes.length; i++) { const k = sim.kin[i]; if (!k || !k.pose) continue; const p = k.pose; kinMeshes[i].position.set(p.pos.x, p.pos.y, p.pos.z); kinMeshes[i].quaternion.set(p.quat.x, p.quat.y, p.quat.z, p.quat.w); }
    },
    dispose() {
      scene.remove(root);
      root.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
      for (const g of owned) g.dispose();
    },
  };
}
