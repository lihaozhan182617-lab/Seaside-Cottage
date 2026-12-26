// Original Swash cloud extinction/density field, no duplicated lighting march.
// World origin in km; same spherical entry/leave, drift, mip and optical accumulation
// as sky_cirrus/sky_cumulus. Direction is toward actual Sky.key, not shadow-camera clamp.
@group(0) @binding(0) var<uniform> P:CloudShadowParams;
@group(0) @binding(1) var data:texture_2d<f32>;
@group(0) @binding(2) var cirrus:texture_2d<f32>;
@group(0) @binding(3) var cirrusSmp:sampler;
@group(0) @binding(4) var outCloud:texture_storage_2d<r32float,write>;

fn cloud_shell(origin:vec3f,dir:vec3f,h:f32)->f32{
 let o=vec3f(origin.x,SKY_PLANET_RADIUS+origin.y,origin.z);
 let r=length(o);
 let b=dot(o,dir);
 let c=(SKY_PLANET_RADIUS+h-r)*(SKY_PLANET_RADIUS+h+r);
 return max(0.0,c/max(sqrt(max(0.0,b*b+c))+b,1e-6));
}
// Optical depth copied from original sky_cirrus. No glow calculation needed for shadows.
fn cloud_high(origin:vec3f,dir:vec3f,pixelAngle:f32)->f32{
 let cover=textureLoad(data,vec2i(SKY_SLOT_CIRRUS_LIGHT,0),0).w;
 if(cover<=0.0||dir.y<=0.004){return 1.0;}
 let drift=textureLoad(data,vec2i(SKY_SLOT_CIRRUS,0),0);
 let range=cloud_shell(origin,dir,SKY_CIRRUS_ALTITUDE);
 let q=origin+dir*range;
 let slant=max(1e-5,dot(normalize(vec3f(q.x,SKY_PLANET_RADIUS+q.y,q.z)),dir));
 let place=q.xz;
 let texels=f32(textureDimensions(cirrus).x)*pixelAngle*range/sqrt(slant);
 let large=place/SKY_CIRRUS_TILES.x+drift.xy;
 let small=vec2f(place.x*.94+place.y*.34,place.y*.94-place.x*.34)/SKY_CIRRUS_TILES.y+drift.zw;
 let veil=textureSampleLevel(cirrus,cirrusSmp,large,log2(max(texels/SKY_CIRRUS_TILES.x,1.0)));
 let wisps=textureSampleLevel(cirrus,cirrusSmp,small,log2(max(texels/SKY_CIRRUS_TILES.y,1.0)));
 let patches=smoothstep(.78-.62*cover,1.12-.5*cover,veil.g+.35*wisps.g);
 let fibres=veil.r*(.55+.75*wisps.r)+.18*veil.b;
 let depth=cover*patches*fibres*fibres*1.15/max(slant,.2);
 return exp(-.7*depth);
}
// Same original density function, projection and 12 steps. Preserve its fade convention so
// visible disc and direct light use the same attenuation even near a low sun.
fn cloud_low(origin:vec3f,dir:vec3f,pixelAngle:f32)->f32{
 let cover=textureLoad(data,vec2i(SKY_SLOT_CUMULUS_LIGHT,0),0).w;
 if(cover<=0.0||dir.y<=0.0){return 1.0;}
 let drift=textureLoad(data,vec2i(SKY_SLOT_CUMULUS,0),0);
 let enter=cloud_shell(origin,dir,SKY_CUMULUS_BASE);
 let leave=min(cloud_shell(origin,dir,SKY_CUMULUS_TOP),enter+7.0);
 let fade=exp(-enter/24.0);
 if(fade<.01||leave<=enter){return 1.0;}
 let texels=f32(textureDimensions(cirrus).x)*pixelAngle*enter;
 let lod=log2(max(vec2f(texels)/SKY_CUMULUS_TILES,vec2f(1.0)));
 let rises=.86-.42*cover-.12-.1-.05;
 var any_=false;
 for(var k=0;k<6;k++){
  let q=origin+dir*(enter+(f32(k)+.5)*(leave-enter)/6.0);
  if(textureSampleLevel(cirrus,cirrusSmp,q.xz/SKY_CUMULUS_TILES.x+drift.xy,lod.x+1.0).a>rises){any_=true;break;}
 }
 if(!any_){return 1.0;}
 let ds=(leave-enter)/12.0;
 let jitter=sky_hash(dir*4096.0).x;
 var through=1.0;
 for(var i=0;i<12;i++){
  let q=origin+dir*(enter+(f32(i)+jitter)*ds);
  let h=(length(vec3f(q.x,q.y+SKY_PLANET_RADIUS,q.z))-SKY_PLANET_RADIUS-SKY_CUMULUS_BASE)/(SKY_CUMULUS_TOP-SKY_CUMULUS_BASE);
  if(h<0.0||h>1.0){continue;}
  let d=sky_cumulus_density(cirrus,cirrusSmp,drift,cover,q.xz,h,lod);
  if(d<=.001){continue;}
  let a=1.0-exp(-SKY_CUMULUS_SIGMA*d*ds);
  through*=1.0-a;
  if(through<.02){break;}
 }
 return mix(1.0,through,fade);
}
@compute @workgroup_size(8,8)
fn cloudShadow(@builtin(global_invocation_id) id:vec3u){
 let n=textureDimensions(outCloud);
 if(any(id.xy>=n)){return;}
 let xz=P.field.xy+(vec2f(id.xy)+.5)*P.field.z/vec2f(n);
 let origin=vec3f(xz.x,0.0,xz.y)*.001;
 let dir=P.key.xyz;
 var t=1.0;
 if(P.field.w>0.0&&dir.y>0.0){
  t=cloud_high(origin,dir,P.key.w)*cloud_low(origin,dir,P.key.w);
 }
 textureStore(outCloud,id.xy,vec4f(clamp(t,0.0,1.0),0.0,0.0,1.0));
}
