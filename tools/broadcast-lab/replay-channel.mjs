// Bounded ordered WebRTC data channel for private replay clips.
export function createReplayReceiver({onReplay=()=>{},onCancel=()=>{},clock=Date.now,maxBytes=8*1024*1024}={}){
  let pending=null,shown=null;
  const validId=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
  const cancel=()=>{pending=null;if(shown){const id=shown;shown=null;onCancel(id);}};
  function accept(data){
    if(pending&&clock()>=pending.deadline)pending=null;
    if(typeof data==='string'){
      if(data.length>4096)return false;
      let m;try{m=JSON.parse(data);}catch{return false;}
      if(!m||!validId(m.id))return false;
      if(m.type==='cancel'){if(pending?.id===m.id)pending=null;if(shown===m.id){shown=null;onCancel(m.id);}return true;}
      if(m.type==='start'){
        if(!Array.isArray(m.clips)||!m.clips.length||m.clips.length>8)return false;
        let bytes=0,duration=0;
        for(const c of m.clips){
          if(!c||!Number.isSafeInteger(c.size)||c.size<1||!['video/mp4','video/webm'].includes(c.mime)||!Number.isFinite(c.fromMs)||!Number.isFinite(c.toMs)||c.fromMs<0||c.toMs<=c.fromMs||c.toMs>15000)return false;
          bytes+=c.size;duration+=c.toMs-c.fromMs;
        }
        if(bytes>maxBytes||duration>15000)return false;
        cancel();pending={id:m.id,clips:m.clips,index:0,offset:0,parts:[],completed:[],deadline:clock()+15000};return true;
      }
      if(m.type==='end'){
        if(!pending||pending.id!==m.id||pending.index!==pending.clips.length)return false;
        const {id,completed}=pending;pending=null;shown=id;onReplay({id,clips:completed});return true;
      }
      return false;
    }
    if(!pending||!(data instanceof ArrayBuffer)||data.byteLength<1||data.byteLength>16384)return false;
    const c=pending.clips[pending.index];
    if(!c||pending.offset+data.byteLength>c.size){pending=null;return false;}
    pending.parts.push(data);pending.offset+=data.byteLength;
    if(pending.offset===c.size){
      pending.completed.push({blob:new Blob(pending.parts,{type:c.mime}),fromMs:c.fromMs,toMs:c.toMs});
      pending.index++;pending.offset=0;pending.parts=[];
    }
    return true;
  }
  function finish(id){if(shown===id)shown=null;}
  return {accept,cancel,finish};
}
export async function sendReplay({channel,id,clips,isCurrent=()=>true,clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
  if(!/^[a-f0-9]{32}$/.test(id??'')||!Array.isArray(clips)||!clips.length||clips.length>8)throw new Error('Invalid replay');
  const meta=clips.map(c=>({size:c.blob.size,mime:c.blob.type.split(';')[0],fromMs:c.fromMs,toMs:c.toMs}));
  if(meta.some(c=>!['video/mp4','video/webm'].includes(c.mime)||!Number.isSafeInteger(c.size)||c.size<1||!Number.isFinite(c.fromMs)||!Number.isFinite(c.toMs)||c.fromMs<0||c.toMs<=c.fromMs||c.toMs>15000)||meta.reduce((a,c)=>a+c.size,0)>8*1024*1024||meta.reduce((a,c)=>a+c.toMs-c.fromMs,0)>15000)throw new Error('Replay exceeds limits');
  const deadline=clock()+12000;
  function check(){if(channel.readyState!=='open'||!isCurrent()||clock()>=deadline)throw new Error('Replay cancelled');}
  async function ready(){check();while(channel.bufferedAmount>262144){await sleep(25);check();}}
  try{
    await ready();channel.send(JSON.stringify({type:'start',id,clips:meta}));
    for(const c of clips)for(let i=0;i<c.blob.size;i+=16384){
      await ready();const bytes=await c.blob.slice(i,i+16384).arrayBuffer();check();channel.send(bytes);
    }
    await ready();channel.send(JSON.stringify({type:'end',id}));
  }catch(e){try{if(channel.readyState==='open')channel.send(JSON.stringify({type:'cancel',id}));}catch{}throw e;}
}
