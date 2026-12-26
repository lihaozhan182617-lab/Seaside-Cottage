import {createRodVisual} from './rodVisual.js';
import fs from 'node:fs';import path from 'node:path';
import {lights,mrt,vec4} from 'three/tsl';
import {FishingRod as Source} from '../../../../references/tidewater/src/game/FishingRod.js';
import {Group as SrcGroup} from '../../../../references/tidewater/src/engine/index.js';
import {WebGPURenderer,PerspectiveCamera,Scene,DirectionalLight,AmbientLight,Vector3} from 'three/webgpu';
import crypto from 'node:crypto';
const scene=new Scene(), camera=new PerspectiveCamera(60,16/9,.1,300);
const sun=new DirectionalLight(0xffffff,3),ambient=new AmbientLight(0xffffff,.2);scene.add(sun,ambient);
const actual=createRodVisual(scene);
actual.attachLighting({configureExterior(mesh){mesh.material.lightsNode=lights([sun,ambient]);mesh.material.mrtNode=mrt({'opaque.motion':vec4(0)});}});
const source=new Source({scene:new SrcGroup(),camera:{},query:{allocate:()=>0},terrain:{heightAt:()=>0}});
const results={method:'CPU geometry diff, same pinned source; actual Three/WebGPU node builder generates WGSL; no renderer.init, GPU request or frame render.',sourceCounts:[],checks:[],nodes:[]};
const check=(n,ok,details)=>{results.checks.push({name:n,ok:!!ok,details});if(!ok)process.exitCode=1};
for(const k of ['rodMesh','bobberMesh','lineMesh']){
  const a=source[k].geometry,b=actual[k].geometry;
  const same=a.index.count===b.index.count&&Array.from(a.index.array).every((v,i)=>v===b.index.array[i]);
  const attrs={};
  for(const name of Object.keys(a.attributes)){
    const x=a.attributes[name].array,y=b.attributes[name]?.array;
    let different=0,max=0;
    if(x.length!==y?.length){max=Infinity;different=Infinity}
    else for(let i=0;i<x.length;i++){const diff=Math.abs(x[i]-y[i]);if(diff!==0)different++;max=Math.max(diff,max)}
    let normalizedDirectionError=null;
    // The pinned source lathe's last ring emits non-unit normal vectors; Three
    // emits unit vectors along exactly the same normals. Source shader normalizes
    // the linear deformation, so direction, not raw magnitude, is equivalent.
    if(name==='normal'){
      normalizedDirectionError=0;
      for(let i=0;i<x.length;i+=3){const xl=Math.hypot(x[i],x[i+1],x[i+2]),yl=Math.hypot(y[i],y[i+1],y[i+2]);
      if(!(xl>0&&yl>0)){normalizedDirectionError=Infinity;break;}
      for(let j=0;j<3;j++)normalizedDirectionError=Math.max(normalizedDirectionError,Math.abs(x[i+j]/xl-y[i+j]/yl));}
    }
    attrs[name]={count:x.length,bitDifferent:different,maxAbsError:max,normalizedDirectionError};
  }
  check(k+' exact indices/source attribs',same&&Object.entries(attrs).every(([k,x])=>(k==='normal'?x.normalizedDirectionError:x.maxAbsError)<1e-6),{triangles:b.index.count/3,geometryIndicesMatch:same,attrs});
  results.sourceCounts.push([k,a.index.count/3,b.index.count/3]);
}
check('48 segments, true 7ft scale, source animations 1–5',actual.rodLength===2.13&&actual.lineSegments===48&&actual.lineMesh.geometry.index.count===48*6&&Array.from(new Set(Array.from(actual.rodMesh.geometry.attributes.aux.array).filter((_,i)=>i%4===3))).sort().join()==='0,1,2,3,4,5');
actual.applyBend(new Vector3(0,0,-1),.25,2.1);actual.applyReel(2,.65,3,-1,.003,.7);actual.updateLine(new Vector3(0,2,0),new Vector3(10,.1,0),new Vector3(5,-.2,0));
const state=actual.snapshot();check('real animation uniform state tracks all source channels',state.rodBend[3]===.25&&state.rodShape[0]===2.1&&state.reelAnim[1]===.65&&state.reelAnim2[1]===.7&&state.lineB[0]===10,state);
const canvas={width:1280,height:720,style:{},addEventListener(){},removeEventListener(){},setAttribute(){}};
const renderer=new WebGPURenderer({canvas});renderer._bindings={getSharedBindGroup:x=>x};
for(const k of ['rodMesh','bobberMesh','lineMesh']){
 const mesh=actual[k];const b=renderer.backend.createNodeBuilder(mesh,renderer);b.scene=scene;b.camera=camera;
 try{
 b.build();const text=b.vertexShader,frag=b.fragmentShader;
 const h=s=>crypto.createHash('sha256').update(s).digest('hex');
 const parts={vertexBytes:text.length,fragmentBytes:frag.length,vertexSHA:h(text),fragmentSHA:h(frag),hasRodVertex:text.includes('fn islandRodVertex'),hasRodSurface:frag.includes('fn islandRodSurface'),hasRibbon:text.includes('fn islandRodLine'),normDeform:text.includes('normalLocal =')};
 check(k+' real CPU WGSL node generation valid resources',text.includes('@vertex')&&frag.includes('@fragment')&&(k==='lineMesh'?parts.hasRibbon:parts.hasRodSurface)&&(k!=='rodMesh'||parts.hasRodVertex)&&!text.includes('undefined')&&!frag.includes('undefined'),parts);
 results.nodes.push({key:k,...parts});
 }catch(e){check(k+' CPU WGSL node compile',false,String(e.stack||e));}
}
actual.dispose();
results.passed=results.checks.every(x=>x.ok);
const dest=path.resolve(import.meta.dirname,'../../reports/10-rod-visual-cpu.json');fs.writeFileSync(dest,JSON.stringify(results,null,2));console.log(JSON.stringify(results,null,2));

