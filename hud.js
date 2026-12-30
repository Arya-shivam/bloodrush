import {tiles,cols,rows,size,sites,start,names,squad,players,difficulty,rewards,stocks,effects,match,deaths,wait,guard,self,room,humans,pings,owners,apex,breed,virusHealth} from './arena.js';
import {weapons,rankOf,killXP} from './progress.js';

const $=id=>document.getElementById(id);
const blood='#ff7b82',germs='#c8ff81',siteColors=['#ffc070','#81f3ff'];
const hazards=['','Gust','Neural surge','Acid'];
const reasons=['','Squad eliminated','Charge defused','Charge detonated','Time expired','Time is up','Kill limit reached'];
const [trail,health]=$('bar').children;
const magazine=$('mag').firstElementChild;
const touch=matchMedia('(pointer:coarse)');
const markers=Array.from({length:players+2},(_,n)=>{
  const el=document.createElement('span');
  if(n<2)el.className='site';
  el.style.color=n<2?siteColors[n]:n<2+squad?blood:germs;
  el.textContent=n<2?sites[n].name:names[n-2];
  $('marks').append(el);
  return el;
});
function put(el,value){
  if(el.textContent!==String(value))el.textContent=value;
}
export function text(id,value){put($(id),value);}
function icon(svg,id){
  const use=svg.firstElementChild;
  if(use.getAttribute('href')!==id)use.setAttribute('href',id);
}
const glyph=id=>`<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;

// One pip per fighter who took part in the round; it goes dark on death.
const crew=Array.from({length:players},(_,n)=>{
  const el=document.createElement('i');
  el.innerHTML=glyph(n<squad?'blood':'germ');
  $(n<squad?'crew0':'crew1').append(el);
  return {el,present:false};
});
let feed=[],medalEnds=0,points=0;
export function clearHUD(){
  for(const c of crew)c.present=false;
  feed=[];points=medalEnds=0;
  $('feed').replaceChildren();$('medal').replaceChildren();text('prize','');
}
const titles=['Elimination','Elimination','Double kill','Triple kill','Quad kill'];
// In a room, players' names replace the fighters'.
const cast=[...names];
export function setNames(chosen=[]){
  cast.forEach((name,n)=>{names[n]=chosen[n] ?? name;markers[n+2].textContent=names[n];});
}
// Called for every kill the simulation logs; mine earns the player a medal.
export function killed(s,killer,victim,head,boss,mine){
  const now=performance.now(),row=document.createElement('div');
  for(const n of [killer,victim]){
    const name=document.createElement('b');
    name.className=n<squad?'blood':n<players?'germs':'';
    name.textContent=names[n] ?? hazards[s[1345]];
    row.append(name);
  }
  row.firstChild.insertAdjacentHTML('afterend',glyph(head?'head':'skull'));
  if(mine)row.className='mine';
  $('feed').append(row);feed.push({row,ends:now+5000});
  if(feed.length>4)feed.shift().row.remove();
  if(!mine)return;
  points=(now<medalEnds?points:0)+killXP;medalEnds=now+1700;
  const chain=s[1353],card=document.createElement('div');
  const title=boss?'Apex slain':chain>4?`${chain} kill streak`:chain<2 && head?'Headshot':titles[chain];
  card.className=boss || chain>1?'plate gold':'plate';
  card.innerHTML=`${glyph(boss?'crown':head?'head':'skull')}<strong>${title}</strong><b>+${points} XP</b>`;
  $('medal').replaceChildren(card);
}
export function rankCard(xp){
  const {name,next,level,progress}=rankOf(xp);
  const stripes=Array.from({length:level},(_,k)=>`<path d="M22 ${39+4*level-8*k}l14-8 14 8"/>`).join('');
  return `<div class="rank"><svg viewBox="0 0 72 77" aria-hidden="true"><use href="#hex"/>${stripes}</svg><div><strong>${name}</strong><span class="track"><i style="width:${100*progress}%"></i></span><small>${xp} XP${next?` · ${next.name} at ${next.xp}`:' · Top rank'}</small></div></div>`;
}

// North is +Z. Cache the anatomy of the arena; only blips move each tick.
function radar(id){
  const canvas=$(id),ctx=canvas.getContext('2d');
  const base=document.createElement('canvas');
  base.width=canvas.width;base.height=canvas.height;
  const bg=base.getContext('2d'),unit=base.width/(cols*size),height=rows*size;
  let drawn,open;
  bg.scale(unit,unit);
  function paint(){
    bg.fillStyle='#130e17';bg.fillRect(0,0,cols*size,height);
    bg.fillStyle='#503943';
    for(let z=0;z<rows;z++)for(let x=0;x<cols;x++){
      if(tiles[z][x]!=='#')bg.fillRect(x*size,(rows-1-z)*size,size,size);
    }
    if(open)return;
    bg.textAlign='center';bg.textBaseline='middle';bg.font='bold 6px Arial';
    for(let j=0;j<2;j++){
      const {x,z,name}=sites[j];
      bg.fillStyle=siteColors[j];bg.fillText(name,x,height-z);
      bg.strokeStyle=siteColors[j];bg.lineWidth=.45;
      bg.beginPath();bg.arc(x,height-z,4.2,0,Math.PI*2);bg.stroke();
    }
  }
  return (s,index)=>{
    const free=s[1344] || s[match];
    if(drawn!==tiles || open!==free){drawn=tiles;open=free;paint();}
    ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(base,0,0);
    ctx.setTransform(unit,0,0,-unit,0,canvas.height);
    if(s[1365] || s[1366]){
      ctx.fillStyle=s[1365]?'#ff4a3d80':'#ffc07055';
      ctx.fillRect(size,s[1367]-s[1368],(cols-2)*size,2*s[1368]);
    }
    if(s[6]){
      const site=sites[s[6]-1];
      ctx.strokeStyle='#fff';ctx.lineWidth=.9;ctx.beginPath();
      ctx.arc(site.x,site.z,5.1+s[3]%1,0,Math.PI*2);ctx.stroke();
    }
    for(let n=0;n<players;n++){
      const i=start(n);
      if(!s[i+4] || n===index || (Math.floor(n/squad)!==s[0] && !s[i+16] && !s[24]))continue;
      ctx.beginPath();ctx.arc(s[i],s[i+1],1.62,0,Math.PI*2);
      ctx.fillStyle=n<squad?blood:germs;ctx.fill();
    }
    if(s[25] && s[1]<2){
      ctx.fillStyle=s[0]?'#ffe55f':'#83faff';
      for(let n=players;n<players+2;n++){
        const j=start(n);
        ctx.fillRect(s[j]-1.1,s[j+1]-1.1,2.2,2.2);
      }
    }
    const i=start(index);
    ctx.translate(s[i],s[i+1]);ctx.rotate(-Math.atan2(s[i+2],s[i+3]));
    ctx.fillStyle='#ffffff30';ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,11,.7,Math.PI-.7);ctx.fill();
    ctx.fillStyle='#fff';ctx.strokeStyle='#17101a';ctx.lineWidth=.45;
    ctx.beginPath();ctx.moveTo(0,3.5);ctx.lineTo(2.45,-2.55);ctx.lineTo(0,-1.5);ctx.lineTo(-2.45,-2.55);
    ctx.closePath();ctx.stroke();ctx.fill();
  };
}
const small=radar('radar'),large=radar('largeRadar');
function goal(s){
  if(s[1344])return s[1352]?`Mutated Apex · ${Math.ceil(s[start(apex)+4])} HP`:'Clear every virus';
  if(s[match])return s[3]?'Eliminate the enemy squad':'Tied · Next kill wins';
  if(s[6])return `${s[0]?'Protect':'Defuse'} the charge · ${sites[s[6]-1].name}`;
  return s[0]?`Plant at A or B · Squad to ${sites[s[18]-1].name}`:'Defend A and B';
}
export function map(s,index){
  large(s,index);
  text('mapGoal',goal(s));
}
function mark(el,m,x,y,z){
  const w=m[3]*x+m[7]*y+m[11]*z+m[15];
  const a=m[0]*x+m[4]*y+m[8]*z+m[12],b=m[1]*x+m[5]*y+m[9]*z+m[13];
  el.hidden=w<1 || Math.abs(a)>w*.94 || b>w*.62 || b<-.74*w;
  if(!el.hidden)el.style.transform=`translate(${Math.round(innerWidth*.5*(1+a/w))}px,${Math.round(innerHeight*.5*(1-b/w))}px)`;
}
// A hexagon skill: the ring shows progress, then the time left while active.
function skill(button){
  const [label,status]=button.querySelectorAll('strong,small');
  const art=button.querySelector('.glyph'),ring=button.querySelector('.ring'),stock=button.querySelector('b');
  let shown=-1;
  return ({name,glyph,amount,active,progress,state})=>{
    const ready=amount>0 && !active,fill=Math.round(100*(ready?1:progress));
    put(label,name);put(status,ready?'Ready':state);put(stock,amount>1?`×${amount}`:'');
    icon(art,`#i-${glyph}`);
    if(fill!==shown){shown=fill;ring.style.strokeDasharray=`${fill} 100`;}
    button.disabled=!ready;
    button.classList.toggle('active',!!active);
  };
}
const slots=Array.from($('rewards').children,skill),streakSlot=skill($('streak'));
const art=['scan','cells','shield','bolt'],spans=[6,14,60,10];
function support(s,alive){
  $('support').hidden=s[1]>=2 || !alive;
  $('map').classList.toggle('scanning',s[24]>0 && s[1]<2);
  if($('support').hidden)return;
  const hits=s[21]%16;
  for(let k=0;k<slots.length;k++){
    const need=4*k+4,active=s[effects[k]],spores=k===1 && s[0];
    // The first award comes at its own mark, then once every sixteen hits.
    const span=s[21]<need?need:16,done=s[21]<need?hits:(hits-need+16)%16;
    slots[k]({
      name:spores?'Spores':rewards[k],glyph:spores?'germ':art[k],amount:s[stocks[k]],active,
      progress:active?active/spans[k]:done/span,
      state:active?k===2?`${Math.ceil(active)} HP`:`${Math.ceil(active)}s`:`${done} / ${span}`
    });
  }
}
const perks=[['Juggernaut','armor'],['Airstrike','strike'],['Turret','turret'],['Radar','eye']];
function streak(s){
  const bank=[s[1371],s[1370],s[1369]],time=[s[1363],s[1359],s[1354]],spans=[15,1.5,20];
  const ready=bank.findIndex((n,k)=>n && !time[k]),live=time.findIndex(t=>t>0);
  const kills=s[1353]%5,need=kills<2?2-kills:1;
  const k=ready>=0?ready:live>=0?live:[3,3,2,1,0][kills];
  const active=ready<0 && live>=0?time[k]:0;
  streakSlot({
    name:perks[k][0],glyph:perks[k][1],amount:bank[k] ?? 0,active,
    progress:active?active/spans[k]:kills/5,
    state:active?k?`${Math.ceil(active)}s`:`${Math.ceil(active)}s · ${Math.ceil(s[1372])}`:`${need} ${need>1?'kills':'kill'}`
  });
}
const reloadPad=$('reload').querySelector('.ring');
// Kills, deaths and ratio for everyone who has fought, best first.
export function scoreboard(s){
  const human=s[self],rows=[];
  for(let n=0;n<players;n++){
    const i=start(n),k=s[i+11],d=s[deaths+n];
    if(s[i+4]>0 || k || d || s[humans+n])rows.push({n,k,d});
  }
  rows.sort((a,b)=>b.k-a.k || a.d-b.d);
  return `<table><thead><tr><th>Fighter</th><th>Kills</th><th>Deaths</th><th>K:D</th>${s[room]?'<th>Ping</th>':''}</tr></thead><tbody>${rows.map(({n,k,d},place)=>
    `<tr class="${n<squad?'blood':'germs'}${n===human?' you':''}"><td>${glyph(n<squad?'blood':'germ')}${names[n]}${n===human?' <em>You</em>':''}${!place && k?' <em class="mvp">MVP</em>':''}</td><td>${k}</td><td>${d}</td><td>${(k/Math.max(1,d)).toFixed(2)}</td>${s[room]?`<td>${!s[humans+n]?'Bot':s[pings+n]?`${s[pings+n]}`:'Host'}</td>`:''}</tr>`).join('')}</tbody></table>`;
}
let nextRadar=0,nextBoard=0,lastHealth=0,healing=0;
export function updateHUD(s,v,time,first){
  const index=v.index,player=s[self],i=start(index),p=start(player);
  const active=s[1]<2,alive=s[p+4]>0,site=s[6],seconds=Math.ceil(s[3]);
  if(time>=nextRadar){small(s,index);nextRadar=time+.065;}
  if(!$('board').hidden && time>=nextBoard){$('board').innerHTML=scoreboard(s);nextBoard=time+.25;}
  text('bs',s[4]);text('gs',s[5]);
  const wave=s[1344],shown=wave?Math.floor(s[10]):seconds;
  text('clock',`${Math.floor(shown/60)}:${String(shown%60).padStart(2,'0')}`);
  $('clock').classList.toggle('blood',!wave && (seconds<=10 || !!site));
  $('hud').classList.toggle('survival',!!wave);
  text('round',wave?`Wave ${s[9]}${s[1352]?' · Boss':''}`:s[match]?'Deathmatch · First to 60':`Round ${s[9]} · ${s[40]?'1v5':'8v8'} · First to 3`);
  text('objective',active?goal(s):'');
  const now=performance.now();
  while(feed[0]?.ends<now)feed.shift().row.remove();
  if(medalEnds && medalEnds<now){medalEnds=0;$('medal').replaceChildren();}
  text('role',`${names[index]} · ${s[i+11]} K`);text('health',Math.ceil(s[i+4]));
  const capacity=index<squad?100:s[virusHealth+index-squad];
  health.style.transform=trail.style.transform=`scaleX(${s[i+4]/capacity})`;
  if(s[i+4]>lastHealth && lastHealth>0 && s[i+4]<capacity)healing=time+.3;
  else if(s[i+4]<lastHealth || s[i+4]>=capacity)healing=0;
  lastHealth=s[i+4];
  const mending=healing>time;
  $('vitals').className=`plate ${s[0]?'germs':'blood'}${mending?' healing':alive && s[i+4]<=capacity*.3?' low':''}`;
  icon($('vitals').firstElementChild,s[0]?'#i-germ':'#i-blood');
  const own=index===player,rounds=own?s[1348]:24;
  text('ammo',rounds?s[i+5]:'∞');text('capacity',rounds?` / ${rounds}`:'');
  support(s,alive);
  if(!$('support').hidden)streak(s);
  const loading=s[i+6],low=rounds>0 && s[i+5]<=rounds/4 && !loading;
  text('gunState',loading?'Reloading':low?'Low ammo':own?weapons[s[1347]]?.name ?? 'Minigun':'Bio-Rifle');
  $('weapon').classList.toggle('low',!!low);
  $('weapon').classList.toggle('loading',loading>0);
  $('reload').classList.toggle('hot',low);
  reloadPad.style.strokeDasharray=`${loading?Math.round(100-100*loading/(own?s[1349]:1.65)):0} 100`;
  icon($('gun'),`#gun${own?s[1347]:0}`);
  if($('mag').dataset.rounds!==String(rounds)){
    $('mag').dataset.rounds=rounds;
    // One tick per round; an endless weapon shows a solid bar.
    $('mag').style.setProperty('--n',rounds || 1);
  }
  magazine.style.transform=`scaleX(${loading?1-loading/(own?s[1349]:1.65):rounds?s[i+5]/rounds:1})`;
  $('reticle').style.transform=`translate(-50%,-50%) scale(${v.reduced?1:1+s[i+7]*4})`;
  $('reticle').hidden=!active || !alive || s[7]===player;
  $('reticle').classList.toggle('aiming',v.ads>.5);
  const killed=s[26]>.37;
  $('hit').hidden=!killed && (!active || (!s[19] && !s[27]));
  $('hit').classList.toggle('kill',killed);
  $('hit').classList.toggle('head',!killed && s[1364]>.4);
  // Snap out on contact, then settle back onto the crosshair.
  const pop=v.reduced?1:killed?1+(s[26]-.37)*3.2:.8+s[19]*4.6;
  $('hit').style.transform=`translate(-50%,-50%) rotate(45deg) scale(${pop})`;
  const target=s[45],threat=s[humans+target]?'':target>=squad?` · ${s[1352] && target===apex?'Boss':difficulty[breed(target)]}`:'';
  text('confirm',s[26]?'':s[1364]?'Headshot':s[46] && alive?`${names[target]}${threat}`:'');
  $('damage').hidden=!active || !alive || !s[p+8] || s[20]>=players;
  if(!$('damage').hidden){
    const j=start(s[20]);
    const angle=Math.atan2(s[j]-s[p],s[j+1]-s[p+1])-Math.atan2(s[p+2],s[p+3]);
    $('damage').style.transform=`translate(-50%,-50%) rotate(${angle}rad)`;
  }
  $('result').hidden=active;
  if(!active){
    $('result').classList.toggle('lost',wave?!!s[2]:s[2]!==s[0]);
    text('outcome',wave?s[2]?'Overrun':'Wave cleared':s[2]===s[0]?'Round won':'Round lost');
    text('why',wave?`Health restored · Wave ${s[9]+1} in ${Math.ceil(s[11])}`:`${reasons[s[17]]} · Next round in ${Math.ceil(s[11])}`);
  }
  let near='';
  for(let j=0;j<2;j++){
    const {x,z,name}=sites[j];
    if(!active || wave || s[match] || (site && site!==j+1)){markers[j].hidden=true;continue;}
    mark(markers[j],v.vp,x,2.75,z);
    if((s[p]-x)**2+(s[p+1]-z)**2<=17.64)near=name;
  }
  const count=[0,0];
  for(let n=0;n<players;n++){
    const j=start(n),el=markers[n+2];
    const pip=crew[n],up=s[j+4]>0;
    if(up){count[+(n>=squad)]++;pip.present=true;}
    pip.el.hidden=!pip.present;pip.el.className=up?n===player?'me':'':'dead';
    if(!active || !s[j+4] || n===index || Math.floor(n/squad)!==s[0])el.hidden=true;
    else mark(el,v.vp,s[j],Math.abs(s[j+1]-42)<5?4.35:2.98,s[j+1]);
  }
  for(let k=0;k<2;k++){
    const label=`${k?'Germs':'Blood'} alive: ${count[k]}`,el=$(`crew${k}`);
    if(el.ariaLabel!==label)el.ariaLabel=label;
  }
  const working=s[7]>=0 && (Math.floor(s[7]/squad)===s[0] || s[start(s[7])+16] || s[24]);
  $('work').hidden=!working;
  if(working)$('work').value=s[8];
  $('use').classList.toggle('hot',alive && !!near && !!site!==!!s[0]);
  let hint='';
  if(working)hint=`${s[7]===player?'You':names[s[7]]} · ${site?'Defusing':'Planting'} ${sites[s[13]-1].name}`;
  else if(alive && (s[1366] || s[1365]) && Math.abs(s[p+1]-s[1367])<s[1368])hint=`${hazards[s[1345]]} ${s[1365]?'active':'incoming'} · Leave the lane`;
  else if(!alive && s[match])hint=`Respawn in ${Math.max(1,Math.ceil(s[wait+player]))}`;
  else if(!alive)hint=index===player?'Squad down · Charge live':`Spectating ${names[index]}`;
  else if(near && !!site!==!!s[0])hint=`Hold ${touch.matches?'Use':'E'} to ${site?'defuse':'plant'} at ${near}`;
  else if(s[guard+player]>0)hint='Spawn protection · Firing ends it';
  else if(loading)hint='Reloading';
  else if(low)hint=touch.matches?'Tap reload':'R · Reload';
  else if(mending)hint='Healing';
  else if(!first && v.first)hint='Close cover · First person';
  else if(s[10]<5 && !touch.matches && !document.pointerLockElement)hint='Click to look · Left fire · Right aim';
  text('hint',active?hint:'');
}
