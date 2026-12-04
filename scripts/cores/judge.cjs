'use strict';

// 核心判定（docs/difficulty-model.md §8）：精确求一轮的瓶颈推理层次，检查核心是否最小，并按 8 种对称归一。
// 层次：0 为 ±1 加减，1 为加权线性，2 为整数推导，3 为没有钉死格或钉死格推不出。
const root='../../engine/';
const board=require(root+'board')(), model=require(root+'constraints')(board);
const {solveLP}=require(root+'inference/certificate')();
const layerOf={weighted:1,integer:2};

// 单格的最低层次：先在与目标连通的线索上深度优先搜索 {0,±1} 证书，再用线性规划查实数证书。
function exactLayer(rows,target,mine,known,{cap=300000}={}) {
  const res=[];
  for(const row of rows) {
    let rhs=row.rhs; const vs=[];
    for(const v of row.vs) if(known.has(v)) rhs-=known.get(v); else vs.push(v);
    if(vs.length) res.push({vs,rhs,source:row.source});
  }
  const byCell=new Map();
  res.forEach((r,i)=>{for(const v of r.vs){if(!byCell.has(v)) byCell.set(v,[]);byCell.get(v).push(i);}});
  if(!byCell.has(target)) return 3;
  const order=[], seen=new Set(), queue=[...byCell.get(target)];
  for(const i of queue) if(!seen.has(i)) {seen.add(i);order.push(i);for(const v of res[i].vs) for(const j of byCell.get(v)) if(!seen.has(j)) queue.push(j);}
  const used=order.map(i=>res[i]), k=used.length, sig=new Map();
  used.forEach((r,i)=>{for(const v of r.vs) sig.set(v,(sig.get(v)??'')+','+i);});
  const regs=new Map();
  for(const [v,key] of sig) {
    if(!regs.has(key)) regs.set(key,{cells:[],rows:key.slice(1).split(',').map(Number),mines:0});
    const g=regs.get(key); g.cells.push(v); g.mines+=mine(v);
  }
  const list=[...regs.values()], Q=list.findIndex(g=>g.cells.includes(target));
  const d=list.map(({cells,mines})=>mines===cells.length?1:mines===0?-1:0);
  if(d[Q]!==(mine(target)?1:-1)) return 3;
  const closeAt=Array.from({length:k},()=>[]);
  list.forEach((g,j)=>closeAt[Math.max(...g.rows)].push(j));
  const w=new Int8Array(k); let nodes=0, found=false;
  const ok=j=>{const c=list[j].rows.reduce((s,i)=>s+w[i],0);return j===Q?d[j]*c>=1:d[j]?d[j]*c>=0:c===0;};
  (function dfs(i) {
    if(found || ++nodes>cap) return;
    if(i===k) {found=true;return;}
    for(const x of [0,1,-1]) {w[i]=x;if(closeAt[i].every(ok)) dfs(i+1);if(found) return;}
    w[i]=0;
  })(0);
  if(found) return 0;
  const capped=nodes>cap;
  const bound=list.map((_,j)=>j).filter(j=>d[j]), n=2*k+bound.length, A=[], b=[];
  list.forEach((g,j)=>{
    const line=new Array(n).fill(0);
    for(const i of g.rows) {line[i]+=1;line[k+i]-=1;}
    const s=bound.indexOf(j); if(s>=0) line[2*k+s]=-d[j];
    A.push(line); b.push(j===Q?d[j]:0);
  });
  // 搜索达到节点上限时没有搜完，不能断定不存在 ±1 证书：保守地按 ±1 计，入库时不会把它当作加权线性核心。
  return solveLP([...new Array(2*k).fill(1),...new Array(bound.length).fill(0)],A,b).status==='optimal' ? (capped ? 0 : 1) : 2;
}

// 一轮的瓶颈层次：按层次从低到高做阈值闭包（定理 36、49），同轮已证的格视为已知。
function roundLayer(rows,targets,mine) {
  const known=new Map(), left=new Set(targets);
  for(const b of [0,1,2]) {
    let changed=true;
    while(changed) {
      changed=false;
      for(const t of [...left]) if(exactLayer(rows,t,mine,known)<=b) {left.delete(t);known.set(t,mine(t));changed=true;}
    }
    if(!left.size) return b;
  }
  return 3;
}

function parse(text) {
  return text.split('/').flatMap((row,y)=>[...row].flatMap((c,x)=>c===' '?[]:[[x,y,c]]));
}

// 把核心放到留一圈空白的小棋盘上，返回公开局面。clues 指定只开其中一部分线索（检查最小性用）。
function place(text) {
  const cells=parse(text), w=Math.max(...cells.map(c=>c[0]))+3, h=Math.max(...cells.map(c=>c[1]))+3;
  const at=([x,y])=>(y+1)*w+x+1, ns=board.adj(w,h), bombs=new Array(w*h).fill(false);
  for(const c of cells) if(c[2]==='*') bombs[at(c)]=true;
  return {w,h,ns,bombs,clues:cells.filter(c=>c[2]==='0').map(at)};
}

// 模拟实战（docs/cores-enumeration.md §8）：把核心放在留 4 圈空格的棋盘上，核心外的格按 density 随机布雷，
// 它们对玩家是未知的。反复用 ±1 推出格子，翻开推出的安全格（新数字含核心外的雷）、标出推出的雷，
// 推不动时看剩下的钉死格需要的层次。取 samples 个随机布雷，返回其中仍出现加权线性推导的比例。
function playShare(text,{samples=8,density=.2}={}) {
  const cells=parse(text), margin=4;
  const w=Math.max(...cells.map(c=>c[0]))+1+2*margin, h=Math.max(...cells.map(c=>c[1]))+1+2*margin, ns=board.adj(w,h);
  const at=([x,y])=>(y+margin)*w+x+margin, inCore=new Set(cells.map(at)), clues=cells.filter(c=>c[2]==='0').map(at);
  let seed=0; for(const ch of text) seed=(seed*31+ch.charCodeAt(0))>>>0;
  const rand=()=>{seed=(seed+0x6d2b79f5)>>>0;let t=seed;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296;};
  let weighted=0;
  for(let sample=0;sample<samples;sample++) {
    const bombs=new Array(w*h).fill(false);
    for(const c of cells) if(c[2]==='*') bombs[at(c)]=true;
    for(let v=0;v<w*h;v++) if(!inCore.has(v)) bombs[v]=rand()<density;
    for(const c of clues) bombs[c]=false;
    if(playLayer({w,h,ns,bombs},clues)===1) weighted++;
  }
  return weighted/samples;
}

// 一局模拟：返回推不动时剩余钉死格的层次（0 表示 ±1 一路推完）。
function playLayer({w,h,ns,bombs},clues) {
  const mine=v=>Number(bombs[v]), visible=new Array(w*h).fill(-1), marks=new Set();
  const open=v=>{visible[v]=ns[v].filter(u=>bombs[u]).length;};
  clues.forEach(open);
  for(let round=0;round<64;round++) {
    const rows=model.constraints({w,h},visible,marks,ns).rows.filter(r=>r.source!==-1);
    const unknown=[...new Set(rows.flatMap(r=>r.vs))];
    const judged=model.classifyRows(visible,{rows,local:rows,frontier:new Set(unknown),unknown},1e6,true);
    const targets=unknown.filter(v=>judged.state[v]==='safe' || judged.state[v]==='mine');
    if(!targets.length) return 0;
    const known=new Map();
    for(let grew=true;grew;) {
      grew=false;
      for(const t of targets) if(!known.has(t) && exactLayer(rows,t,mine,known)===0) {known.set(t,mine(t));grew=true;}
    }
    if(!known.size) return roundLayer(rows,targets,mine);
    for(const [v,m] of known) if(m) marks.add(v); else open(v);
  }
  return 0;
}

function layerOfClues({w,h,ns,bombs},clues) {
  const visible=new Array(w*h).fill(-1);
  for(const c of clues) visible[c]=ns[c].filter(u=>bombs[u]).length;
  const rows=model.constraints({w,h},visible,new Set(),ns).rows.filter(r=>r.source!==-1);
  const unknown=[...new Set(rows.flatMap(r=>r.vs))];
  const judged=model.classifyRows(visible,{rows,local:rows,frontier:new Set(unknown),unknown},1e6,true);
  const targets=unknown.filter(v=>judged.state[v]==='safe' || judged.state[v]==='mine');
  return targets.length ? roundLayer(rows,targets,v=>Number(bombs[v])) : 3;
}

// 判定一个核心：层次，以及删去任一条线索后是否都不再是该层次（最小）。
function judge(text) {
  const state=place(text), layer=layerOfClues(state,state.clues);
  const minimal=state.clues.every(c=>layerOfClues(state,state.clues.filter(x=>x!==c))!==layer);
  return {layer,minimal,clues:state.clues.length};
}

// 按 8 种对称与平移归一，与核心库去重用同一实现。
const {canonical}=require(root+'cores/library')();

module.exports={layerOf,exactLayer,roundLayer,parse,place,layerOfClues,playShare,judge,canonical,board,model};
