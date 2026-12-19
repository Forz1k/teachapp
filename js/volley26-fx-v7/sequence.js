// Locally packed motion layer for browsers without an H.264 decoder.
// Only the current frame and one pending decode occupy decoded memory.
export async function sequence(url,signal){
 const res=await fetch(url,{signal,credentials:'same-origin'})
 if(!res.ok)throw Error('Missing motion layer')
 const data=await res.arrayBuffer(),view=new DataView(data)
 const frames=[],n=view.getUint32(0,true)
 if(!n||n>150)throw Error('Invalid frame count')
 let off=4
 for(let j=0;j<n;j++){
  const size=view.getUint32(off,true);off+=4
  if(!size||off+size>data.byteLength)throw Error('Invalid image')
  frames.push([off,size]);off+=size
 }
 let frame,index=-1,pending
 async function seek(t){
  if(signal.aborted)return
  const i=Math.min(n-1,Math.max(0,Math.floor(t*15)))
  if(pending)await pending
  if(index===i||signal.aborted)return
  const [offset,length]=frames[i]
  pending=createImageBitmap(new Blob([new Uint8Array(data,offset,length)],{type:'image/jpeg'})).then(im=>{
   if(signal.aborted)return im.close()
   frame?.close();frame=im;index=i
  }).finally(()=>pending=null)
  return pending
 }
 signal.addEventListener('abort',()=>{frame?.close();frame=null},{once:true})
 await seek(0)
 return {seek,get frame(){return frame},advance(t){if(!pending)seek(t).catch(()=>{})}}
}
