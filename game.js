import {createRenderer} from './renderer.js';
import {createBattleAudio,loadSounds} from './battle-audio.js';
import {tiles,cols,sites,start,squad,players,mapOffset,words,stocks,arenas,selectArena,impacts,impactCount,impactSlots,hit,level,match,self,room,humans,guns,owners,deaths,apex,brute} from './arena.js';
import {map,updateHUD,clearHUD,killed,rankCard,scoreboard,text,setNames} from './hud.js';
import {aimed,overShoulder,corner} from './aim.js';
import {createControls} from './controls.js';
import {createHost,createGuest,presentAlone} from './net.js';
import {createLobby} from './lobby.js';
import {weapons,killXP,loadXP,saveXP} from './progress.js';

const $=id=>document.getElementById(id);
const canvas=$('scene'),dialog=document.querySelector('dialog');
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const touch=matchMedia('(pointer:coarse)');
const keys=new Set(),firing=new Set(),stick=$('stick'),knob=stick.querySelector('i');
const stepTime=1/60;
const rewards=$('rewards').children;
let mode='siege',solo=false,survival=false,xp=loadXP(),earned=0,crouching=false;
let sim,ptr,s,renderer,audio,context,sounds;
// Aim climb and sideways drift per round, in radians, by weapon id.
const recoil=[[.0125,.0042],[.0078,.0056],[.047,.012],[.058,.01],[.038,.012],[0,0],[.0046,.0058]];
let climb=0,drift=0,debt=0,streakShots=0,rested=1,freeze=0,played=0;
let playing=false,first=true,sound=true,team=0,watch=0;
// seat is the fighter this player controls; link is set while in a room match.
let seat=0,link=null,party=null,kept=null;
let yaw=0,pitch=0,ads=0,moveX=0,moveZ=0,left=null,right=null;
let combatUntil=0;
// Shoulder view: whether it was in use, the fighter's aim and a blocked shot.
let chasing=false,own={yaw:0,pitch:0,blocked:false};
// A corner being peeked around: where the player stood and where he leans to.
let peek=null,aiming=false,lean=0;
// Timed effects as of the last step, to hear each one start and end.
const running=[24,25,41,42,1354,1359,1363],before=new Float32Array(running.length);
let mending=false;
let shoot=false,tapShot=false,zoom=false,hold=false,reload=false,sprinting=false;
// Auto aims for the rate this display delivers; probe holds a test in progress.
let quality=2,patience=8,goal=60,probe=null,tested=false;
let time=0,last=0,accumulator=0,request=0,scale=1,frames=0,since=0,slow=0,fast=0;
$('blur').checked=!reduced;
function pressed(id,value){$(id).setAttribute('aria-pressed',String(value));}
function resetInput(){
  keys.clear();firing.clear();left=right=null;stick.hidden=true;moveX=moveZ=ads=0;
  shoot=tapShot=zoom=hold=reload=sprinting=crouching=aiming=false;peek=null;
  pressed('aim',false);pressed('sprint',false);
}
function resetView(){
  resetInput();yaw=(1-team)*Math.PI;pitch=0;watch=seat;combatUntil=0;
  climb=drift=debt=streakShots=freeze=lean=0;chasing=mending=false;
  played=s[impactCount];renderer.fx.clear();clearHUD();
  running.forEach((k,j)=>{before[j]=s[k];});
}
// The simulation reads its match options from the shared block on reset.
function reset(){
  s[1344]=+survival;s[1345]=$('arena').selectedIndex;s[1346]=$('loadout').selectedIndex;
  s[level]=$('level').selectedIndex;s[match]=+(mode==='versus');
  s[room]=+!!party;
  if(party){
    s[self]=seat;s.fill(0,humans,humans+players);
    for(const p of party.roster){s[humans+p.seat]=1;s[guns+p.seat]=p.gun;}
  }else seat=team*squad;
  sim.rush_reset(ptr,words,team,+solo);
}
function loadArena(){
  const id=$('arena').selectedIndex,{name}=arenas[id];
  selectArena(id);
  for(let z=0;z<tiles.length;z++)for(let x=0;x<cols;x++)s[mapOffset+z*cols+x]=+(tiles[z][x]==='#');
  for(const el of document.querySelectorAll('.organ'))el.textContent=name;
  $('here').setAttribute('transform',`translate(${['137 151','103 135','130 30','143 186'][id]})`);
}
function showProgress(){
  $('rank').innerHTML=rankCard(xp);
  weapons.forEach((gun,k)=>{
    const option=$('loadout').options[k],locked=xp<gun.xp;
    option.disabled=locked;
    option.textContent=locked?`${gun.name} · ${gun.xp} XP`:gun.name;
  });
}
function award(points){xp+=points;earned+=points;saveXP(xp);}
const modes={
  siege:['8 vs 8',''],
  versus:['Deathmatch','Respawn after every death and keep fighting. First squad to 60 kills wins.'],
  solo:['1 vs 5','One defender. Five viruses. Hold both sites alone or defuse the charge.'],
  survival:['Survival','Endless waves. Health refills between them. A giant Apex arrives every fifth wave.']
};
const defendBrief=$('brief').textContent;
function choose(value){
  mode=value;survival=mode==='survival';solo=mode==='solo' || survival;
  team=solo?0:$('side').selectedIndex;
  if(s){reset();wake();}
  for(const id in modes)pressed(id,id===mode);
  $('side').disabled=solo;
  const [format,brief]=modes[mode];
  $('format').textContent=format;
  $('brief').textContent=brief || (team?'Breach the body. Plant an infection charge at A or B and defend it until detonation.':defendBrief);
}
function enableSound(){
  if(!sound || !window.AudioContext)return;
  if(!context){context=new AudioContext();audio=createBattleAudio(context,sounds);}
  if(context.state==='suspended')context.resume();
}
function wake(){
  if(renderer && !request && !document.hidden)request=requestAnimationFrame(frame);
}
// Phones hide the browser bars once a tap allows it. iPhones only do so from
// a Home Screen icon, where fullscreenEnabled is false.
function fillScreen(){
  if(touch.matches && document.fullscreenEnabled && !document.fullscreenElement)
    document.documentElement.requestFullscreen({navigationUI:'hide'}).catch(()=>{});
}
function restart(play){
  const returning=playing && !play;
  if(dialog.open)dialog.close();
  playing=play;earned=0;
  document.body.dataset.mode=play?'play':'menu';
  if(!play)showProgress();
  reset();
  shots.fill(0);
  resetView();last=since=frames=accumulator=0;
  if(play){fillScreen();controls.sense();enableSound();canvas.focus({preventScroll:true});}
  else{
    audio?.update(0,false,false);
    if(returning)$('start').focus({preventScroll:true});
  }
  wake();
}
function popup(title){
  if(dialog.open)return;
  const finished=title==='Match over';
  board(false);
  resetInput();
  if(party && title==='Paused')title='Menu';
  $('heading').textContent=finished?(survival?'Overrun':s[2]===team?'Victory':'Defeat'):title;
  $('instructions').hidden=title!=='How to play';
  $('settings').hidden=title!=='Settings';
  $('routeMap').hidden=title!=='Body map';
  if(!$('routeMap').hidden)map(s,watch);
  $('roomPanel').hidden=title!=='Play with friends';
  const stats=survival?[['Wave',s[9]]]:[['Blood',s[4]],['Germs',s[5]]];
  stats.push(['Kills',s[start(seat)+11]],['XP',`+${earned}`]);
  $('report').innerHTML=finished?`<div class="stats">${stats.map(([k,n])=>`<span class="plate"><b>${n}</b>${k}</span>`).join('')}</div>${rankCard(xp)}${scoreboard(s)}`:'';
  dialog.className=finished?survival || s[2]!==team?'lost':'won':'';
  $('continue').textContent=finished?party?'Back to room':'Play again':playing?'Resume':'Back';
  $('quit').textContent=party?'Leave room':'Main menu';
  $('quit').hidden=!playing;
  if(!$('roomPanel').hidden)lobby.draw();
  dialog.showModal();$($('roomPanel').hidden?'continue':'close').focus({preventScroll:true});dialog.scrollTop=0;
  if(document.pointerLockElement)document.exitPointerLock();
  if(!finished)audio?.update(0,false,false);
}
function resume(){
  if(playing && s[1]===3){if(party)regroup();else restart(false);return;}
  if(!$('roomPanel').hidden)lobby.leave();
  dialog.close();last=since=frames=0;
  if(playing){fillScreen();controls.sense();enableSound();canvas.focus({preventScroll:true});}
  wake();
}
dialog.oncancel=e=>{e.preventDefault();if(!controls.finish())resume();};
$('continue').onclick=()=>playing && s[1]===3 && !party?restart(true):resume();
$('quit').onclick=()=>{
  if(party){lobby.leave();disband();}
  restart(false);
};

// A room match borrows the menu's choices and gives them back afterwards.
function assemble(roster){
  const chosen=[];
  for(const p of roster)chosen[p.seat]=p.name;
  setNames(chosen);
}
function muster({role,seat:mine,settings,roster}){
  if(!kept)kept={arena:$('arena').selectedIndex,level:$('level').selectedIndex,mode,team};
  $('arena').selectedIndex=settings.arena;$('level').selectedIndex=settings.level;
  mode=settings.mode;solo=survival=false;team=Math.floor(mine/squad);seat=mine;
  party={role,roster};assemble(roster);loadArena();
  restart(true);
  const wire={sim,ptr,words,s,send:lobby.send};
  link=role==='host'?createHost(wire):createGuest(wire);
  if(role==='host')for(const p of roster)if(p.id)link.seat(p.id,p.seat);
}
function disband(){
  if(!party)return;
  party=link=null;setNames();
  $('arena').selectedIndex=kept.arena;$('level').selectedIndex=kept.level;
  ({mode,team}=kept);kept=null;
  solo=mode==='solo' || mode==='survival';survival=mode==='survival';
  loadArena();
}
function regroup(){
  disband();restart(false);lobby.finish();popup('Play with friends');
}
const lobby=createLobby({
  begin:muster,gun:()=>$('loadout').selectedIndex,
  end(){disband();restart(false);popup('Play with friends');},
  binary(id,bytes){
    if(!link)return;
    if(party.role==='host')link.receive(id,bytes);else link.receive(bytes);
  },
  // Someone took over a bot, or left one behind, in the middle of a match.
  joined(p,roster){
    if(!party)return;
    party.roster=roster;assemble(roster);
    if(!p)return;
    s[start(p.seat)+11]=s[deaths+p.seat]=0;s[guns+p.seat]=p.gun;
    sim.rush_seat(ptr,words,p.seat,1);link.seat(p.id,p.seat);
  },
  left(p,roster){
    if(!party)return;
    link.drop(p.id);party.roster=roster;assemble(roster);
  }
});
$('friends').onclick=()=>{lobby.guns(xp);lobby.draw();popup('Play with friends');};
$('close').onclick=resume;
for(const id in modes)$(id).onclick=()=>choose(id);
$('side').onchange=()=>choose(mode);
try{$('level').value=localStorage.getItem('bloodrush:level') ?? '1';}catch{}
$('level').onchange=()=>{
  try{localStorage.setItem('bloodrush:level',$('level').value);}catch{}
  reset();wake();
};
function board(open){$('board').hidden=!open;}
$('scores').onclick=$('board').onclick=()=>board($('board').hidden);
$('arena').onchange=()=>{loadArena();reset();wake();};
$('loadout').onchange=()=>{reset();wake();};
$('start').onclick=()=>restart(true);
$('guide').onclick=()=>popup('How to play');
$('options').onclick=()=>popup('Settings');
$('pause').onclick=()=>popup('Paused');
$('map').onclick=()=>popup('Body map');
$('sound').onclick=()=>{
  sound=!sound;pressed('sound',sound);
  if(sound && playing)enableSound();else audio?.update(0,false,false);
};
$('full').hidden=!document.fullscreenEnabled;
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
function camera(){
  const title=`${first?'First':'Third'} person · Switch camera (C)`;
  $('camera').title=title;$('camera').setAttribute('aria-label',title);
  pressed('camera',!first);
}
camera();
$('camera').onclick=()=>{first=!first;camera();};
for(const id of ['quality','graphics'])$(id).onchange=()=>setQuality($(id).value);
$('showfps').onchange=()=>{$('fps').hidden=!$('showfps').checked;};
window.addEventListener('resize',()=>{renderer?.resize(scale,quality);wake();});
window.addEventListener('blur',()=>{if(playing && !dialog.open)popup('Paused');});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && playing && !dialog.open)popup('Paused');
  if(!document.hidden){last=0;wake();}
});
window.addEventListener('keydown',e=>{
  if(e.ctrlKey || e.altKey || e.metaKey)return;
  if(dialog.open){
    if(e.code==='KeyM' && !e.repeat && !$('routeMap').hidden)resume();
    return;
  }
  if(!e.repeat && e.code==='KeyC')$('camera').click();
  if(!playing)return;
  if(e.code==='Tab'){e.preventDefault();board(true);return;}
  if(e.code==='Escape'){
    e.preventDefault();if(!e.repeat)popup('Paused');return;
  }
  if(e.code==='KeyM' && !e.repeat){popup('Body map');return;}
  if(e.code.startsWith('Arrow'))e.preventDefault();
  if(!e.repeat){
    if(e.code==='KeyR')reload=true;
    if(e.code==='KeyQ'){
      let k=rewards.length-1;
      while(k>0 && rewards[k].disabled)k--;
      press(rewards[k]);
    }
    if(e.code.startsWith('Digit'))press(rewards[Number(e.code.slice(5))-1]);
    if(e.code==='KeyF')tapShot=true;
    if(e.code==='KeyG')press($('streak'));
  }
  keys.add(e.code);
});
window.addEventListener('keyup',e=>{keys.delete(e.code);if(e.code==='Tab')board(false);});
// A skill that isn't ready answers with a dull click.
function press(button){
  if(!button)return;
  if(!button.disabled)button.click();
  else if(sound)audio?.denied();
}
function look(dx,dy,sensitivity){
  const amount=sensitivity*(1-(s[1347]===3?.76:.46)*ads);
  yaw+=dx*amount;pitch=Math.max(-1.22,Math.min(1.22,pitch-dy*amount));
  // Pulling down against the climb pays it off, so it won't settle twice.
  if(dy>0)debt=Math.max(0,debt-dy*amount);
}
// Real recoil: the aim itself climbs. Part of it settles once firing stops.
function kick(weapon){
  const [up,side]=recoil[weapon],steady=(1-.32*ads)*(1-.25*s[1350])*(touch.matches?.6:1);
  climb+=up*steady*(streakShots<8?1:.5);
  drift+=side*steady*(Math.sin(streakShots*.83+.6)+(Math.random()-.5)*.8);
  streakShots++;rested=0;
}
function settle(){
  const up=climb*.42,side=drift*.42;
  climb-=up;drift-=side;pitch=Math.min(1.22,pitch+up);yaw+=side;debt+=up*.72;
  rested+=stepTime;
  if(rested>.12){
    const back=debt*.13;
    pitch-=back;debt-=back;
    if(rested>.3)streakShots=0;
  }
}
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
  if(!playing || dialog.open)return;
  if(e.pointerType==='mouse'){
    if(!document.pointerLockElement && canvas.requestPointerLock){
      // Pointer lock may be denied in an embedded browser. Drag-look still works.
      canvas.requestPointerLock()?.catch(()=>{canvas.title='Mouse capture unavailable · Drag to look';});
    }
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  const drag={id:e.pointerId,x:e.clientX,y:e.clientY};
  const across=e.clientX/innerWidth;
  if((controls.mirror?1-across:across)<.46 && !left){
    left=drag;stick.hidden=false;stick.style.left=`${drag.x}px`;stick.style.top=`${drag.y}px`;
    knob.style.transform='none';
  }else if(!right)right=drag;
};
canvas.onpointermove=e=>{
  if(left?.id===e.pointerId){
    const x=e.clientX-left.x,z=left.y-e.clientY,r=Math.max(45,Math.hypot(x,z));
    moveX=x/r;moveZ=z/r;knob.style.transform=`translate(${36*moveX}px,${-36*moveZ}px)`;
  }else if(right?.id===e.pointerId){
    look(e.clientX-right.x,e.clientY-right.y,.006*controls.cfg.look);
    right.x=e.clientX;right.y=e.clientY;
  }
};
canvas.onlostpointercapture=e=>{
  if(left?.id===e.pointerId){left=null;moveX=moveZ=0;stick.hidden=true;}
  if(right?.id===e.pointerId)right=null;
};
let captured=false;
document.onpointerlockchange=()=>{
  const was=captured;captured=document.pointerLockElement===canvas;
  if(was && !captured && playing && !dialog.open)popup('Paused');
};
document.onmousemove=e=>{
  if(playing && !dialog.open && (captured || (e.target===canvas && e.buttons)))look(e.movementX,e.movementY,.00235);
};
canvas.onmousedown=e=>{
  if(!playing || dialog.open || e.sourceCapabilities?.firesTouchEvents)return;
  if(e.button===0)shoot=tapShot=true;
  if(e.button===2)zoom=true;
};
window.addEventListener('mouseup',e=>{
  if(e.button===0)shoot=false;
  if(e.button===2)zoom=false;
});
const controls=createControls({
  look,active:()=>playing && !dialog.open && s[start(seat)+4]>0,aiming:()=>zoom,
  preview:()=>updateHUD(s,{index:seat,vp:new Float32Array(16),ads:0,reduced},time,true)
});
function trigger(id,v){
  if(v)firing.add(id);else firing.delete(id);
  shoot=firing.size>0;tapShot||=v;
}
const held={fire:v=>trigger('fire',v),fire2:v=>trigger('fire2',v),use:v=>{hold=v;},crouch:v=>{crouching=v;}};
for(const id in held){
  const el=$(id),gun=id.startsWith('fire');
  let drag=null;
  el.onpointerdown=e=>{
    el.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:e.clientX,y:e.clientY};
    held[id](true);
  };
  // The thumb on the trigger also steers the view.
  if(gun)el.onpointermove=e=>{
    if(drag?.id!==e.pointerId || !controls.cfg.drag)return;
    look(e.clientX-drag.x,e.clientY-drag.y,.006*controls.cfg.look);
    drag.x=e.clientX;drag.y=e.clientY;
  };
  el.onlostpointercapture=()=>{drag=null;held[id](false);};
}
$('aim').onclick=()=>{zoom=!zoom;pressed('aim',zoom);};
$('sprint').onclick=()=>{sprinting=!sprinting;pressed('sprint',sprinting);};
$('reload').onclick=()=>{reload=true;};
for(let k=0;k<rewards.length;k++){
  rewards[k].onclick=()=>{
    // A guest asks the host, whose answer arrives with the next news.
    if(party?.role==='guest'){link.use(k);if(sound)audio?.tap();}
    else sim.rush_power(ptr,words,k);
  };
}

$('streak').onclick=()=>{
  if(party?.role==='guest'){link.use(4);if(sound)audio?.tap();}
  else sim.rush_streak(ptr,words);
};

const shots=new Float32Array(players),fallen=new Uint8Array(players);
function heard(x,z){
  const i=start(watch),dx=x-s[i],dz=z-s[i+1],d=Math.hypot(dx,dz);
  return [(dx*s[i+3]-dz*s[i+2])/Math.max(1,d),d];
}
function spatial(id,x,z,exploded=false){
  const [pan,d]=heard(x,z);
  // The turret borrows the charge channel for its own report.
  if(id===players)audio.charge(pan,d,exploded);else audio.shot(id,pan,d);
}
// Play each impact the simulation has logged since the last step.
function resolve(struck){
  const human=seat,loud=sound && audio;
  let wet=false,dry=false;
  if(s[impactCount]-played>impactSlots)played=s[impactCount]-impactSlots;
  for(;played<s[impactCount];played++){
    const e=impacts+played%impactSlots*8,kind=s[e],who=s[e+6];
    renderer.fx.event(s,e);
    const head=s[1364]>.6,boss=who===apex && s[1352];
    const foe=who<players && Math.floor(who/squad)!==team;
    const killer=s[owners+played%impactSlots],mine=foe && killer===human;
    if(kind===hit.kill)killed(s,killer,who,mine && head,boss,mine);
    // Holding the clock on a kill would stall everyone in a room.
    if(kind===hit.kill && mine && !reduced && !party)
      freeze=Math.max(freeze,boss?.16:head || s[e+7]>5?.075:s[1347]===6?.02:.045);
    if(!loud)continue;
    const [pan,d]=heard(s[e+1],s[e+3]);
    // One wet and one dry report per step is enough for a full shotgun blast.
    if(kind===hit.body || kind===hit.head){
      if(who!==human && !wet){audio.flesh(kind===hit.head,who===brute,pan,d,foe && struck);wet=true;}
    }else if(kind===hit.tissue){if(!dry){audio.tissue(pan,d);dry=true;}}
    else if(kind===hit.kill){if(who!==human)audio.kill(head,boss?2:1,pan,d,mine);}
    else if(kind===hit.miss){if(who===watch)audio.crack(pan);}
    else if(kind===hit.acid || kind===hit.strike){
      audio.charge(pan,kind===hit.acid?d+9:d,true);
      audio.ringing(kind===hit.strike?1-d/14:.6*(1-d/5));
    }
  }
}
// Aiming beside a corner steps out past it, and letting go steps back. Moving
// by hand takes over. Returns the world direction to walk, if any.
function sidestep(aim,manual,x,z){
  if(manual)peek=null;
  if(aim!==aiming){
    aiming=aim;
    if(aim && !manual && !peek){
      const o=corner(x,z,yaw);
      if(o)peek={home:[x,z],out:[x+Math.cos(yaw)*o,z-Math.sin(yaw)*o],side:Math.sign(o)};
    }
    if(peek)peek.left=48;
  }
  lean+=((peek && aim?peek.side:0)-lean)*.2;
  if(!peek)return null;
  const [gx,gz]=aim?peek.out:peek.home,dx=gx-x,dz=gz-z,d=Math.hypot(dx,dz);
  if(!aim && (d<.06 || --peek.left<0)){peek=null;return null;}
  if(d<.03)return null;
  const pace=Math.min(1,.64*d)/d;
  return [dx*pace,dz*pace];
}
// Say when a skill starts and when it runs out.
function announce(alive){
  running.forEach((k,j)=>{
    const now=s[k],was=before[j];
    before[j]=now;
    if(!alive || !sound || !audio)return;
    if(now>was)audio.power(j);
    else if(was && !now)audio.spent(j);
  });
}
function tick(){
  const p=start(seat),round=s[9],phase=s[1],clock=s[3],hp=s[p+4],kills=s[p+11],shield=s[41],plate=s[1372];
  const hits=s[21],strike=s[27],loading=s[p+6],user=s[7];
  const turret=s[1358],streak=s[1353],suit=s[1363],fired=s[p+20],weapon=s[1347];
  const aim=zoom && hp>0 && !s[p+6] && phase<2 && s[1347]!==5;
  ads=reduced?+aim:ads+(+aim-ads)*.28;
  look(keys.has('ArrowRight')-keys.has('ArrowLeft'),keys.has('ArrowDown')-keys.has('ArrowUp'),.036);
  let strafe=moveX+keys.has('KeyD')-keys.has('KeyA');
  let forward=moveZ+keys.has('KeyW')-keys.has('KeyS');
  const sprint=!aim && (sprinting || keys.has('ShiftLeft') || keys.has('ShiftRight'));
  settle();
  // Changing view keeps the crosshair on the same target.
  const chase=!first && ads<=.1 && hp>0;
  if(chase!==chasing){
    if(hp>0)({yaw,pitch}=chase?overShoulder(s,seat,yaw,pitch):own);
    chasing=chase;
  }
  const step=sidestep(aim,!!(strafe || forward),s[p],s[p+1]);
  own=chase?aimed(s,seat,yaw,pitch):{yaw,pitch,blocked:false};
  if(step || own.yaw!==yaw){
    // Walk where the view points, though the fighter faces his target.
    const size=Math.max(1,Math.hypot(strafe,forward)),sn=Math.sin(yaw),cs=Math.cos(yaw);
    const [dx,dz]=step ?? [(strafe*cs+forward*sn)/size,(forward*cs-strafe*sn)/size];
    const a=Math.sin(own.yaw),b=Math.cos(own.yaw);
    strafe=dx*b-dz*a;forward=dx*a+dz*b;
  }
  const tapped=tapShot,slid=s[1351];
  const row=[strafe,forward,own.yaw,own.pitch,+sprint,+(tapShot || shoot || keys.has('KeyF')),+reload,+(hold || keys.has('KeyE')),+(crouching || keys.has('KeyX'))];
  const settled=!party || party.role==='host' || link.ready;
  if(party)link.advance(row);else{sim.rush_step(ptr,words,stepTime,...row);presentAlone(s);}
  reload=tapShot=false;
  // The first news from the host is a starting point, not a burst of events.
  if(!settled){
    played=s[impactCount];for(let n=0;n<players;n++)shots[n]=s[start(n)+20];
    running.forEach((k,j)=>{before[j]=s[k];});
    return;
  }
  if(phase<2){
    const won=s[1]>=2 && s[2]===team;
    const prize=50*won+100*(won && s[1]===3),points=killXP*(s[p+11]-kills)+prize;
    if(points)award(points);
    if(prize)text('prize',`+${prize} XP`);
  }
  if(s[9]!==round){resetView();shots.fill(0);return;}
  for(let n=0;n<players;n++){
    const up=s[start(n)+4]>0;
    if(up && fallen[n])renderer.fx.revive(n);
    fallen[n]=+!up;
  }
  if(!hp && s[p+4]>0){
    // Back in the fight: look the way the simulation faced us.
    watch=seat;yaw=Math.atan2(s[p+2],s[p+3]);pitch=climb=drift=debt=0;chasing=chase;
  }
  if(s[p+20]>fired)kick(weapon);
  resolve(s[21]>hits || s[27]>strike);
  if(!s[start(watch)+4]){
    watch=seat;
    for(let n=team*squad;n<(team+1)*squad;n++)if(s[start(n)+4]){watch=n;break;}
  }
  if(phase>=2)return;
  announce(hp>0 && s[p+4]>0);
  for(let n=0;n<players;n++){
    const j=start(n);
    if(shots[n]!==s[j+20]){
      const reported=s[j+20]>shots[n];
      shots[n]=s[j+20];
      if(!reported)continue;
      renderer.fx.shot(s,n);
      if(!sound || !audio)continue;
      if(n===seat)audio.shot(n,0,0,weapon,true);else spatial(n,s[j],s[j+1]);
    }
  }
  const tinks=renderer.fx.tinks;
  if(!sound || !audio){tinks.length=0;return;}
  for(let k=0;k<tinks.length;k+=3)audio.tink(...heard(tinks[k],tinks[k+1]),tinks[k+2]);
  tinks.length=0;
  audio.health(s[p+4]/(team && !party?75:100));
  if(s[1358]>turret){const [pan,d]=heard(s[1355],s[1356]);audio.shot(players,pan,d+4);}
  if(s[1353]>streak && s[1353]%5!==1)audio.ready();
  if(s[21]>hits && s[21]%4===0)audio.ready();
  // Swapping to or from the minigun is not a reload.
  if(hp && s[p+4] && !suit===!s[1363]){
    if(s[p+6]>loading)audio.reload(0,weapon);
    if(loading>.8 && s[p+6]<=.8)audio.reload(1,weapon);
    if(loading>.32 && s[p+6]<=.32)audio.reload(2,weapon);
    if(loading && !s[p+6])audio.loaded();
    else if(loading && tapped)audio.denied();
    if(user!==s[7] && s[7]===seat)audio.reload(1);
    if(s[1351]>slid)audio.slid();
  }
  // Healing starts with a breath and ends with a chime.
  if(s[p+4]>hp && hp && !mending){mending=true;audio.mend(false);}
  else if(mending && s[p+4]<=hp){
    if(s[p+4]>=(team && !party?75:100))audio.mend(true);
    // A guest's health arrives in steps, so equal readings are no news.
    if(s[p+4]<hp || s[p+4]>=(team && !party?75:100))mending=false;
  }
  if(s[p+4]<hp)audio.hurt();
  else if(s[41]<shield || s[1372]<plate)audio.flesh(false,true,0,0,false);
  if(s[1]===1 && !phase)audio.deploy();
  if(phase===1){
    const rate=s[3]<5?3:1;
    if(s[17]===3 || Math.ceil(clock*rate)!==Math.ceil(s[3]*rate)){
      const site=sites[s[6]-1];spatial(players,site.x,site.z,s[17]===3);
    }
  }
  if(s[1]>=2 && s[2]===team)audio.victory();
}
// Auto walks this ladder, giving up resolution before it gives up effects.
const ladder=[[2,1],[2,.86],[1,.86],[1,.74],[1,.64],[0,.7],[0,.58],[0,.48]];
let rung=2;
function applyQuality(){
  const mode=$('quality').value;
  [quality,scale]=mode==='high'?[2,1]:mode==='low'?[0,.62]:ladder[rung];
  renderer?.resize(scale,quality);
}
function setQuality(mode){
  for(const el of [$('quality'),$('graphics')])el.value=mode;
  try{localStorage.setItem('bloodrush:graphics',mode);}catch{}
  slow=fast=0;since=0;goal=60;probe=null;tested=false;patience=8;
  // Large screens start lower and climb if there is headroom.
  if(mode==='auto')rung=innerWidth*innerHeight*Math.min(devicePixelRatio,1.5)**2>1.6e6?3:2;
  applyQuality();wake();
}
function measure(now){
  if(!since){since=now;return;}
  frames++;
  if(now-since<900)return;
  const fps=frames*1000/(now-since);
  $('fps').textContent=`${Math.round(fps)} FPS · ${canvas.width}×${canvas.height} · ${['Low','Medium','High'][quality]}`;
  since=now;frames=0;
  if($('quality').value!=='auto')return;
  if(probe){
    // No gain at the lowest setting means the browser or display is capped,
    // so keep the picture and accept its rate.
    if(fps<probe.fps*1.12){goal=fps;rung=probe.rung;}
    else rung=Math.min(ladder.length-1,probe.rung+1);
    probe=null;applyQuality();slow=fast=since=0;
    return;
  }
  if(fps>goal*1.15){goal=60;tested=false;}
  slow=fps<goal*.92?slow+1:0;fast=fps>=goal*.98?fast+1:0;
  if(slow>=2 && !tested){
    tested=true;probe={fps,rung};rung=ladder.length-1;
    applyQuality();slow=fast=since=0;
    return;
  }
  // Climbing back takes longer each time a rung has proved too heavy.
  if(slow>=2 && rung<ladder.length-1){rung++;patience=Math.min(60,patience*2);}
  else if(fast>=patience && rung>0)rung--;
  else return;
  applyQuality();slow=fast=since=0;
}
function frame(now){
  request=0;
  if(document.hidden)return;
  const dt=last?Math.min(.25,(now-last)/1000):0;last=now;
  // A room goes on behind an open menu.
  if(!dialog.open || party){
    time+=dt;
    if(playing){
      // A few frames of stillness on a kill let the hit land.
      const held=Math.min(freeze,dt);
      freeze-=held;accumulator+=dt-held;
      while(accumulator>=stepTime && freeze<=0){tick();accumulator-=stepTime;}
      renderer.fx.update(dt-held*.85,s,reduced);
      if(s[1]<2)renderer.war.update(dt,renderer.fx,s);
      const {cues}=renderer.war;
      while(cues.length){
        const blast=cues.shift(),pan=cues.shift(),near=blast?cues.shift():0;
        if(sound)audio?.distant(blast,pan,near);
      }
      const i=start(watch);
      if(s[i+16] || s[i+7] || s[i+8])combatUntil=time+3;
      const stage=s[1]>=2?0:s[6] || s[25] || s[1352] || s[1363]?3:time<combatUntil?2:1;
      audio?.update(stage,s[3]<8,sound,$('music').checked,$('effects').checked);
    }
    measure(now);
  }
  const v=renderer.draw(s,time,playing?watch:-1,first || ads>.1,ads,reduced,!reduced && $('blur').checked,
    playing && watch===seat && s[start(seat)+4]>0?{yaw,pitch,lean}:null);
  if(playing){
    updateHUD(s,v,time,first || ads>.1);
    $('reticle').classList.toggle('blocked',own.blocked);
    if(party?.role==='guest' && link.silence>1500)text('hint','Waiting for the host');
    if(s[1]===3 && !dialog.open)popup('Match over');
  }
  if((!dialog.open || party) && (playing || !reduced))wake();
}
canvas.onwebglcontextlost=e=>{e.preventDefault();if(playing && !dialog.open)popup('Paused');};
canvas.onwebglcontextrestored=()=>location.reload();
try{
  const [graphics,wasm,clips]=await Promise.all([createRenderer(canvas),WebAssembly.instantiateStreaming(fetch('rush.wasm')),loadSounds()]);
  sounds=clips;
  sim=wasm.instance.exports;sim.__wasm_call_ctors?.();
  ptr=sim.blood_alloc(words*4,16);
  if(!ptr)throw Error('Could not allocate the simulation.');
  s=new Float32Array(sim.memory.buffer,ptr,words);
  loadArena();
  renderer=graphics;
  let saved;
  try{saved=localStorage.getItem('bloodrush:graphics');}catch{}
  setQuality(['high','low'].includes(saved)?saved:'auto');
  $('start').disabled=$('friends').disabled=false;$('start').textContent='Start match';
  restart(false);
  if(lobby.invited)$('friends').click();
}catch(error){
  console.error(error);$('start').hidden=true;
  $('error').textContent=`Unable to start: ${error.message}`;
}
