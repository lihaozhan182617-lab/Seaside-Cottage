// Bottle Sea, MIT, Prasenjit (StarKnightt), commit 3c0c4bbb6a7fe1c0a40ba4ded462f772a743f8a7.
// Adapted from src/ocean/surface.js, src/sky/lib.js and src/film/light.js. See BottleSea-MIT.txt.
// Upper-face optical closures ONLY. No time integration, waves, geometry, samplers or render passes.
fn bottle_alpha17u(dist: f32) -> f32 {
  return sqrt(0.0016 + 0.012 * smoothstep(15.0, 350.0, dist) + 0.03 * smoothstep(350.0, 2600.0, dist));
}
fn bottle_atmos17u(ray: vec3f, sun: vec3f, sunY: f32) -> vec3f {
  // Source day/gold/sunset linear palettes. Map the film's keyframes onto the Island solar elevation,
  // not its animation time. A colour grade of the existing sky, so actual clouds/lighting survive.
  let gold = 1.0-smoothstep(0.12,0.45,sunY);
  let dusk = 1.0-smoothstep(0.045,0.17,sunY);
  let zen = mix(mix(vec3f(.062,.2,.56),vec3f(.12,.2,.42),gold),vec3f(.13,.17,.33),dusk);
  let hor = mix(mix(vec3f(.56,.72,.9),vec3f(.86,.6,.42),gold),vec3f(1.08,.5,.19),dusk);
  let glow = mix(mix(vec3f(.42,.36,.26),vec3f(1.25,.66,.24),gold),vec3f(1.9,.76,.15),dusk) * 0.7;
  let h = clamp(ray.y,0.0,1.0);
  let ht = pow(1.0-h,4.2);
  let side = max(0.0,dot(normalize(ray.xz+vec2f(0.00001,0.0)),normalize(sun.xz+vec2f(0.00001,0.0))));
  let mu = clamp(dot(ray,sun),0.0,1.0);
  var color = mix(zen,hor,ht) * mix(vec3f(1.0),vec3f(.84,.91,1.04),(1.0-side)*.6);
  color += glow*(pow(mu,6.0)*.14+pow(mu,48.0)*.4+pow(mu,600.0)*1.7+pow(side,5.0)*ht*ht*.3);
  return color;
}
fn bottle_sky_tint17u(ray: vec3f, sun: vec3f, sunY:f32, distance:f32) -> vec3f {
  let upRay = normalize(vec3f(ray.x,abs(ray.y)+0.012,ray.z));
  let c = bottle_atmos17u(upRay,sun,sunY);
  let hue = clamp(c / max(dot(c,vec3f(.2126,.7152,.0722)),.02),vec3f(.3),vec3f(2.4));
  // Preserve measured host sky luminance, alpha of the real local shoreline/screenspace composite,
  // and distant matching sky at the seam. Never paint golden light onto a night/occluded sky.
  return mix(vec3f(1.0),hue,.39*smoothstep(-.025,.07,sunY)*(1.0-smoothstep(650.0,2200.0,distance)));
}
fn bottle_body17u(bed:vec3f, depth:f32, path:f32, bdepth:f32, absorb:vec3f, scatter:vec3f, particles:vec3f,
  oldVolume:vec3f, E:vec3f, sky:vec3f, sun:vec3f, sunY:f32, vis:f32, litFace:f32, V:vec3f, N:vec3f, crestY:f32, dist:f32, tint:vec3f) -> vec3f {
  // Use BOTH legs of the actual refracted path. bed is ALREADY lit/calculated, not the source's
  // procedural yellow seabed, so don't multiply it by downlight again; in a very thin film bed is unchanged.
  let metres = min(max(path,0.0),60.0);
  let substance = vec3f(.36,.062,.055) * absorb / vec3f(.29,.064,.032);
  let through = exp(-substance*(metres+min(max(0.0,bdepth),60.0))*.85-particles*metres);
  let deepness = smoothstep(4.0,24.0,depth);
  let scatterColor = mix(vec3f(.004,.19,.185),vec3f(.003,.04,.078),deepness)*tint/vec3f(.30,.74,.70);
  let fill = 1.0-exp(-metres*.2);
  let down = E*(.28+.72*max(sun.y,.1))*(.35+.65*vis)*litFace + sky*.75;
  let dirtyShare = clamp(1.0-exp(-dot(particles,vec3f(.2126,.7152,.0722))*metres),0.0,1.0);
  let remnant = clamp(0.13 + dirtyShare*.87,0.0,1.0);
  var body = bed*through*mix(1.0,.62,fill) + oldVolume*remnant + scatterColor*fill*.78*down*.5*(1.0-dirtyShare);
  let sunH = sun.xz/max(length(sun.xz),.00001);
  let toward = pow(max(dot(-V.xz,sunH),0.0),3.0);
  let crest = smoothstep(-.1,1.6,crestY);
  let lean = clamp(1.0-N.y,0.0,.6)*2.4;
  let near = 1.0-smoothstep(60.0,420.0,dist);
  let sss = crest*(.15+toward*1.5)*(.25+lean)*near*smoothstep(0.0,.08,depth);
  let gold = 1.0-smoothstep(.12,.45,sunY);
  body += mix(vec3f(.006,.12,.095),vec3f(.07,.13,.045),gold)*E*sss*vis*.55*smoothstep(-.025,.07,sunY);
  return body;
}
fn bottle_surface17u(body:vec3f, reflected:vec3f, nIn:vec3f,V:vec3f,sun:vec3f,sunY:f32, E:vec3f,vis:f32,alpha:f32, glintGain:f32,moonGlitter:f32) -> vec3f {
  var N = nIn;
  var NoV = dot(N,V);
  if(NoV<.02){N=normalize(N+V*(.02-NoV));NoV=max(dot(N,V),.02);}
  NoV = clamp(NoV,.02,1.0);
  let F = (.02+.98*pow(1.0-NoV,5.0))/(1.0+alpha*2.2);
  let hv = V+sun; let H=hv*inverseSqrt(max(dot(hv,hv),.0000001));
  let NoH = clamp(dot(N,H),0.0,1.0);
  let a2=alpha*alpha; let den=NoH*NoH*(a2-1.0)+1.0;
  let D=a2/(3.14159265*den*den);
  let Fh=.02+.98*pow(1.0-clamp(dot(V,H),0.0,1.0),5.0);
  let spec = min(38.0,D*Fh*.25/max(NoV*.75+.25,.1));
  // glintGain=1 at the native stock glitter strength (.25). Night retains Swash's lunar glitter.
  let g = mix(moonGlitter,spec*glintGain,smoothstep(-.008,.035,sunY));
  return mix(body,reflected,F)+E*vis*g;
}

