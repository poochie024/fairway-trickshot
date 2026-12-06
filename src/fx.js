import * as THREE from 'three';

/** Point-sprite particle system: confetti squares, sparkles, dust, splashes. */
export class Particles {
  constructor(scene, max = 700) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3); this.size = new Float32Array(max); this.life = new Float32Array(max);
    this.ttl = new Float32Array(max); this.shape = new Float32Array(max); this.grav = new Float32Array(max); this.drag = new Float32Array(max);
    this.alpha = new Float32Array(max);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aShape', new THREE.BufferAttribute(this.shape, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uScale: { value: 600 } },
      vertexShader: `attribute vec3 aColor; attribute float aSize; attribute float aAlpha; attribute float aShape; varying vec3 vC; varying float vA; varying float vS; uniform float uScale;
        void main(){ vC=aColor; vA=aAlpha; vS=aShape; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=min(aSize*uScale/max(0.2,-mv.z), uScale*0.038); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vC; varying float vA; varying float vS;
        void main(){ vec2 p=gl_PointCoord-0.5; float a; if(vS>0.5){ a=step(max(abs(p.x),abs(p.y)),0.38);} else { a=smoothstep(0.5,0.1,length(p)); }
          if(a*vA<0.02) discard; gl_FragColor=vec4(vC,a*vA); }`,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 10;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, rgb, size, ttl, shape = 0, grav = 9, drag = 0.5) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.col.set(rgb, i * 3);
    this.size[i] = size; this.life[i] = ttl; this.ttl[i] = ttl; this.shape[i] = shape; this.grav[i] = grav; this.drag[i] = drag; this.alpha[i] = 1;
  }
  confetti(x, y, z, count = 160) {
    const cols = [[1, .2, .2], [1, .85, .2], [.2, .75, .4], [.2, .6, 1], [1, .5, .9], [1, 1, 1]];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.283, s = 1.5 + Math.random() * 4.5, up = 4 + Math.random() * 6;
      this.emit(x, y, z, Math.cos(a) * s, up, Math.sin(a) * s, cols[i % cols.length], 0.07 + Math.random() * 0.06, 2.2 + Math.random() * 1.2, 1, 9, 0.9);
    }
  }
  sparkle(x, y, z, count = 40) {
    for (let i = 0; i < count; i++) { const a = Math.random() * 6.283, s = 0.6 + Math.random() * 2; this.emit(x, y, z, Math.cos(a) * s, 1 + Math.random() * 3, Math.sin(a) * s, [1, .9, .4], 0.1, 0.9 + Math.random() * 0.5, 0, 2, 1.2); }
  }
  dust(x, y, z, rgb, count = 5, spd = 1) {
    for (let i = 0; i < count; i++) this.emit(x + (Math.random() - .5) * .1, y, z + (Math.random() - .5) * .1, (Math.random() - .5) * spd, 0.4 + Math.random() * 0.8, (Math.random() - .5) * spd, rgb, 0.16 + Math.random() * 0.12, 0.5 + Math.random() * 0.3, 0, -0.5, 1.8);
  }
  splash(x, y, z, count = 60) {
    for (let i = 0; i < count; i++) { const a = Math.random() * 6.283, s = Math.random() * 1.8; this.emit(x, y, z, Math.cos(a) * s, 2.5 + Math.random() * 4, Math.sin(a) * s, [.7, .9, 1], 0.1 + Math.random() * 0.06, 0.9 + Math.random() * 0.4, 0, 14, 0.3); }
  }
  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { // swap-remove
        const l = --this.n; if (i !== l) this._copy(l, i); continue;
      }
      const k = i * 3, d = Math.exp(-this.drag[i] * dt);
      this.vel[k] *= d; this.vel[k + 2] *= d; this.vel[k + 1] = this.vel[k + 1] * d - this.grav[i] * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      this.alpha[i] = Math.min(1, this.life[i] / (this.ttl[i] * 0.4));
      i++;
    }
    const g = this.geo; g.setDrawRange(0, this.n);
    for (const a of ['position', 'aColor', 'aSize', 'aAlpha', 'aShape']) g.attributes[a].needsUpdate = true;
  }
  _copy(a, b) {
    for (let j = 0; j < 3; j++) { this.pos[b * 3 + j] = this.pos[a * 3 + j]; this.vel[b * 3 + j] = this.vel[a * 3 + j]; this.col[b * 3 + j] = this.col[a * 3 + j]; }
    for (const arr of [this.size, this.life, this.ttl, this.shape, this.grav, this.drag, this.alpha]) arr[b] = arr[a];
  }
  setScale(px) { this.mat.uniforms.uScale.value = px; }
}
