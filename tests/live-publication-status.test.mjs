import test from 'node:test';
import assert from 'node:assert/strict';
import {livePublicationStatus} from '../js/public-publisher.js';
const now=1000000, info={connected:true,conflict:false,running:false,dirty:false,data:{enabled:true,publisherPaused:false,activeId:'live1',pendingWrite:null,confirmedAt:now}};
test('LIVE requires the current match and a recent server acknowledgement',()=>{
 const state=(extra={},data={})=>livePublicationStatus({...info,...extra,data:{...info.data,...data}},'live1',now).state;
 assert.equal(state(),'confirmed');
 assert.equal(state({connected:false}),'auth');
 assert.equal(state({}, {enabled:false}),'local');
 assert.equal(state({}, {activeId:'other'}),'local');
 assert.equal(state({conflict:true}),'blocked');
 assert.equal(state({}, {publisherPaused:true}),'blocked');
 assert.equal(state({running:true}),'pending');
 assert.equal(state({dirty:true}),'pending');
 assert.equal(state({}, {pendingWrite:{}}),'pending');
 assert.equal(state({}, {confirmedAt:null}),'pending');
 assert.equal(state({}, {confirmedAt:now-90001}),'pending');
 assert.equal(state({}, {confirmedAt:now+1}),'pending');
});
