const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,format,seeds,renderSteps,render,renderMove}=require('./helpers.cjs');

test('推导链中间的共享域定值和自然界按正系数高亮',()=>{
  const game=seeds.decode('!~!\':=t?[');
  let primary;
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags,{onVerified:result=>primary=result.move});
  for(const [stage,formula,cells] of [[primary,'B3:C3 = 1',[9,10]],[move,'0 ≤ D4 ≤ 1',[15]]]) {
    const row=renderMove(game,stage,[],'chain').find(row=>row.formula===formula);
    assert.ok(row,formula);
    assert.deepEqual(row.signedAreas,[cells,[]],formula);
    assert.deepEqual(row.previewCells,cells,formula);
  }
});


test('推导链代入步骤按当前公式的剩余项或结论区域高亮',()=>{
  const cases=[
    ['!~!\':.?RG',[
      ['A1:C1 + A2 + D1≤−A1:C1',[],['A1','C1']],
    ]],
    ['!~!,J)[E,,3Nkt',[
      ['C2≤1/2 × (1−(A1:C1 + F5:F6 + B2 + D3))',[],['A1','B2','C1','D3','F5','F6']],
      ['C2≤⌊1/2 × (1 − 0)⌋=0',['C2'],[]],
    ]],
  ];
  for(const [seed,expected] of cases) {
    const game=seeds.decode(seed);
    const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
    const previews=new WeakMap();
    const rows=renderSteps(game,move,new WeakMap(),previews,[],'chain').children;
    const labels=cells=>[...(cells??[])].map(cell=>format.coordinate(cell,game.board.w)).sort();
    for(const [formula,positive,negative] of expected) {
      const row=rows.find(row=>row.children[1].textContent===formula);
      assert.ok(row,`${seed} 缺少 ${formula}`);
      const preview=previews.get(row);
      const [,positiveArea,negativeArea]=preview.areas;
      assert.deepEqual(labels(preview.cells),[...positive,...negative].sort(),formula);
      assert.deepEqual([labels(positiveArea),labels(negativeArea)],[positive,negative],formula);
    }
  }
});


test('两种模式先展示合并等式，再将纯除法的结果作为结论',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const rows=[{vs:[0,1,2,3],rhs:2,source:8},{vs:[0,1,4],rhs:1,source:9},{vs:[0,2,5],rhs:1,source:10},
    {vs:[0,3,6],rhs:1,source:11},{vs:[4,5,6],rhs:1,source:12}];
  const game={board:{w:4,h:4},visible:[...Array(8).fill(-1),2,1,1,1,1,-1,-1,-1]};
  const tree=shortestTree(rows,0,0);
  const move={shortest:{rows,conclusions:[{cell:0,value:0,cells:[0],tree}]}};
  for(const style of ['core','chain']) {
    const equations=renderMove(game,move,[],style);
    const [original,result]=equations.slice(-2);
    assert.equal(original.formula,'2·A1 = 0',style);
    assert.deepEqual(original.signedAreas,[[0],[]],style);
    assert.match(result.note,/两边同除以 2/,style);
    assert.deepEqual(result.refs,[equations.length-1],style);
    assert.deepEqual(result.chain,[['','A1'],['=','1/2 × (0)'],['=','0']],style);
    assert.equal(result.safe,true,style);
    assert.deepEqual(result.signedAreas,[[0],[]],style);
    if(style==='core') {
      assert.equal(equations.length,rows.length+2);
      assert.match(result.note,/化简/);
    } else assert.ok(equations.length>rows.length+2);
  }

  // 搜索最短证明期间也可能先显示常规线性证明。
  const leaves=tree.factors.map(([index,factor])=>{
    const row=rows[index], k=Number(factor);
    return {row,k,terms:row.vs.map(v=>[v,k]),rhs:row.rhs*k};
  });
  const inequality=leaves.reduce((a,b)=>{
    const terms=new Map(a.terms);
    for(const [v,k] of b.terms) terms.set(v,(terms.get(v)??0)+k);
    return {kind:'sum',a,b,terms:[...terms].filter(([,k])=>k),rhs:a.rhs+b.rhs};
  });
  const provisional={safe:[0],mines:[],proofs:[{kind:'linear',inequality,vs:[0],symmetric:[0]}]};
  const fallbackRows=renderMove(game,provisional);
  const [original,fallback]=fallbackRows.slice(-2);
  assert.equal(original.formula,'2·A1= 0');
  assert.deepEqual(original.signedAreas,[[0],[]]);
  assert.deepEqual(fallback.chain,[['','A1'],['=','1/2 × (0)'],['=','0']]);
});


test('推导链从公开等式取整数界再回代，核心仍可展示分类讨论',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const rows=[{vs:[1,2],rhs:1,source:4},{vs:[1,3],rhs:1,source:5},{vs:[0,2,3],rhs:2,source:6}];
  const tree=shortestTree(rows,0,0);
  const game={board:{w:4,h:2},visible:[-1,-1,-1,-1,1,1,2,-1]};
  const move={shortest:{rows,conclusions:[{cell:0,value:0,cells:[0],tree}]}};
  const rendered=renderSteps(game,move,new WeakMap(),new WeakMap(),[],'chain').children;
  const bounds=rendered.filter(row=>row.classes.has('proof-transfer'));
  assert.ok(bounds.some(row=>row.children[1].textContent.startsWith('B1=') && row.children[2].textContent.includes('向下取整')));
  assert.match(rendered.at(-1).children[1].textContent,/^A1 = 0$/);
  assert.equal(rendered.at(-1).classes.has('conclusion-safe'),true);
  assert.deepEqual(rendered.map(row=>Number(row.children[0].textContent)),rendered.map((_,i)=>i+1));
  assert.doesNotMatch(rendered.map(row=>row.textContent).join(' '),/若 |假设|反证|矛盾|排除|检验相反/);
  const core=renderSteps(game,move,new WeakMap(),new WeakMap(),[],'core').children;
  assert.match(core.map(row=>row.textContent).join(' '),/矛盾/);
});


test('真实种子从公开分数等式取整，闭合区域界并回代到 C1',()=>{
  const game=seeds.decode('!~!\':*X2Y');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags,{confirmed:[[10,'safe']]});
  const previews=new WeakMap(), targets=new WeakMap();
  const rendered=renderSteps(game,move,targets,previews,[],'chain').children;
  const isolated=rendered.find(row=>row.children[1].textContent.startsWith('A1:B3=1/2 × (7−C1)'));
  assert.ok(isolated);
  assert.deepEqual([...previews.get(isolated).areas[2]],[2]);
  assert.deepEqual(isolated.children[1].children.map(row=>row.children.map(part=>part.textContent)),
    [['','A1:B3'],['=','1/2 × (7−C1)'],['≤','⌊1/2 × (7 − 0)⌋'],['=','3']]);
  assert.match(isolated.children[2].textContent,/上界向下取整/);
  const [originalRef]=isolated.querySelectorAll('.proof-note [data-equation]');
  const combined=rendered[Number(originalRef.textContent)-1];
  assert.ok(rendered.indexOf(combined)<rendered.indexOf(isolated));
  assert.equal(combined.children[1].textContent,'2·A1:B3+C1 = 7');
  assert.deepEqual(combined.querySelectorAll('.proof-note [data-equation]').map(ref=>Number(ref.textContent)),[1,4,2,3]);
  const fixed=rendered.find(row=>row.children[1].textContent==='A1:B3 = 3');
  const substituted=rendered.find(row=>row.children[1].textContent.startsWith('C1=7−2·A1:B3'));
  assert.ok(fixed && substituted);
  assert.ok(substituted.querySelectorAll('.proof-note [data-equation]').some(ref=>ref.textContent===fixed.children[0].textContent));
  assert.deepEqual(substituted.children[1].children.map(row=>row.children[0].textContent),['','=','=','=']);
  assert.deepEqual([...previews.get(substituted).areas[2]].sort((a,b)=>a-b),[0,1,4,8,9]);
  const term=substituted.children[1].children[1].children[1].children[0].children.at(-1);
  assert.deepEqual([...targets.get(term).cells].sort((a,b)=>a-b),[0,1,4,8,9]);
  assert.ok(rendered.some(row=>row.classes.has('conclusion-mine') && row.children[1].textContent==='C1 = 1'));
  assert.doesNotMatch(rendered.map(row=>row.textContent).join(' '),/若 |假设|反证|矛盾|排除/);
});


test('推导链移项后只引用实际代入的区域界',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const rows=[[[3,4,5],2],[[1,3,5,6,7],3],[[0,1,2,4,6],3],[[1,2,3,5,7],2],[[0,1,4,5],3],[[6,7],1],[[2,3,4,5],2]]
    .map(([vs,rhs],i)=>({vs,rhs,source:8+i}));
  const game={board:{w:4,h:4},visible:[...Array(8).fill(-1),...rows.map(row=>row.rhs),-1]};
  const tree=shortestTree(rows,0,0);
  const move={shortest:{rows,conclusions:[{cell:0,value:0,cells:[0],tree}]}};
  const rendered=renderSteps(game,move,new WeakMap(),new WeakMap(),[],'chain').children;
  const partial=rendered.find(row=>row.children[1].textContent.startsWith('D1≤1/2 × (2−B2)'));
  assert.ok(partial);
  assert.match(partial.children[2].textContent,/该项按格数取界，A1 ≤ 1/);
  const partialId=rendered.indexOf(partial)+1;
  const refs=row=>row.querySelectorAll('.proof-note [data-equation]').map(ref=>Number(ref.textContent));
  const isolated=rendered.find(row=>refs(row).includes(partialId) && row.children[2].textContent.includes('向下取整'));
  assert.ok(isolated);
  assert.deepEqual(refs(isolated).filter(id=>id!==partialId).map(id=>rendered[id-1].children[1].textContent),['B2 = 1']);
  assert.deepEqual(isolated.children[1].children.map(row=>row.children[0].textContent),['','≤','=']);
});


test('公开线索组合不在核心证书里时仍能正向回代',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const rows=[[[1,3,5,6,7,8],2],[[0,1,4,7],3],[[1,2,4,5,6],2],
    [[1,2,3,6,7,8],2],[[0,2,7,8],2],[[1,3,5,6,7],2]].map(([vs,rhs],i)=>({vs,rhs,source:9+i}));
  const game={board:{w:5,h:3},visible:[...Array(9).fill(-1),...rows.map(row=>row.rhs)]};
  const tree=shortestTree(rows,1,0);
  assert.ok(tree.cells);
  const move={shortest:{rows,conclusions:[{cell:1,value:0,cells:[1],tree}]}};
  const previews=new WeakMap();
  const rendered=renderSteps(game,move,new WeakMap(),previews,[],'chain').children;
  const last=rendered.at(-1);
  assert.equal(last.children[1].textContent,'B1 = 0');
  assert.doesNotMatch(last.children[2].textContent,/未找到正向推导链/);
  assert.ok(rendered.some(row=>row.children[2]?.textContent.includes('上界向下取整')));
  assert.deepEqual([...previews.get(last).areas[1]],[1]);
  assert.doesNotMatch(rendered.map(row=>row.textContent).join(' '),/若 |假设|反证|矛盾|排除/);
});


test('已定雷数的等式直接作为结论，保留依据和答案高亮',()=>{
  const game=seeds.decode('!~!+J:eVyiz!}');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const previews=new WeakMap();
  const rendered=renderSteps(game,move,new WeakMap(),previews,[],'chain').children;
  const rows=rendered.filter(row=>row.children[1].textContent==='C1:C3 = 0');
  assert.equal(rows.length,1);
  const [result]=rows;
  assert.ok(result.classes.has('conclusion-safe'));
  const refs=result.querySelectorAll('.proof-note [data-equation]').map(ref=>Number(ref.textContent));
  assert.ok(refs.length && refs.every(ref=>ref<Number(result.children[0].textContent)));
  assert.deepEqual([...previews.get(result).areas[1]],[2,8,14]);
});


test('推导链将合并等式直接标为有雷结论时仍按正系数高亮',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const rows=[[[0,1,4,5,6,7],3],[[4,5,8,9,10],3],[[2,3,6,7,8,9,10],4],
    [[0,1,2,3,10],3],[[4,5,6,7,8,9,10],4]].map(([vs,rhs],i)=>({vs,rhs,source:i+11}));
  const game={board:{w:16,h:1},visible:[...Array(11).fill(-1),...rows.map(row=>row.rhs)]};
  const tree=shortestTree(rows,10,1);
  const move={shortest:{rows,conclusions:[{cell:10,value:1,cells:[10],tree}]}};
  const matches=renderMove(game,move,[],'chain').filter(row=>row.formula==='K1 = 1');
  assert.equal(matches.length,1);
  const [result]=matches;
  assert.equal(result.mine,true);
  assert.match(result.note,/合并同类项/);
  assert.deepEqual(result.signedAreas,[[10],[]]);
});


test('推导链直接引用合并后已确定雷数的共享区等式',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const rows=[[[3,4,5,6],2,15],[[1,3,4],2,17],[[0,2,3,4,5],3,18],
    [[0,2,3,5,6],3,20],[[0,1,2,3,6],3,21]].map(([vs,rhs,source])=>({vs,rhs,source}));
  const game={board:{w:6,h:5},visible:Array(30).fill(-1)};
  for(const {source,rhs} of rows) game.visible[source]=rhs;
  const tree=shortestTree(rows,5,1);
  const move={shortest:{rows,conclusions:[{cell:5,value:1,cells:[5],tree}]}};
  const rendered=renderMove(game,move,[],'chain');
  const shared=rendered.filter(row=>row.formula.replace(/[\s()]/g,'')==='D1+F1=2');
  assert.equal(shared.length,1);
  const [original]=shared;
  assert.match(original.note,/合并同类项/);
  assert.deepEqual(original.refs,[2,4,1,3,5]);
  assert.deepEqual(original.formulaTargets,[{label:'D1 + F1',cells:[3,5]}]);
  const substitution=rendered.find(row=>row.formula.startsWith('F1=(D1 + F1) − D1'));
  assert.ok(substitution.refs.includes(rendered.indexOf(original)+1));
  const result=rendered.at(-1);
  assert.equal(result.formula,'F1 = 1');
  assert.equal(result.mine,true);
  assert.deepEqual(result.signedAreas,[[5],[]]);
});


test('共享区已有精确加权等式时只展示一次，并直接引用它回代',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const rows=[[[2,4,6,7,8,9],3],[[0,2,3,4,6,7,9],3],[[0,1,3,8],1],
    [[2,3,7,8],2],[[0,2,5,6,8,9],2],[[0,1,2,3,5,9],2]].map(([vs,rhs],i)=>({vs,rhs,source:10+i}));
  const values=[0,1,1,0,0,0,1,1,0,0];
  // 此用例只检查 C2 的回代。加入 C1 后，更短的 C1 + C2 + D2 会直接证明两格。
  const conclusions=values.map((value,cell)=>({cell,cells:[cell],value,tree:shortestTree(rows,cell,value)}))
    .filter(({cell})=>cell!==2);
  const game={board:{w:4,h:4},visible:[...Array(10).fill(-1),...rows.map(row=>row.rhs)]};
  const previews=new WeakMap();
  const rendered=renderSteps(game,{shortest:{rows,conclusions}},new WeakMap(),previews,[],'chain').children;
  const formula=row=>row.children[1].textContent;
  const refs=row=>row.querySelectorAll('.proof-note [data-equation]').map(ref=>Number(ref.textContent));
  const equations=rendered.filter(row=>formula(row).startsWith('(A1:B1 + C2)') && formula(row).endsWith('=2'));
  assert.equal(equations.length,1);
  const [exact]=equations;
  assert.deepEqual(exact.children[1].children.map(row=>row.children[0].textContent),['','=','=']);
  assert.equal(formula(exact),'(A1:B1 + C2)=1/2 × (4 − 0)=2');
  assert.deepEqual([...previews.get(exact).cells],[0,1,6]);
  assert.deepEqual([...previews.get(exact).areas[1]],[0,1,6]);
  const preceding=refs(exact).map(id=>rendered[id-1]).find(row=>formula(row).startsWith('(A1:B1 + C2)'));
  assert.equal(formula(preceding),'(A1:B1 + C2)=1/2 × (4−5·A3)');
  assert.deepEqual([...previews.get(preceding).cells],[8]);
  assert.deepEqual([...previews.get(preceding).areas[2]],[8]);
  assert.ok(!rendered.some(row=>formula(row)==='(A1:B1 + C2) = 2'));
  const substitution=rendered.find(row=>refs(row).includes(Number(exact.children[0].textContent)));
  assert.ok(substitution);
  assert.equal(substitution.children[1].children[1].textContent,'=(A1:B1 + C2) − A1');
  const closure=rendered.find(row=>formula(row)==='A1:B1 = 1');
  assert.deepEqual(refs(closure).map(id=>rendered[id-1].children[1].children.map(row=>row.children[0].textContent).find(sign=>sign==='≥' || sign==='≤')),['≥','≤']);
});


test('a circled clue focuses the number cell and previews its unknown neighbors', () => {
  const game=seeds.decode('!~!+J:eVyiz!}'), {board,visible,flags}=game;
  const {move}=engine.hint(board,visible,new Set(),new Set(flags),{opening:true});
  const proofTargets=new WeakMap(), proofRows=new WeakMap();
  let focused;
  const buttons=Array.from(visible,(_,v)=>({tabIndex:-1,focus:()=>{focused=v;}}));
  game.focus=3;
  buttons[3].tabIndex=0;
  const rows=renderSteps(game,move,proofTargets,proofRows,buttons);
  const row=rows.children.find(row=>row.children[1].children[0]?.textContent==='E1');
  const clue=row.children[1].children[0];
  assert.ok(clue.classes.has('clue-region'));
  assert.deepEqual([...proofTargets.get(clue).cells],[3,5,10]);
  clue.onclick();
  assert.equal(game.focus,4);
  assert.equal(focused,4);
  assert.equal(buttons[3].tabIndex,-1);
  assert.equal(buttons[4].tabIndex,0);
});


test('nine clue regions cancel in one equality after confirming C1:C3', () => {
  const seed='!~!+J:eVyiz!}';
  const first=render(seed).move;
  assert.deepEqual(first.safe,[2,8,14]);
  const confirmed=first.safe.map(v=>[v,'safe']);
  const {move,rows}=render(seed,confirmed);
  assert.equal(move.positionMinimum,true);
  assert.equal(move.sources.length,9);
  assert.deepEqual(move.safe,[0,1,7,29,30,35]);
  assert.deepEqual(move.mines,[19]);
  assert.deepEqual(move.proofs.map(proof=>proof.kind),['linear']);
  assert.equal(rows.length,12);
  for (const row of rows.slice(0,9)) {
    assert.equal(row.clueEquation,true);
    const [formulaClues,noteClues=[]]=row.clueCircles;
    assert.equal(formulaClues.length,1);
    assert.deepEqual(noteClues,[]);
    const [{coordinate,preview}]=formulaClues;
    assert.match(row.formula,new RegExp(`^${coordinate}= [0-8]$`));
    assert.ok(row.note==='' || row.note==='已确认安全格计 0');
    assert.ok(preview.length>0);
    assert.deepEqual(preview,row.signedAreas[0]);
  }
  const [cancellation,mine,safe]=rows.slice(9);
  assert.equal(cancellation.clueEquation,false);
  assert.deepEqual(cancellation.clueCircles,[[],[]]);
  assert.deepEqual(rows.filter(row=>row.safe||row.mine),[mine,safe]);
  assert.deepEqual(cancellation.signedAreas,[[19],[0,1,7,29,30,35]]);
  assert.equal(cancellation.formula,'1 =B4−A1:B2−F5:F6−A6');
  assert.deepEqual(cancellation.refs.slice().sort((a,b)=>a-b),[1,2,3,4,5,6,7,8,9]);
  assert.equal(mine.mine,true);
  assert.deepEqual(mine.chain,[['','B4'],['=','1+A1:B2+F5:F6+A6'],['≥','1 + 0 + 0 + 0'],['=','1']]);
  assert.deepEqual(mine.signedAreas,[[0,1,7,29,30,35],[]]);
  assert.deepEqual(mine.refs,[10]);
  assert.equal(safe.safe,true);
  assert.deepEqual(safe.chain,[['','A1:B2+F5:F6+A6'],['=','B4− 1'],['≤','1 − 1'],['=','0']]);
  assert.deepEqual(safe.signedAreas,[[19],[]]);
  assert.deepEqual(safe.weights,[[19,1]]);
  assert.deepEqual(safe.formulaTargets.map(({label})=>label),['A1:B2','F5:F6','A6','B4']);
  assert.deepEqual(safe.refs,[10]);
  assert.match(safe.note,/正项至多为 1/);
  const mineHint=render(seed,confirmed,19);
  assert.equal(mineHint.move.sources.length,9);
  assert.deepEqual(mineHint.move.proofs.map(proof=>proof.kind),['linear']);
  assert.deepEqual(mineHint.rows,rows);
});


test('equivalent weighted targets share one isolation formula and one region preview', () => {
  const {move,rows}=render('!~!+J:eVyiz!}');
  assert.deepEqual(move.safe,[2,8,14]);
  const conclusion=rows.at(-1);
  assert.deepEqual(rows.filter(row=>row.safe||row.mine),[conclusion]);
  assert.deepEqual(conclusion.chain.map(([operator])=>operator),['','=','≤','=']);
  assert.equal(conclusion.chain[0][1],'C1:C3');
  assert.match(conclusion.chain[1][1],/^1\/2 × \(1.*\)$/);
  assert.match(conclusion.chain[2][1],/^1\/2 × \(1(?: [−+] 0)+\)$/);
  assert.equal(conclusion.chain[3][1],'1/2');
  assert.deepEqual(conclusion.formulaTargets[0],{label:'C1:C3',cells:[2,8,14]});
  assert.ok(conclusion.formulaTargets.slice(1).every(({cells})=>cells.every(v=>!move.safe.includes(v))));
  assert.deepEqual(conclusion.refs,[rows.length-1]);
  assert.equal(rows[0].formula,'全盘= 8');
  assert.deepEqual(rows[0].totalTargets,['全盘']);
  assert.deepEqual(rows[0].formulaTargets,[{label:'全盘',cells:rows[0].signedAreas[0]}]);
  assert.ok(rows.slice(1).every(row=>!row.totalTargets.length));
  assert.equal(rows[0].note,'');
  assert.equal(rows[0].clueEquation,true);
});


test('常规推导对同系数的多个独立区域只移项一次',()=>{
  const rows=[[[0,2,4,5],1],[[0,4,5],1],[[2,4,5,6],2],[[4,5],1]]
    .map(([vs,rhs],i)=>({vs,rhs,source:i+7}));
  const nodes=rows.map((row,i)=>{
    const k=i===3?-3:1;
    return {row,k,rhs:k*row.rhs,terms:row.vs.map(cell=>[cell,k])};
  });
  const inequality=nodes.reduce((a,b)=>{
    const coefficients=new Map(a.terms);
    for(const [cell,k] of b.terms) coefficients.set(cell,(coefficients.get(cell)??0)+k);
    return {kind:'sum',a,b,rhs:a.rhs+b.rhs,terms:[...coefficients].filter(([,k])=>k)};
  });
  // 2·A1 + 2·C1 + G1 = 1，A1 + C1 的整数上界为 0。
  const game={board:{w:11,h:1},visible:[...Array(7).fill(-1),...rows.map(row=>row.rhs)]};
  const move={safe:[0,2],mines:[],proofs:[{kind:'linear',symmetric:[0,2],vs:[0,2],inequality}]};
  const results=renderMove(game,move).filter(row=>row.safe);
  assert.equal(results.length,1);
  assert.deepEqual(results[0].chain[0],['','A1 + C1']);
  assert.deepEqual(results[0].chain.at(-1),['=','0']);
});


test('a clue that subtracts a confirmed mine shows the original count and the subtraction', () => {
  const {rows}=render('!~!+J:eVyiz!}',[[2,'safe'],[8,'safe'],[14,'safe'],[19,'mine']]);
  const clue=rows.find(row=>row.formula.startsWith('A4='));
  assert.equal(clue.formula,'A4= 2');
  assert.equal(clue.note,'3 − 1（扣除已知雷）');
  assert.deepEqual(clue.clueCircles[1],[]);
  assert.ok(!clue.clueCircles[0][0].preview.includes(19));
});


test('one mixed equality replaces a separate rounding proof of the same cells', () => {
  const {move,rows}=render('!~!)>&;a6&r');
  assert.deepEqual(move.safe,[12,16,17,18]);
  assert.deepEqual(move.mines,[0]);
  assert.deepEqual(move.proofs.map(p=>p.kind),['linear']);
  assert.equal(rows.length,7);
  const [cancellation,mine,safe]=rows.slice(4);
  assert.deepEqual(rows.filter(row=>row.safe||row.mine),[mine,safe]);
  assert.equal(cancellation.formula,'1 =A1−A4:C5');
  assert.deepEqual(cancellation.refs.slice().sort(),[1,2,3,4]);
  assert.deepEqual(mine.chain,[['','A1'],['=','1+A4:C5'],['≥','1 + 0'],['=','1']]);
  assert.deepEqual(safe.chain,[['','A4:C5'],['=','A1− 1'],['≤','1 − 1'],['=','0']]);
  assert.ok(rows.every(row=>!row.note.includes('÷ 2')));
});


test('a weighted conclusion previews only the signed terms on its second line', () => {
  const {rows}=render("!~!1C('JKn6a1FFf31{");
  const [original,isolated]=rows.slice(-2);
  assert.match(original.formula,/2·E2/);
  assert.deepEqual([original.safe,original.mine],[false,false]);
  assert.deepEqual(original.signedAreas,[[3,4,8,9,15,20,21],[11]]);
  assert.deepEqual([isolated.safe,isolated.mine],[true,false]);
  assert.deepEqual(isolated.signedAreas,[[11],[3,4,8,15,20,21]]);
  assert.deepEqual(isolated.weights,[[3,-1],[4,-1],[8,-1],[11,1],[15,-1],[20,-1],[21,-1]]);
  assert.deepEqual(isolated.formulaTargets[0],{label:'E2',cells:[9]});
  assert.ok(isolated.formulaTargets.some(({label})=>label==='B3'));
  assert.deepEqual(isolated.chain.map(([operator])=>operator),['','=','≤','=']);
  assert.equal(isolated.chain[0][1],'E2');
  assert.match(isolated.chain[1][1],/^1\/2 × \(0.*\)$/);
  assert.match(isolated.chain[2][1],/^1\/2 × \(0 \+ 1(?: − 0)+\)$/);
  assert.equal(isolated.chain[3][1],'1/2');
  assert.deepEqual(isolated.refs,[rows.length-1]);
});


test('a shared bound and separate formulas survive when each conclusion adds cells', () => {
  const {move,rows}=render('!~!\':P^qQ');
  assert.deepEqual(move.safe,[10,15]);
  assert.deepEqual(move.mines,[2]);
  const safe=rows.find(row=>row.safe), mine=rows.find(row=>row.mine);
  assert.notEqual(safe,mine);
  assert.match(mine.formula,/C1/);
  assert.match(safe.formula,/C3:D4/);
  const prerequisite=rows[mine.refs.at(-1)-1];
  assert.match(prerequisite.formula,/≤/);
  assert.equal(prerequisite.safe||prerequisite.mine,false);
  assert.ok(prerequisite.refs.length>0);
  assert.ok(rows.every((row,i)=>row.refs.every(ref=>ref>0&&ref<=i)));
});


test('rounding remains visible when it proves a new cell', () => {
  const {move,rows}=render('!~!\':-F6n');
  assert.deepEqual(move.safe,[0,8]);
  assert.deepEqual(move.mines,[14]);
  assert.ok(rows.some(row=>row.note.includes('÷ 2')));
  assert.ok(rows.some(row=>row.mine&&row.formula.includes('C4')));
  assert.ok(rows.some(row=>row.safe));
  assert.ok(rows.every((row,i)=>row.refs.every(ref=>ref>0&&ref<=i)));
});



test('显示不等式和移项后的结论时，正系数变量项统一排在前面',()=>{
  const {comparison,isolateConclusion,terms}=require('../../board/region-format');
  assert.deepEqual(comparison([[0,-2],[1,1],[2,-1]],'≤',1,[]).terms.map(t=>t.cells[0]),[1,0,2]);
  assert.deepEqual(comparison([[0,-2],[1,1],[2,-1]],'≤',-1,[]).terms.map(t=>t.cells[0]),[0,2,1]);
  const isolated=isolateConclusion([[0,1],[1,-1],[2,2]],'≤',0,2,0);
  assert.deepEqual(terms(isolated.terms,[]).map(t=>t.cells[0]),[1,0]);
});
