import test from 'node:test';
import assert from 'node:assert/strict';
import {accountOverview} from '../js/account-overview.js';
import {liveReadiness} from '../js/public-publisher.js';

test('Local account overview distinguishes missing access, retained revisions and first setup',()=>{
 const checkpoints={school:{revision:7,endpoint:'SECRET_ENDPOINT'},coach:null};
 const unconfigured=accountOverview({checkpoints});
 assert.deepEqual(unconfigured.areas,[{area:'school',state:'disconnected',revision:7},{area:'coach',state:'unconfigured',revision:null}]);
 const bound=accountOverview({identity:'personal',identityEndpoint:'SECRET_ENDPOINT',scopes:['school','coach'],checkpoints});
 assert.deepEqual(bound.areas,[{area:'school',state:'configured',revision:7},{area:'coach',state:'setup',revision:null}]);
 assert.doesNotMatch(JSON.stringify(bound),/SECRET_ENDPOINT/);
 assert.equal(accountOverview({identity:'device',identityEndpoint:'SECRET_ENDPOINT',scopes:['school'],checkpoints,online:false}).areas[0].state,'offline');
 assert.equal(accountOverview({identity:'device',scopes:['school'],checkpoints,bindings:{school:'v3-pending'}}).areas[0].state,'blocked');
 assert.equal(accountOverview({identity:'invalid',checkpoints}).areas[0].state,'invalid');
 assert.equal(accountOverview({identity:'device',identityEndpoint:'OTHER',scopes:['school'],checkpoints}).areas[0].state,'mismatch');
});
test('Account overview never implies LIVE when only local portal credentials or remembered login exist',()=>{
 const data={owner:'PRIVATE_UID',slug:'private-slug',apiKey:'SECRET',enabled:true,rememberLogin:true};
 const portal=(info)=>accountOverview({portals:[{id:'a',name:'Team',info:{data,...info}}]}).portals[0];
 assert.deepEqual(portal({connected:false}),{id:'a',name:'Team',state:'remembered'});
 assert.equal(portal({connected:true,dirty:true}).state,'pending');
 assert.equal(portal({connected:true,conflict:true}).state,'blocked');
 assert.equal(portal({connected:true}).state,'connected');
 assert.doesNotMatch(JSON.stringify(portal({connected:true})),/PRIVATE_UID|private-slug|SECRET/);
});

test('Pre-match status never treats local settings, outstanding writes or another LIVE as readiness',()=>{
 const info={data:{enabled:true},connected:true};
 const server={exists:true,contentEqual:true};
 assert.equal(liveReadiness(info).state,'check');
 assert.equal(liveReadiness(info,server).ready,true);
 assert.equal(liveReadiness(info,server,false).state,'offline');
 assert.equal(liveReadiness({...info,connected:false},server).state,'auth');
 assert.equal(liveReadiness({...info,dirty:true},server).state,'pending');
 assert.equal(liveReadiness({...info,data:{enabled:true,pendingWrite:{}}},server).state,'pending');
 assert.equal(liveReadiness({...info,data:{enabled:true,publisherPaused:true}},server).state,'blocked');
 assert.equal(liveReadiness({...info,data:{enabled:true,activeId:'a'}},server).state,'active');
 assert.equal(liveReadiness(info,{...server,match:{status:'live'}}).state,'active');
 assert.equal(liveReadiness(info,{...server,match:{status:'break'}}).state,'active');
 assert.equal(liveReadiness(info,{...server,contentEqual:false}).state,'mismatch');
 assert.equal(liveReadiness(info,{...server,exists:false}).state,'mismatch');
 assert.equal(liveReadiness(info,{...server,pending:true}).state,'mismatch');
 assert.equal(liveReadiness({data:{enabled:false}},server).state,'disabled');
});
