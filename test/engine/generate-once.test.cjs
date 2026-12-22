'use strict';
// 重构后的生成规则：成功只看整局无猜、开局最少与本档结构，不以平均线索、多线索占比、峰值做门槛。
const test=require('node:test');
const assert=require('node:assert/strict');
const engine=require('../../engine/index');

const fact=layer=>({round:0,clues:1,layer});
test('成功条件不看指标：结构合档且开局最少即成功',()=>{
  const {fits}=engine.generationRanking({w:20,h:20,level:'normal'});
  const easy={status:'passed',openingMinimum:true,averageClues:1,advancedDensity:0,clues:1,stepFacts:[fact(0)]};
  assert.equal(fits(easy),true,'低指标但结构合档也算成功');
  assert.equal(fits({...easy,openingMinimum:false}),false,'开局不是最少线索不算成功');
  const layered={...easy,averageClues:2,advancedDensity:.5,clues:30,stepFacts:[fact(0),{round:1,clues:3,layer:2}]};
  assert.equal(fits(layered),false,'普通档出现高层推理不算成功，哪怕指标很高');
});

test('设难度档时不再持续搜索候选',()=>{
  for(const level of ['normal','network','dense','weighted','integer'])
    assert.equal(engine.generationSchedule({w:20,h:20,level},8).continuous,false,level);
});

test('删问号复核只要求仍无猜且结构合档，不要求各项指标不降',()=>{
  const p={w:12,h:12,level:'normal'};
  let src;for(const r of engine.generate(p,2)) if(r.board){src=r.board;break;}
  const greedy=engine.hideClues(src,p);
  const out=engine.prepareQuestions(src,p);
  assert.equal(out.report.status,'passed');
  assert.equal(engine.structureScore(engine.assessDifficulty(out.report.stepFacts),'normal'),0);
  assert.ok(out.board.hidden.size>=Math.ceil(greedy.size/2),`保留 ${out.board.hidden.size} 个，贪心可删 ${greedy.size} 个`);
  for(const v of out.board.hidden) assert.equal(src.bombs[v],false);
});

test('Worker 不再打磨或交出候选：生成器给出结果后直接作为最终棋局',async()=>{
  const code=require('../../features/generation/search-worker');
  const vm=require('node:vm'),sent=[];
  const b={hidden:new Set(),bombs:[false]},result={board:b,report:{status:'passed'},tried:3};
  let polished=0;
  const context={postMessage:data=>sent.push(data),performance:{now:()=>1000},setTimeout,
    makeMinesEngine:()=>({prepareQuestions(board){return {board,report:{status:'passed'}};},
      polishCandidate(){polished++;return {board:b,report:{status:'passed'}};},
      dualSharedOpening(){return null;},generationRanking(){return {target:{},fits:()=>true};},verify(){return {status:'stuck'};},
      *generate(p,seed,progress){yield {tried:1};yield {tried:2};yield result;}})};
  vm.createContext(context);vm.runInContext(code,context);
  await context.onmessage({data:{p:{w:50,h:50,level:'normal'},seed:1}});
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(polished,0,'不再打磨');
  assert.equal(sent.filter(m=>m.question && !m.final).length,0,'不交出中间候选');
  assert.equal(sent.filter(m=>m.final).length,1);
});
