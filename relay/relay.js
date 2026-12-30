import {DurableObject} from 'cloudflare:workers';

// Text frames are the relay's own notices; binary frames belong to the game.
//   host  -> relay: [1][id or 0 for all][payload]
//                   [2][guests][shared length u16][shared]{[id][length u16][bytes]}
//   relay -> guest: [1][payload]  or  [2][shared length u16][shared][own bytes]
//   guest -> relay: [payload]     relay -> host: [id][payload]
const seats=15,limit=16384;
const home='https://bloodrush-seven.vercel.app';
const local=/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export default {
  fetch(request,env){
    const [,code,role]=new URL(request.url).pathname.split('/');
    if(request.headers.get('Upgrade')!=='websocket')return new Response('Bloodrush relay');
    const origin=request.headers.get('Origin') ?? '';
    if(origin!==home && !local.test(origin))return new Response('Forbidden',{status:403});
    if(!/^[A-Z2-9]{4}$/.test(code) || !['host','guest'].includes(role))return new Response('Not found',{status:404});
    return env.ROOMS.getByName(code).fetch(request);
  }
};

export class Room extends DurableObject {
  // Everything lives on the sockets, so the room can sleep while a lobby waits.
  fetch(request){
    const [client,server]=Object.values(new WebSocketPair());
    const reply=new Response(null,{status:101,webSocket:client});
    const [host]=this.ctx.getWebSockets('host'),guests=this.ctx.getWebSockets('guest');
    const refuse=(code,reason)=>{server.accept();server.close(code,reason);return reply;};
    if(request.url.endsWith('/host')){
      if(host)return refuse(4009,'taken');
      this.ctx.acceptWebSocket(server,['host']);
      server.send('{"ready":true}');
      return reply;
    }
    if(!host)return refuse(4004,'missing');
    const taken=new Set(guests.map(ws=>ws.deserializeAttachment()));
    let id=1;
    while(taken.has(id))id++;
    if(id>seats)return refuse(4003,'full');
    this.ctx.acceptWebSocket(server,['guest',String(id)]);
    server.serializeAttachment(id);
    server.send('{"ready":true}');
    host.send(JSON.stringify({join:id}));
    return reply;
  }
  webSocketMessage(ws,message){
    if(typeof message==='string')return;
    if(message.byteLength>limit){ws.close(1009,'too large');return;}
    const bytes=new Uint8Array(message),id=ws.deserializeAttachment();
    if(id){
      const out=new Uint8Array(bytes.length+1);
      out[0]=id;out.set(bytes,1);
      this.ctx.getWebSockets('host')[0]?.send(out);
      return;
    }
    if(bytes[0]===1){
      const out=new Uint8Array(bytes.length-1);
      out[0]=1;out.set(bytes.subarray(2),1);
      for(const guest of this.ctx.getWebSockets(bytes[1]?String(bytes[1]):'guest'))guest.send(out);
    }else if(bytes[0]===2){
      const view=new DataView(message),length=view.getUint16(2),end=4+length;
      for(let k=0,at=end;k<bytes[1];k++){
        const own=view.getUint16(at+1),out=new Uint8Array(3+length+own);
        out[0]=2;out.set(bytes.subarray(2,end),1);
        out.set(bytes.subarray(at+3,at+3+own),3+length);
        this.ctx.getWebSockets(String(bytes[at]))[0]?.send(out);
        at+=3+own;
      }
    }
  }
  webSocketClose(ws,code){
    this.gone(ws);
    ws.close(code===1000 || code>=3000?code:undefined);
  }
  webSocketError(ws){this.gone(ws);}
  gone(ws){
    const id=ws.deserializeAttachment();
    if(id)this.ctx.getWebSockets('host')[0]?.send(JSON.stringify({leave:id}));
    else for(const guest of this.ctx.getWebSockets('guest'))guest.close(4001,'host left');
  }
}
