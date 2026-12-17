// Ephemeral private signaling state; loss of process requires a fresh session.
export function createSignalState({ttlMs=600000}={}){
  if(!Number.isSafeInteger(ttlMs)||ttlMs<1000||ttlMs>9000000)throw new RangeError('Invalid private session TTL');
  let state=null;
  function apply({role,action,body,now}){
    if(!['camera','viewer','scorer'].includes(role))return {status:403};
    if(!Number.isSafeInteger(now)||now<0)return {status:400};
    if(state&&now>=state.expires)state=null;
    if(action==='read'){
      if(!state)return {status:200,data:{state:'idle'}};
      const ours=state.events.filter(e=>e.side==='ours').length;
      return {status:200,data:{state:'open',id:state.id,expires:state.expires,serverNow:now,revision:state.revision,score:{ours,theirs:state.events.length-ours},offer:role==='viewer'?state.offer:undefined,answer:role==='camera'?state.answer:undefined,events:role==='camera'?state.events.map(e=>({...e})):undefined}};
    }
    if(action==='close'){
      if(role!=='camera'||!state||body?.id!==state.id)return {status:409};
      state=null;return {status:200,data:{state:'idle'}};
    }
    function sdp(value,type){
      if(typeof value!=='string'||value.length>65536)return false;
      try{const x=JSON.parse(value);return x?.type===type&&typeof x.sdp==='string'&&x.sdp.startsWith('v=0')&&x.sdp.length<=60000;}catch{return false;}
    }
    if(action==='offer'){
      if(role!=='camera')return {status:403};
      if(state)return {status:409};
      if(!/^[a-f0-9]{32}$/.test(body?.id??'')||!sdp(body?.signal,'offer'))return {status:400};
      state={id:body.id,offer:body.signal,answer:null,expires:now+ttlMs,revision:0,events:[]};return {status:201,data:{id:state.id,expires:state.expires}};
    }
    if(action==='answer'){
      if(role!=='viewer')return {status:403};
      if(!state||body?.id!==state.id||state.answer!==null)return {status:409};
      if(!sdp(body?.signal,'answer'))return {status:400};
      state.answer=body.signal;return {status:200,data:{id:state.id}};
    }
    if(action==='event'){
      if(role!=='scorer')return {status:403};
      if(!state||body?.id!==state.id||body?.revision!==state.revision)return {status:409};
      if(!['ace','block','kill','other','undo'].includes(body.kind)||state.revision>=2000)return {status:400};
      if(body.kind==='undo'){
        if(!state.events.length)return {status:409};
        state.events.pop();
      }else{
        if(state.events.length>=500)return {status:409};
        const kind=body.kind;
        state.events.push({eventId:state.revision+1,type:'rally',at:new Date(now).toISOString(),side:kind==='other'?'theirs':'ours',kind:kind==='other'?'point':kind,...(kind==='kill'?{ending:'clean'}:{})});
      }
      state.revision++;
      const ours=state.events.filter(e=>e.side==='ours').length;
      return {status:200,data:{id:state.id,revision:state.revision,score:{ours,theirs:state.events.length-ours}}};
    }
    return {status:400};
  }
  return {apply};
}
