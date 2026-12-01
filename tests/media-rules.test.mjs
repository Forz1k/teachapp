import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepareMediaRules} from '../tools/prepare-media-rules.mjs';
const read=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url),'utf8'));
test('legacy default includes exactly the V2 publicMedia policy; rule preparation preserves everything else',()=>{
 const base=read('firebase-portal.rules.json'),v2=read('firebase-portal-v2.rules.json');
 assert.deepEqual(base.rules.publicMedia,v2.rules.publicMedia);
 const custom=structuredClone(base);delete custom.rules.publicMedia;custom.rules.privateCustom={'.read':false,'.write':false};const before=structuredClone(custom);
 const merged=prepareMediaRules(custom,v2);assert.deepEqual(custom,before);const without=structuredClone(merged);delete without.rules.publicMedia;assert.deepEqual(without,before);
 assert.deepEqual(prepareMediaRules(merged,v2),merged);
 assert.throws(()=>prepareMediaRules({...custom,rules:{...custom.rules,publicMedia:{'.read':true}}},v2),/already exists/);
 assert.throws(()=>prepareMediaRules({rules:{'.read':true,'.write':false,publishers:{},publicTeams:{}}},v2),/Unrecognized/);
});
