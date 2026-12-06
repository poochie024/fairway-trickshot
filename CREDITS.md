# Credits

All third-party assets are CC0 / permissively licensed. Nothing from Golf Battle / Miniclip is used — only the *style and feel* (3D mini-golf, drag-back aiming, chase camera, lucky-shot bullseye rings) is referenced.

## Textures (CC0, [ambientCG](https://ambientcg.com))
Downscaled to 512–1K JPEG; colour + normal maps only (in `assets/`).
- **Grass004** – turf and terrain
- **Ground054** – dirt
- **Wood049** – rails
- **Rock030** – rocks, plinths, stone blocks
- **Ice002** – ice sheet
- **Rubber004** – bumpers

## Sky / lighting (CC0, [Poly Haven](https://polyhaven.com))
- **kloofendal partly cloudy** HDRI → `assets/sky.hdr` (background + image-based lighting)

## Libraries (vendored in `vendor/`)
- **three.js r187** (MIT) – `vendor/three/` (`three.module.js`, `three.core.js`, `HDRLoader.js`, `RGBELoader.js`). © three.js authors.
- **Rapier 0.21 (`@dimforge/rapier3d-compat`)** (Apache-2.0) – `vendor/rapier.mjs` (WASM embedded), license in `vendor/RAPIER-LICENSE`. © Dimforge.

## Everything else
Geometry, sand/water/ball/flag/billboard textures (generated on canvas at load), WebAudio synthesised sounds, UI and code were created for this project. No audio files, no web fonts, no network requests at runtime.
