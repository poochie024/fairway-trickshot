// Course 2, "the fairway". Local frames match the Training Course: tee near z=0, play toward -Z.
// Layouts follow the approved hole sheet. Training Course holes are not defined here.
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
    quipMake: 'That one had some style, kid.',
    theme: { hills: 7, pine: 0.55 },
    ...meta,
  });
}

/** 1. The Break — wide green, downhill to the right. */
function hole1() {
  const b = new Builder('The Break');
  b.slab(0, -3.2, 2.8, 11.4, 0);
  b.rails(-1.4, BACK, 1.4, -8.5, 0, { skip: 't' });
  const green = b.hf(0.3, -13.0, 11.2, 9.2, 0, {
    tilt: { ax: -0.072, az: -0.034 },
    bowls: [{ cx: 1.85, cz: -12.3, R: 1.55, depth: 0.16 }],
  });
  b.rails(-5.3, -8.5, 5.9, -17.5, 0, { skip: 'b' });
  b.wall(-5.3, -17.5, 5.9, -17.5, 0, { ext: 0.1, rest: 0.02, t: 0.45 });
  const cx = 1.85, cz = -12.3;
  b.tee(0, 0, 0);
  b.cup(cx, cupY(green, cx, cz), cz);
  b.spots([
    { x: -1.05, z: -5.5, zone: 'fringe' },
    { x: -3.6, z: -11.2, zone: 'rough' },
    { x: 4.4, z: -14.8, zone: 'fringe' },
    { x: 4.6, z: -16.6, zone: 'rock' },
    { x: -4.2, z: -16.4, zone: 'rough' },
  ]);
  return finish(b, {
    title: 'The Break',
    pete: 'Straight at the cup? Cute. This green leans downhill to the right, kid. Play above it and let gravity finish the job.',
    quipMake: 'You played the high side. Gravity did the rest.',
    path: [[-2.2, -11], [1.2, -12.3]],
    billboardTag: 'THE BREAK — GRAVITY IS A PARTNER',
  });
}

/** 2. Windsock Way — crosswind to the right, pond on the left, bridge on the right. */
function hole2() {
  const b = new Builder('Windsock Way');
  b.slab(0, -2.6, 3.6, 10.4, 0);                 // z 2.6 .. -7.8
  b.slab(1.15, -9.7, 1.35, 4.2, 0);              // bridge, x 0.47 .. 1.83
  b.slab(0, -15.2, 3.8, 7.6, 0);                 // far fairway z -11.4 .. -19
  const green = b.hf(0, -17.2, 3.6, 4.2, 0, { bowls: [{ cx: 0, cz: -17.4, R: 1.45, depth: 0.14 }] });
  b.water(-3.4, -11.7, 0.55, -7.5, -1.15);
  b.ramp(-1.2, -5.5, 0, 1.55, curveProfile(1.9, 8, 24), { depth: 1.1 });
  b.wall(-1.8, BACK, -1.8, -7.6, 0);
  b.wall(1.8, BACK, 1.8, -19.2, 0);
  b.wall(0.45, -7.6, 0.45, -11.6, 0);            // bridge's water edge
  b.wall(-1.9, -11.5, -1.9, -19.2, 0);
  b.wall(-1.9, BACK, 1.8, BACK, 0, { ext: 0 });
  b.wall(-1.9, -19.2, 1.9, -19.2, 0, { ext: 0, rest: 0.12 });
  b.tee(0.2, 0, 0);
  b.cup(0, cupY(green, 0, -17.4), -17.4);
  b.spots([
    { x: 0.72, z: -9.6, zone: 'water_edge' },
    { x: 1.45, z: -9.8, zone: 'fringe' },
    { x: -0.7, z: -5.2, zone: 'rock' },
    { x: 1.45, z: -16.2, zone: 'rough' },
    { x: -1.35, z: -15.8, zone: 'fringe' },
  ]);
  return finish(b, {
    title: 'Windsock Way',
    pete: "Windsock's standing straight out, kid. Left to right, steady as a preacher. Aim left of where you want to end up.",
    quipMake: 'You read the sock. The wind did the steering.',
    wind: { x: 1.05, z: 0 },
    path: [[1.2, -9.7], [0.4, -15]],
    billboardTag: 'WINDSOCK WAY — AIM LEFT OF THE TRUTH',
  });
}

/** 3. The Trampoline Dogleg — pad in the corner launches onto a raised green. */
function hole3() {
  const b = new Builder('The Trampoline Dogleg');
  b.slab(-1.4, 1.4, 9.2, 3.2, 0);                // tee lane along X, z -0.2 .. 3.0
  b.slab(2.4, -0.4, 2.2, 2.6, 0);                // corner under the pad
  b.slab(2.5, -1.15, 2.4, 1.1, 0, { surf: 'sand', mat: 'sand' });
  b.pad(2.55, 1.35, 1.7, 1.55, 0, { x: 0, z: -8.2, y: 6.4, carry: 0.48, yup: 0.11 });
  const green = b.hf(2.55, -6.6, 3.3, 8.6, 0.72, { bowls: [{ cx: 2.55, cz: -8.7, R: 1.35, depth: 0.12 }] });
  b.wall(-6.0, -0.2, -6.0, 3.0, 0);
  b.wall(-6.0, 3.0, 4.0, 3.0, 0, { ext: 0 });
  b.wall(-6.0, -0.2, 1.2, -0.2, 0);
  b.wall(3.7, 3.0, 3.7, -2.4, 0);
  b.wall(1.3, -0.2, 1.3, -2.3, 0);
  b.rails(0.9, -2.35, 4.2, -10.9, 0.72, { skip: 'b' });
  b.wall(0.9, -10.9, 4.2, -10.9, 0.72, { ext: 0, rest: 0.1 });
  b.tee(-4.6, 0, 1.45, 1.35);
  b.cup(2.55, cupY(green, 2.55, -8.7) , -8.7);
  b.spots([
    { x: -2.1, z: 2.35, zone: 'fringe' },
    { x: 2.6, z: -1.2, zone: 'bunker' },
    { x: 3.35, z: 0.55, zone: 'rock' },
    { x: 1.25, z: -5.2, zone: 'fringe' },
    { x: 3.75, z: -9.4, zone: 'rough' },
  ]);
  return finish(b, {
    title: 'The Trampoline Dogleg',
    pete: "Dogleg to the right, and my bounce pad's sitting in the corner. Hit it square and it'll toss you up onto the raised green. Hit it lazy and you'll be eating sand.",
    quipMake: 'Square on the pad. Pete felt that one in his knees.',
    path: [[2.5, 1.3], [2.55, -5], [2.55, -8.7]],
    billboardTag: 'TRAMPOLINE — HIT IT SQUARE',
    groundY: -2.2,
  });
}

/** 4. Conveyor Crossing — ice, then a belt that shoves everything right. */
function hole4() {
  const b = new Builder('Conveyor Crossing');
  b.slab(0, -11.5, 3.4, 27, 0);
  b.slab(0, -8.2, 3.2, 6.4, 0, { surf: 'ice', mat: 'ice' });
  b.belt(0.15, -15.15, 3.3, 1.35, 0, 2.6, 0, { gain: 9 });
  const green = b.hf(0, -19.2, 3.3, 6.6, 0, { bowls: [{ cx: 0.15, cz: -19.6, R: 1.4, depth: 0.13 }] });
  b.rails(-1.7, BACK, 1.7, -22.6, 0);
  b.wall(-1.7, -22.6, 1.7, -22.6, 0, { ext: 0, rest: 0.1 });
  b.tee(0, 0, 0);
  b.cup(0.15, cupY(green, 0.15, -19.6), -19.6);
  b.spots([
    { x: 1.05, z: -8.2, zone: 'fringe' },
    { x: 1.15, z: -15.15, zone: 'rock' },
    { x: -1.15, z: -18.2, zone: 'rough' },
    { x: 0.95, z: -21.4, zone: 'fringe' },
  ]);
  return finish(b, {
    title: 'Conveyor Crossing',
    pete: "Ice in the middle, and a conveyor belt right in front of my green, sliding everything to the right. Ride it if you want. Just know where it lets you off.",
    quipMake: 'You knew where the belt lets you off. Rare.',
    path: [[-0.4, -8], [0.6, -15.2], [0.15, -19.6]],
    billboardTag: 'CONVEYOR — KNOW WHERE IT LETS YOU OFF',
  });
}

/** 5. The Ferry — a deck shuttles across the water. Right wall banks toward the cup. */
function hole5() {
  const b = new Builder('The Ferry');
  const deck = -0.55;
  b.slab(0, -0.4, 3.2, 4.8, 0);                    // z 2 .. -2.8
  b.ramp(0, -2.8, 0, 3.0, [[0, 0], [1.7, deck]], { depth: 0.8 });
  b.water(-7.2, -12.2, 7.2, -3.2, -1.35);
  // Deck top sits just under the ramp lip so a roll drops onto it instead of hitting a face.
  b.platform('ferry', 0, deck - 0.16, -7.55, 2.8, 5.8, 3.1, 0, 0, 5.0);
  const green = b.hf(-0.3, -13.75, 9.2, 6.3, deck, { bowls: [{ cx: -2.15, cz: -14.6, R: 1.45, depth: 0.13 }] });
  b.rails(-4.6, -10.7, 4.6, -16.9, deck, { skip: 'b' });
  b.wall(1.7, -12.0, 3.3, -16.2, deck, { mat: 'rubber', rest: 1.2, t: 0.34 });
  b.wall(-1.6, BACK, 1.6, -2.7, 0);
  b.wall(-1.6, BACK, 1.6, BACK, 0, { ext: 0 });
  b.tee(0, 0, 0);
  b.cup(-2.15, cupY(green, -2.15, -14.6), -14.6);
  b.spots([
    { x: 1.05, z: -2.25, zone: 'water_edge' },
    { x: 1.4, z: -11.05, zone: 'water_edge' },
    { x: -3.3, z: -12.6, zone: 'fringe' },
    { x: 2.35, z: -13.6, zone: 'rock' },
    { x: 3.15, z: -15.6, zone: 'rough' },
  ]);
  return finish(b, {
    title: 'The Ferry',
    pete: "Only way across the water is my ferry, and it don't wait for nobody. Catch it, ride it, and hop off on the far bank. Miss it and you're swimming.",
    quipMake: 'Caught the ferry. Pete did not wait, and neither did you.',
    path: [[0, -7.7], [-1.2, -12.5], [-2.3, -15.2]],
    pip: { x: 0.2, y: 6.5, z: -2.2, lx: 0, ly: 0.4, lz: -10, fov: 48 },
    billboardTag: 'THE FERRY — IT DON\'T WAIT',
  });
}

/** 6. The Bowl — green tipped toward a pond on the right. */
function hole6() {
  const b = new Builder('The Bowl');
  b.slab(0, -2.2, 3.2, 8.4, 0);
  const green = b.hf(-0.6, -12.4, 8.4, 11.2, 0, {
    tilt: { ax: -0.062, az: -0.012 },
    bowls: [{ cx: 1.55, cz: -12.6, R: 1.35, depth: 0.15 }],
  });
  b.water(2.55, -18.2, 7.2, -6.4, -1.15);
  b.wall(-4.8, -6.6, -4.8, -17.8, 0);
  b.wall(-4.8, -17.8, 2.3, -17.8, 0, { ext: 0, rest: 0.12 });
  b.wall(-1.6, BACK, -1.6, -6.5, 0);
  b.wall(1.6, BACK, 1.6, -6.5, 0);
  b.wall(-1.6, BACK, 1.6, BACK, 0, { ext: 0 });
  b.tee(-0.4, 0, 0);
  b.cup(1.55, cupY(green, 1.55, -12.6), -12.6);
  b.spots([
    { x: 1.0, z: -4.2, zone: 'fringe' },
    { x: -3.2, z: -10.2, zone: 'rough' },
    { x: 2.25, z: -13.4, zone: 'water_edge' },
    { x: 1.7, z: -15.6, zone: 'fringe' },
    { x: -2.6, z: -16.6, zone: 'rock' },
  ]);
  return finish(b, {
    title: 'The Bowl',
    pete: "This green's a bowl tipped toward the pond. Too hard and you feed the ducks. Too soft and you're climbing back up. Thread it, kid.",
    quipMake: 'The ducks go hungry. Pete is strangely proud.',
    path: [[-2.4, -10], [0.2, -12.6]],
    billboardTag: 'THE BOWL — DON\'T FEED THE DUCKS',
  });
}

/** 7. Sails and Crosswind — windmill at the green, wind blowing right to left. */
function hole7() {
  const b = new Builder('Sails and Crosswind');
  b.slab(0, -6.2, 7.2, 16.8, 0);                 // z 2.2 .. -14.6
  b.windmill(-8.4, 0, { halfW: 1.25, omega: 1.15, tunnel: 1.0 });
  const green = b.hf(0, -17.6, 6.6, 6.4, 0, { bowls: [{ cx: 0, cz: -18.0, R: 1.5, depth: 0.14 }] });
  b.wall(-3.6, BACK, -3.6, -20.8, 0, { rest: 0.08 });
  b.wall(3.6, BACK, 3.6, -20.8, 0, { rest: 0.08 });
  b.wall(1.35, -9.3, 3.6, -9.3, 0);                 // no going around the right of the sails
  b.wall(-3.6, BACK, 3.6, BACK, 0, { ext: 0 });
  b.wall(-3.6, -20.8, 3.6, -20.8, 0, { ext: 0, rest: 0.08 });
  b.tee(0, 0, 0);
  b.cup(0, cupY(green, 0, -18), -18);
  b.spots([
    { x: -2.25, z: -7.4, zone: 'rock' },
    { x: 2.35, z: -7.0, zone: 'rough' },
    { x: -2.4, z: -12.2, zone: 'fringe' },
    { x: -2.15, z: -17.3, zone: 'fringe' },
    { x: 2.05, z: -19.4, zone: 'rock' },
  ]);
  return finish(b, {
    title: 'Sails and Crosswind',
    pete: "Remember my windmill? Moved it up to the green this time, and the wind's blowing across. Wait for the sails, read the wind, then go.",
    quipMake: 'Through the sails and the wind. Pete is taking notes.',
    wind: { x: -0.9, z: 0 },
    path: [[-2.2, -8.4], [-2.2, -14], [0, -18]],
    billboardTag: 'SAILS AND CROSSWIND — WAIT, THEN GO',
  });
}

/** 8. Two Doors — safe left pad, risky right lane, a conveyor bar in front of the cup. */
function hole8() {
  const b = new Builder('Two Doors');
  b.slab(0, -0.6, 5.2, 5.2, 0);                  // tee apron z 2 .. -3.2
  b.slab(-2.35, -9.4, 2.5, 14.2, 0);             // left lane
  b.slab(2.35, -9.4, 2.5, 14.2, 0);              // right lane
  b.water(-0.85, -16.2, 0.85, -3.3, -1.15);
  b.pad(-2.35, -3.55, 1.5, 1.35, 0, { x: 0, z: -7.4, y: 3.2, carry: 0.55, yup: 0.05 });
  const green = b.hf(0.2, -18.2, 7.2, 5.2, 0, { bowls: [{ cx: 1.7, cz: -19.15, R: 1.3, depth: 0.12 }] });
  b.slider('conveyor', [{ sx: 2.5, sy: 0.5, sz: 0.38, oy: 0.32, mat: 'bumpY' }], 0.3, 0, -17.15, 1.85, 0, 0, 3.4, 0.4);
  b.wall(-3.6, -3.2, -3.6, -20.8, 0);
  b.wall(3.6, -3.2, 3.6, -20.8, 0);
  b.wall(-3.6, -20.8, 3.6, -20.8, 0, { ext: 0, rest: 0.1 });
  b.wall(-2.6, BACK, 2.6, BACK, 0, { ext: 0 });
  b.wall(-2.6, BACK, -2.6, -1.5, 0);
  b.wall(2.6, BACK, 2.6, -1.5, 0);
  b.tee(0.1, 0, 0);
  b.cup(1.7, cupY(green, 1.7, -19.15), -19.15);
  b.spots([
    { x: -2.2, z: -2.1, zone: 'fringe' },
    { x: -1.25, z: -8.2, zone: 'water_edge' },
    { x: 2.95, z: -8.4, zone: 'rough' },
    { x: -1.6, z: -17.25, zone: 'rock' },
    { x: -2.45, z: -16.1, zone: 'fringe' },
  ]);
  return finish(b, {
    title: 'Two Doors',
    pete: "Two doors, kid. Left side's the long way round with my bounce pad. Right side's shorter, but the water's hungry. Pick one and commit.",
    quipMake: 'You picked a door and you committed. Pete respects that.',
    path: [[-2.35, -8], [-1.5, -16], [1.7, -19]],
    billboardTag: 'TWO DOORS — PICK ONE AND COMMIT',
  });
}

/** 9. Pete's Gauntlet — ferry, lower green, sliding gate, raised tier, crosswind. */
function hole9() {
  const b = new Builder("Pete's Gauntlet");
  const deck = -0.55;
  b.slab(0, -0.4, 3.2, 4.8, 0);
  b.ramp(0, -2.8, 0, 3.0, [[0, 0], [1.7, deck]], { depth: 0.8 });
  b.water(-6.8, -11.4, 6.8, -3.2, -1.35);
  b.platform('ferry', 0, deck - 0.16, -7.55, 2.7, 5.8, 2.8, 0, 0, 4.6);
  const low = deck - 0.08;
  b.slab(0, -13.2, 5.8, 5.2, low);               // lower green, just under the ferry deck
  const rp = [[0, 0]];
  for (let i = 1; i <= 10; i++) { const u = i / 10; rp.push([4.6 * u, 0.7 * u * u * (3 - 2 * u)]); }
  b.ramp(0, -15.8, low, 4.6, rp, { depth: 1.1 });
  const top = low + 0.7;
  const green = b.hf(0.1, -22.15, 3.4, 4.6, top, { bowls: [{ cx: 0.15, cz: -22.5, R: 1.2, depth: 0.1 }] });
  b.slider('gate', [{ sx: 1.7, sy: 0.8, sz: 0.26, oy: 0.48, mat: 'teal' }], 0.05, top, -19.55, 1.15, 0, 0, 3.4, 0.6);
  b.wall(-2.8, -10.7, -2.8, -15.7, deck);
  b.wall(2.8, -10.7, 2.8, -15.7, deck);
  b.wall(-1.7, -19.4, -1.7, -24.4, top);
  b.wall(1.7, -19.4, 1.7, -24.4, top);
  b.wall(-1.7, -24.4, 1.7, -24.4, top, { ext: 0, rest: 0.08 });
  b.wall(-1.6, BACK, 1.6, -2.7, 0);
  b.wall(-1.6, BACK, 1.6, BACK, 0, { ext: 0 });
  b.tee(0, 0, 0);
  b.cup(0.15, cupY(green, 0.15, -22.5), -22.5);
  b.spots([
    { x: 1.0, z: -2.2, zone: 'water_edge' },
    { x: -2.0, z: -13.4, zone: 'fringe' },
    { x: 1.75, z: -15.1, zone: 'rough' },
    { x: 1.05, z: -20.4, zone: 'rock' },
    { x: -1.15, z: -23.1, zone: 'fringe' },
  ]);
  return finish(b, {
    title: "Pete's Gauntlet",
    pete: 'Ferry across the river, gate on the top tier, wind pushing left, and the cup up top. I built this one after closing time. You are NOT prepared!',
    quipMake: 'You were not prepared. You did it anyway.',
    wind: { x: -0.42, z: 0 },
    path: [[0, -6.8], [0, -13], [0, -20], [0.15, -23]],
    pip: { x: 0, y: 7.2, z: -3.5, lx: 0, ly: 0.6, lz: -14, fov: 50 },
    billboardTag: "PETE'S GAUNTLET — NOT PREPARED",
    billboardText: ["PETE'S GAUNTLET", 'NOT PREPARED!', 'FERRY, GATE, WIND, CUP.', 'BUILT AFTER CLOSING TIME'],
  });
}

export const HOLES = [hole1, hole2, hole3, hole4, hole5, hole6, hole7, hole8, hole9];
export function buildCourse2Hole(n) { const d = HOLES[n - 1](); d.id = n; d.course = 'course2'; return d; }
