// Course 3. Tee near z=0, play toward -Z. Same metre scale as Course 2.
import { Builder, curveProfile } from './builder.js';
import { bowlHeight } from './geom.js';

const BACK = 7;

function cupY(piece, x, z) {
  const c = Math.cos(piece.rot || 0), s = Math.sin(piece.rot || 0);
  const dx = x - piece.x, dz = z - piece.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  if (piece.k === 'hf') return piece.y + bowlHeight(piece.bowls, lx, lz, piece.tilt);
  return piece.y + piece.sy / 2;
}
function finish(b, meta) {
  return b.done({
    capR: 0.33, capV: 5.2, wellR: 0.9,
    quipMake: 'Course 3 did not see that coming.',
    theme: { hills: 8, pine: 0.6 },
    ...meta,
  });
}

/** 1. Sandbar Alley — two offset bunkers, wind right to left. */
function hole1() {
  const b = new Builder('Sandbar Alley');
  b.slab(0, -9, 4.6, 22, 0);
  b.slab(-1.15, -7.2, 2.1, 3.2, 0, { surf: 'sand', mat: 'sand' });
  b.slab(1.2, -13.2, 2.2, 3.0, 0, { surf: 'sand', mat: 'sand' });
  const green = b.hf(-0.2, -17.6, 4.4, 4.6, 0, { bowls: [{ cx: -0.35, cz: -17.8, R: 1.35, depth: 0.13 }] });
  b.rails(-2.3, BACK, 2.3, -20, 0);
  b.tee(0, 0, 0);
  b.cup(-0.35, cupY(green, -0.35, -17.8), -17.8);
  b.spots([
    { x: -1.2, z: -7.2, zone: 'bunker' },
    { x: 0.85, z: -12.2, zone: 'bunker' },
    { x: 1.7, z: -4.5, zone: 'rough' },
    { x: -1.7, z: -19.2, zone: 'rock' },
  ]);
  return finish(b, {
    title: 'Sandbar Alley',
    pete: "Two sandbars, kid, and they ain't lined up. Thread the gap, and mind the wind pushing you left.",
    wind: { x: -0.62, z: 0 },
    path: [[-0.4, -7], [-0.2, -14], [-0.35, -17.8]],
    billboardTag: 'SANDBAR ALLEY — THREAD THE GAP',
  });
}

/** 2. Switchback Slopes — green falls left into a pond. */
function hole2() {
  const b = new Builder('Switchback Slopes');
  b.slab(0.8, -4.2, 5.4, 12.4, 0);          // wide enough that the crosswind stays on turf until the green
  const green = b.hf(1.1, -13.2, 9.4, 10.2, 0, {
    tilt: { ax: 0.055, az: -0.01 },
    bowls: [{ cx: -0.4, cz: -12.4, R: 1.4, depth: 0.14 }],
  });
  b.water(-6.4, -18.5, -2.15, -7.5, -1.15);
  b.wall(4.8, -8.2, 4.8, -18.2, 0);
  b.wall(-2.2, -18.2, 4.8, -18.2, 0, { ext: 0, rest: 0.08 });
  b.wall(-1.6, BACK, -1.6, -6.2, 0);
  b.wall(1.6, BACK, 1.6, -6.2, 0);
  b.wall(-1.6, BACK, 1.6, BACK, 0, { ext: 0 });
  b.tee(0.3, 0, 0);
  b.cup(-0.4, cupY(green, -0.4, -12.4), -12.4);
  b.spots([
    { x: -1.85, z: -12.2, zone: 'water_edge' },
    { x: -1.9, z: -16.2, zone: 'water_edge' },
    { x: 4.0, z: -9.5, zone: 'rough' },
    { x: -0.9, z: -3.2, zone: 'fringe' },
  ]);
  return finish(b, {
    title: 'Switchback Slopes',
    pete: "This green's tilted toward the pond, and the wind's helping it along. Play high, kid, or feed the turtles.",
    wind: { x: -0.7, z: 0 },
    path: [[2.2, -10], [-0.2, -12.4]],
    billboardTag: 'SWITCHBACK — PLAY HIGH',
  });
}

/** 3. Zigzag Cove — right then left, pond and bunker. */
function hole3() {
  const b = new Builder('Zigzag Cove');
  b.slab(0, -3.4, 3.2, 10.4, 0);
  b.slab(2.6, -9.2, 8.4, 4.0, 0);               // the right-hand bend
  b.water(1.2, -7.2, 4.6, -5.6, -1.15);
  b.slab(4.2, -14.8, 5.2, 8.8, 0);              // upper lane, overlaps the bend
  b.slab(2.6, -12.8, 1.2, 2.0, 0, { surf: 'sand', mat: 'sand' });
  const green = b.hf(5.6, -17.2, 3.2, 4.2, 0, { bowls: [{ cx: 6.15, cz: -17.4, R: 1.2, depth: 0.12 }] });
  b.wall(-1.6, BACK, -1.6, -11.2, 0);
  b.wall(1.6, BACK, 1.6, -6.6, 0);
  b.wall(-1.6, BACK, 1.6, BACK, 0, { ext: 0 });
  b.wall(6.8, -7.2, 6.8, -19.4, 0);
  b.wall(1.6, -12.2, 1.6, -19.4, 0);
  b.wall(1.6, -19.4, 6.8, -19.4, 0, { ext: 0, rest: 0.1 });
  b.tee(0, 0, 0);
  b.cup(6.15, cupY(green, 6.15, -17.4), -17.4);
  b.spots([
    { x: 2.4, z: -6.4, zone: 'water_edge' },
    { x: 2.6, z: -12.8, zone: 'bunker' },
    { x: 4.3, z: -18.4, zone: 'rough' },
    { x: 0.9, z: -2.2, zone: 'fringe' },
  ]);
  return finish(b, {
    title: 'Zigzag Cove',
    pete: "Right, left, right. Like parallel parking, kid, except the pond's the curb and the bunker's the other car.",
    wind: { x: -0.45, z: 0 },
    path: [[0, -6], [4, -8.6], [5.4, -14], [6.15, -17.4]],
    billboardTag: 'ZIGZAG COVE — TWO TURNS',
  });
}

/** 4. Turntable Crossing — spinning disc, then a belt. */
function hole4() {
  const b = new Builder('Turntable Crossing');
  const deck = -0.42;
  b.slab(0, -0.6, 3.2, 5.2, 0);
  // Ramp ends on the disc so the ball rolls aboard instead of dropping short.
  b.ramp(0, -2.8, 0, 2.8, [[0, 0], [3.9, deck]], { depth: 0.7 });
  b.water(-6.5, -12.4, 6.5, -3.6, -1.3);
  b.turntable('turntable', 0, deck - 0.08, -7.6, 1.55, 0.85);
  // Landing starts under the far lip of the disc and runs into the belt.
  b.slab(0.2, -11.3, 4.4, 4.6, deck);
  const green = b.hf(0.4, -15.6, 7.2, 5.4, deck, { bowls: [{ cx: 1.5, cz: -16.2, R: 1.25, depth: 0.12 }] });
  b.belt(0.2, -13.55, 6.4, 1.15, deck, 2.3, 0, { gain: 8 });
  b.rails(-3.4, -12.9, 3.6, -18.3, deck, { skip: 'b' });
  b.wall(-1.6, BACK, 1.6, -3.0, 0);
  b.wall(-1.6, BACK, 1.6, BACK, 0, { ext: 0 });
  b.tee(0, 0, 0);
  b.cup(1.5, cupY(green, 1.5, -16.2), -16.2);
  b.spots([
    { x: -1.15, z: -7.6, zone: 'water_edge', ride: { name: 'turntable', lx: -1.15, lz: 0 } },
    { x: -2.4, z: -4.6, zone: 'water_edge' },
    { x: 2.9, z: -15.4, zone: 'rock' },
    { x: -1.0, z: -1.4, zone: 'fringe' },
  ]);
  return finish(b, {
    title: 'Turntable Crossing',
    pete: "My new turntable's floating in the pond, kid. Ride it round and hop off when it's pointing at the green. Then there's a belt up top.",
    wind: { x: 0.4, z: 0 },
    path: [[0, -7.6], [-1, -13], [1.5, -16.2]],
    pip: { x: 0, y: 6.2, z: -2.4, lx: 0, ly: 0.2, lz: -10, fov: 48 },
    billboardTag: 'TURNTABLE — RIDE IT ROUND',
  });
}

/** 5. Loop-the-Loop — ice, a full loop, side ramp to the raised green. */
function hole5() {
  const b = new Builder('Loop-the-Loop');
  const r = 1.35;
  b.slab(0, -4.5, 4.2, 13, 0);
  b.slab(0, -7.2, 3.6, 5.2, 0, { surf: 'ice', mat: 'ice' });
  b.slab(-2.15, -11.2, 2.4, 3.2, 0);             // floor under the side-ramp foot
  b.rails(-2.1, BACK, 2.1, -9.6, 0, { skip: 't' });
  const top = 1.15;
  // Side ramp is the par route: it meets the raised green and skips the loop.
  b.ramp(-2.0, -10.0, 0, 1.8, [[0, 0], [5.0, top]], { depth: 0.7 });
  // The loop lets go at the bottom, still moving forward, so a ramp carries that exit up to the green.
  b.ramp(0, -14.05, 0, 1.8, [[0, 0], [3.6, top]], { depth: 0.8 });
  const green = b.hf(0, -17.4, 4.4, 5.2, top, { bowls: [{ cx: 0.35, cz: -17.6, R: 1.2, depth: 0.11 }] });
  b.rails(-2.2, -14.9, 2.2, -20, top, { skip: 'b' });
  b.tee(0, 0, 0);
  b.cup(0.35, cupY(green, 0.35, -17.6), -17.6);
  b.spots([
    { x: 1.5, z: -12.2, zone: 'rock' },
    { x: -1.7, z: -10.2, zone: 'rough' },
    { x: -1.5, z: -16.4, zone: 'fringe' },
    { x: 1.4, z: -6.4, zone: 'rough' },
  ]);
  const def = finish(b, {
    title: 'Loop-the-Loop',
    pete: 'Ice, a ramp, and a loop-the-loop up to my raised green. You need speed to get around it, kid. Too slow and you roll right back down.',
    wind: { x: 0.4, z: 0 },
    path: [[0, -8], [0, -12.5], [0.35, -17.6]],
    billboardTag: 'LOOP THE LOOP — BRING SPEED',
  });
  def.loop = { cx: 0, cz: -12.6, y0: 0, cy: r, r, min: 8.5, bail: 2.2 };
  return def;
}

/** 6. Sand Trap Speedway — boost, bunkers both sides, a slider. */
function hole6() {
  const b = new Builder('Sand Trap Speedway');
  b.slab(0, -8.5, 6.4, 21, 0);
  b.slab(0, -2.2, 2.2, 2.2, 0, { surf: 'boost', mat: 'turf', push: [0, -11] });
  b.slab(-2.3, -10, 2.0, 6.5, 0, { surf: 'sand', mat: 'sand' });
  b.slab(2.3, -10, 2.0, 6.5, 0, { surf: 'sand', mat: 'sand' });
  const green = b.hf(0, -17.2, 4.2, 4.4, 0, { bowls: [{ cx: 0, cz: -17.5, R: 1.2, depth: 0.12 }] });
  b.slider('slider', [{ sx: 2.2, sy: 0.7, sz: 0.28, oy: 0.4, mat: 'teal' }], 0, 0, -15.3, 1.35, 0, 0, 3.2, 0.3);
  b.rails(-3.2, BACK, 3.2, -19.4, 0);
  b.tee(0, 0, 0);
  b.cup(0, cupY(green, 0, -17.5), -17.5);
  b.spots([
    { x: -1.5, z: -8.5, zone: 'bunker' },
    { x: 1.5, z: -8.8, zone: 'bunker' },
    { x: -2.6, z: -12.4, zone: 'rough' },
    { x: 2.4, z: -16.6, zone: 'rock' },
  ]);
  return finish(b, {
    title: 'Sand Trap Speedway',
    pete: 'Boost pad on the tee, sand traps on both sides, and a slider guarding the cup. Fast is fun, kid. Fast and dumb is a bunker.',
    wind: { x: -0.5, z: 0 },
    path: [[0, -6], [0, -14], [0, -17.5]],
    billboardTag: 'SPEEDWAY — FAST AND SMART',
  });
}

/** 7. Ferry Falls — ferry, near-bank sand, cross-slope, slider. */
function hole7() {
  const b = new Builder('Ferry Falls');
  const deck = -0.5;
  b.slab(0, -0.5, 3.4, 5, 0);
  b.slab(1.15, -1.6, 1.3, 1.5, 0, { surf: 'sand', mat: 'sand' });
  b.ramp(0, -3.0, 0, 2.8, [[0, 0], [1.5, deck]], { depth: 0.7 });
  b.water(-6.2, -10.6, 6.2, -3.4, -1.3);
  b.platform('ferry', 0, deck - 0.16, -6.9, 2.6, 5.2, 2.7, 0, 0, 4.8);
  // Far bank starts under the ferry's far lip.
  b.slab(0, -10.5, 5.0, 2.4, deck);
  const green = b.hf(0.2, -14.6, 7.4, 6.4, deck, {
    tilt: { ax: 0.04, az: 0 },
    bowls: [{ cx: 0.1, cz: -16.2, R: 1.2, depth: 0.11 }],
  });
  b.slider('slider', [{ sx: 2.3, sy: 0.7, sz: 0.26, oy: 0.42, mat: 'teal' }], 0, deck, -15.15, 1.25, 0, 0, 3.3, 0.4);
  b.rails(-3.5, -11.4, 3.6, -17.8, deck, { skip: 'b' });
  b.wall(-1.7, BACK, 1.7, -2.6, 0);
  b.wall(-1.7, BACK, 1.7, BACK, 0, { ext: 0 });
  b.tee(0, 0, 0);
  b.cup(0.1, cupY(green, 0.1, -16.2), -16.2);
  b.spots([
    { x: 1.15, z: -1.6, zone: 'bunker' },
    { x: -1.05, z: -6.9, zone: 'water_edge', ride: { name: 'ferry', lx: -1.05, lz: 0 } },
    { x: 2.6, z: -14.2, zone: 'rock' },
    { x: -2.4, z: -15.4, zone: 'rough' },
    { x: -1.1, z: -0.8, zone: 'fringe' },
  ]);
  return finish(b, {
    title: 'Ferry Falls',
    pete: "Ferry's back, kid, and I put sand on the near bank for anyone who rushes it. Then the green leans left and a slider waits up top.",
    wind: { x: -0.48, z: 0 },
    path: [[0, -6.9], [-1.2, -13], [0.1, -16.2]],
    pip: { x: 0, y: 6.4, z: -1.8, lx: 0, ly: 0.2, lz: -12, fov: 50 },
    billboardTag: "FERRY FALLS — DON'T RUSH IT",
  });
}

/** 8. Drainpipe Drop — a drop, two ponds, a bunker. */
function hole8() {
  const b = new Builder('Drainpipe Drop');
  b.slab(0, -1.2, 3.0, 6.4, 1.35);
  b.rails(-1.5, BACK, 1.5, -3.6, 1.35, { skip: 't' });
  b.ramp(0, -4.4, 1.35, 2.4, [[0, 0], [3.4, -1.35]], { depth: 0.5, mat: 'metal' });
  b.slab(0, -12.2, 6.2, 12.5, 0);
  b.water(-4.2, -11.2, -1.15, -7.4, -1.15);
  b.water(1.35, -15.6, 4.4, -12.2, -1.15);
  b.slab(2.15, -17.2, 1.6, 2.0, 0, { surf: 'sand', mat: 'sand' });
  const green = b.hf(0.2, -18.6, 4.6, 4.2, 0, { bowls: [{ cx: 0.45, cz: -18.8, R: 1.15, depth: 0.11 }] });
  b.rails(-3.1, -8.6, 3.1, -20.7, 0, { skip: 'b' });
  b.tee(0, 1.35, 0);
  b.cup(0.45, cupY(green, 0.45, -18.8), -18.8);
  b.spots([
    { x: -1.0, z: -9.2, zone: 'water_edge' },
    { x: 1.15, z: -13.6, zone: 'water_edge' },
    { x: -2.4, z: -12.4, zone: 'rock' },
    { x: 2.15, z: -16.6, zone: 'bunker' },
    { x: -1.8, z: -19.6, zone: 'rough' },
  ]);
  return finish(b, {
    title: 'Drainpipe Drop',
    pete: "Down the drainpipe, kid! Drops you a whole level. Ponds on both sides down there, and a bunker by the green. Watch your step.",
    wind: { x: 0.42, z: 0 },
    path: [[0, -4], [0, -10], [0.45, -18.8]],
    billboardTag: 'DRAINPIPE — WATCH YOUR STEP',
    groundY: -2,
  });
}

/** 9. Kohl's Challenge — ferry, windmill, sand, gate, top tier. */
function hole9() {
  const b = new Builder("Kohl's Challenge");
  const deck = -0.5;
  b.slab(0, -0.4, 3.2, 4.6, 0);
  b.ramp(0, -2.7, 0, 2.8, [[0, 0], [1.45, deck]], { depth: 0.7 });
  b.water(-6.4, -9.4, 6.4, -3.2, -1.3);
  b.platform('ferry', 0, deck - 0.16, -6.2, 2.6, 4.8, 2.6, 0, 0, 4.6);
  // Far bank sits just under the ferry's far lip so the ball rolls off instead of hitting a face.
  b.slab(0, -12.1, 6.6, 7.6, deck - 0.08);
  b.windmill(-12.5, deck - 0.08, { halfW: 1.15, omega: 1.05, tunnel: 1.15 });
  b.wall(-3.3, -10.2, -1.6, -10.2, deck - 0.08);
  b.slab(2.35, -12.4, 1.7, 2.6, deck - 0.08, { surf: 'sand', mat: 'sand' });
  const rp = [[0, 0]];
  for (let i = 1; i <= 8; i++) { const u = i / 8; rp.push([3.4 * u, 0.7 * u * u * (3 - 2 * u)]); }
  const bank = deck - 0.08;
  b.ramp(0, -15.2, bank, 3.4, rp, { depth: 0.8 });
  const top = bank + 0.7;
  const green = b.hf(0.1, -19.8, 3.4, 3.8, top, { bowls: [{ cx: 0.1, cz: -20.0, R: 1.1, depth: 0.1 }] });
  b.slider('gate', [{ sx: 1.9, sy: 0.75, sz: 0.26, oy: 0.45, mat: 'teal' }], 0, top, -17.9, 1.15, 0, 0, 3.2, 0.5);
  b.wall(-3.3, -9.5, -3.3, -15.6, deck - 0.08);
  b.wall(3.3, -9.5, 3.3, -15.6, deck - 0.08);
  b.wall(-1.7, -17.6, -1.7, -21.7, top);
  b.wall(1.7, -17.6, 1.7, -21.7, top);
  b.wall(-1.7, -21.7, 1.7, -21.7, top, { ext: 0, rest: 0.08 });
  b.wall(-1.6, BACK, 1.6, -2.4, 0);
  b.wall(-1.6, BACK, 1.6, BACK, 0, { ext: 0 });
  b.tee(0, 0, 0);
  b.cup(0.1, cupY(green, 0.1, -20.0), -20.0);
  b.spots([
    { x: 1.05, z: -6.2, zone: 'water_edge', ride: { name: 'ferry', lx: 1.05, lz: 0 } },
    { x: -1.05, z: -6.2, zone: 'water_edge', ride: { name: 'ferry', lx: -1.05, lz: 0 } },
    { x: 2.35, z: -12.4, zone: 'bunker' },
    { x: -2.5, z: -13.2, zone: 'rock' },
    { x: 1.05, z: -1.0, zone: 'fringe' },
  ]);
  return finish(b, {
    title: "Kohl's Challenge",
    pete: "Kohl asked for another course, so this one's for him. Ferry, windmill, slider, top tier. Show me what you got, kid!",
    wind: { x: -0.42, z: 0 },
    path: [[0, -6.2], [0, -12], [0, -17], [0.1, -20]],
    pip: { x: 0, y: 7, z: -2, lx: 0, ly: 0.4, lz: -14, fov: 50 },
    billboardTag: "KOHL'S CHALLENGE",
    billboardText: ["KOHL'S CHALLENGE", 'SHOW ME', 'FERRY, MILL, GATE.', 'BUILT FOR KOHL'],
  });
}

export const HOLES = [hole1, hole2, hole3, hole4, hole5, hole6, hole7, hole8, hole9];
