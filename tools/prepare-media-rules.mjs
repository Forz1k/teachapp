/* Build a narrow RTDB rules update from an actual exported rules backup.
 * Does not contact Firebase, deploy, replace existing media, or change any other rule. */
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
export function prepareMediaRules(current,template){
 if(!current||!current.rules||typeof current.rules!=='object'||Array.isArray(current.rules)||!template?.rules?.publicMedia)throw Error('Expected exported Firebase rules object');
 if(current.rules['.read']!==false||current.rules['.write']!==false||!current.rules.publishers||!current.rules.publicTeams)throw Error('Unrecognized rules: inspect manually');
 if(Object.hasOwn(current.rules,'publicMedia')&&!isDeepStrictEqual(current.rules.publicMedia,template.rules.publicMedia))throw Error('publicMedia already exists with different rules; inspect manually');
 return {...current,rules:{...current.rules,publicMedia:structuredClone(template.rules.publicMedia)}};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [input,output]=process.argv.slice(2);
 if(!input||!output)throw Error('Usage: node tools/prepare-media-rules.mjs <exported-rules.json> <merged-rules.json>');
 const current=JSON.parse(readFileSync(input,'utf8').replace(/^\uFEFF/,'')),template=JSON.parse(readFileSync(new URL('../firebase-portal-v2.rules.json',import.meta.url),'utf8'));
 writeFileSync(output,JSON.stringify(prepareMediaRules(current,template),null,2)+'\n',{flag:'wx'});
 console.log('Prepared publicMedia-only rules update. Compare and deploy manually. Original untouched.');
}
