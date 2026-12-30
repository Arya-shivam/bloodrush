import {program} from './gl.js';
import {start,sites,players,self,shown,low,apex} from './arena.js';

const vert=`#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec4 light;
uniform mat4 vp;
uniform float height;
out vec3 color;
void main(){
  gl_Position=vp*vec4(point,1.);
  gl_PointSize=clamp(light.a*height/max(.2,gl_Position.w),1.,64.);
  color=light.rgb;
}`;
const frag=`#version 300 es
precision highp float;
in vec3 color;
uniform float gain;
uniform bool dots;
out vec4 pixel;
void main(){
  float a=1.;
  if(dots){vec2 q=gl_PointCoord*2.-1.;a=pow(max(0.,1.-dot(q,q)),2.);}
  pixel=vec4(color*gain*a,0.);
}`;

const acidRadius=3.8, strikeRadius=8;
const colors=[
  [2,1.1,.3], [1.56,.47,3], [3.5,.76,.14], [.47,2.57,4],
  [1.25,3.45,.17], [0,0,0], [3.4,1.5,.19]
];
const cos=new Float32Array(64),sin=new Float32Array(64);
for(let j=0;j<64;j++){
  cos[j]=Math.cos(j*Math.PI/32);
  sin[j]=Math.sin(j*Math.PI/32);
}

export function createFire(gl,gain){
  const {p,u}=program(gl,vert,frag);
  // Shared line and sprite batch: allow all guns, three rings, and both
  // detonation clouds to overlap without growing a buffer in combat.
  const data=new Float32Array(7*1280),vao=gl.createVertexArray(),buffer=gl.createBuffer();
  gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,data.byteLength,gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,28,0);
  gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,4,gl.FLOAT,false,28,12);
  gl.useProgram(p);gl.uniform1f(u.gain,gain);
  let count=0;
  function point(x,y,z,r,g,b,size){
    const i=7*count++;
    data[i]=x;data[i+1]=y;data[i+2]=z;data[i+3]=r;data[i+4]=g;data[i+5]=b;data[i+6]=size;
  }
  function ring(x,z,radius,r,g,b){
    for(let j=0;j<64;j++){
      const k=(j+1)%64;
      point(x+radius*cos[j],.055,z+radius*sin[j],r,g,b,0);
      point(x+radius*cos[k],.055,z+radius*sin[k],r,g,b,0);
    }
  }

  let lastAcid=-1;
  return (s,v)=>{
    count=0;
    const human=s[self],h=start(human),weapon=s[1347],reduced=v.reduced;
    const warning=s[shown+2]/1.5,blast=s[1362]/.6,tx=s[1360],tz=s[1361];
    const turret=s[1357]>=0?s[1358]/.14:0;
    const target=start(s[1357]),targetY=s[1357]===apex && s[1352]?2.3:1.55;
    // Store the emission time rather than tying the whole splash to a flash.
    if(weapon===4 && s[h+7]>0)lastAcid=s[10]+s[h+7]-.105;
    const acid=weapon===4 && s[h+20] && s[10]>=lastAcid?Math.max(0,1-(s[10]-lastAcid)/.44):0;
    const pelletRadius=weapon===2 && s[h+7]?.068*Math.hypot(s[h+13]-s[h],s[h+15]-s[h+1]):0;
    let railX,railY,railZ;
    for(let n=0;n<players;n++){
      const i=start(n),f=s[i+7]/.105,id=n===human?weapon:0,first=n===v.index && v.first;
      if(f<=0 || id===5 || (first && !id))continue;
      const dx=s[i+2],dz=s[i+3],a=s[i+12],cp=Math.cos(a),sp=Math.sin(a);
      const boss=n===apex && s[1352];
      // The first-person model is in a separate near-depth projection. Start
      // its ray just under the sight line instead of at the actor's shoulder.
      const side=first?.22*(1-v.ads):.55;
      const drop=first?.19-.13*v.ads:.2,reach=first?1.15:1.56;
      const len=reach*cp+drop*sp;
      const x=s[i]+side*dz+len*dx,z=s[i+1]-side*dx+len*dz;
      const y=(boss?2.3:1.55)-.62*s[low+n]-drop*cp+reach*sp;
      const [r,g,b]=colors[id],light=f*(reduced?.48:1);
      point(x,y,z,light*r,light*g,light*b,0);
      point(s[i+13],s[i+14],s[i+15],light*r*.55,light*g*.55,light*b*.55,0);
      if(id===3){railX=x;railY=y;railZ=z;}
      if(id===2)for(let j=0;j<64;j+=8){
        const d=cos[j]*pelletRadius;
        point(x,y,z,light*.65,light*.22,light*.06,0);
        point(s[i+13]+dz*d,s[i+14]+sin[j]*pelletRadius,s[i+15]-dx*d,light,light*.48,light*.17,0);
      }
    }
    if(turret){
      const x=s[1355],z=s[1356],dx=s[target]-x,dy=targetY-1.2,dz=s[target+1]-z;
      const scale=(1.1-.093*turret)/Math.hypot(dx,dy,dz);
      point(x+dx*scale,1.2+dy*scale,z+dz*scale,.29*turret,3*turret,4*turret,0);
      point(s[target],targetY,s[target+1],.19*turret,1.25*turret,2*turret,0);
    }
    if(acid)ring(s[h+13],s[h+15],acidRadius,acid*.73,acid*2.7,acid*.09);
    if(warning){
      // Keep the true perimeter visible while an inner clock winds down.
      ring(tx,tz,strikeRadius,3,.2,.05);
      if(!reduced)ring(tx,tz,strikeRadius*warning,1.9,.64,.12);
      point(tx,.05,tz,3,.58,.08,0);
      point(tx,6.6,tz,1.25,.03,.01,0);
      for(let j=0;j<64;j+=4){
        point(tx+cos[j]*strikeRadius,.05,tz+sin[j]*strikeRadius,3,.55,.09,0);
        point(tx+cos[j]*7.35,.25,tz+sin[j]*7.35,1.5,.1,.02,0);
      }
    }
    if(blast){
      ring(tx,tz,strikeRadius,blast*3,blast,.16*blast);
      if(!reduced)ring(tx,tz,strikeRadius*(1-blast**3),blast*5,blast*2,.4*blast);
    }
    const lines=count;
    for(let n=0;n<players;n++){
      const i=start(n),f=s[i+7]/.105,id=n===human?weapon:0;
      if(f<=0 || id===5)continue;
      const dx=s[i+2],dz=s[i+3],x=s[i+13]-.12*dx,z=s[i+15]-.12*dz,y=Math.max(.07,s[i+14]);
      const [r,g,b]=colors[id],light=f*(reduced?.55:1);
      point(x,y,z,2*r*light,2*g*light,2*b*light,id===3?.75:.36);
      if(id===2)for(let j=0;j<64;j+=8){
        const d=cos[j]*pelletRadius;
        point(x+dz*d,y+sin[j]*pelletRadius,z-dx*d,4*light,1.5*light,.34*light,.26);
      }
      if(id===3 && !reduced){
        for(let j=1;j<24;j++){
          const q=j/24;
          point(x+(railX-x)*q,y+(railY-y)*q,z+(railZ-z)*q,.18*f,.81*f,1.6*f,.093);
        }
      }
      if(!reduced)for(let j=1;j<=9;j++){
        const a=(j*23+s[i+20])%64,d=(1-f)*(.2+.06*j);
        point(x+d*(cos[a]*dz-dx),y+d*sin[a],z-d*(cos[a]*dx+dz),r*f,g*f,b*f,.075);
      }
    }
    if(turret)point(s[target],targetY,s[target+1],.7*turret,3*turret,4*turret,.69);
    if(warning){
      for(let j=0;j<64;j+=2)
        point(tx+cos[j]*strikeRadius,.11,tz+sin[j]*strikeRadius,2.3,.17,.03,.47);
      point(tx,.34,tz,4,1.1,.17,reduced?.78:1.3-.81*warning);
    }
    if(s[17]===3 && s[6]){
      const site=sites[s[6]-1],t=4-s[11];
      if(t<1.5)for(let k=0;k<(reduced?36:180);k++){
        const a=k*2.4,r=(k%11+2)*(reduced?.45:t);
        point(site.x+Math.sin(a)*r,.3+Math.abs(Math.cos(k*41))*r,site.z+Math.cos(a)*r,3-t,1.5-t,.28,.8);
      }
    }
    if(!count)return;
    gl.useProgram(p);gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER,0,data,0,count*7);
    gl.uniformMatrix4fv(u.vp,false,v.vp);gl.uniform1f(u.height,gl.drawingBufferHeight*v.focal);
    gl.enable(gl.BLEND);gl.depthMask(false);
    gl.uniform1i(u.dots,0);gl.drawArrays(gl.LINES,0,lines);
    gl.uniform1i(u.dots,1);gl.drawArrays(gl.POINTS,lines,count-lines);
    gl.depthMask(true);gl.disable(gl.BLEND);
  };
}
