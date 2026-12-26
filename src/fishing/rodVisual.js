/** Tidewater MIT (c) 2026 DRG Software Solutions LLC: geometry and shader source
 * pinned at 4811ba48d795197de5621985f404e765c0b7c0ef.
 * Visual-only port: the Island FishingSystem owns equipment, camera pose,
 *  cast/fight/bobber state, real GPU water and all user input.
 */
import {
  Mesh, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, Vector3, Vector4,
  DoubleSide, Float32BufferAttribute,
} from 'three/webgpu';
import {
  attribute, positionGeometry, normalGeometry, normalLocal, normalWorldGeometry,
  positionWorld, cameraPosition, cameraViewMatrix, Fn, uniform, varying, vec4, mrt,
  wgsl, wgslFn,
} from 'three/tsl';
import { buildRodGeometry, buildBobberGeometry, buildLineGeometry } from './rodGeometry.js';
import { ROD_VERTEX, ROD_SURFACE, ROD_HELPERS, ROD_LINE } from './rodShaders.js';

export const ROD_L=2.13;
export const LINE_SEGS=48;
const helpers=wgsl(ROD_HELPERS);
const deform=wgslFn(ROD_VERTEX);
const shade=wgslFn(ROD_SURFACE,[helpers]);
const ribbon=wgslFn(ROD_LINE);

function opaqueMrt(mat) {
  // Island's opaque pass expects colour + motion. No second scene/pass or lens.
  mat.mrtNode=mrt({'opaque.motion':vec4(0)});
  return mat;
}
function makeTackle(isRod,uniforms,seaLevel) {
  const mat=opaqueMrt(isRod?new MeshPhysicalNodeMaterial():new MeshStandardNodeMaterial());
  mat.name=isRod?'TidewaterFishingRod':'TidewaterBobber';
  mat.vertexColors=false;
  // Source local rest coordinates keep patterns attached to moving reel pieces.
  const rest=varying(positionGeometry,'vFishRodRest');
  if(isRod) {
    mat.positionNode=Fn(()=>{
      const v=deform({
        inPosition:positionGeometry,inNormal:normalGeometry,inAux:attribute('aux','vec4'),
        rodBend:uniforms.rodBend,rodShape:uniforms.rodShape,reelAnim:uniforms.reelAnim,reelAnim2:uniforms.reelAnim2
      }).toVar();
      // The original vertex snippet deforms both vertex position AND normal.
      normalLocal.assign(v.element(1).xyz);
      return v.element(0).xyz;
    })();
  }
  const output=shade({
    inColor:attribute('color','vec3'),inAux:attribute('aux','vec4'),inLocal:rest,
    inWorld:positionWorld,inNormal:normalWorldGeometry,seaLevel,
  }).toVar();
  mat.colorNode=output.element(0).xyz;
  mat.roughnessNode=output.element(0).w.clamp(0,1);
  mat.normalNode=cameraViewMatrix.mul(vec4(output.element(1).xyz,0)).xyz;
  mat.metalnessNode=output.element(1).w.clamp(0,1);
  if(isRod){
    mat.clearcoatNode=output.element(2).x.clamp(0,1);
    mat.clearcoatRoughnessNode=output.element(2).y.clamp(0,1);
  }
  return mat;
}
function makeLine(uniforms){
  const m=opaqueMrt(new MeshStandardNodeMaterial({ color:0xd8dde0, roughness:.35, metalness:0, side:DoubleSide }));
  m.name='TidewaterFishingLine';
  m.positionNode=Fn(()=>{
    const v=ribbon({
      inLine:attribute('aLine','vec2'),lineA:uniforms.lineA,lineB:uniforms.lineB,
      lineCtl:uniforms.lineCtl,lineShow:uniforms.lineShow,cameraPos:cameraPosition,
    }).toVar();
    normalLocal.assign(v.element(1).xyz);
    return v.element(0).xyz;
  })();
  return m;
}
const flagFinite=(...v)=>v.every(Number.isFinite);
function copyVec(v,p){
  if(Array.isArray(p)){if(!flagFinite(p[0],p[1],p[2]))throw Error('Non-finite fishing visual point');return v.set(p[0],p[1],p[2]);}
  if(!p||!flagFinite(p.x,p.y,p.z))throw Error('Non-finite fishing visual point');
  return v.set(p.x,p.y,p.z);
}

export function createRodVisual(scene){
  const rodBend=uniform(new Vector4(0,0,-1,0)),rodShape=uniform(new Vector4(3.4,0,0,0));
  const reelAnim=uniform(new Vector4()),reelAnim2=uniform(new Vector4(0,1,0,0));
  const seaLevel=uniform(0),lineA=uniform(new Vector3()),lineB=uniform(new Vector3()),lineCtl=uniform(new Vector3()),lineShow=uniform(1);
  const rodMesh=new Mesh(buildRodGeometry(),makeTackle(true,{rodBend,rodShape,reelAnim,reelAnim2},seaLevel));
  rodMesh.name='FishingRod';rodMesh.matrixAutoUpdate=false;
  const bobberMesh=new Mesh(buildBobberGeometry(),makeTackle(false,{},seaLevel));
  bobberMesh.name='Bobber';
  const lineGeo=buildLineGeometry(LINE_SEGS);
  // Source shader supplies the world normal; this neutral host attribute allows
  // the Three vertex graph to replace normalLocal without a missing attr warning.
  const na=new Float32Array(lineGeo.attributes.position.count*3);
  for(let i=1;i<na.length;i+=3)na[i]=1;
  lineGeo.setAttribute('normal',new Float32BufferAttribute(na,3));
  const lineMesh=new Mesh(lineGeo,makeLine({lineA,lineB,lineCtl,lineShow}));
  lineMesh.name='FishingLine';
  for(const mesh of [rodMesh,bobberMesh,lineMesh]){
    mesh.visible=false;mesh.frustumCulled=false;mesh.castShadow=false;mesh.receiveShadow=true;
    scene.add(mesh);
  }
  return {
    rodMesh,bobberMesh,lineMesh,rodLength:ROD_L,lineSegments:LINE_SEGS,
    // Dir is in local rod space; match original signed bend during loaded-back cast.
    applyBend(dir,bend,exponent){
      if(!dir||!flagFinite(dir.x,dir.z,bend,exponent))throw Error('Non-finite fishing bend');
      rodBend.value.set(dir.x,0,dir.z,bend);rodShape.value.set(exponent,0,0,0);
    },
    applyReel(rotor,bail,crank,spoolAng,spoolOsc,lineFill){
      if(!flagFinite(rotor,bail,crank,spoolAng,spoolOsc,lineFill))throw Error('Non-finite fishing reel');
      reelAnim.value.set(rotor,Math.max(0,Math.min(1,bail)),crank,spoolAng);
      reelAnim2.value.set(spoolOsc,Math.max(0,Math.min(1,lineFill)),0,0);
    },
    // Exact source quadratic curve with 48 intervals; no per-frame vertex buffers.
    updateLine(tip,bobber,control){
      copyVec(lineA.value,tip);copyVec(lineB.value,bobber);copyVec(lineCtl.value,control);lineShow.value=1;
    },
    setSeaLevel(y){if(Number.isFinite(y))seaLevel.value=y},
    attachLighting(lighting){
      // Reuse the shared Swash sun + sky and opaque MRT. Source shading is still the
      // mesh's node graph; this does not add/materialize a separate light rig.
      if(lighting)for(const m of [rodMesh,bobberMesh,lineMesh])lighting.configureExterior(m);
    },
    // CPU-visible uniforms for verification, not game control.
    snapshot(){return {rodBend:rodBend.value.toArray(),rodShape:rodShape.value.toArray(),reelAnim:reelAnim.value.toArray(),reelAnim2:reelAnim2.value.toArray(),lineA:lineA.value.toArray(),lineB:lineB.value.toArray(),lineCtl:lineCtl.value.toArray(),lineSegments:LINE_SEGS}},
    dispose(){for(const m of [rodMesh,bobberMesh,lineMesh]){m.removeFromParent();m.material.dispose();m.geometry.dispose()}}
  };
}

