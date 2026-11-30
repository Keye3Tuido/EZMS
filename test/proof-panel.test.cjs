const test = require('node:test');
const assert = require('node:assert/strict');
const {focusBoardCell} = require('../features/marking/view');
const engine = require('../engine/index');
const format = require('../board/region-format');
const makeProofRenderer = require('../features/proof/formula-view');
const makeGameRequests = require('../worker/game-requests');
const makeGameModel = require('../board/position-model');
const seeds = require('../features/seed/codec')(engine.adj);
const makeProofController=require('../features/proof/controller');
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
    format,equivalentGroups:engine.equivalentGroups,buildChain:require('../features/proof/chain').buildProofChain,proofTargets,proofRows,
    focusBoardCell:target=>focusBoardCell(game,buttons,target),
    scrollToTotal() {}
  }).steps(game,move,new Map(),style);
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
    clueEquation:row.children[1].classes.has('clue-equation'),
    clueCircles:row.children.slice(1).map(part=>part.children.flatMap(button=>
      button.children.filter(child=>child.classes.has('clue-coordinate')).map(child=>({
        coordinate:child.textContent,
        preview:[...proofTargets.get(button).cells].sort((a,b)=>a-b)
      })))),
    refs:row.querySelectorAll('.proof-note [data-equation]').map(ref=>Number(ref.textContent)),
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

test('最短推导独立渲染整数界和结论，共用线索前提',()=>{
  const {shortestTree}=require('../engine/shortest-proof')({});
  const rows=[{vs:[1,2],rhs:1,source:4},{vs:[1,3],rhs:1,source:5},{vs:[0,2,3],rhs:2,source:6}];
  const tree=shortestTree(rows,0,0);
  const game={board:{w:4,h:2},visible:[-1,-1,-1,-1,1,1,2,-1]};
  const move={shortest:{rows,conclusions:[{cell:0,value:0,cells:[0],tree}]}};
  const rendered=renderSteps(game,move,new WeakMap(),new WeakMap()).children;
  assert.equal(rendered.length,rows.length+tree.steps);
  assert.match(rendered[3].children[2].textContent,/雷数是整数/);
  assert.ok(rendered[3].querySelectorAll('.proof-note [data-equation]').length>0);
  assert.equal(rendered[3].children[1].children[1].children[0].textContent,'=');
  assert.equal(rendered[4].classes.has('conclusion-safe'),true);
  const conclusion=rendered[4].children[1].children;
  assert.equal(conclusion[2].children[0].textContent,'≥');
  assert.equal(conclusion[3].children[1].textContent,'2');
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
  assert.deepEqual(refs.map(ref=>Number(ref.textContent)),[2,1,3]);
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

test('只有常数的最短结论整行保留答案格高亮',()=>{
  const game=seeds.decode('6!7');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const previews=new WeakMap();
  const conclusion=renderSteps(game,move,new WeakMap(),previews).children.at(-1);
  assert.deepEqual([...previews.get(conclusion).cells],[1]);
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
  assert.ok(transfers.flatMap(row=>row.children[1].children.flatMap(part=>part.children.flatMap(entry=>entry.children)))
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

test('推导链逐行代入数值，精确代入用等号，按界代入用不等号',()=>{
  const game={board:{w:4,h:2},visible:[-1,-1,-1,-1,1,1,2,2]};
  function transfers(rows) {
    const move={shortest:{rows,conclusions:[{cell:0,value:0,cells:[0]}]}};
    return renderSteps(game,move,new WeakMap(),new WeakMap(),[],'chain').children
      .filter(row=>row.classes.has('proof-transfer'));
  }
  function formula(row) {
    return row.children[1].children.map(part=>part.children.map(cell=>cell.textContent));
  }
  const [exact]=transfers([{vs:[0,1],rhs:1,source:4},{vs:[1],rhs:1,source:5}]);
  assert.deepEqual(formula(exact),[['','A1'],['=','A2 − B1'],['=','1 − 1'],['=','0']]);
  assert.match(exact.children[2].textContent,/代入等式/);
  assert.deepEqual(exact.querySelectorAll('.proof-note [data-equation]').map(ref=>Number(ref.textContent)),[1,2]);

  const bounded=transfers([{vs:[0,1,2],rhs:1,source:4},{vs:[1,2,3],rhs:2,source:6}]);
  assert.deepEqual(bounded.filter(row=>row.children[1].classes.has('formula-chain')).map(row=>formula(row).slice(2)),[
    [['≥','2 − 1'],['=','1']],
    [['≤','1 − 0'],['=','1']],
    [['=','1 − 1'],['=','0']],
  ]);
  assert.match(bounded[2].children[2].textContent,/上下界相同/);
  assert.match(bounded.at(-1).children[2].textContent,/共享区 B1:C1 的已定雷数 1 代入/);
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
  assert.deepEqual(arithmetic('对剩余格取界'),[['≥0 − 1 + 0','=−1'],['≥1 + 0','=1']]);
  const reversed=rendered.find(row=>row.children[2]?.textContent.includes('雷数差取相反数'));
  assert.equal(reversed?.children[1].textContent,'C2:D2 − (E2 + A3) = 1');
  assert.deepEqual(previews.get(reversed).areas.slice(1,3).map(cells=>[...cells]),[[7,8],[9,10]]);
  const back=rendered.find(row=>row.children[1].textContent.endsWith('=1 − 1=0'));
  const [reverseRef]=back.querySelectorAll('.proof-note [data-equation]');
  assert.equal(rendered[Number(reverseRef.textContent)-1],reversed);
});

test('核心模式对线索等式相减后剩下的纯常数沿用等号',()=>{
  const {shortestTree}=require('../engine/shortest-proof')({});
  const rows=[{vs:[0,1,2,3],rhs:2,source:8},{vs:[0,1,4],rhs:1,source:9},{vs:[0,2,5],rhs:1,source:10},
    {vs:[0,3,6],rhs:1,source:11},{vs:[4,5,6],rhs:1,source:12}];
  const game={board:{w:4,h:4},visible:[...Array(8).fill(-1),2,1,1,1,1,-1,-1,-1]};
  const tree=shortestTree(rows,0,0);
  const move={shortest:{rows,conclusions:[{cell:0,value:0,cells:[0],tree}]}};
  const result=renderSteps(game,move,new WeakMap(),new WeakMap()).children.at(-1);
  const chain=result.children[1].children.map(row=>row.children.map(part=>part.textContent));
  assert.deepEqual(chain,[['','A1'],['=','1/2 × (0)'],['=','0']]);
  assert.match(result.children[2].textContent,/化简/);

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
  const fallback=renderMove(game,provisional).at(-1);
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
  assert.deepEqual(isolated.querySelectorAll('.proof-note [data-equation]').map(ref=>Number(ref.textContent)),[1,4,2,3]);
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
  const isolated=rendered.find(row=>row.children[1].textContent.startsWith('D1=1/2 × (1+A1−B2)'));
  assert.ok(isolated);
  const referencedBounds=isolated.querySelectorAll('.proof-note [data-equation]')
    .map(ref=>rendered[Number(ref.textContent)-1]).filter(row=>row.classes.has('proof-transfer'));
  assert.deepEqual(referencedBounds.map(row=>row.children[1].textContent),['B2 = 1']);
  assert.doesNotMatch(referencedBounds[0].children[2].textContent,/D1 ≤ 0/);
  assert.match(isolated.children[2].textContent,/代入.*其余项按格数取界.*向下取整/);
  assert.deepEqual(isolated.children[1].children.map(row=>row.children[0].textContent),['','=','≤','=']);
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

test('共享区已有精确加权等式时只展示一次，并直接引用它回代',()=>{
  const {shortestTree}=require('../engine/shortest-proof')({});
  const rows=[[[2,4,6,7,8,9],3],[[0,2,3,4,6,7,9],3],[[0,1,3,8],1],
    [[2,3,7,8],2],[[0,2,5,6,8,9],2],[[0,1,2,3,5,9],2]].map(([vs,rhs],i)=>({vs,rhs,source:10+i}));
  const values=[0,1,1,0,0,0,1,1,0,0];
  const conclusions=values.map((value,cell)=>({cell,cells:[cell],value,tree:shortestTree(rows,cell,value)}));
  const game={board:{w:4,h:4},visible:[...Array(10).fill(-1),...rows.map(row=>row.rhs)]};
  const previews=new WeakMap();
  const rendered=renderSteps(game,{shortest:{rows,conclusions}},new WeakMap(),previews,[],'chain').children;
  const formula=row=>row.children[1].textContent;
  const refs=row=>row.querySelectorAll('.proof-note [data-equation]').map(ref=>Number(ref.textContent));
  const equations=rendered.filter(row=>formula(row).startsWith('(A1:B1 + C2)=1/2 × (4'));
  assert.equal(equations.length,1);
  const [exact]=equations;
  assert.deepEqual(exact.children[1].children.map(row=>row.children[0].textContent),['','=','=','=']);
  assert.deepEqual([...previews.get(exact).areas[2]].sort((a,b)=>a-b),[4,8,9]);
  assert.ok(!rendered.some(row=>formula(row)==='(A1:B1 + C2) = 2'));
  const substitution=rendered.find(row=>formula(row).startsWith('C2=(A1:B1 + C2) − A1 − B1'));
  assert.ok(refs(substitution).includes(Number(exact.children[0].textContent)));
  const closure=rendered.find(row=>formula(row)==='A1:B1 = 1');
  assert.deepEqual(refs(closure).map(id=>rendered[id-1].children[1].children[2].children[0].textContent),['≥','≤']);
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
  for(const id of ['reasonLayout','proofPane','proof','viewport']) {
    const node=$(id);
    node.classList={contains:name=>node.classes.has(name),toggle(name,active){
      if(active) node.classes.add(name); else node.classes.delete(name);
    }};
  }
  $('proof').closest=()=>({parentElement:$('reasonLayout'),querySelector:()=>$('reasonContent')});
  $('reasonStatus').querySelector=$('proofPane').querySelector=()=>$('collapseReason');
  $('viewport').querySelector=()=>$('header');
  $('proof').querySelector=selector=>$('proof').children.find(node=>selector==='.proof-pending' && node.classes?.has('proof-pending'));
  for(const name of ['focus','hint','solve']) $(name).querySelector=selector=>$(`${name}${selector}`);
  return {$,document:{addEventListener(){},querySelectorAll:()=>[$('collapseReason')]},
    element(_tag,name,text){const node=make();node.classes=new Set(name.split(' '));node.textContent=text;return node;}};
}

function roundHarness({$,game,gameRequests,proof,makeManualBatch,showMarks}) {
  return makeRoundController({$,engine,gameModel:makeGameModel({engine,seeds}),makeManualBatch,
    gameRequests,getGame:()=>game,isEditing:()=>false,ready:()=>true,generation:{searching:false},proof,
    feedback:{handoff(){},sound(){},tile(){}},boardView:{buttons:[]},boardOverlays:{},
    controls(){},render(){},say(){},dismissSearchResult(){},scheduleVerification:showMarks??(()=>{}),
    discardOpenedMarks(){}});
}

function proofHarness(ui,{game,gameRequests,next,stageStep,events=[]}) {
  return makeProofController({...ui,viewport:ui.$('viewport'),
    reasonView:{showVerification(){},display(_game,result,weak){events.push(['display',result.status,weak]);}},
    proofTargets:new WeakMap(),proofRows:new WeakMap(),boardView:{buttons:[]},boardOverlays:{paintProofAreas(){}},
    getGame:()=>game,isEditing:()=>false,isAuto:()=>false,getRun:()=>0,
    getSelectionPreview:()=>null,getDefaultSelection:()=>null,ready:()=>true,gameRequests,
    shortestRequests:{cancel(){},ask:async()=>null},cancelPlayRequest:gameRequests.cancel,next,stageStep,
    controls(){},render(){},dismissSearchResult(){},clearSelection(){},compactReason:{matches:false},
    makeLayout:()=>({syncProofLayout(){},observe(){}}),makeHoverView:makeProofHoverView});
}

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
