import {tr} from '../ui/locale.ts';
/** Narrow schema-1 legacy chair migration. Only invoked for an actual old-legal / new-blocked room position. */
export type ChairProbe = (roll:number,legacy:boolean,dx:number,dz:number) => {chairBlocked:boolean;blocked:boolean;gap:number;inside:boolean};
export type ChairPlacement = {roll:number;dx:number;dz:number;distance:number;reason:'endpoint'|'nearby'};
const EPS=.001;
const radius=.4,step=.025;
export function chooseLegacyChairPlacement(roll:number,target:boolean,probe:ChairProbe,mayMove:boolean):ChairPlacement|null{
 const here=probe(roll,false,0,0);
 if(!here.chairBlocked)return null;
 const old=probe(roll,true,0,0);
 if(!old.inside||old.blocked)throw Error(tr("房间原始存档位置与旧家具已有冲突；为保护原档，未载入。","The saved room position already conflicts with the old furniture. Load cancelled to protect the original save."));
 const ends=[0,1].sort((a,b)=>Math.abs(a-roll)-Math.abs(b-roll)||(a===Number(target)?-1:1));
 const valid=(p:ReturnType<ChairProbe>)=>p.inside&&!p.blocked&&p.gap>=EPS;
 for(const end of ends)if(valid(probe(end,false,0,0)))return {roll:end,dx:0,dz:0,distance:0,reason:'endpoint'};
 if(!mayMove)throw Error(tr("旧椅改变后当前位置无安全椅位，且手持工具带有位置状态；原档未改动，请用旧版调整位置后另存。","After the chair change no safe position is available and a held tool has positional state. The original save is unchanged. Adjust the position in the old version and save separately."));
 const points:{dx:number;dz:number;distance:number}[]=[];
 for(let x=-16;x<=16;x++)for(let z=-16;z<=16;z++){
  if(!x&&!z)continue;const d=Math.hypot(x*step,z*step);if(d<=radius+1e-9)points.push({dx:x*step,dz:z*step,distance:d});
 }
 points.sort((a,b)=>a.distance-b.distance||a.dx-b.dx||a.dz-b.dz);
 for(const p of points)for(const end of ends)if(valid(probe(end,false,p.dx,p.dz)))return {roll:end,...p,reason:'nearby'};
 throw Error(tr("旧椅改变后同屋0.4米内没有安全位置；原档未改动，请用旧版调整位置后另存。","No safe position within 0.4 m remains in the room after the chair change. The original save is unchanged. Adjust the position in the old version and save separately."));
}
