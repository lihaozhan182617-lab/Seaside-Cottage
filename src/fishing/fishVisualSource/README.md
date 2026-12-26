# Fish visual source / 鱼体原始模型

Tidewater, Copyright (c) 2026 DRG Software Solutions LLC, MIT. Complete original license: LICENSE-TIDEWATER.txt. Local source reference: R188 Island pinned references/tidewater/src/world/fish.

- FishGeometry.js: original procedural anatomical meshes (only Three import adapted), original swim pose with mouth cavity and eye domes.
- FishSpecies.js: original anatomy/skin tables. The 18 actual catchable fish identifiers and length-weight relations are those of FishTable.js; no fish images or flat proxy meshes are substituted.
- fishSkinShaders.js: original FishMaterial props color, gills, eye, fin, scale height, roughness, metalness, coat and species marking functions; engine-specific table, camera and frame accesses bridged to existing Three physical materials. Reversed smoothstep translated to its intended scalar Hermite form. The original spatial fin membrane alpha coverage is maintained with deterministic screen-coordinate dither. Island's renderer has no bespoke forward transmission channel; a small fill of the original transmission hue models that component without a separate renderer or texture. This is an explicit material integration difference, not a claim of pixel-identical output.
- fishVisual.js: actual total length measured by the model bounding box in meters, iso-scale for all axes. The outer Group's origin is at the snout, head axis +Y, tail -Y. Shared immutable geometry/material objects are cached; per-catch Group/Mesh transforms only.

CPU acceptance: `node tests/10-fish-visual-cpu.mjs`. Real GPU scene acceptance is separate. No media/music or extra graphics engine has been imported.
