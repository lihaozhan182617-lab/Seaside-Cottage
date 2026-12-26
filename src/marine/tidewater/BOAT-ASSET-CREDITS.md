# Tidewater boat-source credits / 船舶原始素材与代码授权

- **Tidewater © 2026 DRG Software Solutions LLC**, MIT licensed. Full original notice in `LICENSE-TIDEWATER.txt` (copied verbatim from the project's pinned local Tidewater reference).
- Original procedural geometry: BoatModel.js, its boat/DeckGear.js, GeoKit.js, HullBuilder.js, HullLines.js, Running.js, Wheelhouse.js. BoatShapeUtils.js is the original pure triangulation helper from Tidewater.
- Original seven procedural material functions (including MaterialX-style gradient noise) retained in BoatMaterials.js, wired to Island's established Three/WebGPU TSL nodes. The existing browser game renderer, world, physical solver and lighting are not replaced. Only the boat's mesh materials and visual controls are adapted.
- The wheel, throttle, radar, propeller, rudder, deck gear, hull volume, hydrodynamics anchors and dimensions retain the original model.
- No Tidewater runtime engine, NPC, external third-party asset, audio recording, or song has been included by this geometry/material component.
- CPU source-equivalence and shader generation: `node tests/09-boat-model-cpu.mjs`; tests deliberately do not launch any GPU process.
