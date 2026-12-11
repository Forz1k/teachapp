/* Generate an emulator-only RTDB config. Does not read credentials or call Firebase.
 * Use an explicit demo-* emulator project. Never deploy from this command. */
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {isAbsolute,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const guard=" && (!newData.child('preMatch').exists() || (newData.child('match').child('status').val() !== 'live' && newData.child('match').child('status').val() !== 'break'))";
const candidate=()=>({
 '.validate':"newData.hasChildren(['state','opponent','expiresAt'])",
 state:{'.validate':"newData.val() === 'toss' || newData.val() === 'ready'"},
 opponent:{'.validate':"newData.isString() && newData.val().length > 0 && newData.val().length <= 100"},
 expiresAt:{'.validate':"newData.isNumber() && newData.val() % 1 === 0 && newData.val() > now && newData.val() <= now + 7200000"},
 scheduledId:{'.validate':"newData.isString() && newData.val().matches(/^[A-Za-z0-9_-]{1,100}$/)"},
 '$other':{'.validate':false},
});
const stable=x=>Array.isArray(x)?'['+x.map(stable).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);

export function preparePreMatchRules(current){
 const document=structuredClone(current),portal=document.rules?.publicTeams?.$uid?.$slug;
 if(!portal||typeof portal['.validate']!=='string'||portal.$other?.['.validate']!==false)throw Error('Missing strict base public team validation');
 const validation=portal['.validate'],contains=validation.includes('preMatch');
 if(Object.hasOwn(portal,'preMatch')||contains){
  const inner=validation.startsWith('(')&&validation.endsWith(')'+guard)?validation.slice(1,-guard.length-1):'';
  if(!inner||inner.includes('preMatch')||stable(portal.preMatch)!==stable(candidate()))throw Error('Conflicting preMatch rules; no changes prepared');
  return {changed:false,document};
 }
 portal['.validate']='('+validation+')'+guard;
 portal.preMatch=candidate();
 return {changed:true,document};
}
export function withPreMatchCandidate(base){return preparePreMatchRules(base).document;}

// The same boolean the production write rule checks, visible to its owner
// only. This additive contract is generated exclusively into emulator rules.
export function withPublisherSelfReadCandidate(base){
 const document=structuredClone(base),publishers=document.rules?.publishers;
 if(publishers?.['.read']!==false||publishers?.['.write']!==false||Object.keys(publishers).some(k=>!['.read','.write','$uid'].includes(k))||
   (Object.hasOwn(publishers,'$uid')&&(Object.keys(publishers.$uid??{}).length!==1||publishers.$uid?.['.read']!=='auth != null && auth.uid === $uid')))
  throw Error('Expected a closed map with at most the reviewed self-read grant');
 publishers.$uid={'.read':'auth != null && auth.uid === $uid'};
 return document;
}

// The marker is created by the emulator harness, never by a coach. The
// old rules remain untouched. Preserve this reader/validator in any rollout
// while an existing snapshot contains the optional field.
export function withScheduleCompetitionCandidate(base){
 const document=structuredClone(base),rules=document.rules,fixture=rules?.publicTeams?.$uid?.$slug?.schedule?.$i;
 if(!fixture||fixture.$other?.['.validate']!==false||fixture.competition||rules.publicPortalCapabilities)throw Error('Missing strict schedule rules');
 rules.publicPortalCapabilities={'.read':false,'.write':false,scheduleCompetition:{'.read':true}};
 fixture.competition={'.validate':"newData.isString() && newData.val().length > 0 && newData.val().length <= 100"};
 return document;
}

export async function writePreMatchCandidate(directory){
 if(!isAbsolute(directory))throw Error('Use an absolute, new temporary directory');
 const base=JSON.parse(await readFile(new URL('../firebase-portal.rules.json',import.meta.url),'utf8'));
 const config=JSON.parse(await readFile(new URL('../firebase.json',import.meta.url),'utf8'));
 await mkdir(directory,{recursive:true});
 const rulesName='prematch-candidate-emulator.rules.json',configName='prematch-candidate-emulator.json';
 await writeFile(join(directory,rulesName),JSON.stringify(withScheduleCompetitionCandidate(withPublisherSelfReadCandidate(withPreMatchCandidate(base))),null,2)+'\n',{flag:'wx'});
 await writeFile(join(directory,configName),JSON.stringify({...config,database:{rules:rulesName}},null,2)+'\n',{flag:'wx'});
 return join(directory,configName);
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===pathToFileURL(fileURLToPath(import.meta.url)).href){
 const [dir,...rest]=process.argv.slice(2);if(!dir||rest.length)throw Error('Usage: node tools/prepare-prematch-candidate.mjs "$(mktemp -d)"');
 console.log(await writePreMatchCandidate(dir));
}
