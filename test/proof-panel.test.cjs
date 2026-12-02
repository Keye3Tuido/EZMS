const test = require('node:test');
const assert = require('node:assert/strict');
const {focusBoardCell} = require('../features/marking/view');
const engine = require('../engine/index');
const format = require('../board/region-format');
const makeProofRenderer = require('../features/proof/formula-view');
const {buildProofChain}=require('../features/proof/chain');
const makeGameRequests = require('../worker/game-requests');
const makeGameModel = require('../board/position-model');
const seeds = require('../features/seed/codec')(engine.adj);
const makeProofController=require('../features/proof/controller');
const makeReasonView=require('../features/proof/panel-view');
const makeVerificationController=require('../features/proof/verification');
const makeProofHoverView=require('../features/proof/hover-view');
const makeRoundController=require('../features/game/controller');

class Node {
  constructor() {
    this.parts=[];
    this.dataset={};
    this.classes=new Set();
    this.classList={add:name=>this.classes.add(name),contains:name=>this.classes.has(name)};
  }
  set className(name) {this.classes=new Set(name.split(' '));}
  set textContent(text) {this.parts=[text];}
  get textContent() {return this.parts.map(part=>part instanceof Node?part.textContent:part).join('');}
  get children() {return this.parts.filter(part=>part instanceof Node);}
  setAttribute() {}
  append(...parts) {
    for(const part of parts) if(part instanceof Node) part.parent=this;
    this.parts.push(...parts);
  }
  replaceChildren(...parts) {
    this.parts=[];
    this.append(...parts);
  }
  remove() {this.parent.parts=this.parent.parts.filter(part=>part!==this);}
  querySelectorAll(selector) {
    const descendants=node=>node.children.flatMap(child=>[child,...descendants(child)]);
    const elements=descendants(this);
    const scope=selector==='.proof-note [data-equation]'
      ? elements.filter(node=>node.classes.has('proof-note')).flatMap(descendants) : elements;
    return scope.filter(node=>node.dataset.equation);
  }
}

// Use the same renderer interface as the browser, with a minimal DOM and board focus adapter.
function renderSteps(game,move,proofTargets,proofRows,buttons=[],style) {
  const {w,h}=game.board;
  if(!game.board.ns) game={...game,board:{...game.board,ns:engine.adj(w,h)}};
  return makeProofRenderer({
    element(tag,className,text) {
      const node=new Node();
      node.className=className;
      if(text!==undefined) node.textContent=text;
      return node;
    },
    format,equivalentGroups:engine.equivalentGroups,proofTargets,proofRows,
    focusBoardCell:target=>focusBoardCell(game,buttons,target),
    scrollToTotal() {}
  }).steps(game,move,new Map(),style==='chain' && move.shortest?buildProofChain(move.shortest.rows,move.shortest.conclusions):undefined);
}

function render(seed, confirmed=[], target) {
  const game=seeds.decode(seed), {board,visible,flags}=game;
  const {move}=engine.hint(board,visible,new Set(),new Set(flags),{opening:true,confirmed,target});
  return {move,rows:renderMove(game,move,confirmed)};
}

function renderMove(game,move,confirmed=[],style) {
  const {board}=game;
  const proofTargets=new WeakMap(), proofRows=new WeakMap();
  const descendants=node=>node.children.flatMap(child=>[child,...descendants(child)]);
  const rows=renderSteps({...game,manual:{marked:new Map(confirmed)}},move,proofTargets,proofRows,[],style).children.map(row=>({
    formula:row.children[1].textContent,
    chain:row.children[1].children.filter(node=>node.classes.has('formula-chain-row'))
      .map(node=>node.children.map(part=>part.textContent)),
    note:row.children[2]?.textContent??'',
    noteTargets:row.children[2]?descendants(row.children[2]).filter(node=>proofTargets.has(node)).map(node=>({
      label:node.textContent,cells:[...proofTargets.get(node).cells].sort((a,b)=>a-b)
    })):[],
    clueEquation:row.children[1].classes.has('clue-equation'),
    clueCircles:row.children.slice(1).map(part=>part.children.flatMap(button=>
      button.children.filter(child=>child.classes.has('clue-coordinate')).map(child=>({
        coordinate:child.textContent,
        preview:[...proofTargets.get(button).cells].sort((a,b)=>a-b)
      })))),
    refs:row.querySelectorAll('.proof-note [data-equation]').map(ref=>Number(ref.textContent)),
    previewCells:[...(proofRows.get(row)?.cells??[])].sort((a,b)=>a-b),
    signedAreas:proofRows.has(row)?[...proofRows.get(row).areas.slice(1,3)].map(area=>[...area].sort((a,b)=>a-b)):undefined,
    weights:proofRows.get(row)?.weights?[...proofRows.get(row).weights].map(([v,c])=>[v,c]).sort(([a],[b])=>a-b):undefined,
    totalTargets:descendants(row.children[1]).filter(node=>proofTargets.get(node)?.total).map(node=>node.textContent),
    formulaTargets:descendants(row.children[1]).filter(node=>proofTargets.has(node)).map(node=>({
        label:node.textContent,cells:[...proofTargets.get(node).cells].sort((a,b)=>a-b)
      })),
    safe:row.classes.has('conclusion-safe'), mine:row.classes.has('conclusion-mine')
  }));
  return rows;
}

test("局面 F'!.; 用全盘矩形减去 C3 邻域矩形表示 21 个等价安全格",()=>{
  const seed="F'!.;", game=seeds.decode(seed);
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
  const {shortestTree}=require('../engine/shortest-proof')({});
  const cells=[0,2,3,5], rows=[{vs:cells,rhs:0,source:-1}];
  const game={board:{w:3,h:2,mines:1},visible:[-1,-1,-1,-1,1,-1]};
  const move={shortest:{rows,conclusions:[{cell:0,cells,value:0,tree:shortestTree(rows,0,0)}]}};
  const conclusion=renderMove(game,move,[[1,'mine']]).at(-1);
  assert.equal(conclusion.chain[0][1],'全盘');
  assert.deepEqual(conclusion.formulaTargets[0],{label:'全盘',cells});
});

test('核心推导用确切的线索邻域缩写同类项',()=>{
  const {shortestTree}=require('../engine/shortest-proof')({});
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
  const {shortestTree}=require('../engine/shortest-proof')({});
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
  const {shortestTree}=require('../engine/shortest-proof')({});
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
  const {shortestTree}=require('../engine/shortest-proof')({});
  const rows=[{vs:[1,2],rhs:1,source:4},{vs:[1,3],rhs:1,source:5},{vs:[0,2,3],rhs:2,source:6}];
  const tree=shortestTree(rows,0,0);
  const game={board:{w:4,h:2},visible:[-1,-1,-1,-1,1,1,2,-1]};
  const move={shortest:{rows,conclusions:[{cell:0,value:0,cells:[0],tree}]}};
  const rendered=renderSteps(game,move,new WeakMap(),new WeakMap()).children;
  const [original,bound,result]=rendered.slice(rows.length);
  assert.equal(rendered.length,rows.length+tree.steps+1);
  assert.equal(original.children[1].textContent,'2·B1−A1 = 0');
  assert.match(bound.children[2].textContent,/代入假设并移项.*雷数是整数/);
  for(const row of [bound,result]) {
    assert.deepEqual(row.querySelectorAll('.proof-note [data-equation]').map(ref=>ref.textContent),['4']);
  }
  assert.equal(bound.children[1].children[1].children[0].textContent,'=');
  assert.equal(result.classes.has('conclusion-safe'),true);
  const conclusion=result.children[1].children;
  assert.equal(conclusion[2].children[0].textContent,'≥');
  assert.equal(conclusion[3].children[1].textContent,'2');
});

for(const value of [0,1]) for(const style of ['core','chain']) {
  test(`${style} 把达到边界的独立区域合成一条${value?'全雷':'全安全'}结论`,()=>{
    const {shortestTree}=require('../engine/shortest-proof')({});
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
    const game=seeds.decode(':=t?[');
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
    const game=seeds.decode(':.?RG');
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
  const game=seeds.decode(':.?RG');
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
    [':.?RG','移项并将两边同乘 −1'],
    ['J)[E,,3Nkt','移项并将两边同除以 −2'],
    ['R#Cr(($xZWkTBM','移项并将两边同除以 2'],
  ]) {
    const game=seeds.decode(seed);
    const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
    const rows=renderMove(game,move,[],'chain');
    const firstBound=rows.find(row=>row.note.includes('移项') && row.note.includes('按格数取界'));
    assert.ok(firstBound?.note.includes(operation),`${seed}: ${firstBound?.note}`);
  }
});

test('合并极值已经写成等式时直接把原式标为结论',()=>{
  const game=seeds.decode('B4HRr?p');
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
  const game=seeds.decode('J)[E,,3Nkt');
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
  const game=seeds.decode(':ORN*');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const rows=renderMove(game,move,[],'chain');
  const difference=rows.find(row=>row.formula==='A3:B3=A2 − A1=2 − 1=1');
  assert.deepEqual([...new Set(difference.refs)],[2,1]);
  const [left,right]=difference.refs.map(id=>rows[id-1].formulaTargets[0].cells);
  assert.ok(left.some(cell=>right.includes(cell)));
});

test('核心反证在原式和比较式都已转正时直接引用原式',()=>{
  const {shortestTree}=require('../engine/shortest-proof')({});
  const rows=[{vs:[0,4,5,6,7],rhs:3,source:9},{vs:[0,2],rhs:1,source:11},
    {vs:[0,2,3,5,6,7,8],rhs:4,source:12},{vs:[1,2,4,6,7,8],rhs:2,source:13},
    {vs:[1,2,3,4,8],rhs:2,source:14}];
  const game={board:{w:5,h:3},visible:Array(15).fill(-1)};
  for(const {source,rhs} of rows) game.visible[source]=rhs;
  const conclusions=[[1,1],[8,0]].map(([cell,value])=>({cell,cells:[cell],value,tree:shortestTree(rows,cell,value)}));
  const rendered=renderMove(game,{shortest:{rows,conclusions}},[],'core');
  const result=rendered.at(-1);
  assert.equal(result.formula,'D2 = 0');
  assert.deepEqual(result.refs,[6]);
  assert.equal(rendered[result.refs[0]-1].formula,'B1+2·E1 = 1');
  assert.match(result.note,/式 6 代入假设后要求等于 1.*B1\+2·E1 ≥ 2/);
});

test('核心整理原式直接得出结论时只列一次，并保留来源和答案高亮',()=>{
  const game=seeds.decode(':*X2Y');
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
  const game=seeds.decode(':Q96o');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const matches=renderMove(game,move,[],'core').filter(row=>row.formula==='B3 = 1');
  assert.equal(matches.length,1);
  const [result]=matches;
  assert.equal(result.mine,true);
  assert.match(result.note,/合并同类项/);
  assert.deepEqual(result.signedAreas,[[9],[]]);
});

test('最短结论持续使用圆圈式号和分行连等式，整行悬停取第一个比较式',()=>{
  const {shortestTree}=require('../engine/shortest-proof')({});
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
  const game=seeds.decode('Bjjh`=e');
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
  const game=seeds.decode('6!7');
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
  const game=seeds.decode('Bjjh`=e');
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
    ['>&;a6&r','B3 = 1',[9]],
    [':.?RG','B4:C4 = 2',[13,14]],
    ['J/N/_[4n&o','B3:B4 + E6 = 3',[13,19,34]],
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

test('推导链中间的共享域定值和自然界按正系数高亮',()=>{
  const game=seeds.decode(':=t?[');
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
    [':.?RG',[
      ['A1:C1 + A2 + D1≤−A1:C1',[],['A1','C1']],
    ]],
    ['J)[E,,3Nkt',[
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
  const {shortestTree}=require('../engine/shortest-proof')({});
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
  const {shortestTree}=require('../engine/shortest-proof')({});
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
  const game=seeds.decode(':*X2Y');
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
  const {shortestTree}=require('../engine/shortest-proof')({});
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
  const {shortestTree}=require('../engine/shortest-proof')({});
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
  const game=seeds.decode('J:eVyiz!}');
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
  const {shortestTree}=require('../engine/shortest-proof')({});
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
  const {shortestTree}=require('../engine/shortest-proof')({});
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
  const {shortestTree}=require('../engine/shortest-proof')({});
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
  const game=seeds.decode('J:eVyiz!}'), {board,visible,flags}=game;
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
  const seed='J:eVyiz!}';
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
  const {move,rows}=render('J:eVyiz!}');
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
  const {rows}=render('J:eVyiz!}',[[2,'safe'],[8,'safe'],[14,'safe'],[19,'mine']]);
  const clue=rows.find(row=>row.formula.startsWith('A4='));
  assert.equal(clue.formula,'A4= 2');
  assert.equal(clue.note,'3 − 1（扣除已知雷）');
  assert.deepEqual(clue.clueCircles[1],[]);
  assert.ok(!clue.clueCircles[0][0].preview.includes(19));
});

test('one mixed equality replaces a separate rounding proof of the same cells', () => {
  const {move,rows}=render('>&;a6&r');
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
  const {rows}=render("C('JKn6a1FFf31{");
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
  const {move,rows}=render(':P^qQ');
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
  const {move,rows}=render(':-F6n');
  assert.deepEqual(move.safe,[0,8]);
  assert.deepEqual(move.mines,[14]);
  assert.ok(rows.some(row=>row.note.includes('÷ 2')));
  assert.ok(rows.some(row=>row.mine&&row.formula.includes('C4')));
  assert.ok(rows.some(row=>row.safe));
  assert.ok(rows.every((row,i)=>row.refs.every(ref=>ref>0&&ref<=i)));
});


test('显示不等式和移项后的结论时，正系数变量项统一排在前面',()=>{
  const {comparison,isolateConclusion,terms}=require('../board/region-format');
  assert.deepEqual(comparison([[0,-2],[1,1],[2,-1]],'≤',1,[]).terms.map(t=>t.cells[0]),[1,0,2]);
  assert.deepEqual(comparison([[0,-2],[1,1],[2,-1]],'≤',-1,[]).terms.map(t=>t.cells[0]),[0,2,1]);
  const isolated=isolateConclusion([[0,1],[1,-1],[2,2]],'≤',0,2,0);
  assert.deepEqual(terms(isolated.terms,[]).map(t=>t.cells[0]),[1,0]);
});

function controllerTestElements() {
  const elements=new Map();
  const make=()=>({
    hidden:false,dataset:{},textContent:'',classes:new Set(),
    attributes:new Map(),children:[],contains:()=>false,focus(){},
    addEventListener(){},setAttribute(name,value){this.attributes.set(name,value);},
    append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},
  });
  const $=id=>{
    if(!elements.has(id)) elements.set(id,make());
    return elements.get(id);
  };
  for(const id of ['reasonLayout','proofPane','proof','viewport','totalMines']) {
    const node=$(id);
    node.classList={contains:name=>node.classes.has(name),toggle(name,active){
      if(active) node.classes.add(name); else node.classes.delete(name);
    }};
  }
  $('proof').closest=()=>({parentElement:$('reasonLayout'),querySelector:()=>$('reasonContent')});
  $('reasonStatus').querySelector=$('proofPane').querySelector=()=>$('collapseReason');
  $('viewport').querySelector=()=>$('header');
  $('proofContent').querySelector=selector=>$('proofContent').children.find(node=>selector==='.proof-pending' && node.classes?.has('proof-pending'));
  for(const name of ['focus','hint','solve']) $(name).querySelector=selector=>$(`${name}${selector}`);
  return {$,document:{addEventListener(){},querySelectorAll:()=>[$('collapseReason')]},
    element(_tag,name,text){const node=make();node.classes=new Set(name.split(' '));node.textContent=text;return node;}};
}

test('候选标题和棋盘高亮按整份证明去重计算线索',()=>{
  const {$,element}=controllerTestElements();
  const {prepare}=makeReasonView({$,element,format,chip:()=>element('button','proof-cell')});
  const game={board:{w:5},visible:[0,1,2,-1],flags:new Set()};
  for(const provisional of [true,false]) {
    const result={prior:[{sources:[0,1]}],move:{sources:[1,2],safe:[3],mines:[],provisional}};
    const work=prepare(game,result,true,'core');
    let step;
    do {step=work.next();} while(!step.done);
    const {content,highlight}=step.value;
    const caption=content.children[1].children.find(node=>node.classes.has('proof-caption'));
    assert.match(caption.textContent,/最佳推导 · 3 条线索/);
    assert.deepEqual(highlight.sources,[0,1,2]);
  }
});

test('后台核验的最少线索同步更新推理状态，关闭推导后恢复盘面摘要',()=>{
  const {$}=controllerTestElements();
  const {showVerification}=makeReasonView({$});
  const game={current:{status:'deducible',safe:1,mines:0}};
  const status=()=>$('currentStatus').textContent;
  const clues=()=>$('currentClues').textContent;
  const pending='有确定结论，正在验证最少线索…';

  showVerification(game,false);
  assert.equal(status(),pending);
  assert.equal(clues(),'—');

  showVerification(game,false,35);
  assert.equal(clues(),35);
  assert.equal(status(),'有确定结论');

  showVerification(game,false);
  assert.equal(status(),pending);
  assert.equal(clues(),'—');
});

test('最少线索未能证出时，推理指标显示已证下界',()=>{
  const {$}=controllerTestElements();
  const {showVerification}=makeReasonView({$});
  const bounded={status:'passed',averageClues:1.5,peakClues:3,multiClueRatio:.1,atLeast:{averageClues:true,clues:true}};
  showVerification({current:{status:'deducible',safe:1,mines:0,cluesAtLeast:3},verification:bounded,openingVerification:bounded},false);
  assert.equal($('currentClues').textContent,'≥ 3');
  assert.equal($('averageClues').textContent,'≥ 1.50');
  assert.equal($('peakClues').textContent,'≥ 3');
  const exact={...bounded,atLeast:{averageClues:true,clues:false}};
  showVerification({current:{status:'deducible',safe:1,mines:0},verification:exact,openingVerification:exact},false);
  assert.equal($('currentClues').textContent,'—');
  assert.equal($('peakClues').textContent,3);
});

test('快速检查无证明时自动搜索，打开推导复用搜索，换盘忽略旧结果',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const tasks=[];
  const workers=[];
  const minimumRequests=makeGameRequests({openWorker:()=>{
    const worker={postMessage:data=>tasks.push(data),addEventListener(){},terminate(){}};
    workers.push(worker);
    return worker;
  },onBusyChange(){}});
  const boards=Array.from({length:2},()=>({p:{w:3,h:1,mines:1},visible:[0,-1,-1],
    board:{mines:1},original:{opening:[]},proven:new Set(),flags:new Set(),openingVerification:{status:'passed'}}));
  let game=boards[0], inspect;
  const {scheduleVerification,findMinimumProof,cachedMinimumProof}=makeVerificationController({getGame:()=>game,isEditing:()=>false,
    showVerification(){},controls(){},makeWorkerCode:()=>'',minimumRequests,
    openWorker:()=>inspect={postMessage(){},terminate(){}}});
  function acceptInspection(current) {
    scheduleVerification();
    t.mock.timers.tick(160);
    inspect.onmessage({data:{current}});
  }
  const quick={status:'deducible',safe:1,mines:0,proofStatus:'stuck'};
  acceptInspection(quick);
  assert.equal(game.current.minimumStatus,'searching');
  assert.equal(tasks.length,1);
  const previews=[];
  const result=findMinimumProof(game,value=>previews.push(value));
  assert.equal(tasks.length,1);
  const proof={status:'move',move:{sources:[0]}};
  workers[0].onmessage({data:{progress:proof}});
  assert.deepEqual(previews,[proof]);
  workers[0].onmessage({data:proof});
  assert.equal(await result,proof);
  assert.equal(game.current.clues,1);
  assert.equal(await findMinimumProof(game),proof);
  assert.equal(cachedMinimumProof(game),proof);
  assert.equal(tasks.length,1);

  game=boards[1];
  acceptInspection({status:'budget'});
  const stale=workers.at(-1);
  const candidate={status:'move',position:{status:'deducible',safe:1,mines:0},move:{sources:[0,1],provisional:true}};
  stale.onmessage({data:{progress:candidate}});
  assert.equal(game.current.status,'deducible');
  assert.equal(game.current.minimumStatus,'searching');
  assert.equal(game.current.clues,undefined);
  assert.equal(cachedMinimumProof(game),candidate);
  const pending=findMinimumProof(game);
  game=boards[0];
  scheduleVerification();
  stale.onmessage({data:{status:'move',move:{sources:[0,1]}}});
  assert.equal(await pending,null);
  assert.equal(game.current.clues,1);
  assert.equal(boards[1].current.clues,undefined);
});

test('盘面检查无法启动时，精确核验失败可重试且已开齐的盘面仍判为完成',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const p={w:2,h:2,mines:1}, visible=[-1,1,1,1];
  const game={p,board:p,visible,opened:3,proven:new Set(),flags:new Set(),openingVerification:{status:'passed'}};
  const {$}=controllerTestElements(), {showVerification}=makeReasonView({$});
  let attempts=0;
  const {scheduleVerification,findMinimumProof}=makeVerificationController({getGame:()=>game,isEditing:()=>false,
    makeWorkerCode:()=>'',showVerification:()=>showVerification(game,false),controls(){},
    openWorker(){throw Error('无法启动盘面检查');},minimumRequests:{cancel(){},async ask(_kind,data){
      if(++attempts===1) return {status:'error'};
      return engine.shortestHint(data.p,data.visible,data.proven,data.flags);
    }}});
  scheduleVerification();
  t.mock.timers.tick(160);
  await Promise.resolve();
  assert.equal(attempts,1);
  assert.match($('currentStatus').textContent,/打开推导可重试/);
  assert.equal($('expandPosition').hidden,true);
  await findMinimumProof(game);
  assert.equal(attempts,2);
  assert.equal($('currentStatus').textContent,'所有安全格已开');
  assert.equal($('currentClues').textContent,'—');
});

test('旗子有前置证明时，不打开窗口也能核验完整的最少线索数',async()=>{
  const p={w:5,h:4,mines:7}, flags=new Set([5,14,0,10,4,6]);
  const visible=[-1,3,-1,1,-1,-1,-1,-1,2,-1,-1,-1,2,1,-1,-1,-1,-1,-1,-1];
  const {$}=controllerTestElements(), {showVerification}=makeReasonView({$});
  const game={p,visible,flags,proven:new Set(),current:engine.inspect(p,visible,[],flags),
    verification:{status:'passed'},openingVerification:{status:'passed'}};
  let started=0;
  const minimumRequests={cancel(){},async ask(kind,data){
    assert.equal(kind,'shortest');
    started++;
    return engine.shortestHint(data.p,data.visible,data.proven,data.flags);
  }};
  const verification=makeVerificationController({getGame:()=>game,isEditing:()=>false,makeWorkerCode:()=>'',
    controls(){},showVerification:()=>showVerification(game,false),minimumRequests});
  verification.scheduleVerification();
  assert.equal(started,1);
  assert.equal($('currentClues').textContent,'—');
  await verification.findMinimumProof(game);
  assert.equal(started,1);
  assert.equal($('currentClues').textContent,3);
});

test('后台已验证主证明时，较晚到达的盘面检查不会降级线索摘要',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const p={w:5,h:4,mines:7}, flags=new Set([5,14,0,10,4,6]);
  const visible=[-1,3,-1,1,-1,-1,-1,-1,2,-1,-1,-1,2,1,-1,-1,-1,-1,-1,-1];
  const game={p,board:p,visible,flags,proven:new Set(),original:{opening:[]},openingVerification:{status:'passed'}};
  const {$}=controllerTestElements(), {showVerification}=makeReasonView({$});
  const {promise:batch,resolve:finishBatch}=Promise.withResolvers();
  let inspect, report, starts=0, refreshes=0, verified;
  const verification=makeVerificationController({getGame:()=>game,isEditing:()=>false,makeWorkerCode:()=>'',
    controls(){refreshes++;},showVerification:()=>showVerification(game,false),openWorker:()=>inspect={postMessage(){},terminate(){}},
    minimumRequests:{cancel(){},ask(_kind,_data,onProgress){starts++;report=onProgress;return batch;}}});
  verification.scheduleVerification();
  const pending=verification.findMinimumProof(game);
  engine.shortestHint(p,visible,[],flags,{onVerified:result=>{verified=result;}});
  assert.equal(verified.batchPending,true);
  assert.equal(verified.move.sources.length,3);
  report(verified);
  const beforeInspection=$('currentClues').textContent;

  t.mock.timers.tick(160);
  const current=engine.inspect(p,visible,[],flags);
  assert.equal(current.status,'deducible');
  assert.equal(current.clues,undefined);
  inspect.onmessage({data:{current}});
  assert.equal($('currentClues').textContent,3,'初步检查应保留已验证的最少线索');
  assert.equal(beforeInspection,3,'摘要应在主证明通过核验后立即更新');
  assert.equal($('currentStatus').textContent,'有确定结论');
  assert.equal(verification.cachedMinimumProof(game),verified);
  assert.equal(starts,1);

  const beforeBatch=refreshes;
  finishBatch({status:'error'});
  await pending;
  assert.equal(refreshes,beforeBatch,'主证明已同步后无需在补齐失败时重复刷新摘要');
  assert.equal($('currentClues').textContent,3,'补齐失败只影响其余结论');
  assert.equal($('currentStatus').textContent,'有确定结论');
});

test('精确核验结果能纠正盘面摘要里已有的线索数',async()=>{
  const p={w:4,h:2,mines:2}, visible=[-1,2,-1,1,-1,-1,2,-1], flags=new Set([2,4,5]);
  const game={p,visible,flags,proven:new Set(),manual:{marked:new Map([[2,'mine']])},
    current:{status:'deducible',safe:3,mines:0,clues:2,partial:false}};
  const {$}=controllerTestElements(), {showVerification}=makeReasonView({$});
  const show=()=>showVerification(game,false);
  const {findMinimumProof}=makeVerificationController({getGame:()=>game,isEditing:()=>false,makeWorkerCode:()=>'',
    controls(){},showVerification:show,minimumRequests:{async ask(_kind,data){
      const {p,visible,proven,flags,confirmed}=data;
      return engine.shortestHint(p,visible,proven,flags,{confirmed});
    }}});
  show();
  assert.equal($('currentClues').textContent,2);
  const checked=await findMinimumProof(game);
  assert.deepEqual(checked.move.sources,[3]);
  assert.equal($('currentClues').textContent,1);
  assert.equal($('currentStatus').textContent,'有确定结论');
});

test('同一局面的核验失败和重试不会覆盖已有最佳证明',async()=>{
  const game={p:{},visible:[],proven:new Set(),flags:new Set()};
  let progress, finish;
  const minimumRequests={
    ask(_kind,_data,onProgress) {
      progress=onProgress;
      return new Promise(resolve=>{finish=resolve;});
    },
    cancel() {},
  };
  const {findMinimumProof,cachedMinimumProof}=makeVerificationController({
    getGame:()=>game,isEditing:()=>false,makeWorkerCode:()=>'',minimumRequests,
  });
  const result=(steps,provisional=true,batchPending=false)=>({status:'move',batchPending,
    move:{provisional,sources:[1,2,3],shortest:{steps}}});
  let pending=findMinimumProof(game);
  const candidate=result(2);
  progress(candidate);
  finish({status:'error'});
  await pending;
  assert.equal(cachedMinimumProof(game),candidate);

  const updates=[];
  pending=findMinimumProof(game,value=>updates.push(value));
  assert.equal(cachedMinimumProof(game),candidate);
  progress(result(3));
  assert.deepEqual(updates,[]);
  const verified=result(1,false,true);
  progress(verified);
  assert.deepEqual(updates,[verified]);
  finish({status:'error'});
  await pending;

  pending=findMinimumProof(game,value=>updates.push(value));
  progress(result(1));
  assert.equal(cachedMinimumProof(game),verified);
  assert.deepEqual(updates,[verified]);
  const complete=result(1,false);
  finish(complete);
  assert.equal(await pending,complete);
  assert.equal(cachedMinimumProof(game),complete);
});

test('关闭重开同一局面时保留已经显示的更短快速推导',async()=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={p:{},visible:[1,-1,0],flags:new Set(),proven:new Set()};
  const quick={status:'move',prior:[],move:{sources:[0]}};
  const longer={status:'move',prior:[],move:{sources:[0,2],shortest:{steps:1},provisional:true}};
  let report;
  const verification=makeVerificationController({getGame:()=>game,isEditing:()=>false,makeWorkerCode:()=>'',
    minimumRequests:{ask(_kind,_data,notify){report=notify;return new Promise(()=>{});}}});
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},next:async()=>quick,verification});
  await proof.requestHint($('hint'),'hint');
  report(longer);
  assert.deepEqual(proof.currentShownStep().move.sources,[0]);
  proof.closeProof();
  await proof.requestHint($('hint'),'hint');
  assert.deepEqual(proof.currentShownStep().move.sources,[0]);
});

function roundHarness({$,game,gameRequests,proof,makeManualBatch,showMarks}) {
  return makeRoundController({$,engine,gameModel:makeGameModel({engine,seeds}),makeManualBatch,
    gameRequests,getGame:()=>game,isEditing:()=>false,ready:()=>true,generation:{searching:false},proof,
    feedback:{handoff(){},sound(){},tile(){}},boardView:{buttons:[]},boardOverlays:{},
    controls(){},render(){},say(){},dismissSearchResult(){},scheduleVerification:showMarks??(()=>{}),
    discardOpenedMarks(){}});
}

function proofHarness(ui,{game,gameRequests,next,stageStep,findMinimumProof=async()=>null,verification,events=[],reasonView,previewNext=next}) {
  verification??={...makeVerificationController({makeWorkerCode:()=>''}),findMinimumProof,rememberQuickProof(){}};
  return makeProofController({...ui,viewport:ui.$('viewport'),
    reasonView:{showVerification(){},display(_game,result,weak){events.push(['display',result.status,weak]);},...reasonView},
    proofTargets:new WeakMap(),proofRows:new WeakMap(),boardView:{buttons:[]},boardOverlays:{paintProofAreas(){}},
    getGame:()=>game,isEditing:()=>false,isAuto:()=>false,getRun:()=>0,
    getSelectionPreview:()=>null,getDefaultSelection:()=>null,ready:()=>true,gameRequests,
    shortestRequests:{cancel:gameRequests.cancel,ask:async()=>null},verification,next,previewNext,stageStep,
    controls(){},render(){},dismissSearchResult(){},clearSelection(){},compactReason:{matches:false},
    makeLayout:()=>({syncProofLayout(){},observe(){}}),makeHoverView:makeProofHoverView});
}

test('快速提示未返回时也显示后台候选和已验证结果，迟到的提示不覆盖已验证结果',async()=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={visible:[1,-1,0],flags:new Set()};
  const candidate={status:'move',prior:[],move:{sources:[0,2],shortest:{steps:2},provisional:true}};
  const verified={status:'move',prior:[],move:{sources:[0],shortest:{steps:1},provisional:false}};
  const quick=Promise.withResolvers(), exact=Promise.withResolvers();
  let report,cancellations=0;
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){cancellations++;}},next:()=>quick.promise,
    findMinimumProof:(_game,notify)=>{report=notify;return exact.promise;}});
  const opening=proof.requestHint($('hint'),'hint');
  const cancellationsBeforeVerification=cancellations;
  assert.equal(typeof report,'function','后台搜索应在快速提示仍在计算时发布进度');
  report(candidate);
  assert.equal(proof.currentShownStep(),candidate);
  assert.equal(cancellations,cancellationsBeforeVerification);
  exact.resolve(verified);
  await Promise.resolve();
  assert.equal(proof.currentShownStep(),verified);
  assert.equal(cancellations,cancellationsBeforeVerification+1);
  assert.match($('proofProgress').textContent,/找到了更短的方案/);
  quick.resolve(candidate);
  await opening;
  assert.equal(proof.currentShownStep(),verified);
});

test('同样长的核验结果若换了结论，会重绘公式而不是只修改标题',async()=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={visible:[1,-1,-1,0],flags:new Set()};
  const result=(cell,provisional)=>({status:'move',prior:[],move:{sources:[0,3],safe:[cell],mines:[],provisional,
    shortest:{rows:[],steps:1,conclusions:[{cell,cells:[cell],value:0,tree:{factors:[[0,1n]]}}]}}});
  const candidate=result(1,true);
  const verified={...result(2,false),verifiedCandidate:true};
  const exact=Promise.withResolvers(), shown=[], captions=[];
  let report;
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},next:async()=>null,
    findMinimumProof:(_game,notify)=>{report=notify;return exact.promise;},
    reasonView:{display(_game,snapshot){shown.push(snapshot);},updateCaption(move){captions.push(move.provisional);}}});
  await proof.requestHint($('hint'),'hint');
  report(candidate);
  assert.equal(proof.currentShownStep(),candidate);
  report({...structuredClone(candidate),batchPending:true,verifiedCandidate:true,
    move:{...structuredClone(candidate.move),provisional:false}});
  assert.deepEqual(shown,[candidate]);
  assert.deepEqual(captions,[false]);
  exact.resolve(verified);
  await Promise.resolve();
  assert.deepEqual(shown,[candidate,verified]);
  assert.equal(proof.currentShownStep(),verified);
});

test('候选分帧渲染失败后仍发布已经排队的最短证明',async t=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={visible:Array(512).fill(-1),flags:new Set()};
  const candidate={status:'move',prior:[],move:{sources:[0,2],shortest:{rows:[],conclusions:[],steps:2},provisional:true}};
  const verified={status:'move',prior:[],move:{sources:[0],shortest:{rows:[],conclusions:[],steps:1}}};
  const exact=Promise.withResolvers(), frames=[], rendered=[];
  const originalFrame=globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame=callback=>frames.push(callback);
  t.after(()=>{
    if(originalFrame) globalThis.requestAnimationFrame=originalFrame;
    else delete globalThis.requestAnimationFrame;
  });
  let report;
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},next:async()=>null,
    findMinimumProof:(_game,notify)=>{report=notify;return exact.promise;},
    reasonView:{
      *prepare(_game,result){
        if(result===candidate) {
          exact.resolve(verified);
          throw new Error('候选公式无法呈现');
        }
        return result;
      },
      showPrepared(result){rendered.push(result);},
    }});
  await proof.requestHint($('hint'),'hint');
  report(candidate);
  assert.equal(frames.length,1);
  frames.shift()();
  await new Promise(setImmediate);
  frames.shift()?.();
  await new Promise(setImmediate);
  assert.deepEqual(rendered,[verified]);
  assert.equal(proof.currentShownStep(),verified);
  assert.doesNotMatch($('proofProgress').textContent,/显示失败|尚未确认最短/);
});

test('已经到达的核验结论跳过尚未展示的候选公式',async t=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={visible:Array(512).fill(-1),flags:new Set()};
  const early={status:'move',prior:[],move:{sources:[0,2,4]}};
  const candidate={status:'move',prior:[],move:{sources:[0,2],shortest:{rows:[],conclusions:[],steps:2},provisional:true}};
  const verified={status:'move',prior:[],move:{sources:[0],shortest:{rows:[],conclusions:[],steps:1}}};
  const exact=Promise.withResolvers(), frames=[], rendered=[];
  const originalFrame=globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame=callback=>frames.push(callback);
  t.after(()=>{
    if(originalFrame) globalThis.requestAnimationFrame=originalFrame;
    else delete globalThis.requestAnimationFrame;
  });
  let report;
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},next:async()=>early,
    findMinimumProof:(_game,notify)=>{report=notify;return exact.promise;},
    reasonView:{
      display(_game,result){rendered.push(result);},
      *prepare(_game,result){return result;},
      showPrepared(result){rendered.push(result);},
    }});
  await proof.requestHint($('hint'),'hint');
  const first=proof.currentShownStep();
  assert.ok(first.move.provisional);
  report(candidate);
  exact.resolve(verified);
  await Promise.resolve();
  assert.equal(frames.length,1);
  frames.shift()();
  await new Promise(setImmediate);
  assert.equal(proof.currentShownStep(),first,'下一帧应该保留当前可见的公式');
  frames.shift()();
  await new Promise(setImmediate);
  assert.deepEqual(rendered,[first,verified]);
  assert.equal(proof.currentShownStep(),verified);
});

test('快速提示先返回时标为待核验，同线索数的精确候选可接替',async()=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={visible:[1,-1,0],flags:new Set()};
  const quick={status:'move',prior:[],move:{sources:[0,2]}};
  const candidate={status:'move',prior:[],move:{sources:[0,2],shortest:{steps:1},provisional:true}};
  let report;
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},next:async()=>quick,
    findMinimumProof:(_game,notify)=>{report=notify;return new Promise(()=>{});}});
  await proof.requestHint($('hint'),'hint');
  assert.equal(proof.currentShownStep()?.move.provisional,true);
  assert.match($('proofProgress').textContent,/尚未确认最短/);
  report(candidate);
  assert.equal(proof.currentShownStep(),candidate);
  assert.doesNotMatch($('proofProgress').textContent,/找到了更短的方案/);
});

test('求解一步未改变棋盘时，窗口继续接收当前推导的核验结果',async()=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={visible:[1,-1,0],flags:new Set()};
  const quick={status:'move',prior:[],move:{sources:[0,2]}};
  const verified={status:'move',prior:[],move:{sources:[0],shortest:{steps:1}}};
  const exact=Promise.withResolvers();
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},next:async()=>quick,
    findMinimumProof:()=>exact.promise,stageStep:async()=>false});
  await proof.requestHint($('hint'),'hint');
  await proof.requestHint($('apply'));
  exact.resolve(verified);
  await Promise.resolve();
  assert.equal(proof.currentShownStep(),verified);
});

test('未显示候选时求解一步没有落标，已核验结果仍回填',async()=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={visible:[1,-1,0],flags:new Set()};
  const verified={status:'move',prior:[],move:{sources:[0],shortest:{steps:1}}};
  const quick=Promise.withResolvers(), exact=Promise.withResolvers();
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},previewNext:()=>quick.promise,
    next:async()=>({status:'minimum-unavailable'}),findMinimumProof:()=>exact.promise,stageStep:async()=>false});
  const opening=proof.requestHint($('hint'),'hint');
  await proof.requestHint($('apply'));
  exact.resolve(verified);
  await Promise.resolve();
  assert.equal(proof.currentShownStep(),verified);
  quick.resolve(null);
  await opening;
});

test('停止求解控件只在状态变化时更新，并立即作废待处理工作',async()=>{
  const {$}=controllerTestElements();
  const calls=[];
  const label=$('solvespan');
  label.textContent='自动求解';
  $('solveuse').setAttribute=(...args)=>calls.push(args);
  Object.defineProperty($('solve'),'innerHTML',{set(){throw Error('不应重建停止按钮');}});
  const worker={postMessage(){},addEventListener(){},terminate(){calls.push('terminate');}};
  const gameRequests=makeGameRequests({openWorker:()=>worker,onBusyChange(){}});
  const game={visible:[],proven:new Set(),flags:new Set(),original:{opening:[]}};
  const round=roundHarness({$,game,gameRequests,proof:{currentShownStep(){},cancelProofRequest(){},showAutoStopped(){}}});
  const result=$('solve').onclick();
  assert.equal(gameRequests.busy,true);
  round.updateSolveControl(true);
  round.updateSolveControl(true);
  assert.equal(label.textContent,'停止求解');
  assert.equal(calls.filter(Array.isArray).length,1);
  $('solve').onclick();
  assert.equal(gameRequests.busy,false);
  await result;
  assert.equal(round.run,2);
  assert.equal(round.auto,false);
  assert.deepEqual(calls,[['href','#stopIcon'],'terminate']);
});

test('最短推导的候选不结束请求，取消后丢弃候选和最终结果',async()=>{
  const events=[];
  const worker={postMessage(){},addEventListener(){},terminate(){events.push('取消');}};
  const requests=makeGameRequests({openWorker:()=>worker,onBusyChange:()=>{}});
  const result=requests.ask('shortest',{},candidate=>events.push(candidate));
  worker.onmessage({data:{progress:'可用推导'}});
  assert.equal(requests.busy,true);
  requests.cancel();
  worker.onmessage({data:{progress:'迟到候选'}});
  worker.onmessage({data:{status:'move'}});
  assert.equal(await result,null);
  assert.deepEqual(events,['可用推导','取消']);
});

test('提交后自动刷新的线索可立即关闭，取消后不渲染旧结果',async()=>{
  const ui=controllerTestElements(), {$}=ui, events=[];
  const worker={postMessage(){},addEventListener(){},terminate(){events.push('terminate');}};
  const gameRequests=makeGameRequests({openWorker:()=>worker,onBusyChange(){}});
  const game={state:'playing',visible:[0,-1,-1],opened:1,board:{mines:1},
    flags:new Set(),proven:new Set(),notes:{discardConfirmations(){}},
    manual:{done:true,cells:kind=>kind==='mine'?[1]:[]}};
  let initial=true;
  const proof=proofHarness(ui,{game,gameRequests,events,next:()=>{
    if(initial) {initial=false;return Promise.resolve({status:'confirmed'});}
    return gameRequests.ask('hint',{});
  }});
  const round=roundHarness({$,game,gameRequests,proof});
  await proof.requestHint($('focus'),'focus');
  assert.equal(proof.visible,true);
  events.length=0;
  $('commitMarks').onclick();
  assert.equal(gameRequests.busy,true);
  const handle=worker.onmessage;
  $('focus').onclick();
  assert.equal(proof.visible,false);
  assert.equal(gameRequests.busy,false);
  handle({data:{status:'confirmed'}});
  await Promise.resolve();
  assert.deepEqual(events,['terminate']);
  assert.equal(game.flags.has(1),true);
  assert.equal(round.auto,false);
});

test('求解一步落红标后按新局面刷新，并保留原模式和折叠状态',async()=>{
  for(const scenario of [{mode:'hint'},{mode:'focus'},{mode:'hint',done:true},{},{mode:'hint',close:true}]) {
    const ui=controllerTestElements(), {$}=ui, events=[];
    const game={flags:new Set(),judgment:{status:'complete',state:['safe']}};
    const gameRequests={busy:false,cancel(){}};
    let initial=!!scenario.mode, round;
    const proof=proofHarness(ui,{game,gameRequests,events,next:async()=>{
      if(initial) {initial=false;return {status:'confirmed'};}
      if(game.manual?.marked.size) {events.push(['preview',[...game.manual.marked]]);return {status:'confirmed'};}
      return {move:{safe:[0],mines:[]}};
    },stageStep:result=>round.stageStep(result)});
    round=roundHarness({$,game,gameRequests,proof,makeManualBatch:()=>({
      done:false,marked:new Map(),recordStep(safe){this.marked.set(safe[0],'safe');this.done=!!scenario.done;}
    }),showMarks:()=>{
      events.push(['marked',[...game.manual.marked]]);
      if(scenario.close) proof.closeProof();
    }});
    if(scenario.mode) await proof.requestHint($(scenario.mode),scenario.mode);
    $('collapseReason').onclick();
    events.length=0;
    await proof.requestHint($('apply'));
    const expected=[['marked',[[0,'safe']]]];
    if(scenario.mode && !scenario.close) {
      if(!scenario.done) expected.push(['preview',[[0,'safe']]]);
      expected.push(['display','confirmed',scenario.mode==='focus']);
    }
    assert.deepEqual(events,expected);
    assert.equal($('reasonLayout').classes.has('reason-collapsed'),true);
    assert.equal(proof.visible,!!scenario.mode&&!scenario.close);
    if(!scenario.mode) {
      await proof.requestHint($('hint'),'hint');
      assert.equal($('reasonLayout').classes.has('reason-collapsed'),false);
      assert.equal(proof.visible,true);
    }
  }
});

test('两个方向的界真正参与回代时，共享域仍逐层展示',()=>{
  const game=seeds.decode(':%6Y%');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const chain=renderMove(game,move,[],'chain');
  const joint=chain.find(row=>row.formula==='C2:C4 = 2');
  const [lower,upper]=joint.refs.map(number=>chain[number-1]);
  assert.deepEqual(lower.chain.slice(2),[['≥','4 − 2'],['=','2']]);
  assert.deepEqual(upper.chain.slice(2),[['≤','2 − 0'],['=','2']]);
  assert.ok(upper.refs.some(ref=>chain[ref-1].chain.at(-2)?.[1]==='3 − 1'));
  assert.deepEqual(joint.formulaTargets[0].cells,[6,10,14]);
  const [mine]=chain.filter(row=>row.mine);
  assert.ok(mine.refs.includes(chain.indexOf(joint)+1));
  assert.deepEqual(mine.chain.slice(2),[['=','4 − 2'],['=','2']]);
});

test('直接相减已经定格时，推导链只显示一条有依据的结论',()=>{
  const game=seeds.decode('B^,8zg&');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const chain=renderMove(game,move,[],'chain');
  const [result]=chain.slice(2);
  assert.equal(chain.length,3);
  assert.deepEqual(result.chain,[['','C3:C5'],['=','B4 − A4'],['=','1 − 1'],['=','0']]);
  assert.deepEqual(result.refs,[2,1]);
  assert.equal(result.safe,true);
  assert.deepEqual(result.formulaTargets[0].cells,[12,17,22]);
  assert.deepEqual(result.signedAreas,[[12,17,22],[]]);
});

for(const [seed,formula,mines,safe] of [
  ['B<PHKp1',['B1:D1 − B4:C4','C2 − C3','4 − 2','2'],[1,3],[16,17]],
  [':/Ty{',['A3 − C1','A2 − B1','2 − 1','1'],[8],[2]],
]) test(`局面 ${seed} 一次相减同时确认雷格和安全格`,()=>{
  const game=seeds.decode(seed);
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const chain=renderMove(game,move,[],'chain');
  assert.equal(chain.length,3);
  const result=chain[2];
  assert.deepEqual(result.chain,formula.map((text,i)=>[i?'=':'',text]));
  assert.equal(result.mine,true);
  assert.equal(result.safe,true);
  assert.deepEqual(result.signedAreas,[mines,safe]);
  assert.deepEqual(result.formulaTargets.slice(0,2).map(({cells})=>cells),[mines,safe]);
  assert.match(result.note,/前项每格都有雷.*后项每格都安全/);
});

test('54 条线索的实盘先在共享区合界，再回代确定两侧独占格',()=>{
  const seed="_%#/Xd/P8EPzjr&w'P8UtMAo9Fo=(Xs[`zKC~~g[9_gHEPtWphH/_$Xb|=X9xhZ/P//I,o:i7J)MO)ofQV1iwkj(-ev4f;CAq&J@e";
  const game=seeds.decode(seed);
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  assert.equal(move.shortest.rows.length,54);
  const owners=new Map();
  for(const {vs} of move.shortest.rows) for(const cell of vs) owners.set(cell,(owners.get(cell)??0)+1);
  const shared=[...owners].filter(([,count])=>count===2).map(([cell])=>cell).sort((a,b)=>a-b);
  const traces=buildProofChain(move.shortest.rows,move.shortest.conclusions);
  const joint=[...new Set(traces)];
  assert.equal(joint.length,2);
  assert.ok(joint.every(trace=>trace?.joint));
  for(const {fact} of joint) {
    const bound=fact.kind==='settled'?fact.value===0?fact.upper:fact.lower:fact;
    const exact=bound.terms.find(({from})=>from.kind==='settled')?.from;
    assert.deepEqual(exact?.cells,shared);
    assert.equal(exact.value,67);
    assert.equal(exact.lower.side,'low');
    assert.equal(exact.upper.side,'high');
    const covering=new Set([...exact.lower.factors,...exact.upper.factors].map(([row])=>row));
    assert.equal(covering.size,54);
  }
  const core=renderMove(game,move,[],'core');
  const chain=renderMove(game,move,[],'chain');
  assert.equal(core.filter(row=>row.note.includes('线索式')).length,1);
  assert.equal(chain.filter(row=>row.note.includes('线索式')).length,0);
  const stages=chain.filter(row=>row.note.includes('内代入式'));
  assert.equal(stages.length,54);
  assert.equal(stages.filter(row=>row.note.includes('按互不相交的区域分项')).length,2);
  const premises=stages.map(row=>row.refs.at(-1));
  assert.deepEqual(premises.sort((a,b)=>a-b),Array.from({length:54},(_,i)=>i+1));
  const partitionCells=new Set();
  for(const stage of stages) {
    const [previous,added]=stage.refs;
    if(added) assert.ok(chain[previous-1].note.includes('内代入式'));
    const scope=move.shortest.rows[(added??previous)-1].vs;
    assert.ok(stage.noteTargets.some(({cells})=>scope.length===cells.length && scope.every(cell=>cells.includes(cell))));
    for(const cell of scope) partitionCells.add(cell);
    if(!added) {
      const active=stage.formulaTargets.filter(({label})=>label!=='剩余项');
      assert.deepEqual(active.map(({cells})=>cells),[scope]);
    } else {
      assert.ok(stage.formula.startsWith('上一式左侧'));
      assert.ok(stage.formulaTargets.every(({label})=>label==='剩余项'));
    }
    const remainder=stage.formulaTargets.at(-1);
    if(remainder) {
      assert.equal(remainder.label,'剩余项');
      assert.ok(remainder.cells.length>0 && remainder.cells.every(cell=>!partitionCells.has(cell)));
      assert.deepEqual(stage.previewCells,remainder.cells,stage.formula);
      assert.deepEqual(stage.signedAreas,[remainder.cells,[]],stage.formula);
    } else {
      const left=[...partitionCells].sort((a,b)=>a-b);
      assert.deepEqual(stage.previewCells,left,stage.formula);
      assert.deepEqual(stage.signedAreas,[left,[]],stage.formula);
      partitionCells.clear();
    }
  }
  assert.deepEqual(stages.filter(row=>!row.formulaTargets.length).map(row=>row.formula),
    ['上一式左侧 = 125','上一式左侧 = 67']);
  assert.deepEqual(chain.filter(row=>row.safe || row.mine).map(row=>[row.safe,row.mine]).sort(),
    [[false,true],[true,false]]);
  const sharedIndex=chain.findIndex(row=>row.note.includes('上下界相同') && row.formulaTargets.some(({cells})=>
    cells.length===shared.length && cells.every((cell,i)=>cell===shared[i])));
  assert.ok(sharedIndex>=0);
  assert.ok(chain.filter(row=>row.safe || row.mine).every(row=>
    row.note.includes('回代共享区') && row.refs.includes(sharedIndex+1)));
});

test('合并四线索实盘的结论时保留共享区的闭合及两侧回代',()=>{
  const game=seeds.decode('J/N/_[4n&o');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const chain=renderMove(game,move,[],'chain');
  const relation=chain.findIndex(row=>row.note.includes('约束闭合'))+1;
  assert.ok(relation>0);
  assert.equal(chain[relation-1].formula,'C3 = D6');
  const substitutions=chain.flatMap((row,i)=>row.note.includes('回代到')?[i+1]:[]);
  assert.equal(substitutions.length,2);
  assert.ok(substitutions.every(i=>chain[i-1].refs.includes(relation)));
  const results=chain.filter(row=>row.mine);
  assert.equal(results.length,1);
  assert.equal(results[0].formula,'B3:B4 + E6 = 3');
  assert.deepEqual(results[0].refs,substitutions);
  assert.deepEqual(results[0].signedAreas,[[13,19,34],[]]);
});

test('合并安全结论引用两条共享域定值的回代',()=>{
  const game=seeds.decode('B##qkH1T');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const chain=renderMove(game,move,[],'chain');
  const results=chain.filter(row=>row.safe);
  assert.equal(results.length,1);
  const [result]=results;
  assert.equal(result.formula,'B1 + A5:C5 = 0');
  assert.deepEqual(result.signedAreas,[[1,20,22],[]]);
  const resultIndex=chain.indexOf(result);
  const expected=[['B1','A2:B2 = 1'],['A5:C5','A4:C4 = 2']];
  assert.equal(result.refs.length,expected.length);
  for(const [i,[area,shared]] of expected.entries()) {
    const ref=result.refs[i];
    const settled=chain.findIndex(row=>row.formula===shared && row.note.includes('共享区的上下界相同'));
    assert.ok(settled>=0 && settled+1<ref && ref<=resultIndex);
    const substitution=chain[ref-1];
    assert.equal(substitution.chain[0][1],area);
    assert.deepEqual(substitution.chain.at(-1),['=','0']);
    assert.ok(substitution.refs.includes(settled+1));
  }
});

test('同一线索能回代共享域时直接得到一条合并连等式',()=>{
  const game=seeds.decode('J%EHb{=wS9');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const chain=renderMove(game,move,[],'chain');
  const results=chain.filter(row=>row.safe);
  assert.equal(results.length,1);
  const [result]=results;
  assert.deepEqual(result.chain[0],['','A4 + C5']);
  assert.deepEqual(result.chain.slice(-2),[['=','1 − 1'],['=','0']]);
  assert.deepEqual(result.formulaTargets.slice(0,2),[{label:'A4',cells:[18]},{label:'C5',cells:[26]}]);
  const shared=chain.findIndex(row=>row.formula==='C3:C4 = 1');
  assert.ok(shared>=0 && shared<chain.indexOf(result));
  assert.ok(result.refs.includes(shared+1));
  const clue=chain.findIndex(row=>row.formula==='B4 = 1');
  assert.ok(clue>=0 && result.refs.includes(clue+1));
  assert.ok(chain.every(row=>!['A4','C5'].includes(row.chain[0]?.[1])));
});

for(const {seed,value,formula,shared,cells} of [
  {seed:'BF!*-%=',value:1,formula:'C5 + B3 = 2',shared:'C3:D3 = 1',cells:[11,22]},
  {seed:"Z#'zJ1RwzA4{hZd]IP",value:0,formula:'G6 + H4:H6 = 0',shared:'E7:G7=F8 − E8≥3 − 1=2',cells:[31,39,46,47]},
]) test(`合并结论沿实际依赖保留跨线索的区域界 ${seed}`,()=>{
  const game=seeds.decode(seed);
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const chain=renderMove(game,move,[],'chain');
  const results=chain.filter(row=>value?row.mine:row.safe);
  assert.equal(results.length,1);
  const [result]=results;
  const resultIndex=chain.indexOf(result);
  assert.equal(result.formula,formula);
  assert.deepEqual(result.formulaTargets.flatMap(target=>target.cells).sort((a,b)=>a-b),cells);
  const ancestors=new Set();
  const pending=result.refs.slice();
  while(pending.length) {
    const ref=pending.pop();
    if(ancestors.has(ref)) continue;
    assert.ok(ref>0 && ref<=resultIndex);
    ancestors.add(ref);
    pending.push(...chain[ref-1].refs);
  }
  assert.ok(ancestors.size>result.refs.length,'合并式必须引用传递过程');
  assert.ok([...ancestors].some(ref=>chain[ref-1].formula===shared),'合并式没有用到实际的共享区界');
});

test('正向传播无法闭合时，推导链引用证书中实际收紧的区域界',()=>{
  const {shortestTree}=require('../engine/shortest-proof')({});
  const rows=[[[1,7],1],[[0,1,2,5,7],3],[[3,6],1],[[2,3,4,5],2],[[1,3,4,5],2],[[0,4,5,7],2]]
    .map(([vs,rhs],i)=>({vs,rhs,source:8+i}));
  const game={board:{w:14,h:1},visible:[...Array(8).fill(-1),...rows.map(row=>row.rhs)]};
  const tree=shortestTree(rows,6,1);
  assert.equal(tree.steps,2);
  const goal={cell:6,cells:[6],value:1,tree};
  const move={shortest:{rows,conclusions:[goal]}};
  const core=renderMove(game,move,[],'core'), chain=renderMove(game,move,[],'chain');
  assert.notDeepEqual(chain,core);
  const scope=chain.findIndex(row=>row.formula==='G1 = 0')+1;
  const passedBound=chain.findIndex(row=>row.formula==='B1 ≥ 1')+1;
  assert.ok(scope>0 && passedBound>scope);
  assert.deepEqual(chain[scope-1].signedAreas,[[6],[]]);
  assert.deepEqual(chain[passedBound-1].signedAreas,[[1],[]]);
  const rejected=chain.findIndex((row,i)=>i+1>passedBound && row.note.includes('超出该范围'))+1;
  assert.ok(rejected>passedBound);
  assert.ok(chain[rejected-1].refs.includes(passedBound));
  assert.deepEqual(chain.at(-1).refs,[scope,rejected]);
  assert.equal(chain.at(-1).formula,'G1 = 1');
  assert.equal(chain.at(-1).mine,true);
});
