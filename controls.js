// Touch layouts, gyroscope aiming and the button editor.
const $=id=>document.getElementById(id);
const pad=$('touch'),dialog=document.querySelector('dialog'),editor=$('editor');
const key='bloodrush:touch';
// Center and diameter in pixels, measured from the bottom corner by the thumb.
const classic={fire:[52,52,84],aim:[127,36,54],sprint:[187,36,54],reload:[112,106,54],use:[172,97,54],crouch:[52,128,54],fire2:[50,203,64]};
const layouts={
  classic,left:classic,
  claw:{...classic,aim:[112,172,60],sprint:[127,36,54],use:[187,36,54]}
};
const cfg={layout:'classic',base:'classic',second:false,drag:true,gyro:'off',gyroSpeed:1.5,look:1,size:1,alpha:.9,portrait:{},landscape:{}};
try{Object.assign(cfg,JSON.parse(localStorage.getItem(key)));}catch{}
function save(){try{localStorage.setItem(key,JSON.stringify(cfg));}catch{}}
const turned=()=>innerWidth>innerHeight?'landscape':'portrait';
const base=()=>cfg.layout==='custom'?cfg.base:cfg.layout;
const second=()=>cfg.layout==='custom'?cfg.second:cfg.layout==='claw';

export function createControls({look,active,aiming,preview}){
  function place(){
    const mirror=base()==='left',moved=cfg.layout==='custom'?cfg[turned()]:{};
    document.body.classList.toggle('mirror',mirror);
    document.documentElement.style.setProperty('--scale',cfg.size);
    pad.style.opacity=cfg.alpha;
    $('fire2').hidden=!second();
    for(const id in classic){
      const {style}=$(id),[x,y,d]=layouts[base()][id],own=moved[id];
      const size=(own?.d ?? d)*cfg.size,left=mirror!==(id==='fire2');
      style.setProperty('--d',`${size}px`);
      style.left=style.right='auto';
      if(own){
        style.left=`calc(${100*own.x}% - ${size/2}px)`;
        style.bottom=`calc(${100*own.y}% - ${size/2}px)`;
        continue;
      }
      // Upright, the high buttons move to the screen edges above the skill row.
      const high=turned()==='portrait' && (id==='fire2' || (id==='aim' && base()==='claw'));
      const rise=high?100+200*cfg.size:y*cfg.size;
      const side=left?'left':'right';
      style[side]=`calc(${(high?50:x)*cfg.size-size/2}px + env(safe-area-inset-${side}))`;
      style.bottom=`calc(${rise-size/2}px + env(safe-area-inset-bottom))`;
    }
  }

  // Turning the phone turns the view: axes follow the way the screen is held.
  let sensing=false,heard=false,then=0;
  function motion(e){
    const r=e.rotationRate,now=performance.now(),dt=Math.min(.05,(now-then)/1000);
    then=now;
    if(r?.alpha==null)return;
    if(!heard){heard=true;$('gyroNote').hidden=true;}
    if(!active() || (cfg.gyro==='aim' && !aiming()))return;
    const a=(screen.orientation?.angle ?? window.orientation ?? 0)*Math.PI/180;
    const tilt=Math.cos(a)*r.alpha-Math.sin(a)*r.beta,turn=Math.sin(a)*r.alpha+Math.cos(a)*r.beta;
    // Sensors never read quite zero at rest.
    if(Math.hypot(tilt,turn)<.4)return;
    look(-turn*dt,-tilt*dt,cfg.gyroSpeed*Math.PI/180);
  }
  function note(message){$('gyroNote').textContent=message;$('gyroNote').hidden=!message;}
  // iPhones ask for permission, and only in answer to a tap.
  async function sense(){
    if(cfg.gyro==='off'){
      if(sensing)removeEventListener('devicemotion',motion);
      sensing=false;note('');return;
    }
    if(sensing)return;
    if(!window.DeviceMotionEvent){note('This browser has no motion sensor access.');return;}
    try{
      if(DeviceMotionEvent.requestPermission && await DeviceMotionEvent.requestPermission()!=='granted'){
        note('Motion access was refused. Allow it in your browser settings.');return;
      }
    }catch{note('Tap Start match or Resume to allow motion access.');return;}
    if(sensing || cfg.gyro==='off')return;
    sensing=true;heard=false;addEventListener('devicemotion',motion);
    setTimeout(()=>{if(sensing && !heard)note('No gyroscope signal from this device.');},1500);
  }

  const bind=(id,name,event='oninput')=>{
    const el=$(id),box=el.type==='checkbox';
    if(box)el.checked=cfg[name];else el.value=cfg[name];
    el[event]=()=>{cfg[name]=box?el.checked:el.type==='range'?Number(el.value):el.value;save();show();};
  };
  function show(){
    $('edit').hidden=cfg.layout!=='custom';
    $('gyroRow').hidden=cfg.gyro==='off';
    for(const el of $('touchSettings').querySelectorAll('input[type=range]'))
      el.nextElementSibling.textContent=`${Math.round(100*el.value)}%`;
    place();
  }
  bind('dragLook','drag');bind('gyroSpeed','gyroSpeed');bind('lookSpeed','look');bind('padSize','size');bind('padAlpha','alpha');
  bind('gyro','gyro','onchange');$('gyro').addEventListener('change',sense);
  $('layout').value=cfg.layout;
  $('layout').onchange=()=>{
    const next=$('layout').value;
    // A fresh custom layout starts from the one in use.
    if(next==='custom' && !Object.keys({...cfg.portrait,...cfg.landscape}).length){
      cfg.base=cfg.layout;cfg.second=cfg.layout==='claw';
    }
    cfg.layout=next;save();show();
  };

  // The editor borrows the real buttons into the open dialog, so the match
  // stays paused and what you drag is what you get.
  let editing=false,chosen,grip;
  function choose(el){
    chosen?.classList.remove('chosen');chosen=el;el.classList.add('chosen');
    $('padScale').value=el.offsetWidth/cfg.size/classic[el.id][2];
  }
  function keep(el,x,y,d){
    const r=el.offsetWidth/2,w=innerWidth,h=innerHeight;
    cfg[turned()][el.id]={
      x:Math.max(r,Math.min(w-r,x))/w,y:Math.max(r,Math.min(h-r,y))/h,d
    };
    place();
  }
  const center=el=>{const b=el.getBoundingClientRect();return [b.x+b.width/2,innerHeight-b.y-b.height/2];};
  function edit(){
    editing=true;dialog.classList.add('editing');editor.hidden=false;
    $('second').checked=cfg.second;
    dialog.append(pad);preview();place();choose($('fire'));
  }
  function finish(){
    if(!editing)return false;
    editing=false;grip=null;chosen.classList.remove('chosen');
    dialog.classList.remove('editing');editor.hidden=true;
    $('hud').append(pad);save();
    return true;
  }
  $('edit').onclick=edit;$('editDone').onclick=finish;
  $('editReset').onclick=()=>{cfg.portrait={};cfg.landscape={};place();choose($('fire'));};
  $('second').onchange=()=>{cfg.second=$('second').checked;place();choose($(cfg.second?'fire2':'fire'));};
  $('padScale').oninput=()=>{keep(chosen,...center(chosen),classic[chosen.id][2]*$('padScale').value);keep(chosen,...center(chosen),cfg[turned()][chosen.id].d);};
  pad.addEventListener('pointerdown',e=>{
    const el=e.target.closest('button');
    if(!el)return;
    if(!editing){
      el.classList.add('down');navigator.vibrate?.(9);
      return;
    }
    e.stopImmediatePropagation();e.preventDefault();
    const [x,y]=center(el);
    choose(el);pad.setPointerCapture(e.pointerId);
    grip={el,id:e.pointerId,x:x-e.clientX,y:y+e.clientY,d:el.offsetWidth/cfg.size};
  },true);
  pad.addEventListener('pointermove',e=>{
    if(grip?.id===e.pointerId)keep(grip.el,grip.x+e.clientX,grip.y-e.clientY,grip.d);
  });
  pad.addEventListener('click',e=>{if(editing)e.stopImmediatePropagation();},true);
  for(const type of ['pointerup','pointercancel','lostpointercapture'])pad.addEventListener(type,e=>{
    if(grip?.id===e.pointerId)grip=null;
    e.target.closest?.('button')?.classList.remove('down');
  });
  addEventListener('resize',place);
  show();
  return {cfg,sense,finish,get mirror(){return base()==='left';}};
}
