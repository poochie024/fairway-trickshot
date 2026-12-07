// The nine one-shot trick-shot challenges. Local frames: tee near z=0, play toward -Z.
// Coordinates in metres. Ball radius 0.1, lane widths ~2.6, rail height 0.5.
import { Builder, curveProfile } from './builder.js';

const LANE = 1.3;   // half-width of a standard lane
const BACK = 7;     // run-behind-tee so the chase camera never sits behind a wall

function hole1() {
  const b = new Builder('The Warm-Up');
  // Forgiving tutorial: shorter lane, wide dished green funnelling into a slightly generous cup, soft backstop.
  b.slab(0, -2.5, 2.8, 20, 0);                                // z 7.5 .. -12.5
  b.hf(0, -16.5, 2.8, 8, 0, { bowls: [{ cx: 0, cz: -15.5, R: 2.0, depth: 0.2 }] });   // dished green z -12.5 .. -20.5
  b.rails(-1.4, BACK, 1.4, -18.0, 0, { skip: 't', rest: 0.4 });
  b.wall(-1.4, -18.0, 1.4, -18.0, 0, { ext: 0, rest: 0.08, t: 0.4 });   // soft backstop: kills the bounce so a long ball drops back
  b.bump(0, -7.5, 2.8, 0);
  b.tee(0, 0, 0);
  b.cup(0, -0.2, -15.5);
  b.spots([
    { x: -1.0, z: -5.0, zone: 'fringe' },
    { x: 1.0, z: -9.2, zone: 'rough' },
    { x: 0.95, z: -13.4, zone: 'fringe' },
    { x: -0.9, z: -14.6, zone: 'rough' },
    { x: -0.85, z: -17.3, zone: 'rock' },
  ]);
  return b.done({
    title: 'The Warm-Up', pete: "Easy one, kid. Roll it straight, hop the bump, drop it in.",
    quipMake: "That's how you start a Tuesday.", ringRadii: [0.55, 1.0, 1.3], path: [[0, -7.5]],
    capR: 0.34, capV: 6.0, wellR: 0.9,
    theme: { hills: 6 }, billboardTag: 'EASY ONE, KID.',
  });
}

function hole2() {
  const b = new Builder('Dogleg Dave');
  const W = LANE;
  b.slab(0, -3.5, 2 * W, 21 + 0, 0);                      // leg 1: z 7 .. -14
  b.slab(6.7, -12.7, 16.0, 2 * W, 0);                      // leg 2: x -1.3 .. 14.7 (z -14..-11.4)
  b.hf(11.8, -12.7, 5.6, 5.4, 0, { bowls: [{ cx: 11.9, cz: -12.7, R: 1.7, depth: 0.12 }] });   // wide bowl green at the end
  // leg 1 rails
  b.wall(-W, BACK, -W, -14, 0);
  b.wall(W, BACK, W, -11.4, 0);
  b.wall(-W, BACK, W, BACK, 0, { ext: 0 });
  // leg 2 rails
  b.wall(-W, -14, 9.0, -14, 0);                           // far wall (outer)
  b.wall(W, -11.4, 9.0, -11.4, 0);                         // inner wall
  b.wall(9.0, -15.4, 14.6, -15.4, 0);
  b.wall(9.0, -10, 14.6, -10, 0);
  b.wall(9.0, -14, 9.0, -15.4, 0); b.wall(9.0, -11.4, 9.0, -10, 0);
  b.wall(14.6, -15.4, 14.6, -10, 0);
  // corner reflector: smooth half (left) and bumpy half (right) of a 45 degree bank
  b.wall(-W, -11.1, 0.0, -12.4, 0, { mat: 'white', noExt: true, t: 0.34 });
  b.bumpyWall(0.0, -12.4, W + 0.1, -13.7, 0, { side: 1, t: 0.34 });
  b.tee(0.9, 0, 0);
  b.cup(11.9, -0.12, -12.7);
  b.spots([
    { x: 0.85, z: -4.5, zone: 'fringe' },
    { x: -0.75, z: -10.0, zone: 'rough' },
    { x: 3.2, z: -13.55, zone: 'rock' },
    { x: 8.4, z: -11.75, zone: 'fringe' },
    { x: 13.6, z: -14.3, zone: 'rough' },
  ]);
  return b.done({
    capR: 0.31, capV: 4.6, wellR: 0.8, title: 'Dogleg Dave', pete: "Dave built this one himself. No straight line to the cup — bank it off the corner, and stay off the bumpy bit!",
    quipMake: "Dave would be proud. Dave is also asleep.", ringRadii: [0.7, 1.4, 2.2],
    path: [[0.9, -8], [0.3, -12.6], [6, -12.7]], theme: { hills: 7, pine: 0.8 }, billboardTag: 'DAVE\'S DOGLEG — NO STRAIGHT SHOTS',
  });
}

function hole3() {
  const b = new Builder("Pete's Windmill");
  const W = 1.2;
  b.slab(0, -4.5, 2 * W + 0.2, 23, 0);                      // run-in to windmill front (z 7 .. -16)
  b.hf(0, -19.5, 5.2, 13, 0, { bowls: [{ cx: 0.5, cz: -20, R: 1.9, depth: 0.14 }] });   // bowl green behind the windmill (z -13 .. -26)
  b.wall(-W - 0.1, BACK, -W - 0.1, -11.1, 0); b.wall(W + 0.1, BACK, W + 0.1, -11.1, 0);
  b.wall(-W - 0.1, BACK, W + 0.1, BACK, 0, { ext: 0 });
  b.windmill(-9.6, 0, { halfW: W + 0.1, omega: 1.20061, tunnel: 0.9 });
  b.rails(-2.6, -11.1, 2.6, -26, 0, { skip: 'b' });
  b.tee(0, 0, 0);
  b.cup(0.5, -0.14, -20);
  b.spots([
    { x: -0.95, z: -6.2, zone: 'fringe' },
    { x: 0.9, z: -8.4, zone: 'rock' },
    { x: 1.9, z: -17.5, zone: 'rough' },
    { x: -1.8, z: -21.5, zone: 'fringe' },
    { x: 0.85, z: -24.2, zone: 'rock' },
  ]);
  return b.done({
    title: "Pete's Windmill", pete: "Thread the tunnel while the sails swing past. Time it right — or the windmill will time you.",
    quipMake: "Nobody threads it like Pete. Except you, apparently.", ringRadii: [0.8, 1.6, 2.4],
    path: [[0, -9.6]], theme: { hills: 8, pine: 0.4 }, billboardTag: 'WINDMILL — SAILS NOT INCLUDED IN YOUR SCORE',
  });
}

function hole4() {
  const b = new Builder('The Ramp Jump');
  const W = LANE;
  const prof = curveProfile(3.4, 2, 31, 24);
  b.slab(0, -0.75, 2 * W, 16.5, 0);                        // run-up z 7.5 .. -9 (runs under the ramp start)
  b.rails(-W, BACK, W, -8, 0, { skip: 't' });
  b.ramp(0, -8, 0, 2 * W, prof, { depth: 3.4 });          // lip at z = -11.4
  const landTop = 0.45;
  b.hf(0, -20.1, 4.4, 9.0, landTop, { bowls: [{ cx: 0, cz: -21.4, R: 2.7, depth: 0.22 }] });   // bowl island z -15.6 .. -24.6
  b.wall(-2.2, -15.6, -2.2, -24.6, landTop); b.wall(2.2, -15.6, 2.2, -24.6, landTop); b.wall(-2.2, -24.6, 2.2, -24.6, landTop, { ext: 0.15 });
  b.slab(0, -16.9, 4.4, 2.6, landTop, { surf: 'sand', mat: 'sand', overlay: true });    // (looks only: sand apron)
  b.def.pieces.pop();
  b.water(-14, -34, 14, -11.5, -1.2);
  b.tee(0, 0, 0);
  b.cup(0, landTop - 0.22, -21.4);
  b.spots([
    { x: 0.9, z: -4.2, zone: 'fringe' },
    { x: -0.8, z: -7.2, zone: 'rough' },
    { x: 1.15, z: -16.9, zone: 'bunker' },
    { x: 1.55, z: -16.0, zone: 'water_edge' },
    { x: -1.45, z: -23.2, zone: 'rock' },
  ]);
  return b.done({
    title: 'The Ramp Jump', pete: "Big ramp. Bigger gap. Water's cold this time of year — don't come up short, and don't go long!",
    quipMake: "You flew! Pete's insurance guy is crying.", ringRadii: [0.7, 1.4, 2.0], killY: -4,
    path: [[0, -8], [0, -12], [0, -19]], theme: { hills: 9, pine: 0.5 }, billboardTag: 'JUMP OVER MY LAKE — FREE SPLASH',
  });
}

function hole5() {
  const b = new Builder('Sandy Gulch');
  b.hf(0, -6, 8.4, 27, 0, { bowls: [{ cx: -0.4, cz: -12.8, R: 1.6, depth: 0.12 }] });   // z 7.5 .. -19.5   x -4.2 .. 4.2
  b.slab(0, -4.8, 8.4, 3.2, 0, { surf: 'sand', mat: 'sand' });   // sand strip z -3.2 .. -6.4
  b.rails(-4.2, BACK, 4.2, -19.5, 0);
  // divider wall with a gap on the right
  b.wall(-4.2, -9.6, 1.4, -9.6, 0, { t: 0.4, mat: 'rock' });
  b.prism([[4.2, -12.5], [2.6, -12.5], [4.2, -14.5]], 0, { mat: 'rock' }); // right-wall reflector
  b.prism([[-4.2, -4.0], [-4.2, -2.4], [-2.8, -2.4]], 0, { mat: 'rock' });
  b.bump(0, -7.7, 8.4, 0); b.bump(0, -17.4, 8.4, 0);
  b.tee(-2.8, 0, 0);
  b.cup(-0.4, -0.12, -12.8);
  b.spots([
    { x: 1.6, z: -4.8, zone: 'bunker' },
    { x: 3.15, z: -8.4, zone: 'rock' },
    { x: -3.15, z: -8.0, zone: 'fringe' },
    { x: 2.7, z: -13.6, zone: 'rough' },
    { x: -2.9, z: -16.4, zone: 'fringe' },
  ]);
  return b.done({
    capR: 0.31, capV: 4.6, wellR: 0.8, title: 'Sandy Gulch', pete: "Sand eats speed, kid. Cup's hiding behind that wall — you'll need a double bank to get at it.",
    quipMake: "Double bank! Pete's pleased. Pete's also very sandy.", ringRadii: [0.7, 1.4, 2.0],
    path: [[2.9, -8.6], [-1.5, -15]], theme: { hills: 5, pine: 0.1, rocks: 30, leafColor: 0xb7b04a }, billboardTag: 'SANDY GULCH — BRING A SHOVEL',
  });
}

function hole6() {
  const b = new Builder('Bumper Alley');
  b.hf(0, -5, 7.4, 26, 0, { bowls: [{ cx: -2.5, cz: -15.2, R: 1.3, depth: 0.1 }] });                                 // z 8 .. -18
  b.rails(-3.7, BACK + 0.5, 3.7, -18, 0);
  b.bumper(-1.5, -6.2, 0, 0.5); b.bumper(1.6, -8.4, 0, 0.5); b.bumper(-0.4, -11.2, 0, 0.5);
  b.bumper(2.4, -13.2, 0, 0.4);
  b.wall(-3.7, -12.4, -0.5, -13.9, 0, { mat: 'rubber', rest: 1.0, t: 0.3 });     // shield: hides the left-back pocket
  b.wall(3.7, -15.0, 1.6, -16.3, 0, { mat: 'rubber', rest: 1.0, t: 0.3 });
  b.prism([[-3.7, -7], [-3.7, -9], [-2.4, -8]], 0, { mat: 'rubber' });
  b.tee(0.0, 0, 0);
  b.cup(-2.5, -0.1, -15.2);
  b.spots([
    { x: 2.25, z: -8.0, zone: 'rock' },
    { x: -2.7, z: -7.4, zone: 'fringe' },
    { x: 2.5, z: -14.6, zone: 'rough' },
    { x: -1.15, z: -16.7, zone: 'fringe' },
    { x: -2.85, z: -11.4, zone: 'rock' },
  ]);
  return b.done({
    title: 'Bumper Alley', pete: "Pinball with a putter. Ricochet your way down the alley — three bounces, one cup.",
    quipMake: "Ka-ching! Pete's pinball dreams are real.", ringRadii: [0.7, 1.4, 1.8],
    path: [[-1.0, -6.5], [1.2, -8.8], [0, -12]], theme: { hills: 6, pine: 0.3 }, billboardTag: 'BUMPER ALLEY — TILT AT YOUR OWN RISK',
  });
}

function hole7() {
  const b = new Builder('Ice Pass');
  const W = 1.1;
  b.slab(0, -10, 2 * W, 34, 0);                                  // ledge z 7 .. -27
  b.slab(0, -12, 2 * W, 14, 0, { surf: 'ice', mat: 'ice' });      // ice z -5 .. -19
  b.hf(0, -23.5, 4.4, 8.5, 0, { bowls: [{ cx: 0, cz: -24, R: 1.6, depth: 0.12 }] });                                 // end platform z -19.25 .. -27.75
  b.wall(-2.2, -19.25, -2.2, -27.75, 0); b.wall(2.2, -19.25, 2.2, -27.75, 0); b.wall(-2.2, -27.75, 2.2, -27.75, 0, { ext: 0 });
  b.wall(-W, BACK, W, BACK, 0, { ext: 0 });
  b.spinner('rotating bar', [{ sx: 2.3, sy: 0.4, sz: 0.28, ox: 1.15, oy: 0.2, oz: 0, mat: 'red' }, { sx: 0.3, sy: 0.9, sz: 0.3, ox: 0, oy: 0.45, mat: 'white' }], -W, 0, -12, 1.49897);
  b.tee(0, 0, 0);
  b.cup(0, -0.12, -24);
  b.spots([
    { x: 0.7, z: -11.2, zone: 'rock' },
    { x: 0.72, z: -14.2, zone: 'fringe' },
    { x: -0.68, z: -16.2, zone: 'rough' },
    { x: 1.35, z: -22.2, zone: 'fringe' },
    { x: -1.35, z: -26.2, zone: 'rock' },
  ]);
  return b.done({
    capR: 0.31, capV: 4.6, wellR: 0.8, title: 'Ice Pass', pete: "Narrow ledge, long drop, slick ice and a spinning bar. Soft hands, kid. Soft hands.",
    quipMake: "Smooth like a Zamboni. Pete approves.", ringRadii: [0.7, 1.4, 2.0], killY: -4,
    path: [[0, -12], [0, -19]], theme: { hills: 10, pine: 0.9, snow: true, fog: 0xdbe9f5, pineColor: 0x2f6f5a, leafColor: 0xdfeaf2 }, billboardTag: 'ICE PASS — NO LIFEGUARD ON DUTY',
    groundY: -5,
  });
}

function hole8() {
  const b = new Builder('Pipe Dream');
  const W = LANE, deckTop = 1.6, run = 8.0;
  b.slab(0, 0.5, 2 * W + 1.4, 13, deckTop);                       // upper deck z 7 .. -6, x -2 .. 2
  b.rails(-2, BACK, 2, -6, deckTop, { skip: 't' });
  b.wall(-2, -6, -W, -6, deckTop, { ext: 0.1 }); b.wall(W, -6, 2, -6, deckTop, { ext: 0.1 });
  const prof = [[0, 0], [run, -deckTop]];
  b.ramp(0, -6, deckTop, 2 * W, prof, { depth: 1.2, mat: 'metal' });
  const ang = Math.atan2(deckTop, run), len = Math.hypot(run, deckTop);
  for (const sx of [-W - 0.15, W + 0.15]) b.add({ k: 'box', x: sx, y: deckTop / 2 + 0.4, z: -6 - run / 2, sx: 0.3, sy: 1.0, sz: len, rot: 0, pitch: -ang, mat: 'metal', rest: 0.5, fric: 0.02, wallish: true, role: 'rail', hidden: true });
  b.def.decor.push({ k: 'tube', x: 0, y: deckTop / 2 + 0.55, z: -6 - run / 2, r: W + 0.35, len: len + 0.2, pitch: -ang, rot: 0 });
  b.def.decor.push({ k: 'cyl', x: 0, y: deckTop + 0.0, z: -6.05, r: W + 0.45, r1: W + 0.45, h: 0.3, rx: Math.PI / 2, mat: 'metal' });
  const lo = -6 - run;   // -14
  b.hf(0, lo - 8.5, 2 * W, 17.5, 0, { bowls: [{ cx: 0, cz: lo - 7.9, R: 1.3, depth: 0.1 }] });                           // lower lane z -12.5 .. -30
  b.slab(0, lo - 1.9, 2 * W, 3.0, 0, { surf: 'sand', mat: 'sand' });   // sand catcher
  b.wall(-W, lo + 0.2, -W, lo - 16, 0); b.wall(W, lo + 0.2, W, lo - 16, 0); b.wall(-W, lo - 16, W, lo - 16, 0, { ext: 0 });
  b.prism([[0, -1.2], [0.65, -2.4], [0, -3.6], [-0.65, -2.4]], deckTop, { mat: 'rock', h: 0.5 });
  b.slider('moving block', [{ sx: 1.5, sy: 0.55, sz: 0.4, mat: 'red', oy: 0 }], 0, 0.28, lo - 6.0, 0.9, 0, 0, 3.4, 0);
  b.tee(0, deckTop, 0);
  b.cup(0, -0.1, lo - 7.9);
  b.spots([
    { x: 1.05, z: -2.2, zone: 'fringe' },
    { x: -1.15, z: -4.2, zone: 'rock' },
    { x: 0.7, z: lo - 1.7, zone: 'bunker' },
    { x: 0.85, z: lo - 4.6, zone: 'rock' },
    { x: -0.85, z: lo - 11.5, zone: 'rough' },
  ]);
  return b.done({
    capR: 0.31, capV: 4.6, wellR: 0.8, title: 'Pipe Dream', pete: "Down the drain pipe, kid! It drops you a whole level — then a sliding block wants a word before the cup.",
    quipMake: "Down the pipe and into the cup. Plumber's dream.", ringRadii: [0.6, 1.0, 1.25], killY: -5, groundY: -3.5,
    path: [[0, -6], [0, -14], [0, -20]], theme: { hills: 8, pine: 0.4 }, billboardTag: 'PIPE DREAM — DRAINS TO THE CUP',
  });
}

function hole9() {
  const b = new Builder("Pete's Finale");
  const W = LANE;
  b.slab(0, -1.5, 2 * W, 17, 0);                                   // run-up z 7 .. -10 (under ramp start)
  b.rails(-W, BACK, W, -9, 0, { skip: 't' });
  const prof = curveProfile(3.2, 3, 26, 16);
  b.ramp(0, -9, 0, 2 * W, prof, { depth: 3.0 });                   // lip at z=-12.2
  b.water(-9, -26, 9, -12.3, -1.2);
  b.slab(0, -21.6, 2 * W, 12, 0.35);                               // landing + approach z -15.6 .. -27.6 (to the corner)
  b.wall(-W, -15.6, -W, -27.6, 0.35); b.wall(W, -15.6, W, -24.5, 0.35);
  b.wall(-W, -27.6, 0.0, -27.6, 0.35, { ext: 0 });
  b.wall(-W, -24.6, 0.0, -25.9, 0.35, { mat: 'white', noExt: true, t: 0.34 });    // banked corner (smooth)
  b.wall(0.0, -25.9, W + 0.1, -27.2, 0.35, { mat: 'white', noExt: true, t: 0.34 });
  b.tee(0, 0, 0);
  b.spots([{ x: 0.9, z: -6.0, zone: 'fringe' }]);
  const top = 0.35;
  b.push(W, -26.0, -Math.PI / 2);     // leg 2 along +X (centre line z=-26.0); local -Z = world +X
  b.slab(0, -10.8, 2 * W, 21.6, top);                               // base for the whole leg (x 0 .. 21.6)
  b.wall(-W, 0, -W, -12.3, top); b.wall(W, 0, W, -12.3, top);
  b.slab(0, -1.7, 2 * W - 0.1, 2.6, top, { surf: 'boost', mat: 'turf', push: [0, -15] });      // boost pad 1 (out of the corner)
  b.windmill(-4.6, top, { halfW: W, omega: 1.34640, tunnel: 1.75, phase: 0.4 });
  b.slider('gate', [{ sx: 2 * W - 0.05, sy: 0.9, sz: 0.25, mat: 'teal' }], 0, 1.0, -7.2, 0, 0.55, 0, 3.5, 0);
  b.slab(0, -9.1, 2 * W, 2.2, top, { surf: 'current', mat: 'turf', push: [-3.0, 0] });         // river
  b.slab(0, -11.8, 2 * W - 0.1, 3.2, top, { surf: 'boost', mat: 'turf', push: [0, -10] });     // boost pad 2 (run at the tiers)
  const rp = []; for (let i = 0; i <= 12; i++) { const u = i / 12; rp.push([0.4 + 5.6 * u, 0.8 * u * u * (3 - 2 * u)]); } rp.unshift([0, 0]);
  b.ramp(0, -13.4, top, 3.8, rp, { depth: 1.4 });                  // smooth swell up to the top tier (no launch)
  b.wall(-1.9, -13.4, -1.9, -26.5, top + 0.4); b.wall(1.9, -13.4, 1.9, -26.5, top + 0.4);
  b.hf(0, -22.9, 3.8, 7.0, top + 0.8, { bowls: [{ cx: 0, cz: -23.2, R: 1.6, depth: 0.1 }] });  // top tier + cup  (z -19.4 .. -26.4)
  b.wall(-1.9, -25.0, 1.9, -25.0, top + 0.8, { ext: 0.2, rest: 0.1, t: 0.4 });   // soft backstop: a fast ball drops back into the cup
  b.wall(-1.9, -26.5, 1.9, -26.5, top + 0.8, { ext: 0.2 });
  b.cup(0, top + 0.7, -23.2);
  b.spots([
    { x: 0.5, z: -3.4, zone: 'rock' },
    { x: 0.8, z: -7.7, zone: 'water_edge' },
    { x: -0.85, z: -11.3, zone: 'rough' },
    { x: 1.15, z: -24.1, zone: 'fringe' },
  ]);
  b.pop();
  return b.done({
    capR: 0.31, capV: 4.8, wellR: 0.8, title: "Pete's Finale", pete: "Ramp, banked turn, windmill, sliding gate, river and a tiered green. You are NOT prepared!",
    quipMake: "You were prepared after all. Pete's speechless. (Not really.)", ringRadii: [0.6, 1.1, 1.6], killY: -5,
    path: [[0, -9], [0, -16], [0, -26.5], [6, -26], [14, -26]], theme: { hills: 10, pine: 0.5 }, billboardTag: "FINALE — YOU ARE NOT PREPARED!",
    billboardText: ["PETE'S FINALE", 'NOT PREPARED!', 'THE BIG ONE. ONE SHOT.', 'EXIT 42  •  SINCE 1987  •  NO REFUNDS'],
  });
}

export const HOLES = [hole1, hole2, hole3, hole4, hole5, hole6, hole7, hole8, hole9];
export const HOLE_COUNT = HOLES.length;
export function buildHole(n) { const d = HOLES[n - 1](); d.id = n; return d; }
