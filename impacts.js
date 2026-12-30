import {program} from './gl.js';
import {solid,size,players,start,squad,hit,self,apex,brute,breed} from './arena.js';

const {random,floor,abs,min,max,sin,cos,exp,hypot,PI}=Math;
const spread=a=>(random()*2-1)*a;
const between=(a,b)=>a+(b-a)*random();

// Fluid carried by each roster slot, and the tissue thrown up in each organ.
const crimson=[.24,.004,.006];
const ichor=[[.115,.135,.022],[.012,.105,.115],[.1,.022,.17],[.26,.055,.008],[.27,.006,.03]];
const fluids=Array.from({length:players},(_,n)=>n<squad?crimson:ichor[breed(n)]);
const flesh=[[.27,.022,.02],[.035,.17,.19],[.24,.035,.27],[.29,.13,.02]];
const acidFluid=[.2,.42,.02];
const flashTints=[[2,.9,.3],[1.3,.4,2.4],[2.4,.75,.2],[.7,1.8,2.6],[1.2,2.6,.2],[0,0,0],[2.4,1.1,.2]];
const flashPower=[5,3.6,9,8,6,0,4];
const jarring=[.2,.15,.62,.6,.5,.12,.14];

const stainVertex=`#version 300 es
layout(location=0) in vec3 corner;
layout(location=1) in vec4 place;  // centre, half width
layout(location=2) in vec4 facing; // normal, spin
layout(location=3) in vec4 dye;    // colour, seed
layout(location=4) in vec2 state;  // kind, born
uniform mat4 vp;
uniform float time;
flat out vec3 centre, n, t, b;
flat out vec4 ink;
flat out vec3 info; // half width, kind, age
void main(){
  float age=max(0.,time-state.y);
  float r=place.w*(state.x>.5?1.:min(1.,.45+age*7.));
  n=facing.xyz;
  vec3 side=normalize(cross(abs(n.y)>.9?vec3(1.,0.,0.):vec3(0.,1.,0.),n));
  vec3 rise=cross(n,side);
  float c=cos(facing.w), s=sin(facing.w);
  t=c*side+s*rise;b=c*rise-s*side;
  centre=place.xyz;ink=dye;info=vec3(r,state.x,age);
  // The chamber relief departs from the collision grid by up to a metre.
  gl_Position=vp*vec4(centre+(t*corner.x+b*corner.y)*r+n*corner.z*.95,1.);
}`;
const stainFragment=`#version 300 es
precision highp float;
flat in vec3 centre, n, t, b;
flat in vec4 ink;
flat in vec3 info;
uniform highp sampler2D depth;
uniform vec2 screen;
uniform vec3 eye, ahead, right, up;
uniform float gain;
out vec4 pixel;
float hash(vec2 p){p=fract(p*vec2(.1031,.1137));p+=dot(p,p.yx+33.3);return fract((p.x+p.y)*p.x*17.);}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
}
void main(){
  // Recover the visible surface from depth and lay the stain onto its folds.
  float z=texelFetch(depth,ivec2(gl_FragCoord.xy),0).r*2.-1.;
  vec2 ndc=gl_FragCoord.xy/screen*2.-1.;
  float w=.12/(1.001-z);
  vec3 P=eye+w*(ahead+ndc.x*right+ndc.y*up);
  vec3 surface=normalize(cross(dFdx(P),dFdy(P)));
  vec3 q=P-centre;
  vec2 p=vec2(dot(q,t),dot(q,b))/info.x;
  float r=length(p);
  if(r>1.||abs(dot(q,n))>.95)discard;
  vec3 V=normalize(eye-P);
  surface*=sign(dot(surface,V)+.0001);
  float alpha=smoothstep(.08,.45,dot(surface,n));
  vec2 ray=p/max(r,.001);
  float rag=noise(ray*2.4+ink.w*7.), fine=noise(ray*8.+ink.w*13.);
  vec3 color=ink.rgb*.5;
  float band, core=0.;
  if(info.y>.5){
    // Torn entry hole: a black channel inside a raised, wet lip.
    float d=r+.24*(fine-.5);
    core=1.-smoothstep(.17,.36,d);
    band=smoothstep(.22,.42,d)*(1.-smoothstep(.42,.72,d));
    alpha*=max(core,.82*(1.-smoothstep(.5,.92,d)));
    color=mix(color*.8,vec3(.008,.001,.002),core);
  }else{
    // Lobes from noise across the plane, not around it, so nothing radiates.
    float shape=.56-r*.92+.62*(noise(p*2.1+ink.w*19.)-.5)+.26*(noise(p*5.3-ink.w*11.)-.5)+.09*(rag-.5);
    vec2 g=p*5.5+ink.w*31.,id=floor(g);
    float h=hash(id);
    float spots=(.44*h*h-length(fract(g)-.5+.3*(h-.5)))/5.5;
    shape=max(shape,spots);
    float cover=smoothstep(0.,.045,shape);
    if(cover<.01)discard;
    band=1.-smoothstep(.02,.17,shape);
    alpha*=cover*.94;
    color*=mix(.52,1.,band)*(.78+.44*noise(p*6.+ink.w));
    color*=mix(1.,.56,smoothstep(3.,28.,info.z));
  }
  vec3 bent=normalize(surface+(t*ray.x+b*ray.y)*band*.75+(noise(P.xz*9.+P.y*7.)-.5)*.34);
  vec3 key=normalize(vec3(-.4,.88,-.3));
  float shine=pow(max(0.,dot(bent,normalize(V+key))),74.)+.42*pow(max(0.,dot(bent,normalize(V+vec3(.5,.55,.65)))),46.);
  color=color*(.5+.62*max(0.,dot(bent,key)))+shine*.3*(vec3(.5,.44,.42)+color)*(1.-core)*mix(1.,.45,smoothstep(4.,30.,info.z));
  alpha*=1.-smoothstep(24.,38.,w);
  pixel=vec4(color*gain,alpha);
}`;

const pieceVertex=`#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec4 place;  // position, scale
layout(location=2) in vec4 turn;   // axis, angle
layout(location=3) in vec4 paint;  // colour, metal
uniform mat4 vp;
out vec3 P, L;
flat out vec4 coat;
void main(){
  float c=cos(turn.w), s=sin(turn.w);
  vec3 v=point*place.w, k=turn.xyz;
  P=v*c+cross(k,v)*s+k*dot(k,v)*(1.-c)+place.xyz;
  L=point;coat=paint;
  gl_Position=vp*vec4(P,1.);
}`;
const lighting=`
uniform vec3 eye;
uniform vec4 flash;
uniform vec3 flashTint;
uniform float gain;
vec3 lit(vec3 base,vec3 n,vec3 P,float metal){
  base*=.42;
  vec3 V=normalize(eye-P), key=normalize(vec3(-.4,.88,-.3));
  vec3 color=base*(.36+.72*max(0.,dot(n,key))+.2*max(0.,-n.y*.3+.4));
  float s=max(0.,dot(n,normalize(V+key)));
  color+=(pow(s,58.)*.95+.1*pow(1.-max(0.,dot(n,V)),3.))*mix(vec3(.9,.75,.7),base*3.,metal);
  vec3 l=flash.xyz-P;
  float d=dot(l,l);
  return color+base*flashTint*flash.w*max(0.,dot(n,l)/sqrt(d+.01))/(1.+.55*d);
}`;
const pieceFragment=`#version 300 es
precision highp float;
in vec3 P, L;
flat in vec4 coat;
out vec4 pixel;
${lighting}
void main(){
  vec3 n=normalize(cross(dFdx(P),dFdy(P)));
  n*=sign(dot(n,eye-P)+.0001);
  float vein=coat.w>.5?1.:.55+.45*sin(L.x*9.+sin(L.y*7.)*2.)*sin(L.z*11.+L.y*4.);
  pixel=vec4(lit(coat.rgb*vein,n,P,coat.w)*gain,0.);
}`;

const dropVertex=`#version 300 es
layout(location=0) in vec4 place;
layout(location=1) in vec4 paint;
uniform mat4 vp;
uniform float height, limit;
uniform vec3 ahead, right, up;
out vec3 P;
flat out float radius;
flat out vec4 coat;
void main(){
  P=place.xyz;radius=place.w;coat=paint;
  gl_Position=vp*vec4(P,1.);
  gl_PointSize=clamp(radius*height/max(.1,gl_Position.w),1.5,limit);
}`;
const dropFragment=`#version 300 es
precision highp float;
in vec3 P;
flat in float radius;
flat in vec4 coat;
uniform vec3 ahead, right, up;
out vec4 pixel;
${lighting}
void main(){
  vec2 p=gl_PointCoord*2.-1.;
  float d=dot(p,p);
  if(d>1.)discard;
  vec3 n=normalize(right)*p.x-normalize(up)*p.y-ahead*sqrt(1.-d);
  vec3 color=coat.w>0.?coat.rgb*coat.w*(1.2-d):lit(coat.rgb,n,P+n*radius,0.);
  pixel=vec4(color*gain,0.);
}`;
const smokeFragment=`#version 300 es
precision highp float;
in vec3 P;
flat in float radius;
flat in vec4 coat;
uniform float gain;
out vec4 pixel;
float hash(vec2 p){p=fract(p*vec2(.1031,.1137));p+=dot(p,p.yx+33.3);return fract((p.x+p.y)*p.x*17.);}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
}
void main(){
  vec2 p=gl_PointCoord*2.-1.;
  float body=max(0.,1.-dot(p,p));
  float curl=noise(p*2.3+P.xz*1.7+radius*2.)*.65+noise(p*5.1-P.zy*2.)*.35;
  float a=coat.a*body*smoothstep(.16,.8,curl+body*.35);
  pixel=vec4(coat.rgb*(.4+.35*curl)*a*gain,a);
}`;

function cube(){
  const out=[];
  for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
    const u=(axis+1)%3,v=(axis+2)%3;
    const at=(a,b)=>{const p=[0,0,0];p[axis]=sign;p[u]=a*sign;p[v]=b;return p;};
    out.push(at(-1,-1),at(1,-1),at(1,1),at(-1,-1),at(1,1),at(-1,1));
  }
  return out.flat();
}
// An irregular lump of tissue and a tapered cartridge case.
function lump(){
  const g=(1+Math.sqrt(5))/2,points=[[-1,g,0],[1,g,0],[-1,-g,0],[1,-g,0],[0,-1,g],[0,1,g],
    [0,-1,-g],[0,1,-g],[g,0,-1],[g,0,1],[-g,0,-1],[-g,0,1]];
  const faces=[[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],
    [3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
  const out=[],push=p=>{
    const k=1/hypot(...p),[x,y,z]=p.map(a=>a*k);
    const r=.78+.3*sin(5*x+2*y)*cos(4*z-3*x)+.16*sin(9*y+z*3);
    out.push(x*r,y*r*.72,z*r*1.12);
  };
  const half=(a,b)=>a.map((v,i)=>(v+b[i])/2);
  for(const f of faces){
    const [a,b,c]=f.map(i=>points[i]),d=half(a,b),e=half(b,c),h=half(c,a);
    for(const p of [a,d,h,d,b,e,h,e,c,d,e,h])push(p);
  }
  return out;
}
function casing(){
  const out=[],n=8,at=(j,r,z)=>[r*cos(j*2*PI/n),r*sin(j*2*PI/n),z];
  for(let j=0;j<n;j++){
    const a=at(j,.33,-1),b=at(j+1,.33,-1),c=at(j,.29,1),d=at(j+1,.29,1);
    out.push(...a,...b,...d,...a,...d,...c,0,0,-1,...b,...a);
  }
  return out;
}

export function createImpacts(gl,gain,view){
  const buffer=(data,usage)=>{
    const b=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,usage);
    return b;
  };
  function instanced(vertices,stride,layout,count){
    const vao=gl.createVertexArray();
    gl.bindVertexArray(vao);
    let slot=0;
    if(vertices){
      buffer(new Float32Array(vertices),gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,12,0);slot=1;
    }
    const data=new Float32Array(stride*count),store=buffer(data.byteLength,gl.DYNAMIC_DRAW);
    let offset=0;
    for(const n of layout){
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot,n,gl.FLOAT,false,4*stride,4*offset);
      if(vertices)gl.vertexAttribDivisor(slot,1);
      slot++;offset+=n;
    }
    return {vao,store,data,corners:vertices?vertices.length/3:0};
  }
  // Pools and splatters outlive the many small marks, so each has its own ring.
  const scorches=10,pools=54,marks=100,stainStride=14;
  const stains=instanced(cube(),stainStride,[4,4,4,2],pools+marks);
  const lumps=instanced(lump(),12,[4,4,4],96),cases=instanced(casing(),12,[4,4,4],48);
  const drops=instanced(null,8,[4,4],640),smoke=instanced(null,8,[4,4],96);
  gl.bindVertexArray(null);
  const stainPass=program(gl,stainVertex,stainFragment),piecePass=program(gl,pieceVertex,pieceFragment);
  const dropPass=program(gl,dropVertex,dropFragment),smokePass=program(gl,dropVertex,smokeFragment);
  for(const pass of [stainPass,piecePass,dropPass,smokePass]){gl.useProgram(pass.p);gl.uniform1f(pass.u.gain,gain);}
  gl.useProgram(stainPass.p);gl.uniform1i(stainPass.u.depth,3);

  const dropState=new Float32Array(640*5),smokeState=new Float32Array(96*6); // velocity, life...
  const pieces=[
    {mesh:lumps,count:96,next:0,state:new Float32Array(96*5),spring:.24},
    {mesh:cases,count:48,next:0,state:new Float32Array(48*5),spring:.42}
  ];
  let nextPool=0,nextMark=0,nextDrop=0,nextSmoke=0,dirty=false,clock=0;
  let later=[];
  const fx={
    // Consumed by the camera, tissue and actor passes.
    light:new Float32Array(4),tint:new Float32Array(3),fade:26,
    pitch:0,roll:0,burst:new Uint8Array(players),
    jolt:new Float32Array(2*players),wounds:new Float32Array(16*players),
    tinks:[],
    lamp,jar:force=>{shake=min(1.2,shake+force);},crumble,
    clear,event,revive,shot,update,stain:drawStains,solid:drawSolid,smoke:drawSmoke
  };
  const woundSlot=new Uint8Array(players);
  let shake=0,lurch=0,lurchSpeed=0;

  function clear(){
    for(const pool of [stains,lumps,cases,drops,smoke])pool.data.fill(0);
    dropState.fill(0);smokeState.fill(0);
    for(const pool of pieces)pool.state.fill(0);
    fx.burst.fill(0);fx.jolt.fill(0);fx.wounds.fill(0);fx.light[3]=0;
    later=[];fx.tinks.length=0;shake=lurch=lurchSpeed=0;dirty=true;
    view.post.clear();
    // The first pool slots belong to the arena's permanent scorch marks.
    nextPool=0;
    for(const f of view.war.scars())stain(f.x,0,f.z,0,1,0,2.3*f.size,[.012,.009,.008],0,true);
    nextPool=scorches;
  }
  function stain(x,y,z,nx,ny,nz,radius,color,kind=0,big=false){
    const slot=big?nextPool:pools+nextMark++%marks,k=slot*stainStride,d=stains.data;
    if(big && ++nextPool>=pools)nextPool=scorches;
    d[k]=x;d[k+1]=y;d[k+2]=z;d[k+3]=radius;
    d[k+4]=nx;d[k+5]=ny;d[k+6]=nz;d[k+7]=random()*2*PI;
    d[k+8]=color[0];d[k+9]=color[1];d[k+10]=color[2];d[k+11]=random();
    d[k+12]=kind;d[k+13]=clock;dirty=true;
  }
  // Grid face that was crossed on the way into a wall.
  function face(x,z){
    const ex=abs(x/size-Math.round(x/size)),ez=abs(z/size-Math.round(z/size));
    return ex<ez;
  }
  function wallStain(x,y,z,dx,dz,radius,color,kind,big){
    if(face(x,z))stain(x,y,z,-Math.sign(dx),0,0,radius,color,kind,big);
    else stain(x,y,z,0,0,-Math.sign(dz),radius,color,kind,big);
  }
  function behind(x,y,z,dx,dz,reach,radius,color,big){
    for(let d=.4;d<reach;d+=.2){
      if(!solid(x+dx*d,z+dz*d))continue;
      wallStain(x+dx*(d-.1),max(.5,y-d*.06),z+dz*(d-.1),dx,dz,radius,color,0,big);
      return;
    }
  }
  function drop(x,y,z,vx,vy,vz,color,radius,life=2.4,glow=0){
    if(!glow)radius*=.58;
  const i=nextDrop++%640,k=8*i,q=5*i,d=drops.data;
    d[k]=x;d[k+1]=y;d[k+2]=z;d[k+3]=radius;
    d[k+4]=color[0];d[k+5]=color[1];d[k+6]=color[2];d[k+7]=glow;
    dropState[q]=vx;dropState[q+1]=vy;dropState[q+2]=vz;dropState[q+3]=life;dropState[q+4]=radius;
  }
  function puff(x,y,z,vx,vy,vz,color,alpha,from,grow,life){
    const i=nextSmoke++%96,k=8*i,q=6*i,d=smoke.data;
    d[k]=x;d[k+1]=y;d[k+2]=z;d[k+3]=from;
    d[k+4]=color[0];d[k+5]=color[1];d[k+6]=color[2];d[k+7]=alpha;
    smokeState[q]=vx;smokeState[q+1]=vy;smokeState[q+2]=vz;smokeState[q+3]=life;
    smokeState[q+4]=grow;smokeState[q+5]=alpha/life;
  }
  function piece(pool,x,y,z,vx,vy,vz,color,scale,metal,life){
    const i=pool.next++%pool.count,k=12*i,q=5*i,d=pool.mesh.data;
    const ax=spread(1),ay=spread(1),az=spread(1)+.01,n=1/hypot(ax,ay,az);
    d[k]=x;d[k+1]=y;d[k+2]=z;d[k+3]=scale;
    d[k+4]=ax*n;d[k+5]=ay*n;d[k+6]=az*n;d[k+7]=random()*6;
    d[k+8]=color[0];d[k+9]=color[1];d[k+10]=color[2];d[k+11]=metal;
    pool.state[q]=vx;pool.state[q+1]=vy;pool.state[q+2]=vz;pool.state[q+3]=between(9,22);pool.state[q+4]=life;
  }
  function spray(x,y,z,dx,dz,color,count,speed,wide,radius){
    for(let j=0;j<count;j++){
      const v=speed*between(.25,1);
      drop(x,y,z,dx*v+spread(wide),between(-.3,1)*wide+.6,dz*v+spread(wide),color,radius*between(.45,1.3));
    }
  }
  function lamp(x,y,z,power,tint,fade){
    if(power<fx.light[3])return;
    fx.light[0]=x;fx.light[1]=y;fx.light[2]=z;fx.light[3]=power;fx.tint.set(tint);fx.fade=fade;
  }
  // Fluid that reaches the camera ends up on the lens.
  function splash(x,z,reach,color,count,size){
    const near=1-hypot(x-view.x,z-view.z)/reach;
    if(near>0)view.post.splatter(color,Math.ceil(count*near),size*(.55+.45*near));
  }
  // Dust and loose tissue shaken from the vault.
  function crumble(x,y,z,s){
    const tissue=flesh[s[1345]].map(c=>c*.45+.02);
    for(let j=0;j<7;j++)drop(x+spread(.5),y,z+spread(.5),spread(.5),-random(),spread(.5),tissue,between(.015,.05),2.6);
    if(random()<.6)piece(pieces[0],x,y,z,spread(.6),-.4,spread(.6),tissue,between(.05,.13),0,5);
    puff(x,y-.4,z,spread(.2),-1.3,spread(.2),[.09,.075,.068],.4,.4,1.7,between(1,1.8));
  }
  function rattle(x,z,force){
    shake=min(1.2,shake+force/(1+.045*((x-view.x)**2+(z-view.z)**2)));
  }

  // A respawned fighter is whole again.
  function revive(n){
    fx.burst[n]=fx.jolt[2*n]=fx.jolt[2*n+1]=0;fx.wounds.fill(0,16*n,16*n+16);
  }

  function event(s,e){
    const kind=s[e],x=s[e+1],y=s[e+2],z=s[e+3],dx=s[e+4],dz=s[e+5],who=s[e+6],force=s[e+7];
    const human=s[self],color=fluids[who],own=who===human && view.index===human;
    if(kind===hit.body || kind===hit.head){
      const i=start(who),boss=who===apex && s[1352];
      if(own){
        // Snap the head away from the shot instead of spraying the lens.
        shake=min(1.2,shake+.34);
        if(view.first)view.post.splatter(crimson,2,.3);
        lurchSpeed+=(dx*s[i+3]-dz*s[i+2])*.9+spread(.25);
        if(view.first)return;
      }
      const head=kind===hit.head,power=min(force,8);
      const bright=color.map(c=>c*1.5+.01);
      spray(x,y,z,-dx,-dz,bright,8+power*(head?2.6:1.3),4.2,1.9,head?.062:.048);
      spray(x+dx*.6,y,z+dz*.6,dx,dz,color,6+power*(head?3:1.6),9,1.5,.045);
      puff(x-dx*.2,y,z-dz*.2,-dx*1.1,.4,-dz*1.1,bright,head?.85:.62,.22,head?2.6:1.8,.32);
      if(power>4 || head)puff(x+dx*.8,y,z+dz*.8,dx*4,.5,dz*4,color,.6,.3,2.6,.42);
      if(who===brute && !head)for(let j=0;j<6;j++)drop(x,y,z,-dx*4+spread(4),spread(4),-dz*4+spread(4),[1,.55,.16],.012,.22,5);
      if(random()<.16+force*.06)behind(x,y,z,dx,dz,6,between(.3,.55)+.045*power,color,false);
      fx.jolt[2*who]+=dx*min(.5,.07*force+.05)*(boss?.25:1);
      fx.jolt[2*who+1]+=dz*min(.5,.07*force+.05)*(boss?.25:1);
      // Wounds live in the body frame, so they turn with the enemy.
      const wx=x-s[i],wy=y-(boss?2.3:1.55),wz=z-s[i+1],n=1/max(.01,hypot(wx,wy,wz));
      const k=16*who+4*(woundSlot[who]++%4),fdx=s[i+2],fdz=s[i+3];
      fx.wounds[k]=(wx*fdz-wz*fdx)*n;fx.wounds[k+1]=wy*n;fx.wounds[k+2]=(wx*fdx+wz*fdz)*n;
      fx.wounds[k+3]=boss?.018:.034+.005*power;
    }else if(kind===hit.tissue){
      const tissue=flesh[s[1345]];
      if(y<.12){
        stain(x,0,z,0,1,0,between(.14,.2),tissue,1);
        spray(x,.08,z,-dx*.3,-dz*.3,tissue,6,2,1.6,.028);
        puff(x,.12,z,0,.7,0,tissue,.3,.12,.9,.4);
      }else if(y<6.4){
        const bx=x-dx*.3,bz=z-dz*.3;
        wallStain(x-dx*.02,y,z-dz*.02,dx,dz,between(.15,.22),tissue,1);
        spray(bx,y,bz,-dx,-dz,tissue,7,3.6,1.5,.03);
        puff(bx,y,bz,-dx*.8,.25,-dz*.8,tissue,.34,.13,1.1,.42);
      }
    }else if(kind===hit.kill){
      const boss=who===apex && s[1352],scale=boss?2.4:who===brute?1.25:1;
      const shatter=who>=squad && (boss || force>=2);
      if(shatter)fx.burst[who]=1;
      const heavy=force>=4.9,chunks=boss?60:shatter?heavy?30:20:7,push=min(9,2.4+force*.75);
      if(!own || !view.first){
        for(let j=0;j<chunks;j++){
          const a=random()*2*PI,up=between(-.5,.7),v=between(1,3.4)*(shatter?1:.6);
          piece(pieces[0],x+.45*scale*cos(a),y+.4*scale*up,z+.45*scale*sin(a),
            cos(a)*v+dx*push*random(),between(1.4,5.6)*(shatter?1:.55),sin(a)*v+dz*push*random(),
            j%4?color:color.map(c=>c*.35+.03),between(.07,.24)*scale,0,between(6,9));
        }
        const wet=shatter?heavy?95:66:24;
        for(let j=0;j<wet*(boss?2.4:1);j++){
          const a=random()*2*PI,v=between(.6,4.4);
          drop(x+.35*scale*cos(a),y+spread(.45)*scale,z+.35*scale*sin(a),
            cos(a)*v+dx*push*random(),between(.4,4.8),sin(a)*v+dz*push*random(),j%3?color:color.map(c=>c*1.6),between(.022,.08)*(boss?1.6:1));
        }
        for(let j=0;j<(boss?12:shatter?7:2);j++)
          puff(x+spread(.5)*scale,y+spread(.4)*scale,z+spread(.5)*scale,dx*1.6+spread(.8),between(.1,.8),dz*1.6+spread(.8),
            j%2?color:color.map(c=>c*1.7),shatter?.78:.4,.5*scale,3*scale,between(.4,.8));
      }
      stain(x+dx*.5,0,z+dz*.5,0,1,0,between(1.1,1.5)*scale*(shatter?1.25:.85),color,0,true);
      if(shatter)stain(x+dx*2.1,0,z+dz*2.1,0,1,0,between(.8,1.2)*scale,color,0,true);
      behind(x,y,z,dx,dz,7,between(.9,1.35)*scale,color,true);
      if(shatter)rattle(x,z,boss?1.1:heavy?.5:.36);
      if(shatter)splash(x,z,boss?20:9.5,color,boss?9:6,boss?.42:.32);
      if(boss)view.post.shock(x,y,z,1.3);
    }else if(kind===hit.acid){
      for(let j=0;j<54;j++){
        const a=random()*2*PI,v=between(1.4,6);
        drop(x,max(.15,y),z,cos(a)*v,between(.5,5),sin(a)*v,acidFluid,between(.02,.06),2.2,.7);
      }
      for(let j=0;j<6;j++)puff(x+spread(.8),max(.3,y),z+spread(.8),spread(1.2),between(.3,1.2),spread(1.2),[.2,.34,.03],.46,.5,2.6,between(.6,1));
      if(y<2.6)stain(x,0,z,0,1,0,between(1.7,2.1),[.13,.27,.012],0,true);
      behind(x,y,z,dx,dz,1.2,1.5,[.13,.27,.012],true);
      lamp(x,max(.5,y),z,13,[1,2.2,.16],9);rattle(x,z,.55);
      splash(x,z,9,[.2,.42,.02],6,.3);view.post.shock(x,max(.5,y),z,.7);
    }else if(kind===hit.strike){
      view.war.ignite(x,.1,z,2.7);
      for(let j=0;j<120;j++){
        const a=random()*2*PI,v=between(2,11);
        drop(x,.3,z,cos(a)*v,between(2,10),sin(a)*v,j%3?flesh[s[1345]]:[1,.42,.08],j%3?between(.03,.12):between(.012,.03),2.6,j%3?0:6);
      }
      for(let j=0;j<16;j++)puff(x+spread(3.2),between(.3,1.6),z+spread(3.2),spread(2),between(.6,2.4),spread(2),j%4?[.045,.03,.032]:[1.2,.38,.06],.72,1.2,4.6,between(.9,1.9));
      stain(x,0,z,0,1,0,3.7,[.03,.012,.01],0,true);
      lamp(x,2,z,34,[2.4,1.1,.35],5);rattle(x,z,1.6);
      splash(x,z,24,[.05,.035,.03],7,.27);view.post.shock(x,1.2,z,1.8);
    }
  }

  // Every report lights the room; the player's own also moves shells and smoke.
  function shot(s,n){
    const i=start(n),human=n===s[self],weapon=human?s[1347]:0;
    if(weapon===5){if(human)shake=min(1.2,shake+.08);return;}
    const own=n===view.index && view.first;
    let x,y,z;
    if(own){
      const side=.3*(1-view.ads),down=.2-.12*view.ads;
      x=view.x+view.ahead[0]*1.5+view.right[0]*side-view.up[0]*down;
      y=view.y+view.ahead[1]*1.5+view.right[1]*side-view.up[1]*down;
      z=view.z+view.ahead[2]*1.5+view.right[2]*side-view.up[2]*down;
    }else{x=s[i]+s[i+2]*1.6+s[i+3]*.55;y=1.4;z=s[i+1]+s[i+3]*1.6-s[i+2]*.55;}
    lamp(x,y,z,flashPower[weapon]*(own?1:.8),flashTints[weapon],26);
    if(!human)return;
    if(n===view.index)shake=min(1.2,shake+jarring[weapon]*(1-.35*view.ads));
    const f=s[i+2],g=s[i+3];
    puff(x,y,z,f*1.3+spread(.2),between(.2,.5),g*1.3+spread(.2),[.2,.19,.2],weapon===2 || weapon===3?.3:.13,.07,weapon===2 || weapon===3?1.5:.75,between(.45,.8));
    if(weapon===4)return;
    const eject=()=>{
      const ox=view.first?view.x+view.ahead[0]*.72+view.right[0]*.3-view.up[0]*.17:s[i]+f*.5+g*.6;
      const oy=view.first?view.y+view.ahead[1]*.72-view.up[1]*.17:1.4;
      const oz=view.first?view.z+view.ahead[2]*.72+view.right[2]*.3-view.up[2]*.17:s[i+1]+g*.5-f*.6;
      const v=between(1.7,2.7);
      piece(pieces[1],ox,oy,oz,g*v+s[i+9]*.7+spread(.3),between(1.3,2.3),-f*v+s[i+10]*.7+spread(.3),
        weapon===2?[.5,.025,.02]:[.62,.36,.09],weapon===2?.05:weapon===3?.055:.032,1,5);
    };
    if(weapon===2 || weapon===3)later.push([weapon===2?.3:.42,eject]);else eject();
  }

  function update(dt,s,reduced){
    clock+=dt;
    if(later.length){
      for(const entry of later)entry[0]-=dt;
      const due=later.filter(entry=>entry[0]<=0);
      later=later.filter(entry=>entry[0]>0);
      for(const entry of due)entry[1]();
    }
    fx.light[3]*=exp(-fx.fade*dt);
    if(fx.light[3]<.02)fx.light[3]=0;
    shake*=exp(-7.5*dt);
    lurchSpeed+=(-lurch*150-lurchSpeed*17)*dt;lurch+=lurchSpeed*dt;
    const q=shake*shake;
    fx.pitch=reduced?0:q*.034*(sin(clock*71)+.6*sin(clock*113+1));
    fx.roll=reduced?0:q*.03*sin(clock*59+2)+lurch;
    for(let n=0;n<players;n++){
      if(s[start(n)+4]>0){fx.burst[n]=0;}
      fx.jolt[2*n]*=exp(-9*dt);fx.jolt[2*n+1]*=exp(-9*dt);
    }
    const d=drops.data;
    for(let i=0;i<640;i++){
      const k=8*i,q5=5*i;
      if(!d[k+3])continue;
      dropState[q5+1]-=(d[k+7]>3?5:13)*dt;
      const x=d[k]+=dropState[q5]*dt,y=d[k+1]+=dropState[q5+1]*dt,z=d[k+2]+=dropState[q5+2]*dt;
      const life=dropState[q5+3]-=dt,radius=dropState[q5+4];
      if(life<=0 || solid(x,z)){d[k+3]=0;continue;}
      if(y<.03){
        if(!d[k+7] && radius>.017 && random()<.3)stain(x,0,z,0,1,0,radius*between(5,11),[d[k+4],d[k+5],d[k+6]]);
        d[k+3]=0;
      }else d[k+3]=radius*min(1,life*4);
    }
    const f=smoke.data;
    for(let i=0;i<96;i++){
      const k=8*i,q6=6*i;
      if(!f[k+7])continue;
      const drag=exp(-2.4*dt);
      for(let j=0;j<3;j++){smokeState[q6+j]*=drag;f[k+j]+=smokeState[q6+j]*dt;}
      f[k+3]+=smokeState[q6+4]*dt*exp(-(smokeState[q6+4]*.1));
      f[k+7]=max(0,f[k+7]-smokeState[q6+5]*dt);
    }
    for(const pool of pieces){
      const p=pool.mesh.data;
      for(let i=0;i<pool.count;i++){
        const k=12*i,q5=5*i,v=pool.state;
        if(!p[k+3])continue;
        v[q5+4]-=dt;
        if(v[q5+4]<.6)p[k+3]*=exp(-6*dt);
        if(v[q5+4]<=0){p[k+3]=0;continue;}
        const rest=max(.02,p[k+3]*(pool.spring>.4?.33:.6));
        if(p[k+1]<=rest && abs(v[q5+1])<.35 && hypot(v[q5],v[q5+2])<.12)continue;
        v[q5+1]-=13*dt;
        if(solid(p[k]+v[q5]*dt,p[k+2]))v[q5]*=-.4;
        if(solid(p[k],p[k+2]+v[q5+2]*dt))v[q5+2]*=-.4;
        p[k]+=v[q5]*dt;p[k+1]+=v[q5+1]*dt;p[k+2]+=v[q5+2]*dt;p[k+7]+=v[q5+3]*dt;
        if(p[k+1]<rest){
          p[k+1]=rest;
          if(v[q5+1]<-1){
            if(pool===pieces[1])fx.tinks.push(p[k],p[k+2],-v[q5+1]);
            else if(p[k+3]>.09)stain(p[k],0,p[k+2],0,1,0,p[k+3]*between(1.6,2.6),[p[k+8],p[k+9],p[k+10]]);
          }
          v[q5+1]*=-pool.spring;v[q5]*=.62;v[q5+2]*=.62;v[q5+3]*=.5;
        }
      }
    }
  }

  function common({u},v){
    if(u.vp)gl.uniformMatrix4fv(u.vp,false,v.vp);
    if(u.eye)gl.uniform3f(u.eye,v.x,v.y,v.z);
    if(u.ahead)gl.uniform3fv(u.ahead,v.ahead);
    if(u.right)gl.uniform3f(u.right,...v.right.map(a=>a*v.aspect/v.focal));
    if(u.up)gl.uniform3f(u.up,...v.up.map(a=>a/v.focal));
    if(u.flash){gl.uniform4fv(u.flash,fx.light);gl.uniform3fv(u.flashTint,fx.tint);}
    if(u.height)gl.uniform1f(u.height,gl.drawingBufferHeight*v.focal);
    // Drops against the lens belong to the splash pass, not the scene.
    if(u.limit)gl.uniform1f(u.limit,gl.drawingBufferHeight*(u.right?.017:.6));
  }
  function drawStains(v){
    gl.useProgram(stainPass.p);common(stainPass,v);
    gl.uniform1f(stainPass.u.time,clock);
    gl.uniform2f(stainPass.u.screen,gl.drawingBufferWidth,gl.drawingBufferHeight);
    gl.bindVertexArray(stains.vao);
    if(dirty){gl.bindBuffer(gl.ARRAY_BUFFER,stains.store);gl.bufferSubData(gl.ARRAY_BUFFER,0,stains.data);dirty=false;}
    gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE);
    // Far faces only: the volume still covers the screen from inside.
    gl.enable(gl.CULL_FACE);gl.cullFace(gl.FRONT);
    gl.drawArraysInstanced(gl.TRIANGLES,0,stains.corners,pools+marks);
    gl.disable(gl.CULL_FACE);gl.disable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
  }
  function drawSolid(v){
    gl.useProgram(piecePass.p);common(piecePass,v);
    for(const {mesh,count} of pieces){
      gl.bindVertexArray(mesh.vao);gl.bindBuffer(gl.ARRAY_BUFFER,mesh.store);
      gl.bufferSubData(gl.ARRAY_BUFFER,0,mesh.data);
      gl.drawArraysInstanced(gl.TRIANGLES,0,mesh.corners,count);
    }
    // Compact live drops into the front of the buffer before drawing.
    gl.useProgram(dropPass.p);common(dropPass,v);
    points(drops,640,3);
  }
  const packed=new Float32Array(8*640);
  function points(pool,count,alive){
    let live=0;
    for(let i=0;i<count;i++){
      const k=8*i;
      if(!pool.data[k+alive])continue;
      for(let j=0;j<8;j++)packed[8*live+j]=pool.data[k+j];
      live++;
    }
    if(!live)return;
    gl.bindVertexArray(pool.vao);gl.bindBuffer(gl.ARRAY_BUFFER,pool.store);
    gl.bufferSubData(gl.ARRAY_BUFFER,0,packed,0,8*live);
    gl.drawArrays(gl.POINTS,0,live);
  }
  function drawSmoke(v){
    gl.useProgram(smokePass.p);common(smokePass,v);
    gl.enable(gl.BLEND);gl.depthMask(false);
    gl.blendFuncSeparate(gl.ONE,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE);
    points(smoke,96,7);
    gl.blendFunc(gl.ONE,gl.ONE);gl.depthMask(true);gl.disable(gl.BLEND);
  }
  return fx;
}
