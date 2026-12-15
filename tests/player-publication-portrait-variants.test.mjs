import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareCoachPublicPortraits,publicRosterRows} from '../js/player-publication-client.js';

const variant=(width,value,size=12)=>({width,height:width*5/4,blob:new Blob([new Uint8Array(size).fill(value)],{type:'image/webp'})});
const decode=s=>Buffer.from(s,'base64')[0];

test('the coach sends the usual thumbnail plus the preferred separately framed 512px portrait',async()=>{
 const options={variants:[variant(96,1),variant(256,2),variant(512,3),variant(1024,4)],frames:{profile:variant(512,5)}};
 const a=await prepareCoachPublicPortraits(options);
 assert.deepEqual([decode(a.photo),decode(a.profilePhoto)],[2,5]);
 const b=await prepareCoachPublicPortraits({...options,frames:{profile:variant(512,6,224*1024+1)}});
 assert.deepEqual([decode(b.photo),decode(b.profilePhoto)],[2,3]);
});
test('missing or oversized variants keep the old thumbnail flow; originals are not sent',async()=>{
 const a=await prepareCoachPublicPortraits({variants:[variant(96,1),variant(256,2,96*1024+1),variant(512,3,224*1024+1),variant(1024,4)]});
 assert.deepEqual(Object.keys(a),['photo']);
 assert.equal(decode(a.photo),1);
 assert.deepEqual(await prepareCoachPublicPortraits({variants:[variant(512,3),variant(1024,4)]}),{});
 assert.deepEqual(await prepareCoachPublicPortraits(null),{});
});
test('roster never loads the larger image even if a profile-only field is supplied',()=>{
 const prefix='/api/player-publication/public-team-0001/public-player-01/portrait/1/';
 const row={number:1,name:'synthetic',photo:prefix+'public-thumb-0001',profilePhoto:prefix+'public-photo-0001'};
 assert.deepEqual(publicRosterRows({players:[row]}),[{number:1,name:'synthetic',photo:row.photo}]);
 assert.deepEqual(publicRosterRows({players:[{number:2,profilePhoto:row.profilePhoto}]}),[{number:2}]);
});
