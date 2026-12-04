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
  const bound=list.map((_,j)=>j).filter(j=>d[j]), n=2*k+bound.length, A=[], b=[];
  list.forEach((g,j)=>{
    const line=new Array(n).fill(0);
    for(const i of g.rows) {line[i]+=1;line[k+i]-=1;}
    const s=bound.indexOf(j); if(s>=0) line[2*k+s]=-d[j];
    A.push(line); b.push(j===Q?d[j]:0);
  });
  return solveLP([...new Array(2*k).fill(1),...new Array(bound.length).fill(0)],A,b).status==='optimal' ? 1 : 2;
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

const symmetries=[[1,0,0,1],[0,1,-1,0],[-1,0,0,-1],[0,-1,1,0],[-1,0,0,1],[1,0,0,-1],[0,1,1,0],[0,-1,-1,0]];
// 按 8 种对称与平移归一，返回字典序最小的文本；同一核心的不同朝向得到同一文本。
function canonical(text) {
  let best=null;
  for(const [a,b,c,d] of symmetries) {
    const pts=parse(text).map(([x,y,t])=>[a*x+b*y,c*x+d*y,t]);
    const mx=Math.min(...pts.map(p=>p[0])), my=Math.min(...pts.map(p=>p[1]));
    const W=Math.max(...pts.map(p=>p[0]))-mx+1, H=Math.max(...pts.map(p=>p[1]))-my+1;
    const grid=Array.from({length:H},()=>new Array(W).fill(' '));
    for(const [x,y,t] of pts) grid[y-my][x-mx]=t;
    const out=grid.map(r=>r.join('').replace(/\s+$/,'')).join('/');
    if(best===null || out<best) best=out;
  }
  return best;
}

module.exports={layerOf,exactLayer,roundLayer,parse,place,layerOfClues,judge,canonical,board,model};
