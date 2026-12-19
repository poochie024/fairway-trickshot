# Pete's Roadside Putt-Putt

A mobile-first 3D mini-golf game (Three.js + Rapier). Three courses, nine holes each. Two tracks:

- **Trick Shot** is free. **Retry** means a miss lets you try the hole again (score is attempts, with stars). **Hardcore** is one miss and the run is over.
- **Par 3** is stroke play with a 6-stroke cap, gathering, a bag, Pete's shop, and a daily chest. It is open to everyone until shortly before the Jan 13 mint. `PAR3_MEMBERS_ONLY` in `src/model.js` is the one switch that closes it to non-members. It defaults to `false`. The member-card preview only becomes a way in after that switch is on. It does not unlock Par 3 while the switch is off.

The player lands on **Pete's Front Counter** and comes back there after a round. Progress still lives in `localStorage` (`fairway.trickshot.v1` and `fairway.gathering.v1`). Those keys are not wiped or rewritten when a cloud copy arrives.

## Run the game
Static site. From this folder:

    python3 -m http.server 8000

Open http://localhost:8000/ . Portrait phone is the layout that matters.

Useful URLs: `?course=1` (Training), `?course=2`, `?course=3` (or `course2` / `course3`), `?mode=hard|hardcore|normal`, `?hole=4`, `?member=1` (preview the member tag; it does not gate Par 3), `?api=http://127.0.0.1:8787` (scorebook), `?api=off` (stay on this phone).

`?unlock=all` and `window.__fairway` are **not** in the public page. Open `dev.html` for the internal build (course-aware `shoot`, `simulate`, `solution`, and the unlock toggle). The public deploy is `dist/`, built with `node tools/build-public.mjs`. It omits `dev.html`, `src/internal.js`, and `src/solutions*.js`.

## Scorebook
A finished trick-shot or par-3 card stores every shot as `yaw`, `power`, and the release tick, plus the round seed. The scorebook replays those shots with `src/sim.js` and either confirms the card or rejects it.

Physics, checked against the code: the sim steps at a fixed 120 Hz (`DT` in `src/consts.js`). Moving obstacles are `kinPose`, a pure function of phase and the clock. Each trick-shot attempt builds a fresh world (`Sim.build` from `resetBall` / `loadView`). Nothing in `src/sim.js` calls `Math.random`.

The round seed comes from the scorebook before the first shot. Each attempt derives its own seed (`attemptSeed`) and shifts **tee**, **wind**, and **obstacle phase**. On a Par 3 hole the wind is set with the first stroke and held for the rest of that hole; later strokes still move obstacle phase. Wind accelerates the ball only while it is in the air, so a grounded roll is not bent or reversed. Recorded heroes in `solutions*.js` are for the authored holes. They do not replay on a stamped card. If the scorebook can't be reached, play continues on a local seed and the card stays on the phone, unverified. A wallet is not required.

Verify locally (this is the check that actually runs):

    npm test
    OWNER_TOKEN='choose-a-long-secret' node tools/scorebook.mjs

`npm test` runs the wind and replay tests, `node tools/solve.mjs --verify`, and `node tools/verify-demo.mjs`.

The scorebook listens on http://127.0.0.1:8787 . The owner book is http://127.0.0.1:8787/owner . It is not linked from the game, and `dist/` does not contain it.

### Owner book
Phone page for sessions, retention, holes, makes, misses, mode, quits, and economy (gather, bag, shop, chest), with Par 3 broken out while it is open to everyone. Verification counts (verified, rejected, pending, allowlist) come from the round rows.

Protection: the page is a lock. Numbers load only from `GET /v1/owner` with `Authorization: Bearer <OWNER_TOKEN>`. A wrong key gets 401. The response has no cross-origin header, so the game on another origin cannot read it. On Cloudflare, set the secret with `npx wrangler pages secret put OWNER_TOKEN` (free; the value is not stored in the repo). Leave the secret unset and the route answers 503. The token is not printed in the server log.

One dashboard load is three indexed queries, capped at 100 accounts, 400 rounds (no shot lists), and 150 event batches. The page says how many rows that request actually read.

`tools/solve.mjs --verify` replays the authored heroes for all three courses (no seed). `tools/rate.mjs` and `tools/box.mjs` are the make-rate and window probes. `tools/solve2.mjs` and `tools/solve3.mjs` are the older course searches.

### Server replay
Workers Paid is on ($5 USD per month). `/v1/health` reports `replay: true`, and `/v1/sync` replays the card with `src/sim.js` before it stores a verified or rejected result. A training-hole replay measures about **16–32ms** of CPU after warmup (the first call in a process was ~118ms). That does not fit Workers Free, which allows **10ms** of CPU and returns error 1102. Do not deploy this build onto a Free plan.

The Worker + D1 path is the data layer too: anonymous account id, the issued seed, the shot list, cloud save of the two local keys, and **one analytics batch per sync** (session, holes reached, makes, misses, mode, quit, economy). Not one row per shot. If D1 returns a daily-limit error, the client keeps the card locally and retries later. Play does not stop.

| | Free tier (do not exceed on purpose) |
|---|---|
| Workers | 100,000 requests/day, 10ms CPU |
| D1 | 5M rows read/day, 100k rows written/day, 5 GB, 500 MB per database |

Since 1 Sep 2026, D1 **fails the query** when the daily cap is hit.

### Hosting order (owner approval — not done here)
GitHub Free only serves Pages from a **public** repo. Making `poochie024/fairway-trickshot` private before the new host is live takes the current site down. Do this in order. Do not skip ahead.

1. Review and merge this PR only when the live site is allowed to change. Merging runs the Pages workflow, which now publishes `dist/` (the public build) rather than the whole repo.
2. Use the Cloudflare account that already has Workers Paid. Replay does not run on the free CPU cap.
3. `npx wrangler login`.
4. The production D1 database id is already in `wrangler.toml` (`fairway-scorebook`). Do not create another database.
5. The live database already has `accounts`, `rounds`, and `events`. Apply the auth migration before deploying this slice. It only adds tables (`CREATE TABLE IF NOT EXISTS`) and does not drop or rewrite those rows:
   `npx wrangler d1 execute fairway-scorebook --remote --file=worker/migrations/002_accounts_auth.sql`
   A brand-new database can use `worker/schema.sql` instead. That file includes the same auth tables and is also idempotent.
6. `node tools/build-public.mjs`
7. `npx wrangler pages deploy dist --project-name fairway-trickshot` — this is the **free** `*.pages.dev` host. Not deployed by this PR. Do not attach a custom domain (leave the pages.dev subdomain).
8. Open the pages.dev URL, play a stamped round against the function, and confirm the game loads.
9. Point people at the pages.dev URL.
10. **Only then** set the GitHub repo to private, and turn off GitHub Pages. If you flip private first, the github.io link dies and there is nothing behind it.

Repo visibility was not changed. Nothing was deployed. Pinata and on-chain SVG belong to the later NFT art pipeline; they are not in this slice. A real wallet link, mint, and payments are not in this slice either. The counter leaves a disabled wallet slot and a member-tag spot for after the mint.

What is stubbed: tournament rules (the entry sheet is real, the rules are not), real membership (the tag preview is display-only while Par 3 is open), and wallet link. In-worker replay is wired (`replay: true` on `/v1/health`). Par 3, gathering, the bag, the shop, and chests write the same analytics batch as trick shot.

## Controls (touch first, mouse works too)
- Drag back from the ball (slingshot) and release to shoot; pull length = power.
- Drag anywhere else to orbit the camera; pinch or wheel to zoom.
- Cup rings are visual feedback only (no scoring effect).

## Files
- `index.html` – CSS and screens, including Pete's Front Counter. `dev.html` – internal build entry (not in the public deploy).
- `src/sim.js`, `consts.js`, `geom.js`, `builder.js` – deterministic fixed-120 Hz Rapier simulation and the course-building DSL.
- `src/course.js`, `course2.js`, `course3.js`, `courses.js` – Training, Course 2, and Course 3.
- `src/solutions.js`, `solutions2.js`, `solutions3.js` – authored heroes. Shipped in the repo for the solver. Omitted from `dist/`.
- `src/attempt.js`, `replay.js`, `verify.js`, `score.js`, `ledger.js`, `scorebook.js`, `counter.js` – seeds, replay, the local account, and the Front Counter.
- `src/gather.js`, `gatherSave.js` – gathering, bag, shop, chests. Numbers are unchanged.
- `src/view.js`, `materials.js`, `camrig.js`, `fx.js`, `audio.js`, `save.js`, `game.js`, `main.js` – rendering and the state machine.
- `functions/v1/` – Cloudflare Pages functions (D1). `functions/_lib/replay.js` turns replay on for `/v1/health` and `/v1/sync`. `functions/v1/auth/` – passkey and one-time transfer-code routes. `worker/schema.sql` – the tables. `worker/migrations/002_accounts_auth.sql` – apply this to the live D1 database before deploying auth. `wrangler.toml` – Pages + the production D1 binding. No secrets in that file.
- `vendor/` three.js r187 and Rapier 0.21; `assets/` textures and HDRI.
- `tools/solve.mjs`, `solve2.mjs`, `solve3.mjs`, `box.mjs`, `rate.mjs`, `verify-demo.mjs`, `scorebook.mjs`, `build-public.mjs`.

## Debug hook (internal build only)
Open `dev.html`, then `window.__fairway`: `state` (includes `course`), `setCourse(id)`, `loadHole(n)`, `shoot(yaw, power)`, `holeInfo(n)`, `solution(n)`, `simulate(n, yaw, power, t)`, `unlockAll()`, `finishRound()`, `fps()`. `simulate` / `solution` / `holeInfo` follow the active course (Training, Course 2, or Course 3). The public page does not set `window.__fairway`.

## Challenges and recorded solutions
Yaw is in radians (0 = down the course, + = right), power 0..1, `t` is the obstacle-clock tick (120 Hz) at release. It only matters for moving obstacles. In live play the clock runs while you aim, so on timed holes the player's release moment decides it; the debug hook can force `t`. `tol` is the measured half-width of the make window per axis **with the other axes held at the solution** (power in percentage points of the full pull, `t` as the total real-time window). Windows were widened in run 2 and every centre was re-picked by `tools/box.mjs` (largest all-make box).

| # | Challenge | Trick | yaw | power | tol yaw | tol power | timing window |
|---|---|---|---|---|---|---|---|
| 1 | The Warm-Up | straight roll over a speed bump into a dished green | 0 | 0.575 | ±0.080 (±4.6°) | ±4.0% | – |
| 2 | Dogleg Dave | bank off the corner, avoid the bumpy wall | -0.2067 | 0.6755 | ±0.023 (±1.3°) | ±2.9% | – |
| 3 | Pete's Windmill | thread the tunnel past the sails | 0 | 0.8265 | ±0.0355 (±2.0°) | ±6.8% | 0.78 s |
| 4 | The Ramp Jump | jump the water gap onto a bowl green | -0.0114 | 0.8618 | ±0.021 (±1.2°) | ±3.4% | – |
| 5 | Sandy Gulch | sand eats speed; double bank to the hidden cup | 0.7147 | 0.8895 | ±0.0395 (±2.3°) | ±2.6% | – |
| 6 | Bumper Alley | ricochet through bumpers | 0.293 | 0.6855 | ±0.0335 (±1.9°) | ±7.4% | – |
| 7 | Ice Pass | slick ice, narrow ledge, spinning bar | 0 | 0.391 | ±0.018 (±1.0°) | ±5.1% | 3.4 s |
| 8 | Pipe Dream | down a pipe a level, past a sliding block | 0.2227 | 0.7197 | ±0.048 (±2.8°) | ±4.3% | 0.65 s |
| 9 | Pete's Finale | ramp, banked turn, boost, windmill, gate, river, tiered green | -0.0418 | 0.8035 | ±0.0195 (±1.1°) | ±1.9% | 0.70 s |

Compare run 1: hole 1 was ±0.4% power; the rest were between ±0.57° and ±2.5° yaw and ±1.4–5.8% power.

### What changed to widen the windows
- **Hole 1** was rebuilt: shorter lane, cup centred (no offset), a deeper/wider dished green (R 2.0 m, 20 cm deep), a generous cup (capture radius 0.34 m, drop speed up to 6 m/s) and a *soft backstop* (restitution 0.08) just behind the cup so an over-hit ball drops back instead of skipping off. Any pull from about 53–61% power within ±5.7° makes it; a casual player should get it in a few tries.
- Per-hole cup capture is now data-driven (`capR`, `capV`, `wellR` in the hole def; cup rim/hole visuals scale with `capR`). Holes 2, 5, 7, 8 use capR 0.31 / capV 4.6; hole 9 uses 0.31 / 4.8.
- **Hole 9**: soft backstop on the top tier, a wider windmill tunnel (1.5 -> 1.75 m).
- Everything else keeps its layout; recentring on the middle of the window did most of the work.
- Still tricks, not gimmes: a random shot (yaw uniform ±0.9 rad, power 0.2–1, random clock) makes hole 1 in ~32% (tutorial, the rails funnel wild shots), and 0.4–5% on the rest (`tools/rate.mjs`; 500 shots/hole: h2 3.8%, h3 3.0%, h4 4.4%, h5 0.8%, h6 5.0%, h7 0.4%, h8 2.6%, h9 1.2%).
- Targets missed, honestly: **hole 9** is ±1.1° / ±1.9% (target was ±1° / ±2.5%; kept as the hardest) and hole 7's yaw is right at ±1.0°. The windmill/gate timing couples with power, so the real joint window on timed holes is a diagonal and smaller than the per-axis numbers (`tools/box.mjs` prints the all-make joint box too, e.g. hole 9 ±0.6° / ±1.5%).

Every solution was found by the solver. `node tools/solve.mjs --verify` replays all 27 authored heroes (9/9 on each course). The old `tools/e2e.mjs` browser script is not in this repo. Unlock-all and `?unlock=all` exist only in the internal build (`dev.html`).

## Honest visual gaps (vs. Golf Battle)
- Low-poly/primitive scenery (cone/blob trees, bushes, rocks; run 2 added poplars, bushes and pebble clusters); no characters, no animated crowd; Pete is a billboard.
- Hand-made obstacle geometry from boxes/extrusions; no modelled props or detailed decals. Water got a second scrolling normal layer and sheen but is still a flat transparent plane with no shoreline foam or depth fade.
- Confetti/particles are flat square/round point sprites (size now capped so they cannot fill the screen); no post-processing bloom/AA beyond the renderer defaults.
- Turf: run 2 blends a second rotated/rescaled sample plus broad noise so tiling is much less visible, but long rail skirts and the dark rock skirts still repeat up close; sand is plain compared to the other surfaces.
- The mid-flight screenshot is grabbed in real time on a software renderer, so it lands a bit after take-off rather than at the apex.

## Known issues / untested
- **Untested on real devices**: iOS Safari, Android Chrome, real finger touch feel, haptics, multi-touch pinch. Touch was exercised only through headless Chrome with CDP touch events at 390x844.
- **Audio** (WebAudio synth) is implemented but was never listened to — only checked for errors.
- **Performance** on a real GPU is unmeasured; the headless run uses software rendering (SwiftShader), so fps there says nothing about phones. Shadow and pixel-ratio quality can be changed in Settings.
- Timed holes (3, 7, 8, 9) were verified with a forced clock tick; nobody has played them with a real-time release. The total `t` windows are 0.65–3.4 s, which suggests it's doable.
- Rapier results are deterministic in one engine build but cross-browser/WASM float determinism wasn't compared.
