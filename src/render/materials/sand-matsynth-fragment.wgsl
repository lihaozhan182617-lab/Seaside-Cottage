fn sand_matsynth_fragment(cloudMap:texture_2d<f32>, heights: texture_2d<f32>, states: texture_2d<f32>, detail: texture_2d<f32>, surf: texture_2d<f32>, foam: texture_2d<f32>,
    caustics: texture_2d<f32>, shadowMap: texture_depth_2d_array, occlusion: texture_2d<f32>, skyMap: texture_2d<f32>, landing: texture_2d<f32>,
    grainColor: texture_2d<f32>, grainShape: texture_2d<f32>, detailColor: texture_2d<f32>, detailShape: texture_2d<f32>, noiseMap: texture_2d<f32>, rippleMap: texture_2d<f32>,
    far: texture_2d<f32>, smp: sampler, sandSmp: sampler, detailSmp: sampler, p: vec3<f32>, pixel: vec4<f32>, trialAlbedo: texture_2d<f32>, trialNormalRough: texture_2d<f32>, trialMean: vec3<f32>, trialMix: f32) -> mat4x4<f32> {
  let dx = dpdx(p.xz);
  let dy = dpdy(p.xz);
  // Slope of the drawn triangle.
  let across = cross(dpdx(p), dpdy(p));
  let chord = -across.xz / select(across.y, 1e-9, abs(across.y) < 1e-9);
  let toEye = frame_eye().xyz - p;
  let dist = length(toEye);
  let v = toEye / dist;
  let noise = interleaved_noise(pixel.xy, frame_grid().w);
  let inside = domain_mask(p.xz);
  // The simulated surface: the main grid as a B-spline plus the fine relief around the visitor, the two
  // halves of sandsim_surface. The relief alone also decides where water lingers.
  let footprint = min(max(length(dx), length(dy)), 4.0 * sqrt(max(abs(dx.x * dy.y - dx.y * dy.x), 1e-12)));
  var fine = sandsim_relief(detail, detailSmp, p.xz, frame_sandWindow(), footprint) * inside;
  var shape = sandsim_spline(heights, smp, p.xz, DOMAIN_SIZE) + fine;
  // The mesh meets the surface only at its vertices, 2.5 cm and more apart. Across the foot of a wall a
  // triangle is a chord whose lower part hangs over the ground in front: shaded at its own place, it was
  // lit, shadowed, rippled and coloured as that ground, in teeth as wide as the triangles. It
  // stands for the wall at its own height, so it is shaded there; only where the surface straight below
  // or above is nearer, the point stays where it is (the last centimetre at the foot, else light slivers).
  let miss = p.y - shape.x;
  var at = p.xz;
  if (inside > 0.0 && abs(miss) > 0.0005 && dot(chord, chord) > 0.36) {
    let side = bed_onSurface(heights, detail, smp, detailSmp, p, normalize(chord), miss, footprint);
    if (length(side - p.xz) < abs(miss)) {
      at = side;
      fine = sandsim_relief(detail, detailSmp, at, frame_sandWindow(), footprint) * inside;
      shape = sandsim_spline(heights, smp, at, DOMAIN_SIZE) + fine;
    }
  }
  let q = vec3f(at.x, p.y, at.y);
  var macroSlope = shape.yz * inside;
  var state = sand_stateSmooth(states, smp, q.xz, DOMAIN_SIZE);
  var ground = vec4f(0.0);
  if (inside < 1.0) {
    // Over a step that grows smoothly with the distance: one taken from the triangle's size on screen jumps
    // from triangle to triangle and draws their edges into the light.
    ground = bed_farShape(far, smp, q.xz, clamp(0.03 * dist, 0.25, 6.0));
    macroSlope = mix(ground.yz, macroSlope, inside);
    // Beyond, the sand is wet and dry by its height, as it starts out inside. Not the state at the rim
    // carried outwards: where a beach crosses the rim, the shoreline lies elsewhere a few metres on, and
    // the rim's wet sand drew a straight sheet of water across the dry beach there.
    state = mix(bed_farState(q.xz, p.y), state, inside);
  }
  // Drops that came down leave wet specks.
  state.x = max(state.x, spray_landing(landing, smp, q.xz, frame_landing().xyz).w);
  // Wave ripples below, wind ripples above. The face of the beach between them is washed smooth,
  // so the two patterns never meet.
  let border = frame_sunLight().w + 0.03 * gnoise(q.xz * 0.9) + 0.012 * gnoise(q.xz * 3.7);
  state.z *= smoothstep(0.06, 0.17, abs(p.y - border - 0.06));
  let light = water_light(surf, foam, caustics, smp, q);
  let submerged = smoothstep(0.0, 0.004, light.depth);

  var P: sand_Point;
  P.xz = q.xz;
  P.y = p.y;
  P.dx = dx;
  P.dy = dy;
  P.state = state;
  P.macroSlope = macroSlope;
  P.wind = frame_wind().xy;
  P.waves = frame_wind().zw;
  P.flavour = sand_rippleFlavour(p.y, border);
  P.submerged = submerged;
  P.relief = fine.x;
  // Light arrives steeper below the surface.
  let sun = frame_sun().xyz;
  P.sun = normalize(mix(sun, sand_refractedSun(sun), submerged));
  P.eye = v;
  var S = sand_surface(P, grainColor, grainShape, detailColor, detailShape, noiseMap, rippleMap, sandSmp);
  // Optional finite 0.4 m Matsynth Earth Sandy swatch. Visual only, no periodic tiling.
  // A=0 bypasses all samples and all modifications. Original maps and film remain authoritative.
  if (trialMix > 0.0) {
    let local = q.xz - vec2f(8.18,4.78);
    let edge = max(abs(local.x),abs(local.y));
    let patchWeight = 1.0 - smoothstep(0.13,0.19,edge);
    let face = 1.0 - smoothstep(0.35,0.70,length(macroSlope));
    let farWeight = 1.0 - smoothstep(4.0,9.0,dist);
    let footprintWeight = 1.0 - smoothstep(0.010,0.035,max(length(P.dx),length(P.dy)));
    let dry = 1.0-clamp(S.wet,0.0,1.0);
    // The original detail sampler is repeat + linear/trilinear, anisotropy=1.
    // Conservative finite texture-footprint margin (2x both pixel axes + 2 texels) fades before edges.
    let guardM = 2.0*(length(P.dx)+length(P.dy))+2.0*0.4/512.0;
    let interiorWeight = smoothstep(guardM,guardM+0.018,0.2-edge);
    let wt = clamp(trialMix,0.0,1.0)*patchWeight*face*farWeight*footprintWeight*interiorWeight*(1.0-submerged)*dry;
    if (wt > 0.0) {
      // PNG rows increase world +Z (flipY=false); finite conservative footprint fade avoids repeat seams.
      let uvTrial = local / 0.4 + vec2f(0.5);
      let uvDx = P.dx / 0.4;
      let uvDy = P.dy / 0.4;
      let albedo = textureSampleGrad(trialAlbedo,detailSmp,uvTrial,uvDx,uvDy);
      let nr = textureSampleGrad(trialNormalRough,detailSmp,uvTrial,uvDx,uvDy);
      let ratio = clamp(albedo.rgb / max(trialMean,vec3f(0.04)),vec3f(0.75),vec3f(1.25));
      S.albedo *= mix(vec3f(1.0),ratio,0.30*wt);
      // GL tangent RGB encodes (world nx, -nz, ny); original S.slope = (-nx/ny,-nz/ny).
      // Dividing by positive z cancels interpolated normal magnitude without extra normalization.
      let tn = nr.rgb*2.0-vec3f(1.0);
      let slopeTrial=clamp(vec2f(-tn.x,tn.y)/max(tn.z,0.25),vec2f(-0.6),vec2f(0.6));
      S.slope += slopeTrial*(0.10*wt);
      S.roughness = clamp(S.roughness + clamp(nr.a-S.roughness,-0.12,0.12)*(0.45*wt),0.05,1.0);
    }
  }
  // The film pattern drifts slowly while the water drains.
  let F = sand_filmAt(noiseMap, sandSmp, q.xz, dx, dy, state.y * (1.0 - submerged), S.height + fine.x, frame_eye().w);
  S = sand_soakMargin(S, F);
  // Natural bed sediment variation in world metres, no changes to actual dynamic bed Y/physics.
  // Two broad granulometry scales keep sand ripples visible; darker deposits collect on slopes.
  let seaBed = submerged * smoothstep(0.20,0.8,light.depth);
  if(ISLAND_AUTHORED && seaBed>0.001){
    let beds=0.62*gnoise(q.xz*0.42+vec2f(27.2,3.1))+0.38*gnoise(q.xz*1.1+vec2f(-4.5,19.3));
    let mineral=smoothstep(0.06,0.32,beds+0.20*clamp(length(macroSlope),0.0,0.8))*seaBed;
    let fineSed=0.5+0.5*gnoise(q.xz*3.7+vec2f(3.2,-12.0));
    S.albedo*=mix(vec3f(1.0),vec3f(0.76,0.81,0.78),0.70*mineral)*mix(1.0,0.93+0.14*fineSed,seaBed);
    S.roughness=mix(S.roughness,max(S.roughness,0.73),0.22*mineral);
  }
  if(ISLAND_AUTHORED && COAST_VISUALS){
    let coast=bottle_coast(far,smp,q.xz);
    // Dry ground retains its real sand, grain and ripples. Mineral deposits near
    // the approved crag modify optical substrate, not the physical bed or wet line.
    let rock=coast.y;
    S.albedo*=bottle_tint(coast,light.depth);
    S.roughness=mix(S.roughness,max(S.roughness,0.76),rock*0.28);
  }
  let trail=island_path(q.xz)*smoothstep(0.05,0.2,p.y)*(1.0-submerged);
  S.albedo=mix(S.albedo,S.albedo*vec3f(0.86,0.83,0.77),trail);
  var cover = vec4f(0.0);
  if (inside < 1.0) { cover = bed_coverAt(far, smp, q.xz); }
  // Only in a scene with a canopy (SCENE_COVER): elsewhere the coarse mesh lies a little off the ground too.
  let lifted = select(0.0, (p.y - (ground.x - cover.w)) * (1.0 - inside) * (1.0 - submerged), SCENE_COVER);
  cover = vec4f(cover.xy * (1.0 - inside), cover.zw);
  let edge = select(0.0, ground.w * (1.0 - inside) * (1.0 - submerged), SCENE_COVER);
  if (lifted > 0.04 || edge > 0.3 || max(cover.x, cover.y) > 0.0) { S = bed_dress(S, q.xz, cover, macroSlope, lifted, edge); }
  let smoothNormal = normalize(vec3f(-macroSlope.x, 1.0, -macroSlope.y));
  let n = normalize(vec3f(-macroSlope.x - S.slope.x, 1.0, -macroSlope.y - S.slope.y));

  var vis = shadow_sun(shadowMap, frame_shadow0(), frame_shadow1(), frame_shadow().xy, q, smoothNormal, noise);
  var open = mix(1.0, sample_smooth(occlusion, smp, domain_uv(q.xz)).x, inside);
  var glow = 0.0;
  if (dist < 45.0 && inside > 0.0) {
    // Near the eye the sand shades itself as it is drawn, B-spline plus fine relief, which `shape` is.
    // Farther out the bilinear main grid is enough and cheaper.
    if (vis > 0.0) {
      if (dist < 25.0) { vis *= bed_sunShadow(heights, detail, smp, detailSmp, q.xz, shape.x, P.sun, 2.0, 14, noise, footprint); }
      else { vis *= sand_sunShadow(heights, smp, q.xz, shape.x, P.sun, DOMAIN_SIZE, 2.0, 14, noise); }
    }
    if (dist < 25.0) {
      // Light from sunlit walls keeps holes and prints warm instead of black.
      let walls = bed_enclosure(heights, detail, smp, detailSmp, q.xz, shape.x, P.sun, 0.26, noise, footprint);
      open = min(open, walls.x);
      glow = walls.y;
    }
  }
  let E = frame_sunLight().rgb * cloud_shadow_load(cloudMap,frame_cloudShadow(),q.xz) * light.sun;
  let sky = frame_ambient(n) / 3.14159265 * light.sky;
  let r = reflect(-v, n);
  let blurred = sky_reflection(skyMap, smp, normalize(vec3f(r.x, max(r.y, 0.02), r.z)), S.roughness);
  var c = sand_shade(S, n, v, P.sun, E * vis, sky, blurred, open);
  c += S.albedo * S.cavity * glow * E / 3.14159265 * sand_DRY * vec3f(0.78, 0.60, 0.44);
  // A campfire nearby, see world/camp.
  c += S.albedo * (fire_light(q, n) * (1.0 - submerged) + marine_light(q,n)) * (S.cavity / 3.14159265);

  // Alpha tells the water pass how strongly the film mirrors, so it can add stones to the reflection.
  var mirrored = 0.0;
  if (F.coverage > 0.0) {
    let s = macroSlope + F.slope;
    let skin = normalize(vec3f(-s.x, 1.0, -s.y));
    let m = reflect(-v, skin);
    c = sand_shadeFilm(F, c, skin, v, sun, E * vis, sky_reflection(skyMap, smp, normalize(vec3f(m.x, abs(m.y), m.z)), 0.0));
    mirrored = F.coverage * fresnel_water(dot(skin, v));
  }
  // Land far off fades into the sky; under water the water does that itself.
  // Seen from far off the sand inside the square hazes too: else the rim drew a line from above.
  let hazed = max(1.0 - inside, smoothstep(30.0, 60.0, dist)) * (1.0 - submerged);
  if (hazed > 0.0) { c = mix(c, sky_hazed(skyMap, smp, c, dist, v), hazed); }
  return mat4x4f(vec4f(c, mirrored), vec4f(0.0), vec4f(0.0), vec4f(0.0));
}