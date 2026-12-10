/* Generate isolated Firebase emulator rules, never deployed by this tool. */
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {isAbsolute,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const authorization="auth != null && auth.uid === $uid && root.child('publishers').child(auth.uid).val() === true";
const marker="root.child('publicPortalCapabilities').child('archiveTournamentLinks').val() === true";
function bound(root,field){
 const portal=root+".child('publicTeams').child($uid).child($slug)";
 const phase=root+".child('archiveMigration').child($uid).child($slug).child('phase').val()";
 const key=field+".child('resultKey').val()";
 const legacy=root+".child('publicMatchArchive').child($uid).child($slug).child("+key+").child('id').val() === $id";
 const v3=root+".child('publicMatchArchiveV3').child($uid).child($slug).child($id).child('sortKey').val() === "+key;
 return "("+portal+".exists() && "+field+".child('resultKey').isString() && (("+phase+" === 'v3' && "+v3+") || (("+phase+" === null || "+phase+" === 'legacy' || "+phase+" === 'frozen') && "+legacy+")))";
}
export function archiveTournamentCandidateRules(base){
 const document=structuredClone(base),r=document.rules;
 if(r?.['.read']!==false||r?.['.write']!==false||!r.publicTeams||!r.publicMatchArchive||!r.publicMatchArchiveV3||
    !r.archiveMigration||Object.hasOwn(r,'publicMatchTournaments')||Object.hasOwn(r,'publicPortalCapabilities'))
  throw Error('Expected the unchanged, closed V2/V3 archive base rules');
 const nextRoot='newData.parent().parent().parent().parent()';
 const phase=root=>root+".child('archiveMigration').child($uid).child($slug).child('phase').val()";
 r.publicPortalCapabilities={'.read':false,'.write':false,archiveTournamentLinks:{'.read':true}};
 r.publicMatchTournaments={$uid:{$slug:{$id:{
  '.read':"("+authorization+") || ("+marker+" && "+bound('root','data')+")",
  '.write':"("+authorization+") && "+marker+" && "+phase('root')+" !== 'frozen' && "+phase(nextRoot)+" === "+phase('root')+" && (!newData.exists() || ("+bound('root','newData')+" && "+bound(nextRoot,'newData')+"))",
  '.validate':"$id.matches(/^[A-Za-z0-9_-]{1,100}$/) && !$id.matches(/^([Tt][Ee][Ss][Tt]|[Rr][Ee][Hh][Ee][Aa][Rr][Ss][Aa][Ll])[_-].*$/) && newData.hasChildren(['version','resultKey','tournament'])",
  version:{'.validate':'newData.val() === 1'},
  resultKey:{'.validate':"newData.isString() && newData.val().matches(/^[0-9]{16}_[A-Za-z0-9_-]{1,100}$/)"},
  tournament:{
   '.validate':"newData.hasChildren(['id','name'])",
   id:{'.validate':"newData.isString() && newData.val().matches(/^[A-Za-z0-9_-]{1,100}$/)"},
   name:{'.validate':"newData.isString() && newData.val().length <= 100 && newData.val().matches(/.*[^ ].*/) && newData.val().matches(/^[^\\x00-\\x1f\\x7f\\u202a-\\u202e\\u2066-\\u2069]+$/)"},
   '$other':{'.validate':false}
  },
  '$other':{'.validate':false}
 }}}};
 return document;
}
export async function writeArchiveTournamentCandidate(dir){
 if(!isAbsolute(dir))throw Error('Use an absolute, new temporary directory');
 const load=async path=>JSON.parse(await readFile(new URL('../'+path,import.meta.url),'utf8'));
 const base=await load('firebase-portal-v2.rules.json'), config=await load('firebase-archive-dev.json');
 await mkdir(dir,{recursive:true});
 const rules='archive-tournament-candidate.rules.json',name='archive-tournament-emulator.json';
 await writeFile(join(dir,rules),JSON.stringify(archiveTournamentCandidateRules(base),null,2)+'\n',{flag:'wx'});
 await writeFile(join(dir,name),JSON.stringify({...config,database:{rules}},null,2)+'\n',{flag:'wx'});
 return join(dir,name);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [dir,...rest]=process.argv.slice(2);
 if(!dir||rest.length)throw Error('Usage: node tools/prepare-archive-tournament-candidate.mjs "$(mktemp -d)"');
 console.log(await writeArchiveTournamentCandidate(dir));
}
