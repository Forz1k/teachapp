/* Add only the reviewed optional Live Court wire rules. No network here. */
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {isAbsolute,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {reasons} from '../js/match-protocol.js';

const cap="root.child('publicPortalCapabilities').child('liveCourtV1').val() !== false";
const disabled={'.validate':false};
const field=expr=>({'.validate':expr});
const has=keys=>"newData.hasChildren(["+keys.map(k=>"'"+k+"'").join(',')+"])";
const enumeration=keys=>"newData.isString() && newData.val().matches(/^("+keys.join('|')+")$/)";
const integer=(min,max)=>"newData.isNumber() && newData.val() % 1 === 0 && newData.val() >= "+min+" && newData.val() <= "+max;
const status=key=>"newData.parent().child('status').val() === '"+key+"'";
const shape=(required,fields,extra='')=>({'.validate':has(required)+(extra?' && ('+extra+')':''),...fields,'$other':structuredClone(disabled)});
const side=()=>field(enumeration(['ours','theirs']));
const left=()=>field(enumeration(['ours','theirs','unknown']));
const lineup=()=>({'.validate':has(['0','1','2','3','4','5']),'$i':field("$i.matches(/^[0-5]$/) && "+integer(-1,99))});
const court=extra=>shape(['version','left','ours'],{version:field('newData.val() === 1'),left:left(),ours:lineup(),theirs:lineup()},extra);
const directional=()=>shape(['side','zone'],{side:side(),zone:field(integer(1,6))});
const score=()=>shape(['ours','theirs'],{ours:field(integer(0,999)),theirs:field(integer(0,999))});
const allowedTransition=['rally','sub','libero','changeEnds','courtFix','next','timeout','timeoutEnd'];
const momentGuard="$i.matches(/^[0-7]$/) && (newData.child('clean').val() === false || newData.child('kind').val() === 'kill') && "+
 "newData.child('after/ours').val() === newData.child('before/ours').val() + (newData.child('winner').val() === 'ours' ? 1 : 0) && "+
 "newData.child('after/theirs').val() === newData.child('before/theirs').val() + (newData.child('winner').val() === 'theirs' ? 1 : 0) && "+
 "(newData.child('kind').val() !== 'point' || (!newData.child('from').exists() && !newData.child('to').exists() && !newData.child('author').exists() && !newData.child('assist').exists() && !newData.child('number').exists())) && "+
 "(!newData.child('author').exists() || newData.child('author/side').val() === newData.child('actor').val()) && "+
 "(!newData.child('assist').exists() || newData.child('assist/side').val() === newData.child('actor').val()) && "+
 "(!newData.child('number').exists() || newData.child('author').exists())";
const moment=()=>shape(['seq','set','kind','actor','winner','history','serve','before','after','clean'],{
 seq:field(integer(1,5000)),set:field(integer(1,5)),kind:field(enumeration(Object.keys(reasons))),
 actor:side(),winner:side(),number:field(integer(0,99)),from:directional(),to:directional(),author:directional(),assist:directional(),
 history:court(),serve:side(),before:score(),after:score(),clean:field('newData.isBoolean()'),
},momentGuard);
const motion=()=>shape(['version','revision'],{
 version:field('newData.val() === 1'),revision:field(integer(0,Number.MAX_SAFE_INTEGER)),
 transition:field(enumeration(allowedTransition)),moments:{'$i':moment()},
},'('+status('live')+' || '+status('break')+') && '+cap);
const stable=v=>v&&typeof v==='object'?(Array.isArray(v)?'['+v.map(stable).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}'):JSON.stringify(v);
export function liveCourtRulePreview(){
 return {court:court(status('live')+' && '+cap),courtMotion:motion(),liveCourtV1:{'.read':true,'.write':false}};
}
export function prepareLiveCourtRules(current){
 const document=structuredClone(current),rules=document?.rules,portal=rules?.publicTeams?.$uid?.$slug,match=portal?.match;
 if(!match||rules['.read']!==false||rules['.write']!==false||match.$other?.['.validate']!==false||
  !String(portal['.write']).includes("child('publishers')"))throw Error('Missing strict base public match validation');
 const capability=rules.publicPortalCapabilities??{'.read':false,'.write':false};
 if(capability['.read']!==false||capability['.write']!==false)throw Error('Conflicting public capability access');
 const next=liveCourtRulePreview(),changes=[[match,'court',next.court],[match,'courtMotion',next.courtMotion],[capability,'liveCourtV1',next.liveCourtV1]];
 for(const [parent,key,value] of changes)if(Object.hasOwn(parent,key)&&stable(parent[key])!==stable(value))throw Error('Conflicting Live Court rule: '+key);
 const changed=changes.some(([parent,key])=>!Object.hasOwn(parent,key));
 for(const [parent,key,value] of changes)parent[key]=value;
 rules.publicPortalCapabilities=capability;
 return {changed,document};
}

async function generate(directory,baseName){
 if(!isAbsolute(directory)||!['firebase-portal.rules.json','firebase-portal-v2.rules.json'].includes(baseName))throw Error('Expected absolute temp directory and a known base schema');
 const base=JSON.parse(await readFile(new URL('../'+baseName,import.meta.url),'utf8'));
 const config=JSON.parse(await readFile(new URL('../firebase.json',import.meta.url),'utf8'));
 await mkdir(directory,{recursive:true});
 const rulesName='live-court-emulator.rules.json',configName='live-court-emulator.json';
 await writeFile(join(directory,rulesName),JSON.stringify(prepareLiveCourtRules(base).document,null,2)+'\n',{flag:'wx'});
 await writeFile(join(directory,configName),JSON.stringify({...config,database:{rules:rulesName}},null,2)+'\n',{flag:'wx'});
 return join(directory,configName);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [dir,base='firebase-portal.rules.json',...rest]=process.argv.slice(2);
 if(!dir||rest.length)throw Error('Usage: node tools/prepare-live-court-rules.mjs ABSOLUTE_NEW_EMULATOR_DIR [BASE]');
 console.log(await generate(dir,base));
}
