const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,format,positionSeeds,manualStepAction,checkPositionMarks,restoreManualMarks,makeMarkHistory,sampleBits,sampleSeed,reviewPosition,settings}=require('./helpers.cjs');

test('position seed preserves mine positions, open clues, flags and red marks, but omits both blue layers', () => {
  const position=positionSeeds.create(3,2,'124500');
  const red=new Map([[1,{symbol:'s',level:0}],[4,{symbol:'x',level:0}]]);
  const notes={layers:{red,blue:new Map([[2,{symbol:'\u028c',level:3}],[0,{symbol:'o',level:0}]]),archivedBlue:new Map([[4,{symbol:'x',level:0}]])}};
  const manual={marked:new Map([[4,'safe'],[0,'mine']])};
  const seed=positionSeeds.encode({...position,flags:new Set(position.flags),notes,manual});
  assert.equal(seed,positionSeeds.encode({...position,notes:{layers:{red}},manual}));
  const weighted={...manual,weights:new Map([[4,-2],[0,3]])};
  assert.equal(positionSeeds.encode({...position,notes,manual:weighted}),seed);
  const restored=positionSeeds.decode(`  ${seed}\n`);
  assert.ok(seed.startsWith('!~!'));
  assert.deepEqual(restored.board,position.board);
  assert.deepEqual(restored.visible,[-1,2,-1,-1,-1,-1]);
  assert.deepEqual(restored.flags,[2,3]);
  assert.deepEqual(restored.notes,[[[0,{symbol:'x',level:0}],[4,{symbol:'s',level:0}]],[]]);
  assert.equal(red.get(4).symbol,'x');
  assert.equal(positionSeeds.encode(restored),seed);
});


test('position marks distinguish contradictions from guesses, regardless of the hidden layout', () => {
  const red=[[0,{symbol:'x',level:0}],[1,{symbol:'s',level:0}],[4,{symbol:'s',level:0}]];
  const pos=positionSeeds.create(5,1,'21050');
  const draft=positionSeeds.decode(positionSeeds.encode({...pos,notes:[red]}));
  const numbers=positionSeeds.decode(positionSeeds.encode({
    ...positionSeeds.numbers(5,1,2,'1....',draft.flags),notes:[red],
  }));
  for(const {board,visible,flags,notes} of [draft,numbers]) {
    const {state}=engine.classify(board,visible);
    assert.deepEqual(state,['open','mine','either','either','either']);
    assert.deepEqual(checkPositionMarks(state,flags,notes[0]),[
      {cell:3,mark:'flag',conflict:false},
      {cell:1,mark:'slash',conflict:true},
      {cell:4,mark:'slash',conflict:false},
    ]);
  }
  const wrong=positionSeeds.create(3,1,'240');
  assert.deepEqual(checkPositionMarks(engine.classify(wrong.board,wrong.visible).state,wrong.flags,[]),[
    {cell:1,mark:'flag',conflict:true},
  ]);
});


test('restored confirmations retain their batch but do not duplicate open cells or flags', () => {
  const {board,visible}=positionSeeds.create(3,1,'210');
  const {state}=engine.classify(board,visible);
  const cross={symbol:'x',level:0}, slash={symbol:'/',level:0};
  const red=[[0,slash],[1,cross],[2,slash]];
  for(const flags of [new Set(),new Set([1])]) {
    const history=makeMarkHistory();
    history.layers.red=new Map(red);
    assert.deepEqual(checkPositionMarks(state,flags,history.layers.red),[]);
    const restored=restoreManualMarks(state,flags,engine.confirmationTargets,history);
    assert.equal(manualStepAction(restored),'commit');
    assert.deepEqual([...restored.marked],flags.size?[[2,'safe']]:[[1,'mine'],[2,'safe']]);
    assert.equal(history.layers.red.size,0);
  }
  const finished=positionSeeds.create(3,1,'252');
  const finishedState=engine.classify(finished.board,finished.visible).state;
  assert.deepEqual(checkPositionMarks(finishedState,finished.flags,red),[]);
  assert.deepEqual(checkPositionMarks(finishedState,finished.flags,[[1,slash]]),[
    {cell:1,mark:'slash',conflict:true},
  ]);
});


test('red strokes overwrite or erase in one undoable operation and clear overlapping blue marks', () => {
  const h=makeMarkHistory(), cross={symbol:'x',level:0}, slash={symbol:'/',level:0};
  h.edit('blue',[[0,cross],[1,cross],[4,cross]]);
  h.edit('red',[[1,slash]]);
  const draw=h.stroke('red',0,cross);
  [0,1,1,2].forEach(draw.visit); draw.finish();
  assert.deepEqual([...h.layers.red.values()],[cross,cross,cross]);
  const erase=h.stroke('red',0,cross);
  [0,1].forEach(erase.visit); erase.finish();
  assert.deepEqual([...h.layers.red],[[2,cross]]);
  h.undo(); assert.equal(h.layers.red.size,3);
  h.undo(); assert.deepEqual([...h.layers.red],[[1,slash]]);
  assert.deepEqual(h.layers.blue,new Map([[0,cross],[4,cross]]));
  h.redo(); h.clear('red');
  assert.equal(h.layers.red.size,0);
  h.undo(); assert.equal(h.layers.red.size,3);
  assert.deepEqual([...h.layers.blue],[[4,cross]]);
});


test('opening cells prunes all mark layers and both history stacks without losing other cells in a stroke', () => {
  const h=makeMarkHistory(), cross={symbol:'x',level:0}, slash={symbol:'/',level:0};
  h.edit('archivedBlue',[[1,slash],[2,slash]]);
  h.edit('blue',[[1,slash],[2,slash]]);
  const draw=h.stroke('red',1,cross);
  [1,3].forEach(draw.visit); draw.finish();
  h.undo();
  h.discardCells([1]);
  for(const layer of Object.values(h.layers)) assert.equal(layer.has(1),false);
  assert.equal(h.canUndo,true);
  h.redo();
  assert.deepEqual([...h.layers.red],[[3,cross]]);
  assert.deepEqual([...h.layers.blue],[[2,slash]]);
  assert.deepEqual([...h.layers.archivedBlue],[[2,slash]]);
  h.undo();
  for(const layer of Object.values(h.layers)) assert.equal(layer.has(1),false);
  h.undo(); h.undo();
  assert.equal(h.layers.red.size+h.layers.blue.size+h.layers.archivedBlue.size,0);
  assert.equal(h.canUndo,false);
  h.redo(); h.redo(); h.redo();
  assert.deepEqual([...h.layers.red],[[3,cross]]);
  assert.deepEqual([...h.layers.blue],[[2,slash]]);
  assert.deepEqual([...h.layers.archivedBlue],[[2,slash]]);
});


test('Base92 folds the dimensions and position type into a short header', () => {
  const mine=positionSeeds.create(8,8,sampleBits);
  assert.equal(positionSeeds.encode(mine),sampleSeed);
  assert.equal(sampleSeed.length,18+4);
  assert.deepEqual(positionSeeds.decode(sampleSeed),mine);
  const numeric=positionSeeds.numbers(3,2,1,'...1..',[0]);
  const text=positionSeeds.encode(numeric);
  assert.equal(text.length,6+4);
  assert.deepEqual(positionSeeds.decode(text),numeric);
  assert.equal(positionSeeds.encode(positionSeeds.create(1,1)).length,1+4);
});


test('position seeds only accept the new Base92 format', () => {
  for(const old of ['MS1.WzgsOCwiMTAwMDAwMDEwMjIxMTIyMDAyMjAwMjIwMTAwMDAwMDExMDEyMjEwMTEwMjIyMjAxMTAyMDAyMDExMDAxMTAwMSIsW10sW11d',
    'MS2.WzMsMiwxLCIuLi4xLi4iLFswXSxbXSxbXV0','MS3.m)""&!#ktdfIF_HvWqUJ','MS3.m)',
    '8#Ve~!%~!!$*f','8#Ve~!~!!$*f','MSQ.[1,"8#Ve",[]]']) {
    assert.throws(()=>positionSeeds.decode(old),/无效/);
  }
  const current='!~!&8#Ve';
  assert.equal(positionSeeds.encode(positionSeeds.decode(current)),current);
});


test('Base92 note records preserve every mark across radix boundaries', () => {
  const p=positionSeeds.create(92,1);
  const red=new Map(Array.from({length:92},(_,i)=>[i,{symbol:i%2?'s':'x',level:0}]));
  const position={...p,flags:new Set(),notes:{layers:{red,blue:new Map()}}};
  const text=positionSeeds.encode(position);
  const restored=positionSeeds.decode(text);
  assert.deepEqual(restored.notes[0],[...red]);
});


test('numeric Base92 seeds preserve public digits, flags and covered red notes, and omit blue notes', () => {
  const draft=positionSeeds.numbers(4,3,5,'.0123.45678.',[0,5]);
  const position={...draft,flags:new Set(draft.flags),notes:{layers:{red:new Map([[2,{symbol:'x',level:0}],[9,{symbol:'s',level:0}],[11,{symbol:'s',level:0}]]),blue:new Map([[3,{symbol:'x',level:2}],[10,{symbol:'/',level:99}]])}}};
  const seed=positionSeeds.encode(position);
  assert.equal(seed,positionSeeds.encode(positionSeeds.numbers(4,3,5,'.0123.45678.',[0,5],[[11,1,0]])));
  assert.match(seed,/~~/);
  assert.match(seed,/~!/);
  const restored=positionSeeds.decode(seed);
  assert.deepEqual(restored.visible,draft.visible);
  assert.deepEqual(restored.flags,draft.flags);
  assert.deepEqual(restored.notes,[[[11,{symbol:'s',level:0}]],[]]);
  assert.equal(positionSeeds.encode(restored),seed);
});


test('Base92 import drops hidden red marks from open cells without losing covered marks or flags', () => {
  const reported=positionSeeds.decode('!~!*F!#~~~!!');
  assert.deepEqual(reported.visible,[0,-1,1,-1,-1]);
  assert.deepEqual(reported.notes,[[],[]]);
  assert.equal(positionSeeds.encode(reported),positionSeeds.encode(positionSeeds.create(5,1,'20210')));

  for(const seed of ["!~!+@!%o~!!')","!~!,A!#Ng~!!')"]) {
    const p=positionSeeds.decode(seed);
    assert.deepEqual(p.visible,[1,-1,-1,0]);
    assert.deepEqual(p.flags,[1]);
    assert.deepEqual(p.notes,[[[2,{symbol:'s',level:0}]],[]]);
    assert.deepEqual(positionSeeds.decode(positionSeeds.encode(p)),p);
  }
});


test('compact Base92 seeds reject malformed headers, cells and field separators', () => {
  for(const bad of ['',null,'~','#','&','P!','&!','!%','!!','! $','!"','!\\','!~!','!~#','!~']) {
    assert.throws(()=>positionSeeds.decode(bad),/无效/);
  }
  let adjCalls=0;
  const guarded=require('../../features/seed/codec')(()=>{adjCalls++;return [];});
  const large=positionSeeds.encode(positionSeeds.create(257,256));
  assert.throws(()=>guarded.decode(large.slice(0,4)),/无效/);
  assert.equal(adjCalls,0); // Truncated compact payloads are rejected before board construction.
  assert.throws(()=>guarded.decode(large.slice(0,-1)),/无效/);
  assert.equal(adjCalls,1); // The compact board is decoded before the truncated hidden mask is rejected.
});


test('position seed rejects invalid dimensions, incompatible cell states and unsafe notes', () => {
  for(const args of [[0,2,''],[65536,65536,'0'],[2,2,'000'],[2,2,'3000'],[2,2,'6000']]) {
    assert.throws(()=>positionSeeds.create(...args),/无效/);
  }
  for(const red of [[[4,0,0]],[[1,0,0],[1,0,0]],[[1,'<b>',0]],[[1,7,1]],[[1,0,2]]]) {
    assert.throws(()=>positionSeeds.numbers(2,2,0,'....',[],red),/无效/);
  }
  for(const seed of ['*~!*','*~!$$','*~!~!!']) assert.throws(()=>positionSeeds.decode(seed),/无效/,seed);
});


test('large and single-cell positions round trip both seed formats without an encoded length limit', () => {
  for (const [w,h] of [[1,1],[28,25],[200,200],[257,256]]) {
    for (const draft of [positionSeeds.create(w,h),positionSeeds.numbers(w,h)]) {
      const text=positionSeeds.encode({...draft,flags:new Set(draft.flags),notes:undefined});
      if(w<=200) assert.ok(text.length<=10+4,`Blank seed too long: ${text.length}`);
      assert.deepEqual(positionSeeds.decode(text),draft);
    }
  }
  assert.equal(format.coordinate(25,28),'Z1');
  assert.equal(format.coordinate(26,28),'AA1');
  assert.equal(format.label([27,55],28,2),'AB列');
});


test('Base92 uses sparse records when only a few distant cells differ', () => {
  const bits='0'.repeat(39999)+'5', draft=positionSeeds.create(200,200,bits);
  const seed=positionSeeds.encode(draft);
  assert.ok(seed.length<20);
  assert.deepEqual(positionSeeds.decode(seed),draft);
});


test('number drafts round trip without a hidden layout and validate all public clues', () => {
  const draft=positionSeeds.numbers(3,2,1,'...1..',[0]);
  const text=positionSeeds.encode({...draft,flags:new Set(draft.flags),notes:undefined});
  assert.deepEqual(positionSeeds.decode(text),draft);
  assert.equal(draft.board.bombs.some(Boolean),false);
  const {board}=engine.publicBoard(draft.board,draft.visible);
  assert.equal(board.bombs.filter(Boolean).length,1);
  assert.deepEqual(engine.opening(board),draft.visible);
  const invalid=positionSeeds.numbers(3,2,1,'8.....');
  const noFlags=positionSeeds.encode(invalid);
  assert.deepEqual(positionSeeds.decode(noFlags),invalid);
  assert.equal(engine.publicBoard(invalid.board,invalid.visible).status,'invalid');
  assert.equal(engine.inspect(invalid.board,invalid.visible).status,'invalid');
});


test('global total yields a minimum technique proof and full replay for the imported board', () => {
  const {board,visible}=positionSeeds.decode(sampleSeed);
  assert.equal(board.mines,18);
  const hint=engine.hint(board,visible,[],[],{opening:true});
  assert.ok(hint.move.positionMinimum && hint.move.sources.includes(-1));
  assert.equal(hint.move.sources.length,11);
  const checked=engine.inspect(board,visible);
  assert.deepEqual([checked.status,checked.safe,checked.mines,checked.clues],['deducible',14,10,11]);
  const first=hint.move, confirmed=[...first.safe,...first.mines];
  assert.ok(first.safe.includes(26) && !first.safe.includes(29)); // C4, not F4
  const second=engine.hint(board,visible,[],[],{opening:true,excluded:confirmed}).move;
  const mirror=v=>v<0?v:v-v%8+7-v%8;
  assert.deepEqual(second.sources.slice().sort((a,b)=>a-b),first.sources.map(mirror).sort((a,b)=>a-b));
  assert.deepEqual(second.safe.filter(v=>!confirmed.includes(v)),[29]);
  assert.deepEqual(second.mines.filter(v=>!confirmed.includes(v)),[]);
  const fixed=engine.classify(board,visible).state.flatMap((s,i)=>['safe','mine'].includes(s)?[[i,s]]:[]);
  assert.equal(engine.hint(board,visible,[],[],{opening:true,confirmed:fixed}).status,'confirmed');
  const report=engine.verify(board,board,{certify:true,useTotal:true});
  assert.equal(report.status,'passed');
  assert.equal(report.steps,24);
});


test('staged hints substitute a confirmed safe square before counting clues', () => {
  const p={w:6,h:1,mines:2}, visible=[0,-1,-1,1,1,-1];
  const first=engine.hint(p,visible,[],[]).move;
  assert.deepEqual(first.safe,[1]);
  const next=engine.hint(p,visible,[],[],{confirmed:[[1,'safe']]}).move;
  assert.deepEqual(next.mines,[2]);
  assert.deepEqual(next.sources,[3]);
  assert.equal(visible[1],-1);
});


test('a selected target has its own minimum, recalculated after a red confirmation', () => {
  const {board,visible}=positionSeeds.create(5,1,'20210');
  const before=[...visible], target=3;
  assert.equal(engine.inspect(board,visible).clues,1);
  const selected=engine.hint(board,visible,[],[],{target});
  assert.equal(selected.clues,2);
  assert.deepEqual(selected.move.sources,[0,2]);
  assert.deepEqual(selected.move.safe,[1]);
  assert.deepEqual(selected.move.mines,[3]);
  const changed=engine.hint(board,visible,[],[],{target,confirmed:[[1,'safe']]});
  assert.equal(changed.clues,1);
  assert.deepEqual(changed.move.sources,[2]);
  assert.deepEqual(changed.move.safe,[]);
  assert.deepEqual(changed.move.mines,[3]);
  assert.equal(engine.hint(board,visible,[],[],{target,confirmed:[[3,'mine']]}).status,'confirmed');
  assert.deepEqual(visible,before);
});


test('target hints do not substitute an easier move for an unfixed square', () => {
  const {board,visible}=positionSeeds.create(7,1,'2021001');
  assert.equal(engine.inspect(board,visible).clues,1);
  const selected=engine.hint(board,visible,[],[],{target:5});
  assert.equal(selected.status,'target-unfixed');
  assert.equal(selected.clues,undefined);
  assert.equal(selected.move,null);
});


test('the screenshot needs only A4 to prove A5 is a mine after the other red marks', () => {
  const {board,visible,flags}=reviewPosition(5,5,'1221221020000122011210220');
  assert.equal(visible[15],1);
  const redMines=[0,3,6,13,17,18].map(v=>[v,'mine']);
  const redSafe=[7,9,10,11,12,16,21,24].map(v=>[v,'safe']);
  const confirmed=[...redMines,...redSafe];
  const {move}=engine.hint(board,visible,[],flags,{opening:true,confirmed});
  assert.deepEqual(move.sources,[15]);
  assert.deepEqual(move.row,{source:15,vs:[20],rhs:1});
  assert.deepEqual(move.mines,[20]);
  assert.deepEqual(move.safe,[]);
  const next=engine.inspect(board,visible,[],flags,{confirmed});
  assert.deepEqual([next.status,next.clues,next.safe,next.mines],['deducible',1,0,1]);

  const replay=engine.verify(board,board,{certify:true,confirmed,trace:true});
  assert.deepEqual([replay.status,replay.steps,replay.averageClues],['passed',1,1]);
  assert.deepEqual(replay.trace[0].commit,{safe:redSafe.map(([v])=>v),mines:[...redMines.map(([v])=>v),20]});

  confirmed.push([20,'mine']);
  const all=engine.verify(board,board,{certify:true,confirmed});
  assert.deepEqual([all.status,all.steps],['passed',0]);
  assert.deepEqual(engine.inspect(board,visible,[],flags,{confirmed}),{status:'confirmed',safe:0,mines:0});
  assert.deepEqual(visible,engine.opening(board));
  assert.equal(flags.length,0);
});


test('a known red cross subtracts a mine, but a flag or unchecked marking is not evidence', () => {
  const {board,visible}=reviewPosition(5,1,'12010');
  const known=[[0,'mine']];
  const {move}=engine.hint(board,visible,[],[],{confirmed:known});
  assert.deepEqual(move.row,{source:1,vs:[2],rhs:0});
  assert.deepEqual(move.safe,[2]);
  const baseline=engine.inspect(board,visible);
  assert.equal(baseline.status,'blocked');
  assert.deepEqual(engine.inspect(board,visible,[],[0]),baseline);
  assert.deepEqual(engine.inspect(board,visible,[],[],{confirmed:known}),baseline);
});


test('inspection uses a confirmed mine even when the square is flagged', () => {
  const p={w:4,h:2,mines:2}, visible=[-1,2,-1,1,-1,-1,2,-1], flags=[2,4,5];
  for(const opening of [true,false]) {
    const options={opening,confirmed:[[2,'mine']]};
    assert.deepEqual(engine.shortestHint(p,visible,[],flags,options).move.sources,[3]);
    const current=engine.inspect(p,visible,[],flags,options);
    assert.deepEqual([current.status,current.clues,current.safe,current.mines],['deducible',1,3,0]);
    assert.equal(engine.inspect(p,visible,[],flags,{opening}).clues,2);
    assert.equal(engine.inspect(p,visible,[],flags,{opening,confirmed:[[4,'mine']]}).clues,2);
  }
});


test('certification does not open a partial round or count it as a solved board', () => {
  const {board}=reviewPosition(6,5,'220122021201112012010010022001');
  const rounds=[];
  const report=engine.verify(board,board,{certify:true,trace:true,observeRound:(_visible,_flags,state)=>{
    rounds.push(new Map(state.flatMap((kind,v)=>kind==='safe' || kind==='mine' ? [[v,kind]] : [])));
  }});
  assert.equal(report.status,'stuck');
  // 每次开格都恰好确认了该轮开始时的全部目标，不会只开半轮。
  const commits=report.trace.filter(move=>move.commit).map(move=>move.commit);
  assert.ok(commits.length>=1);
  commits.forEach((commit,i)=>{
    const done=new Map([...commit.safe.map(v=>[v,'safe']),...commit.mines.map(v=>[v,'mine'])]);
    assert.deepEqual([...done].sort(),[...rounds[i]].sort());
  });
  // 卡住发生在轮与轮之间：最后一轮没有任何已确认的格。
  const last=report.trace.findLastIndex(move=>move.commit);
  assert.equal(last,report.trace.length-1);
  const opened=engine.opening(board).filter(v=>v>=0).length;
  assert.equal(report.opened,opened+commits.flatMap(commit=>commit.safe).length);
});


test('withdrawn proven flags return to the pending round and receive a new red mark', () => {
  const {board}=reviewPosition(4,4,'2010210020002100');
  const initial=engine.verify(board,board,{certify:true,trace:true});
  const round=initial.trace.find(move=>move.commit).commit;
  const visible=engine.opening(board), flags=new Set(round.mines.filter(v=>v!==5));
  for(const v of round.safe) visible[v]=board.clues[v];
  const next=engine.verify(board,board,{visible,marks:round.mines,flags,certify:true,trace:true});
  assert.equal(next.status,'passed');
  assert.ok(next.trace.some(move=>move.mines.includes(5)));
  assert.ok(next.trace.some(move=>move.commit?.mines.includes(5)));
});


test('an imported mine flag does not prevent the next staged hint or serve as evidence', () => {
  const {board,visible,flags}=reviewPosition(4,4,'2520100102022100');
  const first=engine.hint(board,visible,[],flags,{opening:true});
  assert.deepEqual(first.move.safe,[6,10,14]);
  const confirmed=[...first.move.safe.map(v=>[v,'safe']),...first.move.mines.map(v=>[v,'mine'])];
  const second=engine.hint(board,visible,[],flags,{opening:true,confirmed});
  assert.ok(second.move.safe.length || second.move.mines.some(v=>!flags.includes(v)));
  assert.equal(engine.verify(board,board,{flags,certify:true}).status,'passed');
});


test('a pure mine first step can be inspected and certified with array flags', () => {
  const {board,visible,flags}=reviewPosition(4,4,'2120120000021100');
  const first=engine.hint(board,visible,[],flags,{opening:true}).move;
  assert.deepEqual(first.safe,[]);
  assert.deepEqual(first.mines,[1,4]);
  assert.equal(engine.inspect(board,visible,[],flags).status,'deducible');
  assert.equal(engine.verify(board,board,{flags,certify:true}).status,'passed');
});


test('expansion only discloses the fewest new clues on a blocked, feasible position', () => {
  const {board,visible}=positionSeeds.create(3,2,'100000');
  assert.equal(engine.inspect(board,visible).status,'blocked');
  const result=engine.expand(board,visible);
  assert.equal(result.status,'expanded');
  assert.equal(result.cells.length,1);
  assert.equal(result.visible.filter(n=>n>=0).length,1);
  assert.ok(result.cells.every(i=>!board.bombs[i]&&result.visible[i]===board.clues[i]));
  assert.equal(engine.inspect(board,result.visible).status,'deducible');
  assert.equal(engine.expand(board,result.visible).status,'not-blocked');
  assert.equal(engine.expand(board,visible,[],0).status,'budget');
});


test('expansion minimizes actual disclosures when opening a zero can reveal many cells', () => {
  const {board,visible}=positionSeeds.create(4,3,'112000000000');
  assert.equal(engine.inspect(board,visible).status,'blocked');
  assert.equal(engine.reveal(board,visible.slice(),3),9);
  const result=engine.expand(board,visible);
  assert.equal(result.status,'expanded');
  assert.equal(result.cells.length,1);
  assert.equal(result.visible.filter((n,i)=>n>=0&&visible[i]<0).length,1);
  assert.equal(engine.inspect(board,result.visible).status,'deducible');
});


test('position verification accepts all-covered drafts and rejects a stuck route', () => {
  const verify=bits=>{
    const {board}=positionSeeds.create(3,2,bits);
    return engine.verify(board,board,{certify:true,allowEmpty:true,measureDifficulty:false});
  };
  assert.equal(verify('000000').status,'passed');
  assert.equal(verify('500000').status,'stuck');
  const report=verify('500200');
  assert.equal(report.status,'passed');
  assert.ok(report.steps>0);
});


test('opening givens are safe and zero clues automatically reveal adjacent cells', () => {
  const p = settings(7,5,6);
  const board = engine.candidate(p,0);
  const safe = board.bombs.flatMap((mine,i) => mine ? [] : [i]);
  const far = safe.find(i => i !== board.first && !board.ns[board.first].includes(i));
  board.opening = [board.first,far];
  const visible = engine.opening(board);
  assert.equal(board.clues[board.first],0);
  assert.ok(board.ns[board.first].every(i=>visible[i]>=0));
  assert.ok(visible[far]>=0);
  assert.equal(visible[far],board.clues[far]);
  assert.throws(() => engine.opening({...board,opening:[board.bombs.indexOf(true)]}),/Invalid opening/);
});
