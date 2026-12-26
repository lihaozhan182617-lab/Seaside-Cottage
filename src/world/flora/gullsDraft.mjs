/** Fixed Bottle Sea source, MIT (c) 2026 Prasenjit (StarKnightt), 3c0c4bbb6a7fe1c0a40ba4ded462f772a743f8a7.
 * Geometry and wing motion extracted for R188 Stage12 research only. */
export function gullGeometry(THREE) {
  const pos = [], flap = [], color = [], index = [];
  const white = [0.86, 0.87, 0.86], grey = [0.42, 0.46, 0.5], black = [0.025, 0.025, 0.028], beak = [0.85, 0.5, 0.05];
  const v = (p, f, c) => {
    pos.push(...p);
    flap.push(f);
    color.push(...c);
    return pos.length / 3 - 1;
  };
  // body: a spindle along +x
  const rings = [[-0.34, 0.012], [-0.22, 0.05], [-0.05, 0.085], [0.12, 0.08], [0.22, 0.05], [0.27, 0.062], [0.33, 0.036], [0.4, 0.006]];
  const sides = 8;
  const ids = rings.map(([x, r], k) => Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2;
    return v([x, Math.sin(a) * r + (k > 4 ? 0.025 : 0), Math.cos(a) * r], 0, k === 7 ? beak : white);
  }));
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      index.push(ids[k][i], ids[k + 1][i], ids[k + 1][j], ids[k][i], ids[k + 1][j], ids[k][j]);
    }
  }
  // wings: [span, leading x, trailing x, colour]
  const wing = [[0.05, 0.15, -0.1, white], [0.2, 0.19, -0.08, grey], [0.36, 0.17, -0.07, grey], [0.52, 0.09, -0.085, grey], [0.64, 0.02, -0.11, grey], [0.7, -0.03, -0.125, black], [0.8, -0.16, -0.19, black]];
  for (const side of [-1, 1]) {
    const strip = wing.map(([s, lead, trail, c]) => {
      const f = side * (s / 0.8);
      return [v([lead, 0.02, side * s], f, c), v([(lead + trail) / 2, 0.034, side * s], f, c), v([trail, 0.018, side * s], f, c === black ? black : white)];
    });
    for (let i = 0; i < strip.length - 1; i++) {
      for (let k = 0; k < 2; k++) {
        const a = strip[i][k], b = strip[i + 1][k], c = strip[i + 1][k + 1], d = strip[i][k + 1];
        index.push(a, b, c, a, c, d);
      }
    }
  }
  // tail fan
  const t0 = v([-0.28, 0.01, 0], 0, white), t1 = v([-0.5, 0.0, 0.1], 0, white), t2 = v([-0.53, 0.0, 0], 0, white), t3 = v([-0.5, 0.0, -0.1], 0, white);
  index.push(t0, t1, t2, t0, t2, t3);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('flap', new THREE.Float32BufferAttribute(flap, 1));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  return g;
}


export const GULL_VERTEX="\r\nfn gullVertex(p: vec3f, flap: f32, at: vec4f, rot: vec4f, time: f32) -> vec3f {\r\n  // at.w = wing phase; long glides between bursts of flapping\r\n  let beat = time * 9.0 + at.w;\r\n  let glide = smoothstep(0.45, 0.8, sin(time * 0.9 + at.w * 2.3) * 0.5 + 0.5);\r\n  let amp = mix(0.78, 0.07, glide);\r\n  let a1 = sin(beat) * amp + 0.12;\r\n  let a2 = a1 + sin(beat - 1.1) * amp * 0.75 - 0.2;\r\n  var q = p;\r\n  let s = abs(p.z);\r\n  if (abs(flap) > 0.001) {\r\n    let inner = min(s, 0.36);\r\n    let outer = max(s - 0.36, 0.0);\r\n    q.y = p.y + sin(a1) * inner + sin(a2) * outer;\r\n    q.z = sign(p.z) * (cos(a1) * inner + cos(a2) * outer);\r\n  }\r\n  q.y -= sin(beat) * amp * 0.03;\r\n  // quaternion rotate, then place\r\n  let t = 2.0 * cross(rot.xyz, q);\r\n  q = q + rot.w * t + cross(rot.xyz, t);\r\n  return q * 1.05 + at.xyz;\r\n}\r\n";
/** Stage12 research-only seeded world-space paths.
 * Geometry and wing WGSL copied verbatim from pinned Bottle Sea fx/gulls.js
 * except gullGeometry(THREE) dependency injection. MIT (c) 2026 Prasenjit.
 * No film camera, precomputed passes, cinematic turns, boat following, sounds.
 */
export const R188_FLOCKS=[[-15,16,2,12,3],[11,18,-10,15,3]];
/** Each bird follows a continuous world-space ellipse with independent phase and altitude.
 * Preserve original angular velocity law, oscillatory rise, and tangent bank.
 * Altitude/R188 compact coordinates chosen to avoid all original house/trees and player at ground.
 */
export function makeGullPaths(rand){
 const birds=[];
 for(const [cx,cy,cz,radius,count] of R188_FLOCKS)for(let i=0;i<count;i++){
  const rr=radius*(.8+rand()*.25),speed=(7+rand()*4)/rr*(rand()<.8?1:-1),a0=rand()*Math.PI*2,h=cy+(rand()-.5)*2,wob=rand()*9;
  const ox=(rand()-.5)*radius*.12,oz=(rand()-.5)*radius*.12,p=rand()*20;
  const path=(time,out)=>{const a=a0+time*speed;return out.set(cx+ox+Math.cos(a)*rr,h+Math.sin(time*.7+wob)*1.1,cz+oz+Math.sin(a)*rr*.8)};
  birds.push({phase:p,path});
 }
 return birds;
}
export function setGullInstances(THREE,birds,at,rot,t){
 const p=new THREE.Vector3(),p2=new THREE.Vector3(),fwd=new THREE.Vector3(),side=new THREE.Vector3(),up=new THREE.Vector3();
 const mat=new THREE.Matrix4(),q=new THREE.Quaternion(),bank=new THREE.Quaternion(),X=new THREE.Vector3(1,0,0);
 for(let i=0;i<birds.length;i++){
  const b=birds[i];b.path(t,p);b.path(t+.1,p2);fwd.subVectors(p2,p).normalize();
  side.crossVectors(fwd,up.set(0,1,0)).normalize();up.crossVectors(side,fwd);
  b.path(t+.6,p2);const turn=p2.sub(p).normalize().dot(side);
  mat.makeBasis(fwd,up,side);q.setFromRotationMatrix(mat).multiply(bank.setFromAxisAngle(X,THREE.MathUtils.clamp(turn*1.4,-.7,.7)));
  at.setXYZW(i,p.x,p.y,p.z,b.phase);rot.setXYZW(i,q.x,q.y,q.z,q.w);
 }
 at.needsUpdate=true;rot.needsUpdate=true;
}
// Minimal Swash opaque shader fragment wrapper: existing shared frame/sky only.
// The caller uses shader(GULL_SHADE, view.surfaces.base) and outputStruct(col,motion).
// Source Bottle Sea's film-specific bottleOutside,aerial,log depth are deliberately removed;
// sky_hazed uses the one Island atmosphere, vec4(c,0) is the original Swash MRT colour.
export const GULL_SHADE=`
fn r188_gull_shade(cloudMap:texture_2d<f32>, skyMap:texture_2d<f32>,smp:sampler,wp:vec3f,before:vec3f,tint:vec3f)->mat4x4<f32>{
  var n=normalize(cross(dpdx(wp),dpdy(wp)));
  let toEye=frame_eye().xyz-wp;
  let d=max(length(toEye),0.001);
  let V=toEye/d;
  if(dot(n,V)<0.0){n=-n;}
  let sun=frame_sun().xyz;
  let E=frame_sunLight().rgb*cloud_shadow_load(cloudMap,frame_cloudShadow(),wp.xz);
  let lit=max(dot(n,sun),0.0);
  let through=max(dot(-n,sun),0.0)*0.35;
  let sky=frame_ambient(n);
  let ground=vec3f(0.36,0.27,0.18)*(E*max(sun.y,0.0)*0.6+frame_ambient(vec3f(0.0,1.0,0.0)))*(0.5-0.5*n.y);
  let c=tint*(E*(lit*0.75+through+0.12)+sky*0.9+ground)/3.14159265;
  return mat4x4f(vec4f(sky_hazed(skyMap,smp,c,d,V),0.0),vec4f(wp-before,1.0),vec4f(0.0),vec4f(0.0));
}
`;


