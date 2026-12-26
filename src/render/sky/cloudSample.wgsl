// Independent library for both node-material and raw compute users. No sampler binding.
fn cloud_shadow_load(cloudMap:texture_2d<f32>,field:vec4f,xz:vec2f)->f32{
 if(field.w<=0.0){return 1.0;}
 let n=vec2i(textureDimensions(cloudMap));
 let uv=(xz-field.xy)/field.z;
 let edge=max(abs(uv.x-.5),abs(uv.y-.5));
 if(edge>=.5){return textureLoad(cloudMap,n/2,0).x;}
 let q=uv*vec2f(n)-.5;
 let i=vec2i(floor(q));let w=fract(q);
 let p00=clamp(i,vec2i(0),n-1);let p10=clamp(i+vec2i(1,0),vec2i(0),n-1);
 let p01=clamp(i+vec2i(0,1),vec2i(0),n-1);let p11=clamp(i+vec2i(1),vec2i(0),n-1);
 let v=mix(mix(textureLoad(cloudMap,p00,0).x,textureLoad(cloudMap,p10,0).x,w.x),
            mix(textureLoad(cloudMap,p01,0).x,textureLoad(cloudMap,p11,0).x,w.x),w.y);
 if(edge<=.42){return clamp(v,0.0,1.0);}
 return mix(clamp(v,0.0,1.0),textureLoad(cloudMap,n/2,0).x,smoothstep(.42,.5,edge));
}
