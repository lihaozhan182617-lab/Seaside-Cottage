// @ts-nocheck
import {installProbe17} from './probe17.mjs';
import {installPlanar17} from './planar17.mjs';
import {CENTERS} from './spatial17.mjs';
export async function mountOptics17(room,view,first,computerUI=()=>false){
 const t=performance.now(),errors=[];let second=null,secondary=null,probe=null,planar=null,mode='box',enabled=true;
 try{const {texture,...record}=await room.captureRoomProbe({localPosition:CENTERS[1],size:128,intensity:.92,secondary:true});second=texture;secondary=record;}
 catch(e){errors.push('secondary: '+String(e));console.warn('[room17] secondary probe unavailable',e);}
 try{probe=installProbe17(room,first,second);}
 catch(e){errors.push('box: '+String(e));console.warn('[room17] original PMREM retained',e);}
 try{planar=installPlanar17(room,view);}
 catch(e){errors.push('planar: '+String(e));console.warn('[room17] local PMREM remains on display',e);}
 const result={update(camera,vp,now,scale,simTime){planar?.update(camera,vp,now,scale,simTime,computerUI());},
  setModes({local=mode,mirror=enabled}={}){if(!['native','raw','box'].includes(local))throw Error('Unknown reflectance mode');mode=local;enabled=!!mirror;probe?.setMode(local);planar?.setEnabled(enabled);},
  snapshot:()=>({method:'paired actual-room PMREMs + room-box parallax + bounded real reflected scene',loadMs,secondary,errors:errors.slice(),local:probe?.snapshot(),planar:planar?.snapshot()}),
  trace:(uv)=>planar?.trace(uv),planarTarget:()=>planar?.target(),plane:()=>planar?.plane(),invalidate:()=>planar?.invalidate(),
  dispose(){probe?.dispose();planar?.dispose();room.setOpticalCallbacks17(null,null);if(view.roomOptics17===result)view.roomOptics17=null;}};
 room.setOpticalCallbacks17((idx,texture)=>{
  if(idx===0)first=texture;else second=texture;
  probe?.dispose();probe=null;
  if(first?.isPMREMTexture){probe=installProbe17(room,first,second);probe.setMode(mode);}
 },()=>result.dispose());
 const loadMs=performance.now()-t;
 return result;
}
