// 本目录各测试文件共用的常量、棋局样例与辅助函数。
const test=require('node:test');
const assert=require('node:assert/strict');
const engine = require('../../engine/index');
const format = require('../../board/region-format');
const positionSeeds = require('../../features/seed/codec')(engine.adj);
const {manualStepAction,checkPositionMarks,restoreManualMarks,makeMarkHistory,makeManualBatch}=require('../../features/marking/model');
const {inkTrails,inkPath}=require('../../features/marking/view');
const sampleBits='1000000102211220022002201000000110122101102222011020020110011001';
const sampleSeed='!~!4Z#&!#ktdfIF_HvWqUJ';

const reviewPosition=(w,h,bits)=>positionSeeds.create(w,h,bits);

const fixtures = [
  [8, 8, 10, 2940958500, 'passed', 1],
  [16, 16, 40, 1002253454, 'passed', 3],
  [9, 9, 17, 3779232550, 'stuck', 1],
  [12, 12, 31, 419868400, 'stuck', 2],
];
const settings = (w, h, mines) => ({w,h,mines,start:'center',safe:'zero'});
const easy = {minAverage:1,minMultiPercent:0,minPeakClues:1};
const compactFloors={minAverage:1.2,minMultiPercent:10,minPeakClues:2};
const largeFloors={...compactFloors,minMultiPercent:5};
function search(p,seed,limit=96) {
  for(const result of engine.generate(p,seed)) {
    if(result.board || result.tried===limit) return result;
  }
}
// Independent test oracle: enumerate assignments only in small residual positions.
function oracle(p, board, visible, marks, move, classified) {
  const unknown = visible.flatMap((v,i)=>v<0&&!marks.has(i)?[i]:[]);
  if (unknown.length>16) return false;
  const bits = new Map(unknown.map((v,i)=>[v,1<<i]));
  const coords = i => [i%p.w,Math.floor(i/p.w)];
  const close = (i,j) => {
    const [x,y]=coords(i), [X,Y]=coords(j);
    return i!==j && Math.abs(X-x)<=1 && Math.abs(Y-y)<=1;
  };
  const rows=visible.flatMap((v,i)=>v<0?[]:[[
    unknown.filter(j=>close(i,j)).map(j=>bits.get(j)),v-[...marks].filter(j=>close(i,j)).length,
  ]]);
  let legal=0;
  const possible=new Uint8Array(unknown.length);
  for(let mask=0;mask<1<<unknown.length;mask++) {
    let count=0;
    for(let n=mask;n;n&=n-1) count++;
    if(count+marks.size!==p.mines || rows.some(([vs,rhs])=>vs.filter(bit=>mask&bit).length!==rhs)) continue;
    legal++;
    if(move) for(const v of move.vs) assert.equal(Number(!!(mask&bits.get(v))),move.value,`board ${board.seed}, ${move.kind}, cell ${v}`);
    if(classified) for(let i=0;i<unknown.length;i++) possible[i]|=1<<(mask>>i&1);
  }
  assert.ok(legal>0);
  if(classified) {
    assert.equal(classified.status,'complete');
    for(let i=0;i<unknown.length;i++) assert.equal(classified.state[unknown[i]],['invalid','safe','mine','either'][possible[i]]);
  }
  return true;
}

function wideFixture(w,h,seed,mineRate,clueRate) {
  const {adj,random}=require('../../engine/board')();
  const ns=adj(w,h), next=random(seed);
  const bombs=ns.map(()=>next(100)<mineRate);
  const clues=ns.map(row=>row.filter(v=>bombs[v]).length);
  const visible=clues.map((n,i)=>!bombs[i] && next(100)<clueRate?n:-1);
  const opening=visible.flatMap((n,i)=>n>=0?[i]:[]);
  const board={w,h,ns,bombs,clues,opening,mines:bombs.filter(Boolean).length,seed};
  return {board,visible};
}

module.exports={engine,format,positionSeeds,manualStepAction,checkPositionMarks,restoreManualMarks,makeMarkHistory,makeManualBatch,inkTrails,inkPath,sampleBits,sampleSeed,reviewPosition,fixtures,settings,easy,compactFloors,largeFloors,search,oracle,wideFixture};
