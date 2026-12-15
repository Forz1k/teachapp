/* Chrome 81 candidate only. Do not use this script in the modern build. */
import 'core-js/stable/array/at';
import 'core-js/stable/array/find-last';
import 'core-js/stable/array/find-last-index';
import 'core-js/stable/array/to-sorted';
import 'core-js/stable/array/to-reversed';
import 'core-js/stable/array/to-spliced';
import 'core-js/stable/array/with';
import 'core-js/stable/object/has-own';
import 'core-js/stable/string/replace-all';
import 'core-js/stable/promise/any';
import 'core-js/stable/structured-clone';
// Never emulate cryptographic randomness using Math.random or weaken secure contexts.
if(globalThis.isSecureContext&&globalThis.crypto&&typeof crypto.randomUUID!=='function'){
 Object.defineProperty(crypto,'randomUUID',{configurable:true,writable:true,value:function(){
  const bytes=new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20);
 }});
}
for(const type of [globalThis.Element,globalThis.DocumentFragment]){
 if(type&&!type.prototype.replaceChildren)Object.defineProperty(type.prototype,'replaceChildren',{configurable:true,writable:true,value:function(...nodes){
  const fragment=this.ownerDocument.createDocumentFragment();
  for(const node of nodes)fragment.append(node);
  while(this.firstChild)this.removeChild(this.firstChild);
  this.appendChild(fragment);
 }});
}
// Collect only capability flags, never tokens, user records or credentials.
if(typeof document!=='undefined'){
 const flags={secureContext:globalThis.isSecureContext===true,indexedDB:!!globalThis.indexedDB,subtle:!!globalThis.crypto?.subtle,randomUUID:typeof globalThis.crypto?.randomUUID==='function',serviceWorker:'serviceWorker' in navigator,webLocks:!!navigator.locks,structuredClone:typeof globalThis.structuredClone==='function',resizeObserver:typeof globalThis.ResizeObserver==='function'};
 console.info('[TeachApp Legacy] capability flags',flags);
}
