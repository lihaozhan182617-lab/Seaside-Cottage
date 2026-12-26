/** Pure, checked transform of the original descriptor; only the extra variant has new texture bindings. */
const LOOK = 'let look = rock_look(albedoMap, normalMap, surfaceMap, detailMap, mapSmp, detailSmp, P, L);';
const FN = 'fn rock_solid(';
const NEW_FN = 'fn rock_solid_matsynth_trial(trialColor: texture_2d<f32>, trialNormalRough: texture_2d<f32>, trialMean: vec3f, trialMix: f32, ';
// Provenance: official SOLID_STONE swatch, .25m span, local XY face, +Z normal.
// PNG rows increase DOWN, original source y = .125 - row*.25/512. Thus projection v=-dot(d,B), but encoded normal +Y is +B.
// Plane center is an actual frozen boulder_slab LOD0 vertex (#8548) at selected physical scale .4830776483, original local normal.
const SWATCH = /* wgsl */ `
  // MatSynth trial: single finite UV patch (no period assumed), original wet/dust/film already evaluated above.
  let trialLocalM = P.local * P.scale;
  // Explicit derivatives before branches; the uniform-zero path executes no added normalize or texture sampling.
  let trialLocalDx = dpdx(trialLocalM) * P.footprint;
  let trialLocalDy = dpdy(trialLocalM) * P.footprint;
  if (trialMix > 0.0) {
  let trialN = vec3f(-0.0391081862, 0.9722136667, 0.2308054074);
  let trialT = vec3f(0.9992349823, 0.0380506225, 0.0090332915);
  let trialB = vec3f(0.0, 0.2309821128, -0.9729579968);
  let trialDelta = trialLocalM - vec3f(-0.005721198, 0.154943296, 0.127285665);
  let trialUv = vec2f(dot(trialDelta,trialT), -dot(trialDelta,trialB)) / 0.25 + vec2f(0.5);
  let trialDx = vec2f(dot(trialLocalDx,trialT), -dot(trialLocalDx,trialB)) / 0.25;
  let trialDy = vec2f(dot(trialLocalDy,trialT), -dot(trialLocalDy,trialB)) / 0.25;
  // The outer ~20% of the swatch fades to original, so the unverified repeat seam is never sampled.
  let trialEdge = min(min(trialUv.x,trialUv.y),min(1.0-trialUv.x,1.0-trialUv.y));
  let trialPatch = smoothstep(0.025,0.20,trialEdge);
  let trialLocalNormal = normalize(transpose(P.turn) * look.normal);
  let trialFace = smoothstep(0.35,0.80,dot(trialLocalNormal,trialN));
  let trialDepth = 1.0 - smoothstep(0.035,0.095,abs(dot(trialDelta,trialN)));
  let trialDistance = 1.0 - smoothstep(2.5,5.0,length(frame_eye().xyz - P.world));
  let trialWeight = clamp(trialMix,0.0,1.0) * trialPatch * trialFace * trialDepth * trialDistance;
  // No textureSampleGrad is executed with trialMix==0 or off the local patch/behind/far from the approved target.
  // The descriptor still owns its two bound textures; uniform zero doesn't claim a memory reduction.
  if (trialWeight > 0.0) {
    let trialC = textureSampleGrad(trialColor, mapSmp, trialUv, trialDx, trialDy);
    let trialNR = textureSampleGrad(trialNormalRough, mapSmp, trialUv, trialDx, trialDy);
    // Mean-normalized PBR source detail avoids replacing original granite tint, wet/dust darkening or algae identity.
    let trialRatio = clamp(trialC.rgb / max(trialMean,vec3f(0.025)),vec3f(0.55),vec3f(1.45));
    let trialDry = 1.0 - 0.80 * clamp(look.film,0.0,1.0);
    look.albedo = clamp(look.albedo * mix(vec3f(1.0),trialRatio,0.65*trialWeight*trialDry),vec3f(0.0),vec3f(0.95));
    let trialRoughDelta = clamp(trialNR.a-look.roughness,-0.15,0.15);
    look.roughness = clamp(look.roughness+trialRoughDelta*(0.55*trialWeight*trialDry),0.06,1.0);
    // Reconstruct original object-space normal from original optical world normal and build source-compatible local TBN.
    // Gate ensures tangent projection has nonzero length. Original look.normal is completely untouched for A.
    let trialLocalT = normalize(trialT - trialLocalNormal * dot(trialT,trialLocalNormal));
    let trialLocalB = normalize(cross(trialLocalNormal,trialLocalT));
    let trialRaw = trialNR.rgb * 2.0 - 1.0;
    let trialTangent = normalize(vec3f(trialRaw.xy,max(trialRaw.z,0.05)));
    let trialMapped = normalize(trialLocalT*trialTangent.x+trialLocalB*trialTangent.y+trialLocalNormal*trialTangent.z);
    look.normal = normalize(P.turn * normalize(mix(trialLocalNormal,trialMapped,0.28*trialWeight*trialDry)));
    // DO NOT assign height, film, f0 or occlusion; no original surface.b/a, mesh, water or state reads/writes changed.
  }
  }
`;
export function buildRockTrialCode(base: string): string {
  const once=(s:string,anchor:string):void=>{if(s.split(anchor).length!==2)throw new Error('MatSynth original rock descriptor anchor changed: '+anchor);};
  once(base,FN);once(base,LOOK);
  return base.replace(FN,NEW_FN).replace(LOOK,'var '+LOOK.slice(4)+'\n'+SWATCH);
}