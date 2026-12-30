import {program} from './gl.js';
import {screenVertex} from './shaders.js';

const noiseCode=`
float hash(vec2 p){p=fract(p*vec2(.1031,.1137));p+=dot(p,p.yx+33.3);return fract((p.x+p.y)*p.x*17.);}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
}`;
const head=`#version 300 es
precision highp float;
in vec2 uv;
out vec4 pixel;`;

// Hemisphere occlusion from depth alone. The weapon sits in its own compressed
// range below half a metre and neither receives nor casts it.
const occlusion=`${head}
uniform highp sampler2D depth;
uniform vec3 lens; // half extents of the view at unit distance, projected radius
uniform int taps;
float range(vec2 p){return .12/(1.001-(textureLod(depth,p,0.).r*2.-1.));}
vec3 place(vec2 p,float w){return vec3((p*2.-1.)*lens.xy*w,w);}
void main(){
  float w=range(uv);
  vec3 P=place(uv,w);
  vec3 n=normalize(cross(dFdx(P),dFdy(P)));
  if(n.z>0.)n=-n;
  if(w<.5||w>42.){pixel=vec4(1.,min(1.,w/60.),0.,1.);return;}
  float turn=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2832;
  float reach=min(.17,lens.z/w),sum=0.;
  for(int i=0;i<taps;i++){
    float t=(float(i)+.5)/float(taps),a=turn+float(i)*2.39996;
    vec2 q=uv+vec2(cos(a),sin(a)*lens.x/lens.y)*reach*sqrt(t);
    vec3 d=place(q,range(q))-P;
    float r2=dot(d,d);
    sum+=max(0.,dot(d,n)-.018*w*.25-.012)/(r2+.05)*smoothstep(1.7,.3,r2);
  }
  pixel=vec4(clamp(1.-sum*1.35/float(taps),0.,1.),min(1.,w/60.),0.,1.);
}`;
const smoothing=`${head}
uniform sampler2D image;
uniform vec2 texel;
void main(){
  vec2 c=texture(image,uv).rg;
  float sum=c.r,total=1.;
  for(int y=-1;y<=2;y++)for(int x=-1;x<=2;x++){
    vec2 s=texture(image,uv+(vec2(x,y)-.5)*texel).rg;
    float k=max(0.,1.-abs(s.g-c.g)*70.);
    sum+=s.r*k;total+=k;
  }
  pixel=vec4(sum/total,c.g,0.,1.);
}`;
const gather=`${head}
uniform sampler2D image;
uniform vec2 texel;
uniform float exposure; // above zero: first level, extract the highlights
vec3 tap(vec2 o){
  vec3 c=texture(image,uv+o*texel).rgb;
  if(exposure>0.){
    c=min(c*exposure,vec3(14.));
    float l=max(c.r,max(c.g,c.b));
    c*=max(0.,l-1.05)/max(l,.001);
    c/=1.+.12*l;
  }
  return c;
}
void main(){pixel=vec4((tap(vec2(-1.,-1.))+tap(vec2(1.,-1.))+tap(vec2(-1.,1.))+tap(vec2(1.,1.)))*.25,1.);}`;
const scatter=`${head}
uniform sampler2D image;
uniform vec2 texel;
void main(){
  vec3 c=texture(image,uv).rgb*4.;
  c+=2.*(texture(image,uv+texel*vec2(1.,0.)).rgb+texture(image,uv-texel*vec2(1.,0.)).rgb
    +texture(image,uv+texel*vec2(0.,1.)).rgb+texture(image,uv-texel*vec2(0.,1.)).rgb);
  c+=texture(image,uv+texel).rgb+texture(image,uv-texel).rgb
    +texture(image,uv+texel*vec2(1.,-1.)).rgb+texture(image,uv+texel*vec2(-1.,1.)).rgb;
  pixel=vec4(c/16.,1.);
}`;

const splashVertex=`#version 300 es
uniform vec4 blob[16];  // centre, half height, seed
uniform vec4 fluid[16]; // colour, strength
uniform float aspect;
out vec2 p;
flat out vec4 dye;
flat out float seed;
void main(){
  vec4 b=blob[gl_InstanceID];
  dye=fluid[gl_InstanceID];seed=b.w;
  p=vec2(float((gl_VertexID&1)*2-1),float((gl_VertexID>>1)*2-1));
  // Room below the splash for its runs.
  vec2 at=vec2(p.x*1.25,p.y>0.?p.y:p.y*2.1);
  p=at;
  gl_Position=vec4(b.xy+at*vec2(b.z/aspect,b.z),0.,1.);
}`;
const splashFragment=`#version 300 es
precision highp float;
in vec2 p;
flat in vec4 dye;
flat in float seed;
out vec4 pixel;
${noiseCode}
void main(){
  float r=length(p);
  vec2 ray=p/max(r,.001);
  float body=.5-r*.9+.7*(noise(p*2.2+seed*19.)-.5)+.3*(noise(p*5.7-seed*11.)-.5)+.08*(noise(ray*3.+seed)-.5);
  vec2 g=p*4.2+seed*23.,id=floor(g);
  float h=hash(id+seed);
  body=max(body,(.42*h*h-length(fract(g)-.5+.25*(h-.5)))/4.2*step(r,1.));
  // Gravity draws threads out of the heavier drops.
  float lane=floor(p.x*7.+seed*5.),k=hash(vec2(lane,seed*31.));
  float across=abs(fract(p.x*7.+seed*5.)-.5);
  float run=step(.8,k)*step(p.y,.1)*step(-(.35+1.5*(k-.8)*5.*(1.-dye.a*.4)),p.y);
  body=max(body,run*(.055*(.6+.4*k)-across/7.*(.8+.6*smoothstep(-2.,0.,p.y))));
  float t=smoothstep(0.,.2,body)*smoothstep(0.,.25,dye.a);
  pixel=vec4(dye.rgb*t,t);
}`;

const composite=`${head}
uniform sampler2D image, bloom, shade, lens;
uniform vec4 post;   // exposure, sprint, impact, purge flash
uniform vec2 wound;  // fresh hit, missing health
uniform vec4 wave;   // screen centre, radius, strength
uniform vec3 view;   // aspect, time, lens in use
uniform bool occlude;
${noiseCode}
void main(){
  vec2 at=uv,q=uv-.5;
  float edge=dot(q,q);
  if(wave.w>0.){
    vec2 d=(uv-wave.xy)*vec2(view.x,1.);
    float r=length(d),ring=(r-wave.z)/(.035+.12*wave.z);
    at-=d/max(r,.001)*vec2(1./view.x,1.)*wave.w*exp(-ring*ring);
  }
  vec4 wet=vec4(0.);
  vec2 slope=vec2(0.);
  if(view.z>0.){
    vec2 e=vec2(.0028,.0028*view.x);
    wet=texture(lens,uv);
    slope=vec2(texture(lens,uv+vec2(e.x,0.)).a-wet.a,texture(lens,uv+vec2(0.,e.y)).a-wet.a);
    at+=slope*.026;
  }
  vec3 color=texture(image,at).rgb;
  float split=post.z*.012+wave.w*.08;
  if(split>.0005){
    color.r=texture(image,at+q*split).r;
    color.b=texture(image,at-q*split).b;
  }
  if(post.y>.001){
    vec2 motion=post.y*q*edge;
    for(int i=1;i<=3;i++)color+=texture(image,at-motion*float(i)).rgb;
    color*=.25;
  }
  color*=post.x;
  float light=dot(color,vec3(.3,.59,.11));
  if(occlude)color*=mix(texture(shade,at).r,1.,smoothstep(.5,2.4,light));
  vec3 glow=texture(bloom,at).rgb;
  color+=glow*.62;
  // Fluid on the glass: tinted, magnified and lit along its thick edge.
  if(wet.a>.004){
    vec3 dye=wet.rgb/max(wet.a,.001);
    float thick=smoothstep(.1,1.,wet.a);
    float shine=max(0.,dot(normalize(vec3(-slope*34.,.55)),normalize(vec3(-.5,.62,.6))));
    vec3 seen=color*mix(vec3(1.),dye*2.4+.03,.9)*.75+dye*.06+pow(shine,40.)*.16;
    color=mix(color,seen,min(.94,thick*1.1));
  }
  float vignette=smoothstep(.07,.58,edge);
  color*=1.-.7*vignette;
  color+=vignette*vec3(.5,.006,.009)*post.z+vec3(1.,.69,.42)*post.w;
  float hurt=max(wound.x*.55,wound.y);
  if(hurt>.01){
    float level=edge*2.1+.34*noise(uv*vec2(9.,6.)+3.)+.2*noise(uv*27.)-.98+hurt*.52;
    level+=.05*wound.y*sin(view.y*6.5);
    float film=smoothstep(0.,.16,level),lip=film*(1.-smoothstep(.1,.32,level));
    color=mix(color,vec3(dot(color,vec3(.3,.59,.11))),wound.y*.55);
    color=mix(color,color*vec3(.34,.012,.012)+vec3(.075,.001,.002)+lip*vec3(.1,.004,.005),film*.9);
  }
  // War-film grade: bleached colour, cold shadows, hot highlights.
  color*=1.28;
  color=(color*(2.51*color+.03))/(color*(2.43*color+.59)+.14);
  color=pow(clamp(color,0.,1.),vec3(.4545));
  float l=dot(color,vec3(.3,.59,.11));
  color=mix(vec3(l),color,.74);
  color=mix(color,color*color*(3.-2.*color),.34);
  color*=mix(vec3(.9,1.,1.07),vec3(1.05,1.,.93),smoothstep(.12,.72,l));
  float grain=hash(gl_FragCoord.xy+fract(view.y*7.13)*311.)-.5;
  color+=grain*.036*(1.-.6*l);
  pixel=vec4(clamp(color,0.,1.),l);
}`;
const smoothEdges=`${head}
uniform sampler2D image;
uniform vec2 texel;
void main(){
  vec4 m=texture(image,uv);
  float nw=texture(image,uv+vec2(-1.,1.)*texel).a,ne=texture(image,uv+texel).a;
  float sw=texture(image,uv-texel).a,se=texture(image,uv+vec2(1.,-1.)*texel).a;
  float low=min(m.a,min(min(nw,ne),min(sw,se))),high=max(m.a,max(max(nw,ne),max(sw,se)));
  if(high-low<max(.035,high*.1)){pixel=vec4(m.rgb,1.);return;}
  vec2 dir=vec2((sw+se)-(nw+ne),(nw+sw)-(ne+se));
  dir.y=-dir.y;dir.x=-dir.x;
  float k=1./(min(abs(dir.x),abs(dir.y))+max((nw+ne+sw+se)*.03,.008));
  dir=clamp(dir*k,-8.,8.)*texel;
  vec3 a=.5*(texture(image,uv-dir/6.).rgb+texture(image,uv+dir/6.).rgb);
  vec4 far=.5*(texture(image,uv-dir*.5)+texture(image,uv+dir*.5));
  vec3 b=.5*(a+far.rgb);
  float t=dot(b,vec3(.3,.59,.11));
  pixel=vec4(t<low-.03||t>high+.03?a:b,1.);
}`;

const splashes=16,shadowSize=1024,shadowReach=17;
export function createPost(gl,hdr,gain,v){
  const passes={occlusion,smoothing,gather,scatter,composite,smoothEdges};
  for(const name in passes)passes[name]=program(gl,screenVertex,passes[name]);
  const splash=program(gl,splashVertex,splashFragment);
  const units={scene:2,depth:3,shadow:4,bloom:5,shade:6,flat:7,lens:8,work:9};
  const set=(pass,uniform,unit)=>{gl.useProgram(pass.p);gl.uniform1i(pass.u[uniform],unit);};
  set(passes.occlusion,'depth',3);set(passes.smoothing,'image',9);
  set(passes.gather,'image',9);set(passes.scatter,'image',9);set(passes.smoothEdges,'image',7);
  set(passes.composite,'image',2);set(passes.composite,'bloom',5);
  set(passes.composite,'shade',6);set(passes.composite,'lens',8);

  function texture(unit,filter=gl.LINEAR){
    const t=gl.createTexture();
    gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    return t;
  }
  function framebuffer(color,depth){
    const f=gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,f);
    if(color)gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,color,0);
    if(depth)gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth,0);
    return f;
  }
  const scene=texture(units.scene),depth=texture(units.depth,gl.NEAREST);
  const target=framebuffer(scene,depth),overlay=framebuffer(scene);
  const plate=texture(units.flat),plateBuffer=framebuffer(plate);
  const glass=texture(units.lens),glassBuffer=framebuffer(glass);
  const shades=[texture(units.work),texture(units.shade)],shadeBuffers=shades.map(t=>framebuffer(t));
  const levels=Array.from({length:5},()=>{const t=texture(units.bloom);return {t,f:framebuffer(t),w:1,h:1};});
  const shadowMap=texture(units.shadow);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,shadowSize,shadowSize);
  const shadowBuffer=framebuffer(null,shadowMap);
  gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
  let W=1,H=1,halfW=1,halfH=1,glassW=1,glassH=1;

  function allocate(unit,t,format,w,h,layout=gl.RGBA,type=gl.UNSIGNED_BYTE){
    gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);
    gl.texImage2D(gl.TEXTURE_2D,0,format,w,h,0,layout,type,null);
  }
  function resize(w,h){
    W=w;H=h;halfW=Math.max(1,w>>1);halfH=Math.max(1,h>>1);
    glassW=Math.max(1,Math.round(w/2.5));glassH=Math.max(1,Math.round(h/2.5));
    const format=hdr?gl.RGBA16F:gl.RGBA8,type=hdr?gl.HALF_FLOAT:gl.UNSIGNED_BYTE;
    allocate(units.scene,scene,format,w,h,gl.RGBA,type);
    allocate(units.depth,depth,gl.DEPTH_COMPONENT24,w,h,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT);
    allocate(units.flat,plate,gl.RGBA8,w,h);
    allocate(units.lens,glass,gl.RGBA8,glassW,glassH);
    allocate(units.work,shades[0],gl.RGBA8,halfW,halfH);
    allocate(units.shade,shades[1],gl.RGBA8,halfW,halfH);
    let a=halfW,b=halfH;
    for(const level of levels){
      level.w=a;level.h=b;allocate(units.bloom,level.t,format,a,b,gl.RGBA,type);
      a=Math.max(1,a>>1);b=Math.max(1,b>>1);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Unable to allocate scene buffer.');
  }

  // Orthographic light volume that travels with the view, locked to whole
  // texels so shadow edges don't crawl.
  const light=[-.4,.88,-.3].map(a=>a/Math.hypot(.4,.88,.3));
  const flat=Math.hypot(light[0],light[2]),side=[light[2]/flat,0,-light[0]/flat];
  const rise=[light[1]*side[2],light[2]*side[0]-light[0]*side[2],-light[1]*side[0]];
  function castShadows(draw){
    const reach=Math.hypot(v.ahead[0],v.ahead[2])||1,step=2*shadowReach/shadowSize;
    const x=v.x+v.ahead[0]/reach*10,z=v.z+v.ahead[2]/reach*10,m=v.shadow.vp;
    const cx=Math.round((side[0]*x+side[2]*z)/step)*step,cy=Math.round((rise[0]*x+rise[2]*z)/step)*step;
    for(let j=0;j<3;j++){m[4*j]=side[j]/shadowReach;m[4*j+1]=rise[j]/shadowReach;m[4*j+2]=-light[j]/30;m[4*j+3]=0;}
    m[12]=-cx/shadowReach;m[13]=-cy/shadowReach;m[14]=(light[0]*x+light[2]*z)/30;m[15]=1;
    gl.bindFramebuffer(gl.FRAMEBUFFER,shadowBuffer);gl.viewport(0,0,shadowSize,shadowSize);
    gl.enable(gl.DEPTH_TEST);gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1.6,3);
    draw(v);
    gl.disable(gl.POLYGON_OFFSET_FILL);gl.viewport(0,0,W,H);
  }

  const blobs=new Float32Array(4*splashes),fluids=new Float32Array(4*splashes);
  const drops=Array.from({length:splashes},()=>({life:0,span:1,x:0,y:0,size:0,seed:0,color:[0,0,0],fall:0}));
  let nextDrop=0,wet=0,last=0;
  const wave={x:0,y:0,z:0,age:9,power:0};
  // Keep the sight line clear: splashes land around it, never on it.
  function splatter(color,count,size){
    for(let j=0;j<count;j++){
      const d=drops[nextDrop++%splashes],a=Math.random()*2*Math.PI,r=.62+.5*Math.random();
      d.x=Math.cos(a)*r*1.05;d.y=Math.sin(a)*r;d.size=size*(.5+Math.random()*.9);
      d.seed=Math.random();d.color=color;d.span=d.life=2.4+Math.random()*2.6;
      d.fall=.012+.03*Math.random();
    }
  }
  function shock(x,y,z,power){wave.x=x;wave.y=y;wave.z=z;wave.age=0;wave.power=power;}
  function clear(){for(const d of drops)d.life=0;wave.age=9;}

  function pass({p},buffer,w,h){
    gl.bindFramebuffer(gl.FRAMEBUFFER,buffer);gl.viewport(0,0,w,h);gl.useProgram(p);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  const read=(unit,t)=>{gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);};
  function finish(s,{sprint,impact,flash,hurt,low}){
    const quality=v.quality,dt=Math.min(.1,Math.max(0,v.time-last));
    last=v.time;
    gl.disable(gl.DEPTH_TEST);gl.bindVertexArray(null);
    if(quality>0){
      const {u}=passes.occlusion;
      gl.useProgram(passes.occlusion.p);
      gl.uniform3f(u.lens,v.aspect/v.focal,1/v.focal,.62*v.focal/v.aspect);
      gl.uniform1i(u.taps,quality>1?12:7);
      pass(passes.occlusion,shadeBuffers[0],halfW,halfH);
      read(units.work,shades[0]);
      gl.useProgram(passes.smoothing.p);gl.uniform2f(passes.smoothing.u.texel,1/halfW,1/halfH);
      pass(passes.smoothing,shadeBuffers[1],halfW,halfH);
    }
    const depthLevels=quality>0?5:4,down=passes.gather,up=passes.scatter;
    for(let k=0;k<depthLevels;k++){
      const from=k?levels[k-1]:{t:scene,w:W,h:H};
      read(units.work,from.t);gl.useProgram(down.p);
      gl.uniform2f(down.u.texel,1/from.w,1/from.h);gl.uniform1f(down.u.exposure,k?0:1/gain);
      pass(down,levels[k].f,levels[k].w,levels[k].h);
    }
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
    for(let k=depthLevels-1;k>0;k--){
      read(units.work,levels[k].t);gl.useProgram(up.p);
      gl.uniform2f(up.u.texel,1/levels[k].w,1/levels[k].h);
      pass(up,levels[k-1].f,levels[k-1].w,levels[k-1].h);
    }
    gl.disable(gl.BLEND);
    read(units.bloom,levels[0].t);

    let live=0;
    if(v.index>=0)for(const d of drops){
      if(d.life<=0)continue;
      d.life-=dt;d.y-=d.fall*dt*(d.life/d.span);
      const k=4*live++,f=Math.min(1,Math.max(0,d.life)*.9);
      blobs[k]=d.x;blobs[k+1]=d.y;blobs[k+2]=d.size;blobs[k+3]=d.seed;
      fluids[k]=d.color[0];fluids[k+1]=d.color[1];fluids[k+2]=d.color[2];fluids[k+3]=f;
    }
    if(live){
      gl.bindFramebuffer(gl.FRAMEBUFFER,glassBuffer);gl.viewport(0,0,glassW,glassH);
      gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(splash.p);gl.uniform4fv(splash.u.blob,blobs);gl.uniform4fv(splash.u.fluid,fluids);
      gl.uniform1f(splash.u.aspect,v.aspect);
      gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,live);
      gl.blendFunc(gl.ONE,gl.ONE);gl.disable(gl.BLEND);
    }
    wet=live;

    const {p,u}=passes.composite,m=v.vp;
    gl.useProgram(p);
    let strength=0;
    wave.age+=dt;
    if(wave.age<.55 && !v.reduced){
      const w=m[3]*wave.x+m[7]*wave.y+m[11]*wave.z+m[15];
      if(w>.5){
        const x=(m[0]*wave.x+m[4]*wave.y+m[8]*wave.z+m[12])/w,y=(m[1]*wave.x+m[5]*wave.y+m[9]*wave.z+m[13])/w;
        strength=.034*wave.power*(1-wave.age/.55)**2;
        gl.uniform4f(u.wave,x*.5+.5,y*.5+.5,Math.min(1.6,(.4+wave.age*24)*v.focal*.5/w),strength);
      }
    }
    if(!strength)gl.uniform4f(u.wave,0,0,0,0);
    gl.uniform4f(u.post,1/gain,sprint,impact,flash);
    gl.uniform2f(u.wound,hurt,low);
    gl.uniform3f(u.view,v.aspect,v.reduced?0:v.time%100,wet);
    gl.uniform1i(u.occlude,quality>0);
    pass(passes.composite,quality>0?plateBuffer:null,W,H);
    if(quality>0){
      gl.useProgram(passes.smoothEdges.p);gl.uniform2f(passes.smoothEdges.u.texel,1/W,1/H);
      pass(passes.smoothEdges,null,W,H);
    }
  }
  return {target,overlay,resize,castShadows,finish,splatter,shock,clear};
}
