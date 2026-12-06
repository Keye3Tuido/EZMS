const assert=require('node:assert/strict');
const test=require('node:test');
const engine=require('../engine/index');
const seeds=require('../features/seed/codec')(engine.adj);
const {makeMarkHistory,makeManualBatch}=require('../features/marking/model');
const {history:makeSelectionHistory}=require('../features/selection/model')(engine.adj);
const gameModel=require('../board/position-model')({engine,seeds,makeMarkHistory,makeSelectionHistory});
const makeEditorModel=require('../features/editor/model');

test('回合提交准备保持原旗标和确认状态，应用开格后才更新棋盘',()=>{
  const game=gameModel.positionGame(seeds.create(3,2,'100000'));
  game.flags.add(1);
  game.manual=makeManualBatch(['mine','safe','both','both','both','both'],game.flags,engine.confirmationTargets,game.notes);
  game.manual.recordStep([1],[0]);
  const {safe,mines,proven,flags}=gameModel.prepareCommit(game);
  assert.deepEqual(safe,[1]);
  assert.deepEqual(mines,[0]);
  assert.deepEqual(proven,new Set([0]));
  assert.deepEqual(flags,new Set([0]));
  assert.deepEqual(game.flags,new Set([1]));
  assert.equal(game.opened,0);
  gameModel.applyAdvance(game,{board:game.board,visible:[-1,1,-1,-1,-1,-1],opened:1});
  gameModel.discardOpenedMarks(game,safe);
  gameModel.resetConfirmation(game);
  assert.equal(game.opened,1);
  assert.equal(game.manual,null);
  assert.deepEqual(game.flags,new Set());
});

test('载入旧笔记时保留层号并转换为共用符号',()=>{
  const position=seeds.create(3,2,'100000');
  position.notes[1]=['v','ʌ','e','//'].map((symbol,cell)=>[cell,{symbol,level:cell+2}]);
  const game=gameModel.positionGame(position);
  const expected=['x','o','s','/'].map((symbol,cell)=>[cell,{symbol,level:cell+2}]);
  assert.deepEqual([...game.notes.layers.blue],expected);
  assert.deepEqual(gameModel.copyPosition(game).notes[1],expected);
});

test('数字草稿调整尺寸时重映射数字和标记，原棋局保留',()=>{
  const editor=makeEditorModel({engine,seeds,gameModel});
  const game=gameModel.positionGame(seeds.numbers(3,2,2,'.1..2.',[3]));
  game.notes.edit('blue',[[5,{symbol:'x',level:0}]]);
  editor.parkedGame=gameModel.positionGame(seeds.create(3,2));
  editor.draft=game;
  const resized=gameModel.positionGame(editor.resize(game,{w:4,h:2},false));
  assert.deepEqual(resized.visible,[-1,1,-1,-1,-1,2,-1,-1]);
  assert.deepEqual(resized.flags,new Set([4]));
  assert.equal(resized.notes.layers.blue.get(6).symbol,'x');
  assert.equal(editor.setMineCount(resized,9),false);
  assert.equal(resized.board.mines,2);
  assert.equal(editor.setMineCount(resized,3),true);
  assert.equal(resized.p.mines,3);
  assert.equal(editor.parkedGame.board.w,3);
  assert.equal(editor.draft,game);
});

test('游戏加红标、清除同格的蓝绿标和确认进度一起撤销重做',()=>{
  const notes=makeMarkHistory();
  const green={symbol:'o',level:0}, blue={symbol:'/',level:4};
  notes.edit('archivedBlue',[[0,green],[1,green]]);
  notes.edit('blue',[[0,blue],[1,blue]]);
  const batch=makeManualBatch(['mine','safe'],new Set(),engine.confirmationTargets,notes);
  assert.equal(batch.record([0],'safe').wrong,0);
  assert.deepEqual(notes.layers.blue.get(0),blue);
  assert.deepEqual(notes.layers.archivedBlue.get(0),green);

  batch.record([0],'mine');
  assert.deepEqual([...batch.marked],[[0,'mine']]);
  assert.deepEqual([...notes.layers.blue],[[1,blue]]);
  assert.deepEqual([...notes.layers.archivedBlue],[[1,green]]);
  assert.equal(notes.undo(),'confirmation');
  assert.equal(batch.marked.size,0);
  assert.deepEqual(notes.layers.blue.get(0),blue);
  assert.deepEqual(notes.layers.archivedBlue.get(0),green);
  assert.equal(notes.redo(),'confirmation');
  assert.equal(batch.marked.get(0),'mine');
  assert.equal(notes.layers.blue.has(0),false);
  assert.equal(notes.layers.archivedBlue.has(0),false);
});

test('编辑器单格红标和整笔红标分别与同格蓝绿标一起撤销重做',()=>{
  const notes=makeMarkHistory();
  const blue={symbol:'x',level:3}, green={symbol:'/',level:0};
  const mine={symbol:'x',level:0}, safe={symbol:'/',level:0};
  notes.edit('blue',[[0,blue],[1,blue],[2,blue]]);
  notes.edit('archivedBlue',[[0,green],[1,green],[2,green]]);
  notes.edit('red',[[0,mine]]);
  const stroke=notes.stroke('red',1,safe);
  for(const cell of [1,2]) assert.equal(stroke.visit(cell),true);
  stroke.finish();
  assert.equal(notes.layers.blue.size,0);
  assert.equal(notes.layers.archivedBlue.size,0);
  assert.equal(notes.edit('blue',[[1,blue]]),false);
  assert.equal(notes.edit('archivedBlue',[[2,green]]),false);
  notes.undo();
  assert.deepEqual([...notes.layers.red],[[0,mine]]);
  assert.deepEqual([...notes.layers.blue],[[1,blue],[2,blue]]);
  assert.deepEqual([...notes.layers.archivedBlue],[[1,green],[2,green]]);
  notes.undo();
  assert.equal(notes.layers.red.size,0);
  assert.deepEqual(notes.layers.blue.get(0),blue);
  assert.deepEqual(notes.layers.archivedBlue.get(0),green);
  notes.redo();
  notes.redo();
  assert.equal(notes.layers.red.size,3);
  assert.equal(notes.layers.blue.size,0);
  assert.equal(notes.layers.archivedBlue.size,0);
});

test('提交回合后，剩余笔记的撤销重做不会恢复已确认格的旧蓝绿标',()=>{
  const game=gameModel.positionGame(seeds.create(3,2,'100000'));
  const green={symbol:'o',level:0}, blue={symbol:'x',level:3};
  game.notes.edit('archivedBlue',[[0,green],[2,green]]);
  game.notes.edit('blue',[[0,blue],[2,blue]]);
  game.manual=makeManualBatch(['mine','both','both','both','both','both'],game.flags,engine.confirmationTargets,game.notes);
  game.manual.record([0],'mine');
  assert.equal(game.manual.done,true);
  game.flags=gameModel.prepareCommit(game).flags;
  gameModel.resetConfirmation(game);

  game.notes.undo();
  game.notes.undo();
  assert.equal(game.notes.layers.blue.size,0);
  assert.equal(game.notes.layers.archivedBlue.size,0);
  game.notes.redo();
  game.notes.redo();
  assert.deepEqual([...game.notes.layers.blue],[[2,blue]]);
  assert.deepEqual([...game.notes.layers.archivedBlue],[[2,green]]);
  assert.deepEqual([...game.flags],[0]);
});
