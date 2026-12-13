import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {attachLocalRoster,squadRows,squadPage,courtSquads} from '../js/public-squads.js';
import {readPortal} from '../js/public-portal.js';

const game=()=>({id:'volley',startedAt:Date.now(),opponent:'Гости',status:'live',set:1,
 score:{ours:1,theirs:0},setsWon:{ours:0,theirs:0},serve:'ours',sets:[],events:[],
 court:{version:1,left:'ours',ours:[7,1,2,3,4,5],theirs:[7,8,9,10,11,12]},
 stats:[{side:'ours',number:7,points:1,ace:1,tip:0,attack:0,block:0}]});
test('Состав отделяет команды, анонимные номера и игроков вне площадки',()=>{
 const m=game();m.court.ours[0]=-1;
 const rows=squadRows(m,'ours');
 assert.equal(rows.length,6);assert.equal(rows.at(-1).zone,0);
 assert.equal(rows.at(-1).row.points,1);assert.equal(squadRows(m,'theirs')[0].row,undefined);
});
test('Фото, имя и произвольная ссылка не попадают в публичный профиль',()=>{
 const m=game();Object.assign(m.stats[0],{name:'PrivateName',photo:'https://private.invalid/photo'});
 const data=readPortal({schema:1,team:'Клуб',match:m,schedule:[],archive:[],updatedAt:Date.now()});
 const doc=new JSDOM('').window.document;
 assert.ok(data.match);assert.doesNotMatch(JSON.stringify(data.match),/PrivateName|private.invalid/);
 const cards=squadPage(doc,data.match,'Клуб');
 assert.ok(cards);assert.equal(cards.querySelectorAll('img').length,0);
});
test('Только опубликованная награда финала появляется рядом с номером',()=>{
 const doc=new JSDOM('').window.document,m=game();
 const awards=()=>squadPage(doc,m,'Клуб',{awardOnly:true});
 assert.equal(awards(),null);m.spotlight={kind:'mvp',ours:7,theirs:8};
 assert.equal(awards(),null);m.status='finished';
 assert.equal(awards().querySelectorAll('.awarded').length,2);
 delete m.spotlight;assert.equal(awards(),null);
});
test('Смена сторон, повторный снимок, замена и потеря связи',()=>{
 const doc=new JSDOM('<main></main>').window.document,host=doc.querySelector('main');
 const update=courtSquads(doc,host),match=game();
 const draw=(fresh=true)=>update({match,team:'Дом',fresh},match.court,false,null);
 draw();const first=host.querySelector('.serving');draw();assert.equal(host.querySelector('.serving'),first);
 match.court.left='theirs';match.court.ours[0]=14;draw();
 assert.equal(host.querySelector('[data-edge=left]').dataset.side,'theirs');
 assert.equal(host.querySelector('.serving').dataset.jersey,'14');
 draw(false);assert.equal(host.querySelector('.serving'),null);
});
test('Локальные портреты не следуют за номером в другой матч или в JSON',()=>{
 const doc=new JSDOM('').window.document,match=game();
 const person={name:'Пример',image:'data:image/webp;base64,AAAA'};
 attachLocalRoster(match,{ours:new Map([[7,person]])});
 const grid=squadPage(doc,match,'Клуб');
 assert.equal(grid.querySelectorAll('img').length,1);
 assert.equal(grid.querySelectorAll('[data-side=theirs] img').length,0);
 const copy=JSON.parse(JSON.stringify(match));
 assert.doesNotMatch(JSON.stringify(copy),/Пример|webp/);
 assert.equal(squadPage(doc,copy,'Клуб').querySelectorAll('img').length,0);
 attachLocalRoster(copy,{ours:new Map([[7,{image:'https://private.invalid/photo'}]])});
 assert.equal(squadPage(doc,copy,'Клуб').querySelectorAll('img').length,0);
});
