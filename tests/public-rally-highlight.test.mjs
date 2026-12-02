import test from 'node:test';
import assert from 'node:assert/strict';
import {rallyHighlight} from '../js/public-portal.js';
test('highlight only aces, blocks and explicitly clean kills',()=>{
 for(const [event,title] of [[{kind:'ace'},'Эйс!'],[{kind:'block'},'Блок!'],[{kind:'kill',cleanAttack:true},'Атака в чистое поле!'],[{kind:'kill'},null],[{kind:'tip'},null],[null,null]])assert.equal(rallyHighlight(event),title);
});
