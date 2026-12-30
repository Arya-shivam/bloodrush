import {program} from './gl.js';
import {tiles,cols,rows,size,sites,solid} from './arena.js';

const {random,floor,sin,cos,min,max,exp,hypot,PI}=Math;
const between=(a,b)=>a+(b-a)*random();
const noiseCode=`
float hash(vec2 p){p=fract(p*vec2(.1031,.1137));p+=dot(p,p.yx+33.3);return fract((p.x+p.y)*p.x*17.);}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
}
float cloud(vec2 p){return noise(p)*.55+noise(p*2.13+7.)*.29+noise(p*4.31-3.)*.16;}`;

const wreckVertex=`#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec3 normal;
layout(location=2) in float heat;
uniform mat4 vp;
out vec3 P, N;
out float glow;
void main(){P=point;N=normal;glow=heat;gl_Position=vp*vec4(point,1.);}`;
const wreckFragment=`#version 300 es
precision highp float;
in vec3 P, N;
in float glow;
uniform vec3 eye;
uniform vec4 fires[4], flash;
uniform vec3 flashTint;
uniform float gain, time;
uniform sampler2D vessel;
out vec4 pixel;
void main(){
  vec3 n=normalize(N),V=normalize(eye-P),a=abs(n);
  vec2 q=a.y>.6?P.xz:a.x>a.z?P.zy:P.xy;
  vec4 m=texture(vessel,q*.9);
  float rust=smoothstep(.35,.75,texture(vessel,q*.31).a);
  n=normalize(n+vec3(m.r-.5,m.b-.5,m.g-.5)*.8);
  vec3 base=mix(vec3(.022,.024,.027),vec3(.085,.036,.016),rust)*(.4+m.a);
  vec3 color=base*(.1+.55*max(0.,dot(n,normalize(vec3(-.4,.88,-.3)))));
  for(int i=0;i<4;i++){
    vec3 l=fires[i].xyz-P;float d=dot(l,l);l/=sqrt(d+.01);
    float s=pow(max(0.,dot(n,normalize(l+V))),30.);
    color+=vec3(1.,.36,.08)*fires[i].w*(base*max(0.,dot(n,l))*2.+.12*s)/(1.+.6*d);
  }
  vec3 l=flash.xyz-P;float d=dot(l,l);
  color+=flashTint*flash.w*(base*1.6*max(0.,dot(n,l/sqrt(d+.01)))+.02)/(1.+.2*d);
  float coal=glow*smoothstep(.42,.75,m.a+.2*sin(time*2.3+P.x*5.+P.z*3.));
  color+=vec3(2.1,.42,.035)*coal*(1.-smoothstep(.1,.75,P.y));
  float haze=1.-exp(-.016*length(eye-P));
  pixel=vec4(mix(color,vec3(.045,.03,.027),haze)*gain,0.);
}`;

const sheetVertex=`#version 300 es
layout(location=0) in vec4 place; // centre, half width
layout(location=1) in vec4 form;  // height ratio, seed, opacity, warmth
uniform mat4 vp;
uniform vec3 eye;
uniform float time;
out vec2 p;
out vec3 P;
flat out vec4 kind;
void main(){
  p=vec2(float((gl_VertexID&1)*2-1),float((gl_VertexID>>1)*2-1));
  vec2 to=normalize(eye.xz-place.xz+vec2(.0001,0.));
  vec3 side=vec3(to.y,0.,-to.x);
  P=place.xyz+side*p.x*place.w+vec3(0.,p.y*place.w*form.x,0.);
  kind=form;
  gl_Position=vp*vec4(P,1.);
}`;
const flameFragment=`#version 300 es
precision highp float;
in vec2 p;
in vec3 P;
flat in vec4 kind;
uniform float time, gain;
out vec4 pixel;
${noiseCode}
void main(){
  float h=p.y*.5+.5,t=time*1.35+kind.y*31.;
  float sway=(noise(vec2(h*2.4-t*1.4,kind.y*17.))-.5)*h*.95;
  float x=p.x+sway;
  float n=cloud(vec2(x*2.2+kind.y*9.,h*2.1-t*1.9));
  float body=(1.-abs(x)*(1.05+1.5*h))*1.15-h*.95+(n-.5)*1.35;
  float f=smoothstep(.02,.6,body)*smoothstep(0.,.1,h)*kind.z;
  if(f<.004)discard;
  float core=smoothstep(.32,.95,body);
  vec3 c=mix(vec3(1.05,.15,.012),vec3(2.7,.95,.16),core);
  c=mix(c,vec3(4.,2.5,.95),core*core*(1.-h));
  pixel=vec4(c*f*gain,0.);
}`;
// Drawn without depth attached, fading out where a puff meets a surface.
const smokeFragment=`#version 300 es
precision highp float;
in vec2 p;
in vec3 P;
flat in vec4 kind;
uniform highp sampler2D depth;
uniform vec3 eye, ahead;
uniform vec4 flash;
uniform vec3 flashTint;
uniform float time, gain;
out vec4 pixel;
${noiseCode}
void main(){
  float r=dot(p,p);
  if(r>1.)discard;
  float scene=.12/(1.001-(texelFetch(depth,ivec2(gl_FragCoord.xy),0).r*2.-1.));
  float w=dot(P-eye,ahead);
  float soft=clamp((scene-w)*.8,0.,1.)*smoothstep(.7,3.2,w);
  if(soft<=0.)discard;
  float n=cloud(p*1.35+vec2(kind.y*13.,kind.y*7.-time*.11));
  float a=smoothstep(.3,.78,n+.3*(1.-r)-.12)*(1.-r)*kind.z*soft;
  vec3 c=mix(vec3(.028,.025,.025),vec3(.17,.145,.13),n);
  c+=vec3(.62,.17,.032)*kind.w*(1.-smoothstep(-1.,.5,p.y))*n;
  vec3 l=flash.xyz-P;
  c+=flashTint*flash.w*.03*n/(1.+.05*dot(l,l));
  pixel=vec4(c*a*gain,a);
}`;
const emberVertex=`#version 300 es
uniform mat4 vp;
uniform vec3 eye;
uniform float time, height;
out float heat;
void main(){
  float i=float(gl_VertexID);
  vec3 seed=fract(sin(i*vec3(43.13,17.21,91.17))*24375.97);
  vec3 q=seed*vec3(24.,6.4,24.);
  float speed=.35+seed.y*.9;
  q.y=mod(q.y+time*speed,6.4);
  q.xz+=vec2(sin(time*.9*speed+i),cos(time*.7+i*1.7))*.8+time*vec2(.22,.1);
  q.xz-=24.*floor((q.xz-eye.xz)/24.+.5);
  float d=length(q-eye);
  heat=(.35+.65*sin(time*(5.+6.*seed.x)+i))*(1.-q.y/6.6)*smoothstep(.6,1.8,d)*(1.-smoothstep(7.,12.,d));
  gl_Position=vp*vec4(q,1.);
  gl_PointSize=clamp(height*(.0045+.009*seed.z)/max(d,.3),1.,9.);
}`;
const emberFragment=`#version 300 es
precision highp float;
in float heat;
uniform float gain;
out vec4 pixel;
void main(){
  vec2 q=gl_PointCoord*2.-1.;
  float f=max(0.,1.-dot(q,q));
  pixel=vec4(vec3(3.6,.95,.13)*max(0.,heat)*f*f*gain,0.);
}`;

export function createWarzone(gl,gain,v){
  const wreck=program(gl,wreckVertex,wreckFragment),flame=program(gl,sheetVertex,flameFragment);
  const smoke=program(gl,sheetVertex,smokeFragment),ember=program(gl,emberVertex,emberFragment);
  for(const pass of [wreck,flame,smoke,ember]){gl.useProgram(pass.p);gl.uniform1f(pass.u.gain,gain);}
  gl.useProgram(wreck.p);gl.uniform1i(wreck.u.vessel,1);
  gl.useProgram(smoke.p);gl.uniform1i(smoke.u.depth,3);
  const wreckVao=gl.createVertexArray(),wreckStore=gl.createBuffer();
  gl.bindVertexArray(wreckVao);gl.bindBuffer(gl.ARRAY_BUFFER,wreckStore);
  for(const [i,n,o] of [[0,3,0],[1,3,12],[2,1,24]]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,28,o);}
  const most=64,data=new Float32Array(8*most),sheetVao=gl.createVertexArray(),sheetStore=gl.createBuffer();
  gl.bindVertexArray(sheetVao);gl.bindBuffer(gl.ARRAY_BUFFER,sheetStore);
  gl.bufferData(gl.ARRAY_BUFFER,data.byteLength,gl.DYNAMIC_DRAW);
  for(const i of [0,1]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,4,gl.FLOAT,false,32,16*i);gl.vertexAttribDivisor(i,1);}
  gl.bindVertexArray(null);

  let built,fires=[],corners=0,untilBlast=3,untilFire=2;
  const drift=Array.from({length:18},()=>({x:random()*30,y:between(.7,3.6),z:random()*30,r:between(1.7,3.3),seed:random(),v:between(.15,.5)}));
  const cues=[],bursts=[];
  // Rolling fireball: a cluster of flame sheets that swells, lifts and dies.
  function ignite(x,y,z,scale){
    for(let j=0;j<9;j++){
      const a=j*2.4,r=j?scale*between(.25,.8):0;
      bursts.push({x:x+cos(a)*r,y:y+between(0,.5)*scale,z:z+sin(a)*r,r:scale*between(.45,.95),seed:random(),age:-.03*j,span:between(.5,.95)});
    }
  }

  // Wreckage goes into dead corners, clear of the objective and both spawns.
  function build(){
    built=tiles;fires=[];
    const spots=[];
    for(let z=2;z<rows-2;z++)for(let x=1;x<cols-1;x++){
      if(tiles[z][x]==='#')continue;
      const e=tiles[z][x+1]==='#',w=tiles[z][x-1]==='#',n=tiles[z+1][x]==='#',o=tiles[z-1][x]==='#';
      if(e===w && n===o)continue;
      const cx=(x+.5)*size+(e===w?0:e?.72:-.72),cz=(z+.5)*size+(n===o?0:n?.72:-.72);
      if(Math.abs(cx-38)<4 || sites.some(site=>hypot(site.x-cx,site.z-cz)<6))continue;
      spots.push({x:cx,z:cz,order:sin(x*91.7+z*37.3)*.5+.5});
    }
    spots.sort((a,b)=>a.order-b.order);
    // One fire in view on each side of both spawns, the rest scattered.
    const seen=(p,z)=>{
      const d=hypot(p.x-38,p.z-z);
      if(d<8 || d>26 || Math.abs(p.x-38)>.8*Math.abs(p.z-z))return false;
      for(let t=.5;t<d;t+=.5)if(solid(38+(p.x-38)*t/d,z+(p.z-z)*t/d))return false;
      return true;
    };
    const anchors=[62,6].flatMap(z=>[-1,1].map(side=>spots.find(p=>(p.x-38)*side>0 && seen(p,z))));
    for(const spot of [...anchors.filter(Boolean),...spots]){
      if(fires.length<10 && fires.every(f=>hypot(f.x-spot.x,f.z-spot.z)>9))
        fires.push({x:spot.x,z:spot.z,seed:spot.order,size:.72+.5*spot.order,power:0});
    }
    const out=[];
    let state=1;
    const rnd=()=>(state=(state*16807)%2147483647)/2147483647;
    for(const f of fires){
      for(let j=0;j<13;j++){
        const beam=j<5,a=rnd()*2*PI,r=rnd()*.62;
        const half=beam?[.035+.04*rnd(),.035+.03*rnd(),.35+.55*rnd()]:[.12+.3*rnd(),.015+.03*rnd(),.1+.26*rnd()];
        const yaw=rnd()*2*PI,pitch=(beam?.25+.75*rnd():rnd()*.9-.2),roll=rnd()*1.4-.7;
        const at=[f.x+cos(a)*r,beam?.12+.32*rnd():.05+.3*rnd(),f.z+sin(a)*r];
        const turn=([x,y,z])=>{
          let t=x*cos(roll)-y*sin(roll);y=x*sin(roll)+y*cos(roll);x=t;
          t=y*cos(pitch)-z*sin(pitch);z=y*sin(pitch)+z*cos(pitch);y=t;
          return [x*cos(yaw)+z*sin(yaw),y,z*cos(yaw)-x*sin(yaw)];
        };
        for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
          const u=(axis+1)%3,w=(axis+2)%3,n=[0,0,0];n[axis]=sign;
          const normal=turn(n),corner=(p,q)=>{
            const c=[0,0,0];c[axis]=sign*half[axis];c[u]=p*half[u];c[w]=q*half[w];
            const t=turn(c);out.push(at[0]+t[0],at[1]+t[1],at[2]+t[2],...normal,beam?.45:1);
          };
          corner(-1,-1);corner(1,-1);corner(1,1);corner(-1,-1);corner(1,1);corner(-1,1);
        }
      }
    }
    corners=out.length/7;
    gl.bindBuffer(gl.ARRAY_BUFFER,wreckStore);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(out),gl.STATIC_DRAW);
  }

  // Scorch marks under every fire. The impact pass keeps them until the arena changes.
  function scars(){if(built!==tiles)build();return fires;}

  function prepare(){
    if(built!==tiles)build();
    const t=v.reduced?0:v.time;
    for(const f of fires){
      f.d=(f.x-v.x)**2+(f.z-v.z)**2;
      f.power=2.7*f.size*(.8+.13*sin(t*9.3+f.seed*40)+.09*sin(t*21.7+f.seed*90));
    }
    fires.sort((a,b)=>a.d-b.d);
    v.fires.fill(0);
    for(let k=0;k<4 && k<fires.length;k++){
      const f=fires[k];
      // Ease in with distance so a light never pops on.
      v.fires[4*k]=f.x;v.fires[4*k+1]=.75;v.fires[4*k+2]=f.z;
      v.fires[4*k+3]=f.power*max(0,min(1,(900-f.d)/500));
    }
  }

  // Scenery only: bombardment beyond the walls, never a source of damage.
  function update(dt,fx,s){
    for(const b of bursts)b.age+=dt;
    for(let j=bursts.length-1;j>=0;j--)if(bursts[j].age>bursts[j].span)bursts.splice(j,1);
    untilBlast-=dt;untilFire-=dt;
    if(untilFire<=0){untilFire=between(1.1,4.2);cues.push(0,between(-.9,.9));}
    if(untilBlast>0)return;
    untilBlast=between(5,11);
    const a=random()*2*PI,near=random();
    cues.push(1,sin(a),near);
    let x=v.x,z=v.z;
    for(let d=1;d<15 && !solid(v.x+sin(a)*d,v.z+cos(a)*d);d+=.5){x=v.x+sin(a)*d;z=v.z+cos(a)*d;}
    fx.lamp(x,5.4,z,(v.reduced?3:7)+7*near,[1.5,.62,.2],6);
    fx.jar(.16+.34*near);
    for(let j=0;j<3+5*near;j++){
      const px=v.x+v.ahead[0]*5+between(-7,7),pz=v.z+v.ahead[2]*5+between(-7,7);
      if(!solid(px,pz))fx.crumble(px,6.2,pz,s);
    }
  }

  function sheet(k,x,y,z,r,ratio,seed,opacity,warmth){
    const i=8*k;
    data[i]=x;data[i+1]=y;data[i+2]=z;data[i+3]=r;data[i+4]=ratio;data[i+5]=seed;data[i+6]=opacity;data[i+7]=warmth;
  }
  function submit(pass,count){
    gl.useProgram(pass.p);
    gl.uniformMatrix4fv(pass.u.vp,false,v.vp);gl.uniform3f(pass.u.eye,v.x,v.y,v.z);
    gl.uniform1f(pass.u.time,v.reduced?0:v.time%600);
    if(pass.u.ahead)gl.uniform3fv(pass.u.ahead,v.ahead);
    if(pass.u.flash){gl.uniform4fv(pass.u.flash,v.fx.light);gl.uniform3fv(pass.u.flashTint,v.fx.tint);}
    gl.bindVertexArray(sheetVao);gl.bindBuffer(gl.ARRAY_BUFFER,sheetStore);
    gl.bufferSubData(gl.ARRAY_BUFFER,0,data,0,8*count);
    gl.enable(gl.BLEND);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,count);gl.disable(gl.BLEND);
  }
  function solids(){
    const {p,u}=wreck;
    gl.useProgram(p);gl.uniformMatrix4fv(u.vp,false,v.vp);gl.uniform3f(u.eye,v.x,v.y,v.z);
    gl.uniform4fv(u.fires,v.fires);gl.uniform4fv(u.flash,v.fx.light);gl.uniform3fv(u.flashTint,v.fx.tint);
    gl.uniform1f(u.time,v.reduced?0:v.time%600);
    gl.bindVertexArray(wreckVao);gl.drawArrays(gl.TRIANGLES,0,corners);
  }
  function flames(){
    let n=0;
    for(const f of fires){
      if(f.d>1500)continue;
      for(let j=0;j<3;j++){
        const r=f.size*(.5-.09*j),a=j*2.1+f.seed*9;
        sheet(n++,f.x+cos(a)*.24*(j?1:0),r*1.55*(1-.14*j)-.04,f.z+sin(a)*.24*(j?1:0),r,1.65,f.seed+j*.37,1-.12*j,0);
      }
    }
    for(const b of bursts){
      if(b.age<0 || n>=most)continue;
      const t=b.age/b.span,r=b.r*(.45+1.1*Math.sqrt(t));
      sheet(n++,b.x,b.y+r*.9+t*1.6,b.z,r,1.25,b.seed,1.5*(1-t)**1.3,0);
    }
    gl.depthMask(false);gl.blendFunc(gl.ONE,gl.ONE);
    if(n)submit(flame,n);
    gl.useProgram(ember.p);gl.uniformMatrix4fv(ember.u.vp,false,v.vp);gl.uniform3f(ember.u.eye,v.x,v.y,v.z);
    gl.uniform1f(ember.u.time,v.reduced?0:v.time%600);gl.uniform1f(ember.u.height,gl.drawingBufferHeight*v.focal);
    gl.bindVertexArray(null);gl.enable(gl.BLEND);gl.drawArrays(gl.POINTS,0,[90,170,260][v.quality]);
    gl.disable(gl.BLEND);gl.depthMask(true);
  }
  const puffs=[];
  function fumes(){
    const t=v.reduced?0:v.time,columns=[2,4,7][v.quality],bank=[5,10,18][v.quality];
    puffs.length=0;
    for(let k=0;k<columns && k<fires.length;k++){
      const f=fires[k];
      if(f.d>1100)continue;
      for(let j=0;j<4;j++){
        const h=((t*.24+j/4+f.seed)%1+1)%1;
        puffs.push([f.x+sin(h*3+f.seed*20)*.5*h,.8+h*5,f.z+cos(h*2.6+f.seed*11)*.5*h,
          f.size*(.5+1.9*h),1,f.seed+j*.21,.95*min(1,h*5)*(1-h)**.6,(1-h)**4]);
      }
    }
    for(let k=0;k<bank;k++){
      const d=drift[k],x=d.x+t*d.v,z=d.z+t*d.v*.4;
      puffs.push([x-30*floor((x-v.x)/30+.5),d.y,z-30*floor((z-v.z)/30+.5),d.r*1.25,.72,d.seed,.5,0]);
    }
    // Painter's order for the darkening smoke.
    for(const q of puffs)q.depth=(q[0]-v.x)*v.ahead[0]+(q[2]-v.z)*v.ahead[2];
    puffs.sort((a,b)=>b.depth-a.depth);
    let n=0;
    for(const q of puffs)if(q.depth>.4 && q.depth<26 && n<most)sheet(n++,...q);
    if(!n)return;
    gl.blendFuncSeparate(gl.ONE,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE);
    submit(smoke,n);
    gl.blendFunc(gl.ONE,gl.ONE);
  }
  return {ignite,prepare,update,solids,flames,fumes,scars,cues};
}
