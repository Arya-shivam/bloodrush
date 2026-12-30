// Room play. The host's browser runs the match; guests predict themselves and
// draw everyone else slightly in the past. Nothing here touches the page.
import {start,squad,players,low,virusHealth,impacts,impactCount,impactSlots,hit,deaths,wait,guard,self,tickCount,shown,pings,humans,inputs,owners,contexts,contextSize} from './arena.js';

const step=1/60,batch=3; // simulation steps per message, so 20 messages a second
const repeat=9;          // each message resends this many steps, in case one is lost
const memory=24;         // and this many steps of events
const delay=6;           // steps other fighters are drawn behind the newest news
const run=(from,to)=>Array.from({length:to-from},(_,k)=>from+k);
// One human's block, in the order simulation.blood parks it.
const block=[...run(19,28),...run(41,47),...run(1346,1352),...run(1353,1365),...run(1369,1380)];
const plain=[1,2,3,4,5,6,7,8,9,10,11,13,14,15,16,17,18,1365,1366,1367,1368];
// Actor fields as 16-bit integers, with their scale. Place and aim come first.
const pose=5;
const fields=[[0,400],[1,400],[2,3e4],[3,3e4],[12,2e4],[4,50],[5,100],[6,5e3],[7,3e4],[8,3e4],[9,500],[10,500],[11,1],[13,400],[14,400],[15,400],[16,2e4],[20,1],[23,2e4]];
const tallies=[[deaths,1],[wait,100],[guard,100],[humans,1],[pings,1]];
const own=[0,1,9,10,5,6,19,7]; // full precision, so prediction replays exactly
const hunterFields=[0,1,2,3,7,9,10];
const rowSize=10;

function writer(size=4096){
  const bytes=new Uint8Array(size),view=new DataView(bytes.buffer);
  let at=0;
  return {
    u8(v){view.setUint8(at,v);at++;},
    u16(v){view.setUint16(at,v);at+=2;},
    i16(v){view.setInt16(at,Math.max(-32768,Math.min(32767,Math.round(v))));at+=2;},
    u32(v){view.setUint32(at,v);at+=4;},
    f32(v){view.setFloat32(at,v);at+=4;},
    get at(){return at;},
    patch(where,v){view.setUint16(where,v);},
    done(){return bytes.slice(0,at);}
  };
}
function reader(bytes,at=0){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  return {
    u8:()=>view.getUint8(at++),
    u16(){at+=2;return view.getUint16(at-2);},
    i16(){at+=2;return view.getInt16(at-2);},
    u32(){at+=4;return view.getUint32(at-4);},
    f32(){at+=4;return view.getFloat32(at-4);},
    seek(to){at=to;}
  };
}
const clock=()=>Math.floor(performance.now())&0xffff;

// Which turret, hunters and airstrike to draw. A player alone sees his own.
export function presentAlone(s){
  s[shown]=s[25]>0?s[0]+1:0;s[shown+1]=+(s[1354]>0);s[shown+2]=s[1359];
}
function present(s,props,seat){
  const pick=list=>list.find(p=>p.seat===seat) ?? list[0];
  const hunt=pick(props.hunts),turret=pick(props.turrets),air=pick(props.airs);
  s[shown]=hunt?Math.floor(hunt.seat/squad)+1:0;
  if(hunt)for(let k=0;k<2;k++)hunterFields.forEach((f,j)=>{s[start(players+k)+f]=hunt.data[k*hunterFields.length+j];});
  s[shown+1]=+!!turret;
  if(turret && turret.seat!==seat)[s[1355],s[1356],s[1357],s[1358]]=turret.data;
  s[shown+2]=air?air.data[0]:0;
  if(air && air.seat!==seat)[,s[1360],s[1361],s[1362]]=air.data;
}
// Read a value from one human's block, wherever it currently lives.
function peek(s,seat,index){
  if(seat===s[self])return s[index];
  const base=contexts+seat*contextSize,k=block.indexOf(index);
  return s[base+(k>=0?k:block.length+index-start(players))];
}
function gather(s){
  const props={hunts:[],turrets:[],airs:[]};
  for(let seat=0;seat<players;seat++){
    if(!s[humans+seat])continue;
    const get=index=>peek(s,seat,index);
    if(get(25)>0)props.hunts.push({seat,data:[0,1].flatMap(k=>hunterFields.map(f=>get(start(players+k)+f)))});
    if(get(1354)>0)props.turrets.push({seat,data:[1355,1356,1357,1358].map(get)});
    if(get(1359)>0 || get(1362)>0)props.airs.push({seat,data:[1359,1360,1361,1362].map(get)});
  }
  return props;
}

export function createHost({sim,ptr,words,s,send}){
  const guests=new Map(); // relay id -> {seat, queue, ack, row, view, stamp}
  let steps=0;
  const marks=[]; // event count at each recent snapshot
  function seat(id,n){guests.set(id,{seat:n,queue:[],ack:0,seen:0,stamp:0,at:0,idle:0});}
  function drop(id){
    const g=guests.get(id);
    if(g){guests.delete(id);sim.rush_seat(ptr,words,g.seat,0);}
    return g?.seat;
  }
  function receive(id,bytes){
    const g=guests.get(id);
    if(!g || bytes.length<14)return;
    const r=reader(bytes,1);
    let seq=r.u32();
    const count=r.u8(),view=r.f32();
    const stamp=r.u16(),ping=r.u16();
    if(bytes.length!==14+count*11 || !Number.isFinite(view))return;
    if(seq+count-1>g.seen){g.stamp=stamp;g.at=clock();s[pings+g.seat]=ping;}
    for(let k=0;k<count;k++,seq++){
      const row=[r.u8()/127-1,r.u8()/127-1,r.f32(),r.f32()],buttons=r.u8(),use=0;
      for(let j=0;j<5;j++)row.push(buttons>>j&1);
      if(seq<=g.seen)continue;
      g.seen=seq;
      if(Number.isFinite(row[2]) && Math.abs(row[3])<1.6)
        g.queue.push({seq,row,view:view+k,use:buttons>>5});
    }
    // A burst after a stall is folded up rather than played back late.
    while(g.queue.length>9){
      const {row,use}=g.queue.shift(),next=g.queue[0];
      for(const j of [5,6])next.row[j]||=row[j];
      next.use||=use;
    }
  }
  function advance(row){
    const me=s[self];
    row.forEach((v,k)=>{s[inputs+me*rowSize+k]=v;});
    s[inputs+me*rowSize+9]=0;
    for(const g of guests.values()){
      const at=inputs+g.seat*rowSize,next=g.queue.shift();
      if(next){
        g.ack=next.seq;g.idle=0;
        next.row.forEach((v,k)=>{s[at+k]=v;});
        s[at+9]=Math.max(0,s[tickCount]-next.view);
        if(next.use)sim.rush_use(ptr,words,g.seat,next.use-1);
      }else{
        s[at+6]=0;
        // Someone who has gone quiet stands still instead of running on.
        if(++g.idle>30)for(const k of [0,1,4,5,7,8])s[at+k]=0;
      }
    }
    sim.rush_room(ptr,words,step);
    const props=gather(s);
    if(++steps%batch===0 && guests.size)send(snapshot(props));
    present(s,props,me);
  }
  function snapshot(props){
    const w=writer(16384);
    w.u8(2);w.u8(guests.size);w.u16(0);
    w.u32(s[tickCount]);
    for(const k of plain)w.f32(s[k]);
    for(let n=0;n<players;n++)for(const [f,scale] of fields)w.i16(s[start(n)+f]*scale);
    for(const [base,scale] of tallies)for(let n=0;n<players;n++)w.i16(s[base+n]*scale);
    for(let n=0;n<squad;n++)w.i16(s[virusHealth+n]);
    for(const list of [props.hunts,props.turrets,props.airs]){
      w.u8(list.length);
      for(const p of list){w.u8(p.seat);for(const v of p.data)w.f32(v);}
    }
    const count=s[impactCount];
    marks.push(count);
    if(marks.length>memory/batch)marks.shift();
    const fresh=Math.min(impactSlots,count-marks[0]);
    w.u32(count);w.u8(fresh);
    for(let c=count-fresh;c<count;c++){
      const e=impacts+c%impactSlots*8;
      w.u8(s[e]);w.u8(s[owners+c%impactSlots]);w.u8(s[e+6]);
      for(const k of [1,2,3])w.i16(s[e+k]*400);
      for(const k of [4,5])w.i16(s[e+k]*3e4);
      w.i16(s[e+7]*500);
    }
    w.patch(2,w.at-4);
    for(const [id,g] of guests){
      w.u8(id);w.u16(6+4*(own.length+block.length));
      // The echo leaves out the time it waited here.
      w.u32(g.ack);w.u16(g.stamp+(clock()-g.at)&0xffff);
      for(const f of own)w.f32(s[start(g.seat)+f]);
      for(const k of block)w.f32(peek(s,g.seat,k));
    }
    return w.done();
  }
  return {seat,drop,receive,advance,get size(){return guests.size;}};
}

export function createGuest({sim,ptr,words,s,send}){
  const inbox=[],pending=[],history=[],outgoing=[];
  let seq=0,play=0,ping=0,uses=[],latest=0,told=-1,heard=performance.now();
  function receive(bytes){inbox.push({bytes,at:clock()});heard=performance.now();}
  function read({bytes,at}){
    const me=s[self],mine=start(me),r=reader(bytes,1),length=r.u16(),tick=r.u32();
    if(tick<=latest)return false; // late or out of order; newer news repeats it
    const wasUp=s[mine+4]>0,round=s[9];
    for(const k of plain)s[k]=r.f32();
    const poses=new Float32Array(players*pose);
    for(let n=0;n<players;n++)fields.forEach(([f,scale],k)=>{
      const v=r.i16()/scale;
      if(k<pose){poses[n*pose+k]=v;return;}
      // My own shot is drawn from prediction, not from the echo.
      if(n===me && f>=13 && f<=15)return;
      s[start(n)+f]=v;
    });
    for(const [base,scale] of tallies)for(let n=0;n<players;n++)s[base+n]=r.i16()/scale;
    for(let n=0;n<squad;n++)s[virusHealth+n]=r.i16();
    const props={};
    for(const [name,size] of [['hunts',14],['turrets',4],['airs',4]])
      props[name]=Array.from({length:r.u8()},()=>({seat:r.u8(),data:Array.from({length:size},r.f32)}));
    const count=r.u32(),fresh=r.u8(),known=told<0?count:told;
    told=count;
    for(let c=count-fresh;c<count;c++){
      const kind=r.u8(),by=r.u8(),who=r.u8(),v=[r.i16()/400,r.i16()/400,r.i16()/400,r.i16()/3e4,r.i16()/3e4],force=r.i16()/500;
      if(c<known)continue;
      if(by===me && [hit.body,hit.head,hit.tissue,hit.acid].includes(kind) && s[1354]===0)continue;
      const slot=s[impactCount]%impactSlots,e=impacts+slot*8;
      s[e]=kind;for(let j=0;j<5;j++)s[e+1+j]=v[j];
      s[e+6]=who;s[e+7]=force;s[owners+slot]=by;s[impactCount]++;
    }
    r.seek(3+length);
    const ack=r.u32(),stamp=r.u16();
    if(ack)ping=at-stamp&0xffff;
    for(const f of own)s[mine+f]=r.f32();
    for(const k of block)s[k]=r.f32();
    s[low+me]=s[1350];
    present(s,props,me);
    while(pending.length && pending[0].seq<=ack)pending.shift();
    history.push({tick,poses});
    if(history.length>12)history.shift();
    latest=tick;
    // Back from the dead, or a new round: start from what the host says.
    const back=!wasUp && s[mine+4]>0;
    if(back || s[9]!==round){
      pending.length=0;
      s[mine+2]=poses[me*pose+2];s[mine+3]=poses[me*pose+3];
    }
    return back;
  }
  function place(){
    play=!play || Math.abs(latest-delay-play)>20?latest-delay:play+1+(latest-delay-play)*.04;
    let b=history.length-1;
    while(b>0 && history[b-1].tick>play)b--;
    const next=history[b],from=history[Math.max(0,b-1)],me=s[self];
    if(!next)return;
    const t=next===from?1:Math.max(0,Math.min(1.5,(play-from.tick)/(next.tick-from.tick)));
    for(let n=0;n<players;n++){
      if(n===me && s[start(n)+4]>0)continue;
      const i=start(n),j=n*pose,p=from.poses,q=next.poses;
      // A respawn is a jump, never a slide across the arena.
      const jump=(p[j]-q[j])**2+(p[j+1]-q[j+1])**2>9,k=jump?+(t>=1):t;
      const mix=o=>p[j+o]+(q[j+o]-p[j+o])*k;
      s[i]=mix(0);s[i+1]=mix(1);s[i+12]=mix(4);
      const x=mix(2),z=mix(3),length=Math.hypot(x,z) || 1;
      s[i+2]=x/length;s[i+3]=z/length;
    }
  }
  function apply(row){row.forEach((v,k)=>{s[inputs+s[self]*rowSize+k]=v;});}
  function advance(row){
    // Predict with exactly what the wire can carry.
    const round=v=>Math.round((Math.max(-1,Math.min(1,v))+1)*127);
    const [strafe,forward]=[round(row[0]),round(row[1])];
    row=[strafe/127-1,forward/127-1,Math.fround(row[2]),Math.fround(row[3]),...row.slice(4)];
    const use=uses.shift() ?? 0;
    let back=false;
    const news=inbox.length;
    while(inbox.length)back=read(inbox.shift()) || back;
    place();
    seq++;
    outgoing.push({strafe,forward,row,use});
    if(news){
      for(const old of pending){apply(old.row);sim.rush_ghost(ptr,words,step,1);}
    }
    pending.push({seq,row});
    if(pending.length>120)pending.shift();
    if(!back && latest){
      const head=s[1364];
      apply(row);sim.rush_ghost(ptr,words,step,0);
      s[1364]=head;
    }
    if(outgoing.length>repeat)outgoing.shift();
    if(seq%batch===0){
      const w=writer(128),n=outgoing.length;
      w.u8(2);w.u32(seq-n+1);w.u8(n);w.f32(play-n+1);w.u16(clock());w.u16(Math.min(999,ping));
      for(const o of outgoing){
        w.u8(o.strafe);w.u8(o.forward);w.f32(o.row[2]);w.f32(o.row[3]);
        w.u8(o.row.slice(4,9).reduce((a,v,j)=>a|(v?1<<j:0),0)|o.use<<5);
      }
      send(w.done());
    }
  }
  return {receive,advance,use(choice){uses.push(choice+1);},get ready(){return latest>0;},get silence(){return performance.now()-heard;}};
}
