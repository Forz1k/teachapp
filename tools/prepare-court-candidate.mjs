/* Generate an emulator-only RTDB config. Does not read credentials or call Firebase.
 * Run with a fresh temp directory and an explicit demo-* emulator project.
 * Never deploy the generated rules to a real project from this command. */
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {isAbsolute,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const courtZoneKeys=['0','1','2','3','4','5'];
export function withCourtCandidate(base){
 const copy=structuredClone(base),match=copy.rules?.publicTeams?.$uid?.$slug?.match;
 if(!match||match.court||match.$other?.['.validate']!==false)throw Error('Missing strict base match validation');
 const line={
  '.validate':"newData.hasChildren(["+courtZoneKeys.map(k=>"'"+k+"'").join(',')+"])",
  '$i':{'.validate':"$i.matches(/^[0-5]$/) && newData.isNumber() && newData.val() >= -1 && newData.val() <= 99 && newData.val() % 1 === 0"},
 };
 match.court={
  '.validate':"newData.hasChildren(['version','left','ours']) && newData.parent().child('status').val() === 'live'",
  version:{'.validate':'newData.val() === 1'},
  left:{'.validate':"newData.val() === 'ours' || newData.val() === 'theirs' || newData.val() === 'unknown'"},
  ours:line,
  theirs:structuredClone(line),
  '$other':{'.validate':false},
 };
 return copy;
}

export async function writeCourtCandidate(directory){
 if(!isAbsolute(directory))throw Error('Use an absolute, new temporary directory');
 const base=JSON.parse(await readFile(new URL('../firebase-portal.rules.json',import.meta.url),'utf8'));
 const config=JSON.parse(await readFile(new URL('../firebase.json',import.meta.url),'utf8'));
 await mkdir(directory,{recursive:true});
 const rulesName='court-candidate-emulator.rules.json',configName='court-candidate-emulator.json';
 await writeFile(join(directory,rulesName),JSON.stringify(withCourtCandidate(base),null,2)+'\n',{flag:'wx'});
 await writeFile(join(directory,configName),JSON.stringify({...config,database:{rules:rulesName}},null,2)+'\n',{flag:'wx'});
 return join(directory,configName);
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===pathToFileURL(fileURLToPath(import.meta.url)).href){
 const [dir,...rest]=process.argv.slice(2);if(!dir||rest.length)throw Error('Usage: node tools/prepare-court-candidate.mjs "$(mktemp -d)"');
 console.log(await writeCourtCandidate(dir));
}
