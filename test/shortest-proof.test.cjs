const {test}=require('node:test');
const assert=require('node:assert/strict');
const makeShortest=require('../engine/shortest-proof');
const engine=require('../engine/index');

test('最短推导优先比较线索数，等量时比较实际不等式步数',()=>{
  const model=require('../engine/constraints')(require('../engine/board')());
  const {optimize}=makeShortest(model);
  const some=(cells,rhs,source)=>({vs:cells,rhs,source});
  const rows=[some([1,2],1,0),some([1,3],1,1),some([0,2,3],2,2),
    some([6,7],1,3),some([7,8],1,4),some([6,8,9],1,5)];
  const proof=optimize(rows,[{cell:0,value:0},{cell:6,value:0}],Array(10).fill(-1)).proof;
  assert.equal(proof.cell,6);
  assert.deepEqual(proof.rows.map(row=>row.source),[3,4,5]);
  assert.equal(proof.steps,1);
  const smaller=optimize([...rows,some([0,1],0,6)], [{cell:0,value:0},{cell:6,value:0}],Array(10).fill(-1)).proof;
  assert.equal(smaller.cell,0);
  assert.ok(smaller.rows.length<3);
});

test('公开数字、总雷数与已证实的标记参与最短推导',()=>{
  const p={w:3,h:1,mines:1};
  assert.equal(engine.shortestHint(p,[-1,1,-1],[],[0]).status,'stuck');
  assert.equal(engine.shortestHint(p,[-1,1,-1],[],[],{confirmed:[[0,'mine']]}).status,'stuck');
  const result=engine.shortestHint({w:4,h:1,mines:1},[-1,1,-1,0],[],[],{confirmed:[[0,'mine']]});
  assert.deepEqual(result.move.safe,[2]);
  assert.equal(result.move.sources.length,1);
  assert.equal(result.move.shortest.steps,1);
  assert.equal(engine.shortestHint({w:3,h:1,mines:0},[-1,1,-1],[],[]).status,'invalid');
});

test('相同目标的不同最少线索组合仍会比较推导步数',()=>{
  const rows=[[1,2],[1,3],[0,2,3],[0,4],[4,5],[0,5,6]].map((vs,source)=>({vs,source,
    rhs:[1,1,2,1,1,1][source]}));
  const model=require('../engine/constraints')(require('../engine/board')());
  const {optimize,shortestTree}=makeShortest(model);
  assert.equal(shortestTree(rows.slice(0,3),0,0).steps,2);
  const progress=[];
  const result=optimize(rows,[{cell:0,value:0}],Array(7).fill(-1),proof=>progress.push(proof)).proof;
  assert.deepEqual(progress.map(proof=>[proof.rows.length,proof.steps]),[[3,2],[3,1]]);
  assert.equal(progress.at(-1),result);
  assert.deepEqual(result.rows.map(row=>row.source),[3,4,5]);
  assert.equal(result.tree.steps,1);
  assert.equal(result.tree.factors.length,3);
});

test('同一组最少线索列出全部新增结论，且每个结论有证书',()=>{
  const {board,visible}=require('../features/seed/codec')(engine.adj).decode('!~!\':%6Y%');
  const {move}=engine.shortestHint(board,visible,[],[]);
  assert.deepEqual(move.sources,[9,11,12]);
  assert.deepEqual(move.safe,[5]);
  assert.deepEqual(move.mines,[7,15]);
  assert.deepEqual(move.shortest.conclusions.map(({cells,value})=>[cells,value]),[[[5],0],[[7,15],1]]);
});

test('先发布主结论，最终结果补齐同组线索的其他结论',()=>{
  const {board,visible}=require('../features/seed/codec')(engine.adj).decode('!~!\':%6Y%');
  const progress=[];
  const result=engine.shortestHint(board,visible,[],[],{
    onCandidate:value=>progress.push(value),onVerified:value=>progress.push(value),
  });
  assert.deepEqual(progress.map(({move,batchPending})=>[move.safe,move.mines,move.provisional,batchPending]),[
    [[5],[],true,undefined],[[5],[],false,true],
  ]);
  assert.deepEqual(result.move.safe,[5]);
  assert.deepEqual(result.move.mines,[7,15]);
  assert.equal(result.move.provisional,false);
});

test('盘面摘要不把临时证实旗子后的 1 条线索当成全局最少',()=>{
  const p={w:5,h:4,mines:7}, flags=[5,14,0,10,4,6];
  const visible=[-1,3,-1,1,-1,-1,-1,-1,2,-1,-1,-1,2,1,-1,-1,-1,-1,-1,-1];
  const quick=engine.playableHint(p,visible,[],flags,{opening:true,preview:true});
  assert.deepEqual(quick.prior.map(move=>move.sources),[[3,8]]);
  assert.deepEqual(quick.move.sources,[13]);
  assert.equal(engine.inspect(p,visible,[],flags).status,'deducible');
  assert.equal(engine.inspect(p,visible,[],flags).clues,undefined);
  assert.deepEqual(engine.shortestHint(p,visible,[],flags).move.sources,[3,8,13]);
});

test('总雷数补齐必选线索后，仍核验恰好用满名额的组合',()=>{
  const model=require('../engine/constraints')(require('../engine/board')());
  const {optimize}=makeShortest(model);
  const cells=Array.from({length:16},(_,i)=>i);
  // 前三条局部约束能确定格 0，但第 3 条配合总雷数只需两条。
  // 其他约束提供三条线索的竞争证明，并触发宽线索集剪枝。
  const filler=Array.from({length:12},(_,i)=>{
    const vs=cells.slice(8).filter(v=>(i+1)&(1<<((v-8)>>1)));
    return [vs,vs.length/2];
  });
  const rows=[[[0,1],1],[cells.slice(2),7],[cells.slice(1),8],
    [[4,5],1],[[5,6],1],[[4,6,7],1],...filler,[cells,8]]
    .map(([vs,rhs],i,all)=>({vs,rhs,source:i===all.length-1?-1:i}));
  const targets=[{cell:0,value:0},{cell:4,value:0}];
  const {proof}=optimize(rows,targets,cells.map(()=>-1));
  assert.equal(proof.cell,0);
  assert.deepEqual(proof.rows.map(row=>row.source),[2,-1]);
  assert.equal(proof.steps,1);
});

test('小棋盘最少线索与逐组穷举吻合，证书可逐行核对',()=>{
  const model=require('../engine/constraints')(require('../engine/board')());
  const {optimize}=makeShortest(model);
  const n=6, masks=Array.from({length:2**n},(_,i)=>i);
  const value=(mask,i)=>(mask>>i)&1;
  const sum=(mask,cells)=>cells.reduce((count,cell)=>count+value(mask,cell),0);
  let seed=7723;
  const random=n=>Math.floor(((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32)*n);
  let comparisons=0, complex=0;
  for(let attempt=0;attempt<400;attempt++) {
    const expected=masks[random(masks.length)];
    const rows=Array.from({length:6},(_,i)=>{
      const source=i===5 && attempt%3===0 ? -1 : i;
      const vs=Array.from({length:n},(_,i)=>i).filter(()=>source===-1 || random(2));
      return {vs,source,rhs:sum(expected,vs)};
    }).filter(row=>row.vs.length && (attempt%2===0 || row.rhs>0 && row.rhs<row.vs.length));
    const matches=(rows,mask)=>rows.every(row=>sum(mask,row.vs)===row.rhs);
    const layouts=masks.filter(mask=>matches(rows,mask));
    const targets=Array.from({length:n},(_,cell)=>({cell,value:value(expected,cell)}))
      .filter(({cell,value:expected})=>layouts.every(mask=>value(mask,cell)===expected));
    if(!targets.length) continue;
    comparisons++;
    const {proof}=optimize(rows,targets,Array(n).fill(-1));
    let minimum=Infinity;
    for(let subset=1;subset<2**rows.length;subset++) {
      const selected=rows.filter((_,i)=>value(subset,i));
      if(targets.some(target=>!masks.some(mask=>value(mask,target.cell)!==target.value && matches(selected,mask)))) {
        minimum=Math.min(minimum,selected.length);
      }
    }
    assert.equal(proof.rows.length,minimum);
    if(minimum>=3) complex++;
    function verify(node,possible) {
      if(node.cells) {
        assert.equal(node.steps,Number(!node.cut)+node.lower.steps+node.upper.steps);
        if(node.cut) assert.equal(node[node.cut].steps,1);
        verify(node.lower,possible.filter(mask=>sum(mask,node.cells)<=node.threshold));
        verify(node.upper,possible.filter(mask=>sum(mask,node.cells)>node.threshold));
      } else {
        assert.equal(node.steps,1);
        assert.ok(node.relation==='≥'?node.rhs<node.bound:node.rhs>node.bound);
        for(const mask of possible) {
          const expression=node.factors.reduce((total,[i,k])=>
            total+k*BigInt(sum(mask,proof.rows[i].vs.filter(cell=>cell!==proof.cell))),0n);
          assert.ok(node.relation==='≥'?expression>=node.bound:expression<=node.bound);
        }
        const rhs=node.factors.reduce((total,[i,k])=>total+k*BigInt(proof.rows[i].rhs-
          (proof.rows[i].vs.includes(proof.cell)?1-proof.value:0)),0n);
        assert.equal(rhs,node.rhs);
      }
    }
    verify(proof.tree,masks.filter(mask=>value(mask,proof.cell)!==proof.value));
  }
  assert.ok(comparisons>=100);
  assert.ok(complex>=1);
});


test('148 雷大局面可证实最少 35 条线索且一步得到结论',()=>{
  const seed='!~!o%n&>U-!%}*J+.+@,!,w-?.O.s/@/f0-0A0S0f0v1=1a242Y3j405!5b5t6V;+?V@:@LA.B&BKC[D!DLDrE9EME`ErF%FIFmG@GfHvI<J.JnK#KcP7TcUFUXV:W2WWXhY.YXY~~ZEZYZlZ~~[1[U[y]L]r_%_H`:`za/aofDkZ';
  const {board,visible}=require('../features/seed/codec')(engine.adj).decode(seed);
  const candidates=[];
  const result=engine.shortestHint({w:board.w,h:board.h,mines:148},visible,[],[],{
    onCandidate:value=>candidates.push(value.move),
  });
  assert.ok(candidates.length>0 && candidates.every(move=>move.provisional));
  assert.equal(result.status,'move');
  assert.equal(result.move.provisional,false);
  assert.equal(result.move.sources.length,35);
  assert.equal(result.move.shortest.steps,1);
});
