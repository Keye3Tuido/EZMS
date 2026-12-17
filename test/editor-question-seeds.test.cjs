const test=require('node:test');
const assert=require('node:assert/strict');
const engine=require('../engine/index');
const seeds=require('../features/seed/codec')(engine.adj);
const makeLoader=require('../features/seed/position-loader');
const {makeMarkHistory}=require('../features/marking/model');
const {history:makeSelectionHistory}=require('../features/selection/model')(engine.adj);
const gameModel=require('../board/position-model')({engine,seeds,makeMarkHistory,makeSelectionHistory});

const legacyEnvelope=(compact,hidden=[],version=1)=>'MSQ.'+JSON.stringify([version,compact,hidden]);

test('create cells API and copy/export/import preserve opened and covered questions',()=>{
  const p=seeds.create(3,2,'120004');
  p.board.hidden=new Set([4,1]);
  const text=seeds.encode(p);
  assert.ok(text.startsWith('!~!'));
  const restored=seeds.decode(` ${text}\n`);
  assert.deepEqual(restored.board.hidden,new Set([1,4]));
  assert.deepEqual(restored.visible,p.visible);
  assert.deepEqual(restored.flags,[5]);
  assert.equal(seeds.encode(restored),text);
  assert.deepEqual(gameModel.copyPosition(gameModel.positionGame(p)).board.hidden,new Set([1,4]));
  assert.deepEqual(p.board.hidden,new Set([4,1]));
});

test('numeric ? is opened safe, with zero placeholder excluded from public clues',()=>{
  const p=seeds.numbers(3,1,1,'?1.');
  assert.deepEqual(p.visible,[0,1,-1]);
  assert.deepEqual(p.board.hidden,new Set([0]));
  assert.deepEqual(p.board.opening,[0,1]);
  assert.equal(engine.classify(p.board,p.visible).status,'complete');
  const restored=seeds.decode(seeds.encode(p));
  assert.deepEqual(restored,p);
  p.visible[0]=8; // Hidden storage is not a public digit, even when it is not the placeholder.
  assert.equal(seeds.decode(seeds.encode(p)).visible[0],0);
  assert.deepEqual(seeds.decode(seeds.encode(p)).board.hidden,new Set([0]));
});

test('numeric seeds also retain covered hidden cells and red marks',()=>{
  const p=seeds.numbers(4,1,1,'?1..',[],[[3,1,0]]);
  p.board.hidden.add(2);
  const restored=seeds.decode(seeds.encode(p));
  assert.deepEqual(restored,p);
  assert.equal(restored.visible[2],-1);
});

test('current seeds reject every legacy decode, bad headers and malformed compact payloads',()=>{
  for(const text of ['!','8#Ve','Z#&!#ktdfIF_HvWqUJ','MS3.m)',legacyEnvelope('!'),
    legacyEnvelope('!',[],0),legacyEnvelope('!',[],2),'MSQ.{}','MSQ.[1,"!"]',
    'MSQ.[1,"!",[],0]',legacyEnvelope(1),legacyEnvelope('!~'),legacyEnvelope('!',{}),
    '!~!','!~!!','!~!"!','!~!$!','!~!R!!','!~!$!~','!~!~~~~~~~~~~~~~']) {
    assert.throws(()=>seeds.decode(text),/无效/,text);
  }
});

test('binary hidden masks reject malformed, unsafe, out-of-range and flagged cells',()=>{
  const p=seeds.create(3,1,'104'), text=seeds.encode(p);
  assert.equal(text,'!~!%8!>'); // Three compact characters, then an empty mask.
  // Dense masks: 100 (mine), 001 (flag), 1000 (overflow); sparse masks:
  // missing index, duplicate index, descending indices, and out-of-range index.
  for(const mask of ['&','#','*','!','!##','!$#','!$','"','\\\\']) {
    assert.throws(()=>seeds.decode(text+mask),/无效/,mask);
  }
  for(const hidden of [new Set([0]),new Set([2]),new Set([-1]),new Set([3]),
    new Set([1.5]),new Set(['1']),new Set([null]),new Set([NaN]),[1]]) {
    assert.throws(()=>seeds.encode({...p,board:{...p.board,hidden}}),/无效/);
  }
  const safe={...p,board:{...p.board,hidden:new Set([1])}};
  assert.deepEqual(seeds.decode(seeds.encode(safe)).board.hidden,new Set([1]));
  assert.throws(()=>seeds.numbers(2,1,0,'?.',[0]),/无效/);
  assert.throws(()=>seeds.encode({...p,flags:[1,1]}),/无效/);
  assert.throws(()=>seeds.encode({...p,flags:[3]}),/无效/);
  assert.throws(()=>seeds.encode({...p,visible:[0,-1,-1],flags:[0]}),/无效/);
});

test('loader classifies and materializes questions without leaking placeholder zero',async()=>{
  const calls=[];
  const loader=makeLoader({
    ask:async(kind,{p,visible})=>{calls.push({kind,p,visible});return kind==='classify'?engine.classify(p,visible):engine.materialize(p,visible);},
    format:{coordinate:i=>String(i)},checkPositionMarks:()=>[],
    positionGame:gameModel.positionGame,restoreManualMarks:()=>({}),confirmationTargets:engine.confirmationTargets,
  });
  const p=seeds.numbers(3,1,1,'?1.',[2]);
  const game=await loader.prepareGame(p,{});
  assert.deepEqual(calls.map(c=>c.kind),['classify','materialize']);
  for(const call of calls) assert.deepEqual(call.p.hidden,new Set([0]));
  assert.deepEqual(game.board.hidden,new Set([0]));
  assert.deepEqual(game.p.hidden,new Set([0]));
  assert.deepEqual(game.visible,[0,1,-1]);
  assert.equal(game.board.clues[1],1);
  await loader.verifyDraftExport({...game,notes:{layers:{red:new Map()}}});
  assert.deepEqual(calls.at(-1).p.hidden,new Set([0]));
});

test('loader witness path retains hidden and rejects unsafe witness questions',async()=>{
  const loader=makeLoader({positionGame:p=>p});
  const p=seeds.numbers(3,1,1,'?1.');
  const witness=seeds.create(3,1,'001').board;
  assert.deepEqual((await loader.prepareGame(p,{},witness)).board.hidden,new Set([0]));
  await assert.rejects(loader.prepareGame(p,{},seeds.create(3,1,'100').board),/问号/);
});
