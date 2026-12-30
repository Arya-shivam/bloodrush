import {start,solid,self,room} from './arena.js';
import {createWorld} from './world.js';
import {createActors} from './actors.js';
import {createRifle} from './rifle.js';
import {createFire} from './combat.js';
import {createImpacts} from './impacts.js';
import {createPost} from './post.js';
import {createWarzone} from './warzone.js';

function camera(s,v){
  const {index,first,aspect,ads,time,reduced,vp}=v;
  const i=start(index);
  let dx=0,dz=1,pitch=0,roll=0;
  if(index<0){
    const t=reduced?0:time,side=s[0]?1:-1;
    const a=1.26-Math.min(.58,aspect*.31)+.035*Math.sin(t*.23);
    dx=side*Math.sin(a);dz=side*Math.cos(a);
    v.x=38-7.35*side;v.y=(aspect<.8?1.75:1.37)+.045*Math.sin(t*.7);v.z=34-29.1*side;
  }else{
    dx=s[i+2];dz=s[i+3];pitch=s[i+12];
    pitch+=v.fx.pitch;
    const speed=Math.hypot(s[i+9],s[i+10]);
    const sway=reduced?0:1-ads;
    const human=index===s[self];
    roll=sway*(s[i+9]*dz-s[i+10]*dx)*.005+v.fx.roll;
    v.x=s[i];v.z=s[i+1];v.y=1.55-.62*s[1680+index]+.006*speed*Math.sin(time*10)*sway;
    if(!first){
      // Retract the camera before reaching tissue; keep a view over the rig.
      let distance=0;
      for(let d=.1;d<4.6;d+=.1){
        if(solid(v.x-dx*d,v.z-dz*d))break;
        distance=d;
      }
      if(distance<1.35){v.first=true;}
      else{
        distance-=.22;
        v.x-=dx*distance;v.z-=dz*distance;v.y+=1.45;
        pitch=Math.atan2(15*Math.tan(pitch)-1.45,15+distance);
      }
    }
  }
  const scope=index===s[self] && s[1347]===3?2.3:.56;
  const focal=Math.min(1.38,aspect*1.78)*(1+scope*ads);
  v.focal=focal;
  const cp=Math.cos(pitch),sp=Math.sin(pitch),cr=Math.cos(roll),sr=Math.sin(roll);
  for(let j=0;j<3;j++){
    const right=j===0?dz:j===1?0:-dx;
    const up=j===0?-dx*sp:j===1?cp:-dz*sp;
    const forward=j===0?dx*cp:j===1?sp:dz*cp;
    v.right[j]=cr*right+sr*up;v.up[j]=cr*up-sr*right;v.ahead[j]=forward;
    vp[j*4]=(cr*right+sr*up)*focal/aspect;
    vp[j*4+1]=(cr*up-sr*right)*focal;
    vp[j*4+2]=forward*1.001;
    vp[j*4+3]=forward;
  }
  for(let j=0;j<4;j++)vp[j+12]=-v.x*vp[j]-v.y*vp[j+4]-v.z*vp[j+8];
  vp[14]-=.12;
}

async function material(name){
  const response=await fetch(name);
  if(!response.ok)throw Error(`Cannot load ${name}`);
  return createImageBitmap(await response.blob(),{premultiplyAlpha:'none',colorSpaceConversion:'none'});
}
export async function createRenderer(canvas){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'high-performance'});
  if(!gl)throw Error('Enable WebGL 2 and graphics acceleration.');
  const hdr=gl.getExtension('EXT_color_buffer_float')||gl.getExtension('EXT_color_buffer_half_float');
  const gain=hdr?1:.32;
  const world=createWorld(gl,gain),actors=createActors(gl,gain),rifle=createRifle(gl),fire=createFire(gl,gain);
  const maps=await Promise.all([material('cell.png'),material('vessel.png')]);
  for(let i=0;i<2;i++){
    gl.activeTexture(gl.TEXTURE0+i);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,maps[i]);
    maps[i].close();gl.generateMipmap(gl.TEXTURE_2D);
  }
  gl.blendFunc(gl.ONE,gl.ONE);
  const v={vp:new Float32Array(16),aspect:1,right:[1,0,0],up:[0,1,0],ahead:[0,0,1],x:0,y:0,z:0,ads:0,index:-1,
    quality:2,fires:new Float32Array(16),shadow:{vp:new Float32Array(16),on:false}};
  const fx=v.fx=createImpacts(gl,gain,v),post=v.post=createPost(gl,hdr,gain,v),war=v.war=createWarzone(gl,gain,v);
  function resize(scale,quality){
    v.quality=quality;
    const res=Math.min(devicePixelRatio,1.5,Math.sqrt(2304000/(innerWidth*innerHeight)))*scale;
    const w=canvas.width=Math.max(1,Math.round(innerWidth*res));
    const h=canvas.height=Math.max(1,Math.round(innerHeight*res));
    v.aspect=w/h;
    post.resize(w,h);
  }
  function draw(s,time,index,first,ads,reduced,blur){
    v.index=index;v.first=first;v.time=time;v.ads=ads;v.reduced=reduced;
    camera(s,v);
    war.prepare();actors.prepare(s,v);
    v.shadow.on=v.quality>0;
    if(v.shadow.on)post.castShadows(actors.cast);
    const w=canvas.width,h=canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER,post.target);gl.viewport(0,0,w,h);
    gl.clearColor(.02*gain,.012*gain,.012*gain,1);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);
    world(s,v);
    // Stains and soft smoke read the depth they are drawn over.
    gl.bindFramebuffer(gl.FRAMEBUFFER,post.overlay);gl.disable(gl.DEPTH_TEST);
    fx.stain(v);
    gl.bindFramebuffer(gl.FRAMEBUFFER,post.target);gl.enable(gl.DEPTH_TEST);
    war.solids();actors.draw(s,v);
    if(index>=0)fx.solid(v);
    war.flames();fire(s,v);
    gl.bindFramebuffer(gl.FRAMEBUFFER,post.overlay);gl.disable(gl.DEPTH_TEST);
    war.fumes();
    gl.bindFramebuffer(gl.FRAMEBUFFER,post.target);gl.enable(gl.DEPTH_TEST);
    if(index>=0)fx.smoke(v);
    const i=start(index);
    if(index>=0 && v.first && s[i+4]>0 && s[7]!==index)rifle(s,v);
    const sprint=index>=0 && blur && Math.hypot(s[i+9],s[i+10])>7;
    const flash=s[17]===3 && !reduced?Math.max(0,s[11]-3.55)*2:0;
    const own=index===s[self] && s[i+4]>0;
    post.finish(s,{sprint:sprint?.029:0,impact:index<0?0:s[i+8]*3,flash,
      hurt:own?s[i+8]/.28:0,low:own?Math.max(0,1-s[i+4]/(s[0] && !s[room]?37:50)):0});
    return v;
  }
  return {draw,resize,fx,war};
}
