const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,seeds,renderSteps,render,renderMove}=require('./helpers.cjs');

test('同一轮的推导链按不同公开线索数升序显示，公式仍引用前面的编号',()=>{
  const game=seeds.decode('!~!\':%6Y%');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const list=renderSteps(game,move,new WeakMap(),new WeakMap(),[],'chain');
  const sources=[];
  for(const [i,row] of list.children.entries()) {
    const [marker,...refs]=row.querySelectorAll('[data-equation]');
    assert.equal(marker.textContent,String(i+1));
    const clues=new Set(i<3?[i]:[]);
    for(const ref of refs) {
      const number=Number(ref.textContent);
      assert.equal(ref.dataset.equation,ref.textContent);
      assert.ok(number>=1 && number<=i,`式 ${i+1} 引用了式 ${number}`);
      for(const clue of sources[number-1]) clues.add(clue);
    }
    sources.push(clues);
  }
  assert.deepEqual(sources.map(clues=>clues.size),[1,1,1,1,2,2,2,3,3,3]);
});


test("局面 F'!.; 用全盘矩形减去 C3 邻域矩形表示 21 个等价安全格",()=>{
  const seed="!~!'F'!.;", game=seeds.decode(seed);
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const safe=Array.from({length:30},(_,cell)=>cell)
    .filter(cell=>![6,7,8,11,12,13,16,17,18].includes(cell));
  const area={label:'A1:E6 − B2:D4',cells:safe};
  const cases=[render(seed).rows,renderMove(game,move,[],'core'),renderMove(game,move,[],'chain')];
  for(const rows of cases) {
    const conclusion=rows.find(row=>row.safe);
    assert.deepEqual(conclusion.formulaTargets[0],area);
    assert.match(conclusion.formula,/=\s*0$/);
  }
  assert.deepEqual(cases[2].find(row=>row.safe).chain,[['','A1:E6 − B2:D4'],['=','1 − 1'],['=','0']]);
});


test('核心推导用全盘表示同解等价的全盘元素，悬停仅预览计入本式的格',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const cells=[0,2,3,5], rows=[{vs:cells,rhs:0,source:-1}];
  const game={board:{w:3,h:2,mines:1},visible:[-1,-1,-1,-1,1,-1]};
  const move={shortest:{rows,conclusions:[{cell:0,cells,value:0,tree:shortestTree(rows,0,0)}]}};
  const conclusion=renderMove(game,move,[[1,'mine']]).at(-1);
  assert.equal(conclusion.chain[0][1],'全盘');
  assert.deepEqual(conclusion.formulaTargets[0],{label:'全盘',cells});
});


test('核心推导用确切的线索邻域缩写同类项',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const cells=[0,2,4,5], rows=[{vs:cells,rhs:0,source:1}];
  const game={board:{w:4,h:2,mines:1},visible:[-1,1,-1,-1,-1,-1,-1,-1]};
  const move={shortest:{rows,conclusions:[{cell:0,cells,value:0,tree:shortestTree(rows,0,0)}]}};
  const conclusion=renderMove(game,move,[[6,'mine']]).at(-1);
  assert.equal(conclusion.chain[0][1],'B1');
  assert.deepEqual(conclusion.formulaTargets[0],{label:'B1',cells});
});


test('常规推导保留系数相同但不等价的单格',()=>{
  const visible=[-1,2,-1,0,-1,2,-1,0,1,2,1,0];
  const game={board:{w:4,h:3},visible};
  const leaf=(vs,rhs,source,k=1)=>({row:{vs,rhs,source},k,terms:vs.map(cell=>[cell,k]),rhs:rhs*k});
  const left=leaf([0,4],1,1), right=leaf([2,6],1,5), subtract=leaf([4,6],2,9,-1);
  const ab={kind:'sum',a:left,b:right,terms:[...left.terms,...right.terms],rhs:2};
  const inequality={kind:'sum',a:ab,b:subtract,terms:[[0,1],[2,1]],rhs:0};
  const move={safe:[0,2],mines:[],proofs:[{kind:'linear',inequality,vs:[0,2],symmetric:[0,2]}]};
  const conclusion=renderMove(game,move).at(-1);
  assert.equal(conclusion.formula,'A1+C1= 0');
  assert.deepEqual(conclusion.formulaTargets,[{label:'A1',cells:[0]},{label:'C1',cells:[2]}]);
  assert.deepEqual(conclusion.weights,[[0,1],[2,1]]);
});


test('核心推导在两种取值分支汇合后渲染单格结论',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const rows=[
    {vs:[0,1,2,3,4],rhs:1,source:18},{vs:[1,5,6,7],rhs:1,source:19},
    {vs:[2,5,8,9],rhs:1,source:20},{vs:[3,6,8,10],rhs:1,source:21},
    {vs:[4,7,9,10],rhs:1,source:22}
  ];
  const tree=shortestTree(rows,0,1,15);
  assert.ok(tree.cells && !tree.cut);
  const game={board:{w:6,h:4,mines:3},visible:Array(24).fill(-1)};
  for(const {source,rhs} of rows) game.visible[source]=rhs;
  const move={shortest:{rows,conclusions:[{cell:0,cells:[0],value:1,tree}]}};
  const conclusion=renderMove(game,move,[],'core').at(-1);
  assert.equal(conclusion.formula,'A1 = 1');
  assert.equal(conclusion.mine,true);
  assert.deepEqual(conclusion.formulaTargets,[{label:'A1',cells:[0]}]);
});


test('三个线索两两相交但无共同格时，推导链逐次消元',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const rows=[{vs:[0,1],rhs:1,source:4},{vs:[1,2],rhs:1,source:5},{vs:[0,2,3],rhs:1,source:6}];
  const game={board:{w:7,h:1},visible:[-1,-1,-1,-1,1,1,1]};
  const move={shortest:{rows,conclusions:[{cell:0,cells:[0],value:0,tree:shortestTree(rows,0,0)}]}};
  const chain=renderMove(game,move,[],'chain');
  const scopes=rows.map(row=>row.vs);
  const operations=chain.slice(3).filter(row=>row.note.includes('线索式'));
  assert.equal(operations.length,2);
  for(const operation of operations) {
    const operands=operation.refs.map(ref=>scopes[ref-1]);
    assert.ok(operands[0].some(cell=>operands.every(area=>area.includes(cell))));
    scopes.push(operation.formulaTargets.flatMap(({cells})=>cells));
  }
  assert.equal(chain.find(row=>row.safe).formula,'A1 = 0');
  assert.equal(renderMove(game,move,[],'core').filter(row=>row.note.includes('线索式')).length,1);
});


test('最短推导独立渲染整数界和结论，共用线索前提',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const rows=[{vs:[1,2],rhs:1,source:4},{vs:[1,3],rhs:1,source:5},{vs:[0,2,3],rhs:2,source:6}];
  const tree=shortestTree(rows,0,0);
  const game={board:{w:4,h:2},visible:[-1,-1,-1,-1,1,1,2,-1]};
  const move={shortest:{rows,conclusions:[{cell:0,value:0,cells:[0],tree}]}};
  const rendered=renderSteps(game,move,new WeakMap(),new WeakMap()).children;
  const [original,bound,result]=rendered.slice(rows.length);
  assert.equal(rendered.length,rows.length+tree.steps+1);
  assert.equal(original.children[1].textContent,'2·B1−A1 = 0');
  assert.match(bound.children[2].textContent,/代入假设并移项.*雷数是整数/);
  const refs=row=>row.querySelectorAll('.proof-note [data-equation]').map(ref=>ref.textContent);
  assert.deepEqual(refs(bound),['4']);
  assert.deepEqual(refs(result),['4','5']);
  assert.equal(bound.children[1].children[1].children[0].textContent,'=');
  assert.equal(result.classes.has('conclusion-safe'),true);
  const conclusion=result.children[1].children;
  assert.equal(conclusion[2].children[0].textContent,'≥');
  assert.equal(conclusion[3].children[1].textContent,'2');
});


for(const value of [0,1]) for(const style of ['core','chain']) {
  test(`${style} 把达到边界的独立区域合成一条${value?'全雷':'全安全'}结论`,()=>{
    const {shortestTree}=require('../../engine/shortest-proof')({});
    // A1 + C1 − G1 = −1 或 2。第三条线索让 A1 与 C1 属于不同的等价组。
    const rows=[[[0,2,4,5],value?3:1],[[4,5,6],value?1:2],[[0,3],1]]
      .map(([vs,rhs],i)=>({vs,rhs,source:i+7}));
    const game={board:{w:10,h:1},visible:[...Array(7).fill(-1),...rows.map(row=>row.rhs)]};
    const conclusions=[[0,value],[2,value],[6,1-value]].map(([cell,value])=>
      ({cell,cells:[cell],value,tree:shortestTree(rows,cell,value)}));
    const rendered=renderMove(game,{shortest:{rows,conclusions}},[],style);
    const results=rendered.filter(row=>value?row.mine:row.safe);
    assert.equal(results.length,1);
    const [joint]=results;
    const merged=[{label:'A1',cells:[0]},{label:'C1',cells:[2]}];
    if(style==='core') {
      assert.deepEqual(joint.chain[0],['','A1 + C1']);
      assert.deepEqual(joint.chain.at(-1),['=',String(2*value)]);
      assert.deepEqual(joint.formulaTargets.slice(0,2),merged);
    } else {
      assert.equal(rendered.length,rows.length+1);
      assert.deepEqual(joint.chain[0],['',value?'(A1 + C1) − G1':'G1 − (A1 + C1)']);
      assert.deepEqual(joint.chain.at(-1),['=',value?'2':'1']);
      assert.deepEqual(joint.formulaTargets.slice(value?0:1,value?2:3),merged);
    }
    assert.ok(joint.refs.length);
    assert.equal(rendered.filter(row=>value?row.safe:row.mine).length,1);
  });
}


for(const style of ['quick','core','chain']) {
  test(`${style} 用同一条连等式显示不同系数的必雷格`,()=>{
    const game=seeds.decode('!~!\':=t?[');
    const hint=style==='quick'?engine.hint:engine.shortestHint;
    const {move}=hint(game.board,game.visible,[],game.flags);
    const results=renderMove(game,move,[],style).filter(row=>row.mine);
    assert.equal(results.length,1);
    const [joint]=results;
    assert.equal(joint.chain[0][0],'');
    assert.deepEqual(joint.chain[0][1].split(' + ').sort(),['A1','D3','D4']);
    assert.deepEqual(joint.formulaTargets.slice(0,3).flatMap(({cells})=>cells).sort((a,b)=>a-b),[0,11,15]);
    assert.match(joint.chain[1][1],/4\s*[−-]\s*D4/);
    assert.match(joint.chain[2][1],/4 − 1/);
    assert.deepEqual(joint.chain.at(-1),['=','3']);
  });

  test(`${style} 用不加权的和显示不同系数的安全格`,()=>{
    const game=seeds.decode('!~!\':.?RG');
    const hint=style==='quick'?engine.hint:engine.shortestHint;
    const {move}=hint(game.board,game.visible,[],game.flags);
    const rendered=renderMove(game,move,[],style);
    const results=rendered.filter(row=>row.safe);
    assert.equal(results.length,1);
    const [joint]=results;
    assert.deepEqual(joint.chain[0][1].split(' + ').sort(),['A1:C1','A2','D1']);
    assert.deepEqual(joint.formulaTargets.slice(0,3).flatMap(({cells})=>cells).sort((a,b)=>a-b),[0,2,3,4]);
    assert.equal(joint.chain.at(-2)[0],'≤');
    assert.deepEqual(joint.chain.at(-1),['=','0']);
    assert.equal(rendered.filter(row=>row.mine).length,1);
  });
}


test('推导链逐项放缩，并把独立区域的极值保留为一条结论',()=>{
  const game=seeds.decode('!~!\':.?RG');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const rows=renderMove(game,move,[],'chain');
  const result=rows.find(row=>row.safe);
  const unrelated=['B4:C4','A1:C1'];
  assert.ok(rows.some(row=>row.note.includes('按格数取界') && row.note.includes('B4:C4')));
  assert.ok(rows.some(row=>row.note.includes('按格数取界') && row.note.includes('A1:C1')));
  assert.ok(!result.chain.slice(1).some(([,formula])=>unrelated.every(area=>formula.includes(area))));
  assert.ok(result.refs.every(id=>!rows[id-1].formula.startsWith('0 ≤ ')));
  assert.equal(rows.filter(row=>row.safe).length,1);
  assert.deepEqual(result.chain.at(-1),['=','0']);
});


test('推导链按实际展示的目标项系数说明移项与除法',()=>{
  for(const [seed,operation] of [
    ['!~!\':.?RG','移项并将两边同乘 −1'],
    ['!~!,J)[E,,3Nkt','移项并将两边同除以 −2'],
    ['!~!0R#Cr(($xZWkTBM','移项并将两边同除以 2'],
  ]) {
    const game=seeds.decode(seed);
    const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
    const rows=renderMove(game,move,[],'chain');
    const firstBound=rows.find(row=>row.note.includes('移项') && row.note.includes('按格数取界'));
    assert.ok(firstBound?.note.includes(operation),`${seed}: ${firstBound?.note}`);
  }
});


test('合并极值已经写成等式时直接把原式标为结论',()=>{
  const game=seeds.decode('!~!)B4HRr?p');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const rows=renderMove(game,move,[],'chain');
  const matching=rows.filter(row=>row.formula.replaceAll(' ','')==='A3+C3:C5=0');
  assert.equal(matching.length,1);
  const [conclusion]=matching;
  assert.equal(conclusion.safe,true);
  assert.deepEqual(conclusion.refs,[4,7]);
  assert.deepEqual(conclusion.formulaTargets.flatMap(({cells})=>cells).sort((a,b)=>a-b),[10,12,17,22]);
});


test('线索式计算公共格时取整组交集，并逐步沿交集传递',()=>{
  const game=seeds.decode('!~!,J)[E,,3Nkt');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const clues=move.shortest.rows.map(({vs})=>vs);
  assert.ok(!clues[0].some(cell=>clues.every(area=>area.includes(cell))));
  const rows=renderMove(game,move,[],'chain');
  const operations=rows.filter(row=>row.note.startsWith('线索式 '));
  assert.deepEqual(operations.map(({refs})=>refs),[[1,3,2],[4,6],[7,5]]);
  for(const {refs,noteTargets} of operations) {
    const scopes=refs.map(id=>rows[id-1].formulaTargets.flatMap(({cells})=>cells));
    const shared=scopes[0].filter(cell=>scopes.every(area=>area.includes(cell))).sort((a,b)=>a-b);
    assert.ok(shared.length);
    assert.deepEqual(noteTargets.at(-1).cells,shared);
  }
  assert.equal(rows.find(row=>row.safe).formula,'C2 = 0');
});


test('减法只引用实际参与运算的完整线索邻域',()=>{
  const game=seeds.decode('!~!\':ORN*');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const rows=renderMove(game,move,[],'chain');
  const difference=rows.find(row=>row.formula==='A3:B3=A2 − A1=2 − 1=1');
  assert.deepEqual([...new Set(difference.refs)],[2,1]);
  const [left,right]=difference.refs.map(id=>rows[id-1].formulaTargets[0].cells);
  assert.ok(left.some(cell=>right.includes(cell)));
});


test('核心反证在原式和比较式都已转正时直接引用原式',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const rows=[{vs:[0,4,5,6,7],rhs:3,source:9},{vs:[0,2],rhs:1,source:11},
    {vs:[0,2,3,5,6,7,8],rhs:4,source:12},{vs:[1,2,4,6,7,8],rhs:2,source:13},
    {vs:[1,2,3,4,8],rhs:2,source:14}];
  const game={board:{w:5,h:3},visible:Array(15).fill(-1)};
  for(const {source,rhs} of rows) game.visible[source]=rhs;
  const conclusions=[[1,1],[8,0]].map(([cell,value])=>({cell,cells:[cell],value,tree:shortestTree(rows,cell,value)}));
  const rendered=renderMove(game,{shortest:{rows,conclusions}},[],'core');
  const result=rendered.find(row=>row.safe && row.formula==='D2 = 0');
  const [equation,bound]=result.refs.map(id=>rendered[id-1]);
  assert.equal(result.refs.length,2);
  assert.equal(equation.formula,'B1+2·E1 = 1');
  assert.match(bound.note,/E1 ≥ 1，与待排除的 E1 ≤ 0 矛盾/);
  assert.ok(rendered.indexOf(bound)<rendered.indexOf(result));
  assert.match(result.note,/式 \d+ 代入假设后要求等于 1.*B1\+2·E1 ≥ 2/);
});


test('核心整理原式直接得出结论时只列一次，并保留来源和答案高亮',()=>{
  const game=seeds.decode('!~!\':*X2Y');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const matches=renderMove(game,move,[],'core').filter(row=>row.formula.replace(/\s/g,'')==='C3=0');
  assert.equal(matches.length,1);
  const [result]=matches;
  assert.equal(result.safe,true);
  assert.deepEqual(result.refs,[2,1]);
  assert.match(result.note,/合并同类项/);
  assert.deepEqual(result.signedAreas,[[10],[]]);
  assert.deepEqual(result.formulaTargets,[{label:'C3',cells:[10]}]);
});


test('转正的合并等式直接标为有雷结论时仍按正系数高亮',()=>{
  const game=seeds.decode('!~!\':Q96o');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const matches=renderMove(game,move,[],'core').filter(row=>row.formula==='B3 = 1');
  assert.equal(matches.length,1);
  const [result]=matches;
  assert.equal(result.mine,true);
  assert.match(result.note,/合并同类项/);
  assert.deepEqual(result.signedAreas,[[9],[]]);
});


test('最短结论持续使用圆圈式号和分行连等式，整行悬停取第一个比较式',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const rows=[{vs:[0,1],rhs:1,source:4},{vs:[1,2],rhs:1,source:5},{vs:[0,2,3],rhs:1,source:6}];
  const game={board:{w:4,h:2},visible:[-1,-1,-1,-1,1,1,1,-1]};
  const move={shortest:{rows,conclusions:[{cell:0,value:0,cells:[0],tree:shortestTree(rows,0,0)}]}};
  const targets=new WeakMap(), previews=new WeakMap();
  const rendered=renderSteps(game,move,targets,previews).children;
  assert.ok(rendered.every(row=>row.children[0].classes.has('equation-number') && row.children[0].classes.has('equation-marker')));
  assert.ok(rendered[0].children[1].children[0].children[0].classes.has('clue-coordinate'));
  const conclusion=rendered.at(-1);
  const chain=conclusion.children[1].children;
  assert.deepEqual(chain.map(row=>row.children[0].textContent),['','=','≤','=']);
  assert.match(chain[1].children[1].textContent,/1\/2.*−.*D1/);
  assert.equal(chain[3].children[1].textContent,'0');
  const refs=conclusion.querySelectorAll('.proof-note [data-equation]');
  const combined=rendered.at(-2);
  assert.equal(combined.children[1].textContent,'2·A1+D1 = 1');
  assert.deepEqual(combined.querySelectorAll('.proof-note [data-equation]').map(ref=>Number(ref.textContent)),[1,3,2]);
  assert.deepEqual([...previews.get(combined).weights],[[0,2],[3,1]]);
  assert.match(conclusion.children[2].textContent,/两边同乘 −1 并移项/);
  assert.deepEqual(refs.map(ref=>Number(ref.textContent)),[4]);
  assert.ok(refs.every(ref=>ref.classes.has('equation-number')));
  assert.deepEqual([...previews.get(conclusion).weights],[[3,-1]]);
  assert.deepEqual([...targets.get(chain[1].children[1].children[0].children.at(-1)).cells],[3]);
});


test('真实种子的核心推导将同系数的结论格一起移项',()=>{
  const game=seeds.decode('!~!)Bjjh`=e');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const targets=new WeakMap(), previews=new WeakMap();
  const rendered=renderSteps(game,move,targets,previews,[],'core').children;
  const safe=rendered.find(row=>row.classes.has('conclusion-safe'));
  const mine=rendered.find(row=>row.classes.has('conclusion-mine'));
  const chain=row=>row.children[1].children.map(part=>part.children.map(node=>node.textContent));
  assert.deepEqual(chain(safe),[['','C1:C2'],['=','-5+D3:E5'],['≤','-5 + 5'],['=','0']]);
  assert.deepEqual(chain(mine),[['','D3:E5'],['=','5+C1:C2'],['≥','5 + 0'],['=','5']]);
  const target=safe.children[1].children[0].children[1].children[0];
  assert.deepEqual([...targets.get(target).cells],[2,7]);
  assert.deepEqual([...previews.get(safe).areas[1]].sort((a,b)=>a-b),[13,14,19,23,24]);
  assert.equal(previews.get(safe).areas[2].size,0);
});


test('核心直接从单项线索读出结论并保留答案格高亮',()=>{
  const game=seeds.decode('!~!%6!7');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const [clue,conclusion]=renderMove(game,move,[],'core');
  assert.equal(clue.formula,'A1 = 1');
  assert.deepEqual(clue.formulaTargets,[{label:'A1',cells:[1]}]);
  assert.deepEqual(conclusion.chain,[['','B1'],['=','1']]);
  assert.deepEqual(conclusion.refs,[1]);
  assert.match(conclusion.note,/只涉及 B1/);
  assert.doesNotMatch(conclusion.note,/同除|移项/);
  assert.equal(conclusion.mine,true);
  assert.deepEqual(conclusion.signedAreas,[[],[1]]);
});


test('推导链展示区域式、相依步骤及结论，区域标签可联动棋盘',()=>{
  const rows=[{vs:[0,1,2,3],rhs:3,source:8},{vs:[2,3,4,5],rhs:2,source:9},{vs:[4,5,6,7],rhs:3,source:10}];
  const game={board:{w:4,h:3},visible:[...Array(8).fill(-1),3,2,3,-1]};
  const move={shortest:{rows,conclusions:[{cell:0,value:1,cells:[0,1]}]}};
  const targets=new WeakMap();
  const rendered=renderSteps(game,move,targets,new WeakMap(),[],'chain').children;
  const transfers=rendered.filter(row=>row.classes.has('proof-transfer'));
  assert.ok(transfers.length>=3);
  assert.ok(transfers.some(row=>row.querySelectorAll('.proof-note [data-equation]').length));
  assert.ok(transfers.flatMap(row=>[...row.children[1].children,...row.children[1].children.flatMap(part=>part.children.flatMap(entry=>entry.children))])
    .some(chip=>String([...targets.get(chip)?.cells??[]])==='2,3'));
  assert.equal(rendered.at(-1).classes.has('conclusion-mine'),true);
});


test('推导链整行保留完整正项与重叠的减项，公式项仍可单独高亮',()=>{
  const game=seeds.decode('!~!)Bjjh`=e');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const targets=new WeakMap(), previews=new WeakMap();
  const rendered=renderSteps(game,move,targets,previews,[],'chain').children;
  const row=rendered.find(row=>row.children[1].children[1]?.textContent==='=B1 − A1:B2');
  assert.ok(row);
  const preview=previews.get(row);
  const [,positive,negative]=preview.areas;
  assert.deepEqual([...positive],[0,2,6,7]);
  assert.deepEqual([...negative],[0,6]);
  assert.deepEqual([...preview.cells].sort((a,b)=>a-b),[0,2,6,7]);
  const expression=row.children[1].children[1].children[1];
  assert.deepEqual(expression.children.map(chip=>[...targets.get(chip).cells]),[[0,2,6,7],[0,6]]);
});


test('推导链把单侧或双侧的直接差式本身标为结论',()=>{
  const game={board:{w:4,h:2},visible:[-1,-1,-1,-1,1,1,2,2]};
  function render(rows) {
    return renderMove(game,{shortest:{rows,conclusions:[{cell:0,value:0,cells:[0]}]}},[],'chain').slice(rows.length);
  }
  const exact=render([{vs:[0,1],rhs:1,source:4},{vs:[1],rhs:1,source:5}]);
  assert.deepEqual(exact.map(row=>row.chain),[[['','A1'],['=','A2 − B1'],['=','1 − 1'],['=','0']]]);
  assert.deepEqual(exact[0].refs,[1,2]);
  assert.equal(exact[0].safe,true);

  const mixed=render([{vs:[0,1,2],rhs:1,source:4},{vs:[1,2,3],rhs:2,source:6}]);
  assert.equal(mixed.length,1);
  assert.deepEqual(mixed[0].chain,[['','D1 − A1'],['=','C2 − A2'],['=','2 − 1'],['=','1']]);
  assert.deepEqual(mixed[0].refs,[2,1]);
  assert.equal(mixed[0].mine,false);
  assert.equal(mixed[0].safe,true);
  assert.deepEqual(mixed[0].signedAreas,[[3],[0]]);
  assert.deepEqual(mixed[0].formulaTargets.slice(0,2).map(({cells})=>cells),[[3],[0]]);
  assert.match(mixed[0].note,/本步确认 A1 安全/);
});


test('推导链展示两条相反的共享区比较、闭合关系及回代',()=>{
  const rows=[{vs:[2,3,4,7,8],rhs:1,source:11},{vs:[0,1,7,8],rhs:1,source:12},
    {vs:[2,3,5,9,10],rhs:3,source:13},{vs:[0,1,6,9,10],rhs:2,source:14}];
  const game={board:{w:5,h:3},visible:[...Array(11).fill(-1),1,1,3,2]};
  const move={shortest:{rows,conclusions:[{cell:4,cells:[4],value:0}]}};
  const previews=new WeakMap();
  const rendered=renderSteps(game,move,new WeakMap(),previews,[],'chain').children;
  const relation=rendered.find(row=>row.children[2]?.textContent.includes('约束闭合'));
  assert.ok(relation);
  const refs=relation.querySelectorAll('.proof-note [data-equation]').map(ref=>Number(ref.textContent)-1);
  assert.equal(refs.length,2);
  for(const i of refs) assert.match(rendered[i].children[1].textContent,/≥/);
  const [,positive,negative]=previews.get(relation).areas;
  assert.deepEqual([...positive,...negative].sort((a,b)=>a-b),[0,1,2,3]);
  const back=rendered.find(row=>row.children[2]?.textContent.includes('回代到'));
  assert.ok(back);
  assert.ok(back.querySelectorAll('.proof-note [data-equation]').some(ref=>Number(ref.textContent)-1===rendered.indexOf(relation)));
  assert.equal(rendered.at(-1).children[1].textContent,'E1 = 0');
});


test('共享区回代把两个方向的雷数差分别代入原方程',()=>{
  const rows=[{vs:[2,3,4,7,8],rhs:3,source:11},{vs:[0,1,7,8],rhs:2,source:12},
    {vs:[2,3,5,9,10],rhs:3,source:13},{vs:[0,1,6,9,10],rhs:1,source:14}];
  const game={board:{w:5,h:3},visible:[...Array(11).fill(-1),3,2,3,1]};
  const move={shortest:{rows,conclusions:[{cell:4,cells:[4],value:0},{cell:6,cells:[6],value:0}]}};
  const previews=new WeakMap();
  const rendered=renderSteps(game,move,new WeakMap(),previews,[],'chain').children;
  const arithmetic=(note)=>rendered.filter(row=>row.children[2]?.textContent.includes(note))
    .map(row=>row.children[1].children.slice(1).map(line=>line.textContent));
  assert.deepEqual(arithmetic('消去两条线索的公共区'),[['=3 − 3','=0'],['=2 − 1','=1']]);
  assert.deepEqual(arithmetic('回代到'),[['=0 − (−1)','=1'],['=1 − 1','=0']]);
  assert.deepEqual(arithmetic('对剩余格取界'),[['≤0 + 1 − 0','=1'],['≥1 + 0','=1']]);
  const relation=rendered.find(row=>row.children[2]?.textContent.includes('约束闭合'));
  assert.equal(relation?.children[1].textContent,'C2:D2 − (E2 + A3) = 1');
  assert.deepEqual(previews.get(relation).areas.slice(1,3).map(cells=>[...cells]),[[7,8],[9,10]]);
  const back=rendered.find(row=>row.children[1].textContent.endsWith('=0 − (−1)=1'));
  assert.match(back.children[2].textContent,/取相反数后回代/);
  const [ref]=back.querySelectorAll('.proof-note [data-equation]');
  assert.equal(rendered[Number(ref.textContent)-1],relation);
});


test('共享域和合并必雷等式的正项使用正系数高亮',()=>{
  for(const [seed,formula,cells] of [
    ['!~!)>&;a6&r','B3 = 1',[9]],
    ['!~!\':.?RG','B4:C4 = 2',[13,14]],
    ['!~!,J/N/_[4n&o','B3:B4 + E6 = 3',[13,19,34]],
  ]) {
    const game=seeds.decode(seed);
    const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
    const previews=new WeakMap();
    const rows=renderSteps(game,move,new WeakMap(),previews,[],'chain').children;
    const row=rows.find(row=>row.classes.has('conclusion-mine') && row.children[1].textContent===formula);
    assert.ok(row,`${seed} 缺少 ${formula}`);
    const [,positive,negative]=previews.get(row).areas;
    assert.deepEqual([...positive],cells,`${formula} 的系数为正`);
    assert.equal(negative?.size??0,0,`${formula} 不含负项`);
  }
});
