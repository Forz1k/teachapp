/* Coach-only keyboard bindings. Disabled until selected by the coach.
 * Stable physical codes let the same keys work on Russian and Latin layouts. */
export const liveShortcutLabels=Object.freeze({
 left:'Очко слева',right:'Очко справа',undo:'Отменить последнее событие',timeout:'Наш тайм-аут',history:'История матча'
});
export const defaultLiveShortcuts=Object.freeze({left:'KeyA',right:'KeyL',undo:'KeyZ',timeout:'KeyT',history:'KeyH'});
const actions=Object.keys(liveShortcutLabels);
export function validLiveShortcutCode(code){return typeof code==='string'&&/^(?:Key[A-Z]|Digit[0-9])$/.test(code);}
export function readLiveShortcuts(value){
 try{if(typeof value==='string')value=JSON.parse(value);}catch{value=null;}
 if(value?.enabled!==true&&value?.enabled!==false)return {enabled:false,bindings:{...defaultLiveShortcuts}};
 const bindings=value.bindings;
 if(!bindings||typeof bindings!=='object'||Array.isArray(bindings)||Object.keys(bindings).length!==actions.length||
  !actions.every(k=>Object.hasOwn(bindings,k)&&validLiveShortcutCode(bindings[k]))||new Set(Object.values(bindings)).size!==actions.length)return {enabled:false,bindings:{...defaultLiveShortcuts}};
 return {enabled:value.enabled,bindings:Object.fromEntries(actions.map(k=>[k,bindings[k]]))};
}
export function liveShortcutLabel(code){
 return validLiveShortcutCode(code)?code.replace(/^(Key|Digit)/,''):'—';
}
export function liveShortcutAction(event,config,{order,blocked=false}={}){
 if(!config?.enabled||blocked||!event||event.defaultPrevented||event.repeat||event.isComposing||
  event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return null;
 const target=event.target;
 if(target?.isContentEditable||target?.closest?.('input,textarea,select,[role="textbox"],[role="combobox"],[contenteditable]:not([contenteditable="false"])'))return null;
 const action=actions.find(k=>config.bindings?.[k]===event.code);
 if(!action)return null;
 if(action!=='left'&&action!=='right')return {action};
 if(!Array.isArray(order)||order.length!==2||!order.includes('ours')||!order.includes('theirs'))return null;
 return {action:'point',side:order[action==='left'?0:1]};
}
