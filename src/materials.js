import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  if (opts.srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = opts.aniso || 4;
  return t;
}

export async function loadMaterials(renderer, onProgress = () => {}) {
  const mgr = new THREE.LoadingManager();
  let total = 0, done = 0;
  mgr.onProgress = (_u, i, t) => onProgress(i / t);
  const tl = new THREE.TextureLoader(mgr);
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const load = (url, srgb, tile) => new Promise((res, rej) => {
    tl.load(url, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.repeat.set(1 / tile, 1 / tile);
      res(t);
    }, undefined, rej);
  });
  const set = async (name, tile) => ({ map: await load(`assets/${name}.color.jpg`, true, tile), normalMap: await load(`assets/${name}.normal.jpg`, false, tile) });
  const [grass, ground, wood, rock, ice, rubber] = await Promise.all([
    set('Grass004', 2.2), set('Ground054', 3), set('Wood049', 1.6), set('Rock030', 2), set('Ice002', 2.5), set('Rubber004', 0.8)]);
  const grassBig = { map: grass.map.clone(), normalMap: grass.normalMap.clone() };
  grassBig.map.repeat.set(1 / 5, 1 / 5); grassBig.normalMap.repeat.set(1 / 5, 1 / 5);
  grassBig.map.needsUpdate = grassBig.normalMap.needsUpdate = true;

  // HDRI sky + IBL
  const hdr = await new Promise((res, rej) => new HDRLoader(mgr).load('assets/sky.hdr', res, undefined, rej));
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromEquirectangular(hdr).texture; pm.dispose();

  const M = { env, sky: hdr, tex: { grass, ground, wood, rock, ice, rubber } };

  // turf with mowed stripes + large-scale variation (shader patched)
  M.turf = new THREE.MeshStandardMaterial({ ...grass, color: 0xc4f5a0, roughness: 0.95, metalness: 0, normalScale: new THREE.Vector2(0.8, 0.8) });
  // anti-tiling: blend a second, rotated + differently scaled sample of the map by smooth world-space noise,
  // plus a broad (metres-scale) light/dark + hue drift so no repeat is visible at distance.
  const NOISE_GLSL = `
    float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
    float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
      return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }`;
  const patchTurf = (mat, stripes) => {
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;' + NOISE_GLSL)
        .replace('#include <map_fragment>', `#include <map_fragment>
          #ifdef USE_MAP
          { vec2 uv2 = mat2(0.8,0.6,-0.6,0.8) * vMapUv * 0.37 + vec2(0.31,0.17);
            vec3 c2 = texture2D(map, uv2).rgb * diffuse;
            float mixN = smoothstep(0.25, 0.75, vn(vWP.xz * 0.11));
            diffuseColor.rgb = mix(diffuseColor.rgb, c2, 0.15 + 0.5 * mixN); }
          #endif
          float broad = vn(vWP.xz * 0.045) * 0.6 + vn(vWP.xz * 0.19 + 7.0) * 0.4;
          diffuseColor.rgb *= mix(0.8, 1.16, broad) * mix(vec3(1.05,1.0,0.92), vec3(0.94,1.02,1.04), vn(vWP.xz * 0.027 + 3.0));
          ${stripes ? `float stp = step(0.5, fract(vWP.x * 0.55 + sin(vWP.z * 0.05) * 0.3));
          float bl = 0.5 + 0.5 * sin(vWP.x * 0.31 + sin(vWP.z * 0.23) * 1.7) * sin(vWP.z * 0.27 + 1.3);
          diffuseColor.rgb *= mix(0.86, 1.08, stp) * mix(0.94, 1.06, bl);` : ''}`);
    };
    mat.customProgramCacheKey = () => stripes ? 'turf' : 'turfBig';
  };
  patchTurf(M.turf, true);
  M.turfBig = new THREE.MeshStandardMaterial({ ...grassBig, color: 0x7fc468, roughness: 1, metalness: 0 });
  patchTurf(M.turfBig, false);
  M.snowGround = new THREE.MeshStandardMaterial({ ...grassBig, color: 0xeaf3ff, roughness: 0.85 });
  patchTurf(M.snowGround, false);

  // sand: procedural speckle
  const sandTex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#e6c27f'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const v = 150 + Math.random() * 100 | 0; g.fillStyle = `rgba(${v},${v - 30},${v - 90},${0.25 + Math.random() * 0.35})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); }
    for (let i = 0; i < 40; i++) { g.strokeStyle = 'rgba(160,120,60,.18)'; g.lineWidth = 3; g.beginPath(); const y = Math.random() * h; g.moveTo(0, y); g.bezierCurveTo(w * .3, y + 14, w * .6, y - 14, w, y + 6); g.stroke(); }
  }, { repeat: true, srgb: true, aniso });
  sandTex.repeat.set(0.5, 0.5);
  const sandBump = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#888'; g.fillRect(0, 0, w, h); for (let i = 0; i < 6000; i++) { const v = 90 + Math.random() * 120 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); } }, { repeat: true });
  sandBump.repeat.set(1, 1);
  M.sand = new THREE.MeshStandardMaterial({ map: sandTex, bumpMap: sandBump, bumpScale: 1.6, roughness: 1, color: 0xe3bf8c, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

  M.ice = new THREE.MeshPhysicalMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...ice, color: 0xcfeeff, roughness: 0.1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.4, normalScale: new THREE.Vector2(0.5, 0.5) });
  M.wood = new THREE.MeshStandardMaterial({ ...wood, color: 0xffb070, roughness: 0.55, metalness: 0, envMapIntensity: 0.6 });
  M.woodPlain = new THREE.MeshStandardMaterial({ ...wood, color: 0xe9d3a6, roughness: 0.7 });
  M.rock = new THREE.MeshStandardMaterial({ ...rock, color: 0xd9cfc4, roughness: 0.95 });
  M.rubber = new THREE.MeshStandardMaterial({ ...rubber, color: 0xff5a48, roughness: 0.4, metalness: 0, envMapIntensity: 0.8 });
  M.dirt = new THREE.MeshStandardMaterial({ ...ground, color: 0xc8a888, roughness: 1 });
  M.stone = M.rock;
  M.rockSkirt = new THREE.MeshStandardMaterial({ ...rock, color: 0xb8a898, roughness: 1 });
  M.metal = new THREE.MeshStandardMaterial({ color: 0xcfd6dc, roughness: 0.28, metalness: 1, envMapIntensity: 1.3 });
  M.white = new THREE.MeshStandardMaterial({ color: 0xfff6e2, roughness: 0.5 });
  M.red = new THREE.MeshStandardMaterial({ color: 0xd7352b, roughness: 0.45 });
  M.teal = new THREE.MeshStandardMaterial({ color: 0x1d8c86, roughness: 0.5 });
  M.dark = new THREE.MeshStandardMaterial({ color: 0x0a0806, roughness: 1 });
  M.foliage = new THREE.MeshStandardMaterial({ color: 0x3e9c48, roughness: 0.9, flatShading: false });
  M.trunk = new THREE.MeshStandardMaterial({ ...wood, color: 0x9a6a46, roughness: 0.9 });
  M.bumpY = new THREE.MeshStandardMaterial({ color: 0xffcf3a, roughness: 0.5 });
  M.boost = new THREE.MeshStandardMaterial({ color: 0xffe14a, emissive: 0xff9a00, emissiveIntensity: 0.6, roughness: 0.4 });
  M.belt = new THREE.MeshStandardMaterial({ color: 0xf0b429, emissive: 0xc47a12, emissiveIntensity: 0.35, roughness: 0.45, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

  // water: animated normal ripples (offset scrolled in update)
  const wn = canvasTex(256, 256, (g, w, h) => {
    const id = g.createImageData(w, h);
    const hgt = (x, y) => Math.sin(x * 0.12 * 3.14159 * 2 / 6.28) + Math.sin(y * 0.09) * 0.7 + Math.sin((x + y) * 0.17) * 0.5 + Math.sin(x * 0.31 - y * 0.23) * 0.3;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = 2 * Math.PI / 256;
      const f = (xx, yy) => Math.sin(xx * k * 3) * Math.cos(yy * k * 2) + 0.6 * Math.sin((xx + yy) * k * 5) + 0.4 * Math.cos((xx - 2 * yy) * k * 7);
      const dx = f(x + 1, y) - f(x - 1, y), dy = f(x, y + 1) - f(x, y - 1);
      const i = (y * w + x) * 4; id.data[i] = 128 - dx * 28; id.data[i + 1] = 128 - dy * 28; id.data[i + 2] = 255; id.data[i + 3] = 255;
    }
    g.putImageData(id, 0, 0);
  }, { repeat: true });
  wn.repeat.set(3, 3);
  M.waterNormal = wn;
  const wn2 = wn.clone(); wn2.needsUpdate = true; wn2.repeat.set(1.7, 2.3); wn2.rotation = 0.6; M.waterNormal2 = wn2;
  M.water = new THREE.MeshPhysicalMaterial({ color: 0x1f9fc6, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.9, normalMap: wn, normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 1.9, clearcoat: 1, clearcoatRoughness: 0.03, clearcoatNormalMap: wn2, clearcoatNormalScale: new THREE.Vector2(0.7, 0.7), sheen: 1, sheenColor: new THREE.Color(0x9fe8ff), sheenRoughness: 0.4 });

  M.arrowTex = canvasTex(256, 256, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,.95)'; for (let i = 0; i < 3; i++) { const y = 200 - i * 70; g.beginPath(); g.moveTo(128, y - 60); g.lineTo(220, y); g.lineTo(220, y + 30); g.lineTo(128, y - 30); g.lineTo(36, y + 30); g.lineTo(36, y); g.closePath(); g.fill(); } }, { srgb: true });
  M.pipe = new THREE.MeshPhysicalMaterial({ color: 0x9fe0d6, transparent: true, opacity: 0.28, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.5, clearcoat: 1 });
  M._rivers = []; const riverCache = new Map();
  M.river = (push) => {
    const key = push.map(v => v.toFixed(2)).join(','); if (riverCache.has(key)) return riverCache.get(key);
    const tex = wn.clone(); tex.needsUpdate = true; tex.repeat.set(2, 2);
    const mat = new THREE.MeshPhysicalMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, color: 0x1f8fc4, roughness: 0.1, normalMap: tex, normalScale: new THREE.Vector2(0.9, 0.9), clearcoat: 1, envMapIntensity: 1.4 });
    const l = Math.hypot(push[0], push[1]) || 1; M._rivers.push({ tex, dir: [push[0] / l, push[1] / l] }); riverCache.set(key, mat); return mat;
  };
  // golf ball
  const dimple = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, w, h);
    const rows = 14;
    for (let r = 0; r < rows; r++) { const y = (r + 0.5) / rows * h; const lat = (y / h - 0.5) * Math.PI; const n = Math.max(3, Math.round(30 * Math.cos(lat)));
      for (let i = 0; i < n; i++) { const x = (i + (r % 2) * 0.5) / n * w; const rad = 7 * (0.6 + 0.4 * Math.cos(lat)); const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, '#303030'); gr.addColorStop(1, '#9a9a9a'); g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, rad * 1.6 * (0.5 + 0.5 * Math.cos(lat) + 0.01), rad, 0, 0, 7); g.fill(); } }
  });
  M.ball = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1, bumpMap: dimple, bumpScale: 0.6, envMapIntensity: 1.1 });

  // ring decal
  M.makeRingTexture = (radii) => canvasTex(1024, 1024, (g, w, h) => {
    const c = w / 2, R = radii[radii.length - 1];
    const sc = (c - 6) / R;
    const bands = [
      { r: radii[2], col: 'rgba(40,180,170,.28)', ln: 'rgba(255,255,255,.75)' },
      { r: radii[1], col: 'rgba(255,214,60,.32)', ln: 'rgba(255,255,255,.8)' },
      { r: radii[0], col: 'rgba(235,60,50,.40)', ln: 'rgba(255,255,255,.9)' }];
    for (const b of bands) { g.beginPath(); g.arc(c, c, b.r * sc, 0, 7); g.fillStyle = b.col; g.fill(); g.lineWidth = 7; g.strokeStyle = b.ln; g.stroke(); }
  }, { srgb: true });

  // flag texture
  M.flagTex = canvasTex(256, 160, (g, w, h) => {
    g.translate(w, 0); g.scale(-1, 1);   // pre-mirrored: the flag mesh shows its texture flipped
    g.fillStyle = '#d7352b'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff3d0'; g.beginPath(); g.moveTo(0, 0); g.lineTo(w * .28, 0); g.lineTo(0, h * .5); g.fill();
    g.fillStyle = '#fff3d0'; g.font = 'bold 96px Trebuchet MS, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('P', w * 0.58, h * 0.54);
  }, { srgb: true });
  return M;
}

export function billboardTexture(lines) {
  return canvasTex(1024, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#fff3d0'); gr.addColorStop(1, '#f0d99a'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.lineWidth = 22; g.strokeStyle = '#d7352b'; g.strokeRect(11, 11, w - 22, h - 22);
    g.lineWidth = 6; g.strokeStyle = '#1d8c86'; g.strokeRect(34, 34, w - 68, h - 68);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#2a1a10'; g.font = '900 54px Trebuchet MS, Arial Black, sans-serif'; g.fillText(lines[0] || "PETE'S ROADSIDE", w / 2, 108);
    g.fillStyle = '#d7352b'; g.font = '900 120px Trebuchet MS, Arial Black, sans-serif'; g.save(); g.shadowColor = '#7b1d16'; g.shadowOffsetY = 6; g.fillText(lines[1] || 'PUTT-PUTT', w / 2, 230); g.restore();
    g.fillStyle = '#1d8c86'; g.font = '800 46px Trebuchet MS, sans-serif'; g.fillText(lines[2] || 'ONE SHOT. NO EXCUSES.', w / 2, 330);
    g.fillStyle = '#2a1a10'; g.font = '700 36px Trebuchet MS, sans-serif'; g.fillText(lines[3] || 'EXIT 42  •  SINCE 1987  •  NEXT RIGHT', w / 2, 410);
    // golf ball + flag clipart
    g.fillStyle = '#fff'; g.strokeStyle = '#2a1a10'; g.lineWidth = 4; g.beginPath(); g.arc(88, 400, 24, 0, 7); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(940, 440); g.lineTo(940, 340); g.stroke(); g.fillStyle = '#d7352b'; g.beginPath(); g.moveTo(940, 340); g.lineTo(990, 360); g.lineTo(940, 380); g.fill();
  }, { srgb: true, aniso: 8 });
}
