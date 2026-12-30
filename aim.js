// Where the shoulder camera sits, what its crosshair covers and how to turn the
// fighter so that his shots land there. Also finds corners to peek around.
import {start,solid,squad,low,apex,brute,breed} from './arena.js';

// Body sizes and heights match girth and center in simulation.blood.
const girth=(s,n)=>n===apex && s[1352]?1.85:n===brute?1.17:n>=squad && !breed(n)?.87:1;
const centre=(s,n)=>n===apex && s[1352]?2.3:1.55-.62*s[low+n];

// Open floor from a point, up to a limit.
function reach(x,z,dx,dz,far=100){
  let d=0;
  while(d<far && !solid(x+dx*d,z+dz*d))d+=.1;
  return Math.min(d,far);
}
// Behind the right shoulder, pulled in before reaching tissue. With no room at
// the side it rises instead, to see over the body. Null when there is no space.
export function shoulder(x,y,z,dx,dz){
  let side=0,back=0;
  for(let d=.1;d<=1.3;d+=.1){
    if(solid(x+dz*(d+.35),z-dx*(d+.35)))break;
    side=d;
  }
  x+=dz*side;z-=dx*side;
  for(let d=.1;d<4.6;d+=.1){
    if(solid(x-dx*d,z-dz*d))break;
    back=d;
  }
  if(back<2.2)return null;
  back-=.22;
  return {x:x-dx*back,y:y+.7+.6*(1.3-side),z:z-dz*back,back};
}
// Horizontal distance along a ray to the first enemy, wall, floor or ceiling.
function strike(s,index,from,dx,dz,slope,near){
  let h=reach(from.x,from.z,dx,dz);
  if(slope<-.001)h=Math.min(h,-from.y/slope);
  if(slope>.001)h=Math.min(h,(6.55-from.y)/slope);
  const other=index<squad?squad:0;
  for(let n=other;n<other+squad;n++){
    const j=start(n);
    if(!(s[j+4]>0))continue;
    const x=s[j]-from.x,y=centre(s,n)-from.y,z=s[j+1]-from.z;
    const t=(x*dx+z*dz+y*slope)/(1+slope*slope);
    if(t>near && t<h && (x-dx*t)**2+(y-slope*t)**2+(z-dz*t)**2<=girth(s,n)**2)h=t;
  }
  return h;
}
const eye=(s,index)=>({x:s[start(index)],y:centre(s,index),z:s[start(index)+1]});
function towards(from,x,y,z){
  x-=from.x;y-=from.y;z-=from.z;
  const flat=Math.hypot(x,z);
  return {yaw:Math.atan2(x,z),pitch:Math.max(-1.22,Math.min(1.22,Math.atan2(y,flat))),flat};
}
// The fighter's own aim for a crosshair looking this way from his shoulder.
export function aimed(s,index,yaw,pitch){
  const from=eye(s,index),dx=Math.sin(yaw),dz=Math.cos(yaw),slope=Math.tan(pitch);
  const cam=shoulder(from.x,from.y,from.z,dx,dz);
  if(!cam)return {yaw,pitch,blocked:false};
  const h=Math.max(cam.back+2,strike(s,index,cam,dx,dz,slope,cam.back+.6));
  const aim=towards(from,cam.x+dx*h,cam.y+slope*h,cam.z+dz*h);
  aim.blocked=reach(from.x,from.z,Math.sin(aim.yaw),Math.cos(aim.yaw))<aim.flat-1.2;
  return aim;
}
// The reverse: where to look from the shoulder to stay on the same target.
export function overShoulder(s,index,yaw,pitch){
  const from=eye(s,index),dx=Math.sin(yaw),dz=Math.cos(yaw),slope=Math.tan(pitch);
  const h=Math.max(3,strike(s,index,from,dx,dz,slope,0));
  let look={yaw,pitch};
  for(let k=0;k<3;k++){
    const cam=shoulder(from.x,from.y,from.z,Math.sin(look.yaw),Math.cos(look.yaw));
    if(!cam)return {yaw,pitch};
    look=towards(cam,from.x+dx*h,from.y+slope*h,from.z+dz*h);
  }
  return look;
}
// Behind a corner: the shortest side step that opens the view ahead, positive
// to the right. Zero when nothing blocks the view or no step would clear it.
export function corner(x,z,yaw){
  const dx=Math.sin(yaw),dz=Math.cos(yaw),r=.75;
  if(reach(x,z,dx,dz,3.2)>=3.2)return 0;
  const free=o=>{
    const a=x+dz*o,b=z-dx*o;
    return !solid(a-r,b-r) && !solid(a+r,b-r) && !solid(a-r,b+r) && !solid(a+r,b+r);
  };
  let best=0;
  for(const side of [1,-1]){
    for(let o=.15;o<2.1;o+=.15){
      if(!free(o*side) || (best && o>=Math.abs(best)))break;
      if(reach(x+dz*o*side,z-dx*o*side,dx,dz,6)<6)continue;
      best=(free((o+.3)*side)?o+.3:o)*side;
      break;
    }
  }
  return best;
}
