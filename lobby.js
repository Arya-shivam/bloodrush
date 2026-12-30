// The room dialog: connecting, seats and match settings.
import {arenas,squad,players} from './arena.js';
import {weapons} from './progress.js';

const $=id=>document.getElementById(id);
const local=/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const relay=(local && new URLSearchParams(location.search).get('relay')) || 'wss://bloodrush-relay.arya-shivam.workers.dev';
const letters='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const modeNames={siege:'Siege',versus:'Deathmatch'},levels=['Easy','Normal','Hard','Extreme'];
const ice={iceServers:[{urls:['stun:stun.cloudflare.com:3478','stun:stun.l.google.com:19302']}]};
const problems={4001:'The host left, so the room closed.',4003:'That room is full.',4004:'No room has that code. Check it with your friend.'};
// Names reach other players' pages, so keep them to plain characters.
const clean=name=>String(name).replace(/[^\p{L}\p{N} _-]/gu,'').trim().slice(0,12) || 'Player';
const encode=value=>new TextEncoder().encode(JSON.stringify(value));
const decode=bytes=>JSON.parse(new TextDecoder().decode(bytes));
const whole=(v,below)=>Number.isInteger(v) && v>=0 && v<below?v:0;

export function createLobby({begin,end,binary,joined,left,gun}){
  let socket=null,host=false,code='',mine=0,live=false,opened=false;
  let roster=[],settings={arena:0,mode:'versus',level:1};
  function note(message){$('roomNote').textContent=message;$('roomNote').hidden=!message;}
  function busy(on){$('roomCreate').disabled=$('roomEnter').disabled=on;}
  function tell(id,value){
    if(socket?.readyState!==1)return;
    const body=encode(value),out=new Uint8Array(body.length+(host?2:1));
    out[0]=1;if(host)out[1]=id;
    out.set(body,host?2:1);socket.send(out);
  }
  function me(){return roster.find(p=>p.id===mine);}
  function room(side){return roster.filter(p=>p.side===side).length<squad;}
  // The first squad of seats is Blood and the second Germs; bots keep the rest.
  function arrange(){
    const taken=[0,squad];
    for(const p of roster)p.seat=taken[p.side]++;
  }
  function publish(){tell(0,{lobby:{settings,roster,live}});draw();}
  function draw(){
    const inside=!!socket && opened;
    $('continue').textContent=inside?'Leave room':'Back';
    $('roomJoin').hidden=inside;$('roomLobby').hidden=!inside;
    if(!inside)return;
    $('roomCode').textContent=code;
    for(const side of [0,1]){
      const list=$(side?'roomGerms':'roomBlood');
      list.replaceChildren(...Array.from({length:squad},(_,k)=>{
        const p=roster.filter(x=>x.side===side)[k],li=document.createElement('li');
        li.textContent=p?p.name:'Bot';
        li.className=p?p.id===mine?'you':'':'bot';
        return li;
      }));
    }
    $('roomArena').value=settings.arena;$('roomMode').value=settings.mode;$('roomLevel').value=settings.level;
    $('roomSettings').disabled=!host;
    $('roomStart').hidden=!host;
    $('roomSwap').disabled=!me() || !room(1-me().side);
    $('roomWait').hidden=host;
    $('roomWait').textContent='Waiting for the host to start';
  }
  function add(id,{name,side,gun:weapon}){
    // Newcomers join whichever side has fewer players.
    const germs=roster.filter(p=>p.side).length;
    side??=+(germs<roster.length-germs);
    const p={id,name:clean(name),side,seat:0,gun:whole(weapon,weapons.length)};
    if(live){
      const used=roster.map(q=>q.seat),first=side*squad;
      p.seat=Array.from({length:squad},(_,k)=>first+k).find(n=>!used.includes(n));
    }
    roster.push(p);
    if(!live)arrange();
    tell(id,{you:id});
    if(live){joined(p,roster);tell(id,{start:{settings,roster}});}
    publish();
  }
  function change(id,{side,gun:weapon}){
    const p=roster.find(q=>q.id===id);
    if(!p)return;
    if(weapon!==undefined)p.gun=whole(weapon,weapons.length);
    if(side!==undefined && !live && side!==p.side && room(1-p.side)){p.side=1-p.side;arrange();}
    publish();
  }
  function control(notice){
    if(notice.ready){
      opened=true;busy(false);note('');
      const name=clean($('roomName').value);
      if(host){mine=0;roster=[];add(0,{name,side:0,gun:gun()});}
      else tell(0,{hello:{name,gun:gun()}});
      draw();
    }
    if(notice.leave){
      hang(notice.leave);
      const p=roster.find(q=>q.id===notice.leave);
      roster=roster.filter(q=>q!==p);
      if(!live)arrange();
      if(p){if(live)left(p,roster);publish();}
    }
  }
  function game(id,value){
    if(value.rtc){quietly(negotiate(id,value.rtc));return;}
    if(host){
      if(value.hello && !roster.some(p=>p.id===id))add(id,value.hello);
      if(value.change)change(id,value.change);
      return;
    }
    if(value.you){mine=value.you;quietly(call());}
    const news=value.lobby ?? value.start;
    if(news){
      settings=news.settings;live=news.live ?? true;
      roster=news.roster.map(p=>({...p,name:clean(p.name)}));
      draw();
    }
    if(value.start)begin({role:'guest',seat:me().seat,settings,roster});
    else if(value.lobby && live)joined(null,roster);
  }
  function connect(role,target,tries=0){
    host=role==='host';code=target;opened=false;busy(true);
    note(host?'Opening a room…':'Joining…');
    const ws=socket=new WebSocket(`${relay}/${code}/${role}`);
    ws.binaryType='arraybuffer';
    ws.onmessage=e=>{
      if(ws!==socket)return;
      if(typeof e.data==='string'){control(JSON.parse(e.data));return;}
      const bytes=new Uint8Array(e.data),id=host?bytes[0]:0,body=host?bytes.subarray(1):bytes;
      if(body[0]===2){binary(id,body);return;}
      let value;
      try{value=decode(body.subarray(1));}catch{return;}
      if(value && typeof value==='object')game(id,value);
    };
    ws.onclose=e=>{
      if(ws!==socket)return;
      socket=null;
      if(e.code===4009 && tries<6){connect('host',pick(),tries+1);return;}
      const playing=live;
      for(const id of [...peers.keys()])hang(id);
      live=opened=false;roster=[];busy(false);
      const message=problems[e.code] ?? 'The connection to the room was lost.';
      if(playing)end();
      draw();note(message);
    };
  }
  // Players talk directly when their networks allow it. Until then, and
  // whenever a direct link drops, everything goes through the relay.
  const peers=new Map(); // relay id, or 0 for the host -> {pc, channel, early}
  const open=peer=>peer?.channel?.readyState==='open' && peer.pc.connectionState==='connected' && peer.channel.bufferedAmount<65536;
  function peerFor(id){
    if(!window.RTCPeerConnection)return null;
    let peer=peers.get(id);
    if(peer)return peer;
    const pc=new RTCPeerConnection(ice);
    peer={pc,channel:null,early:[]};peers.set(id,peer);
    pc.onicecandidate=e=>{if(e.candidate)tell(id,{rtc:{ice:e.candidate}});};
    pc.ondatachannel=e=>adopt(id,peer,e.channel);
    return peer;
  }
  function adopt(id,peer,channel){
    peer.channel=channel;channel.binaryType='arraybuffer';
    channel.onmessage=e=>{if(peers.get(id)===peer)binary(id,new Uint8Array(e.data));};
  }
  function hang(id){
    const peer=peers.get(id);
    peers.delete(id);peer?.pc.close();
  }
  async function call(){
    const peer=peerFor(0);
    if(!peer)return;
    adopt(0,peer,peer.pc.createDataChannel('play',{ordered:false,maxRetransmits:0}));
    await peer.pc.setLocalDescription();
    tell(0,{rtc:{description:peer.pc.localDescription}});
  }
  async function negotiate(id,{description,ice:candidate}){
    const peer=peerFor(id);
    if(!peer)return;
    if(description){
      await peer.pc.setRemoteDescription(description);
      if(description.type==='offer'){
        await peer.pc.setLocalDescription();
        tell(id,{rtc:{description:peer.pc.localDescription}});
      }
      for(const c of peer.early.splice(0))await peer.pc.addIceCandidate(c);
    }else if(candidate){
      if(peer.pc.remoteDescription)await peer.pc.addIceCandidate(candidate);else peer.early.push(candidate);
    }
  }
  // Failing to connect directly is normal, and the relay already works.
  const quietly=promise=>promise.catch(error=>console.warn('Staying on the relay:',error.message));
  function send(bytes){
    if(!host){
      const peer=peers.get(0);
      if(open(peer))peer.channel.send(bytes);else if(socket?.readyState===1)socket.send(bytes);
      return;
    }
    // Cut out the direct guests' parts and leave the rest to the relay.
    const view=new DataView(bytes.buffer),length=view.getUint16(2),end=4+length,rest=[];
    for(let k=0,at=end;k<bytes[1];k++){
      const size=3+view.getUint16(at+1),part=bytes.subarray(at,at+size),peer=peers.get(bytes[at]);
      at+=size;
      if(!open(peer)){rest.push(part);continue;}
      const out=new Uint8Array(length+size);
      out[0]=2;out.set(bytes.subarray(2,end),1);out.set(part.subarray(3),3+length);
      peer.channel.send(out);
    }
    if(!rest.length || socket?.readyState!==1)return;
    const out=new Uint8Array(rest.reduce((n,part)=>n+part.length,end));
    out.set(bytes.subarray(0,end));out[1]=rest.length;
    let at=end;
    for(const part of rest){out.set(part,at);at+=part.length;}
    socket.send(out);
  }
  const pick=()=>Array.from(crypto.getRandomValues(new Uint8Array(4)),v=>letters[v%letters.length]).join('');
  function leave(){
    const ws=socket;
    for(const id of [...peers.keys()])hang(id);
    socket=null;live=opened=false;roster=[];busy(false);note('');
    ws?.close(1000);draw();
  }
  function finish(){
    // Back to the lobby together; only the host can reopen it for everyone.
    if(host){live=false;arrange();publish();}else draw();
  }
  function remember(){
    try{localStorage.setItem('bloodrush:name',$('roomName').value);}catch{}
  }
  $('roomCreate').onclick=()=>{remember();connect('host',pick());};
  $('roomEnter').onclick=()=>{
    const typed=$('roomInput').value.trim().toUpperCase();
    if(!/^[A-Z2-9]{4}$/.test(typed)){note('Enter the 4-character room code.');return;}
    remember();connect('guest',typed);
  };
  $('roomInput').onkeydown=e=>{if(e.key==='Enter')$('roomEnter').click();};
  $('roomSwap').onclick=()=>{
    const side=1-me().side;
    if(host)change(0,{side});else tell(0,{change:{side}});
  };
  $('roomGun').onchange=()=>{
    const weapon=$('roomGun').selectedIndex;
    if(host)change(0,{gun:weapon});else tell(0,{change:{gun:weapon}});
  };
  for(const id of ['roomArena','roomMode','roomLevel'])$(id).onchange=()=>{
    settings={arena:Number($('roomArena').value),mode:$('roomMode').value,level:Number($('roomLevel').value)};
    publish();
  };
  $('roomStart').onclick=()=>{
    arrange();live=true;
    begin({role:'host',seat:me().seat,settings,roster});
    tell(0,{start:{settings,roster}});
    publish();
  };
  $('roomShare').onclick=async()=>{
    const url=`${location.origin}/?room=${code}`;
    try{
      if(navigator.share && matchMedia('(pointer:coarse)').matches)await navigator.share({title:'Bloodrush',text:`Join my Bloodrush room ${code}`,url});
      else{await navigator.clipboard.writeText(url);note('Link copied. Send it to your friends.');}
    }catch(error){if(error.name!=='AbortError')note(`Send your friends this link: ${url}`);}
  };
  const fill=(id,list)=>$(id).replaceChildren(...list.map(([value,name])=>new Option(name,value)));
  fill('roomArena',arenas.map((a,k)=>[k,a.name]));
  fill('roomMode',Object.entries(modeNames));
  fill('roomLevel',levels.map((name,k)=>[k,name]));
  try{$('roomName').value=localStorage.getItem('bloodrush:name') ?? '';}catch{}
  const invited=new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
  if(invited){
    $('roomInput').value=invited;
    const rest=local && new URLSearchParams(location.search).get('relay')?`?relay=${relay}`:'';
    history.replaceState(null,'',location.pathname+rest);
  }
  function guns(xp){
    fill('roomGun',weapons.map((g,k)=>[k,xp<g.xp?`${g.name} · ${g.xp} XP`:g.name]));
    weapons.forEach((g,k)=>{$('roomGun').options[k].disabled=xp<g.xp;});
    $('roomGun').selectedIndex=gun();
  }
  return {
    draw,leave,finish,guns,invited:!!invited,
    send,
    get direct(){return [...peers.values()].filter(open).length;},
    get connected(){return !!socket;}
  };
}
