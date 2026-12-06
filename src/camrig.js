import * as THREE from 'three';

const TAU = Math.PI * 2;
export const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const damp = (k, dt) => 1 - Math.exp(-k * dt);

/** Chase camera. yaw: heading (0 = -Z). */
export class CamRig {
  constructor(camera) {
    this.cam = camera; this.yaw = 0; this.yawT = 0; this.pitch = 0.42; this.pitchT = 0.42; this.dist = 4.6; this.distT = 4.6;
    this.focus = new THREE.Vector3(); this.focusT = new THREE.Vector3(); this.look = new THREE.Vector3(); this.mode = 'aim';
    this.override = null; this.orbitA = 0; this.speed = 0; this.snap = true;
  }
  heading() { return [Math.sin(this.yaw), -Math.cos(this.yaw)]; }
  snapTo(pos, yaw) { this.focus.copy(pos); this.focusT.copy(pos); this.yaw = this.yawT = yaw; this.snap = true; this.override = null; }
  orbit(dyaw, dpitch) { this.yawT += dyaw; this.pitchT = Math.min(0.95, Math.max(0.18, this.pitchT + dpitch)); }
  zoom(f) { this.distT = Math.min(9, Math.max(2.6, this.distT * f)); }
  update(dt, ballPos, vel, opts = {}) {
    const cam = this.cam;
    if (this.override) { this.override(cam, dt); return; }
    const sp = vel ? Math.hypot(vel.x, vel.z) : 0; this.speed += (sp - this.speed) * damp(6, dt);
    if (this.mode === 'follow' && opts.follow && this.speed > 1.8) {
      this.yawT = this.yaw + angDiff(this.yaw, Math.atan2(vel.x, -vel.z)) * 1; // chase velocity direction
    }
    if (this.mode === 'celebrate') {
      this.orbitA += dt * 0.55; const c = opts.cup;
      const r = 3.6, a = this.orbitBase + 0.7 * Math.sin(this.orbitA);
      const tgt = new THREE.Vector3(c.x + Math.sin(a) * r, c.y + 1.7, c.z + Math.cos(a) * r);
      if (this.cut) { cam.position.copy(tgt); this.cut = false; } else cam.position.lerp(tgt, damp(3, dt)); this.look.lerp(new THREE.Vector3(c.x, c.y + 0.6, c.z), damp(6, dt)); cam.lookAt(this.look); return;
    }
    const kf = this.mode === 'follow' ? 7 : 10;
    this.focusT.copy(ballPos);
    this.focus.x += (this.focusT.x - this.focus.x) * damp(this.mode === 'follow' ? 9 : 14, dt);
    this.focus.z += (this.focusT.z - this.focus.z) * damp(this.mode === 'follow' ? 9 : 14, dt);
    this.focus.y += (this.focusT.y - this.focus.y) * damp(4, dt);
    if (this.snap) { this.focus.copy(this.focusT); }
    this.yaw += angDiff(this.yaw, this.yawT) * (this.snap ? 1 : damp(this.mode === 'follow' ? 3.2 : 12, dt));
    this.pitch += (this.pitchT - this.pitch) * damp(8, dt);
    const dTarget = this.distT + (this.mode === 'follow' ? Math.min(1.8, this.speed * 0.12) : 0);
    this.dist += (dTarget - this.dist) * (this.snap ? 1 : damp(4, dt));
    const h = [Math.sin(this.yaw), -Math.cos(this.yaw)];
    const cp = Math.cos(this.pitch), sp2 = Math.sin(this.pitch);
    cam.position.set(this.focus.x - h[0] * this.dist * cp, this.focus.y + 0.25 + this.dist * sp2, this.focus.z - h[1] * this.dist * cp);
    const la = 2.6 + this.dist * 0.2;
    this.look.set(this.focus.x + h[0] * la, this.focus.y + 0.1, this.focus.z + h[1] * la);
    cam.lookAt(this.look);
    this.snap = false;
  }
}
