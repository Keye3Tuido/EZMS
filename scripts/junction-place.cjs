'use strict';
// 定理 40、41、42（docs/junction-theory.md）：把抽象结构放到 w×h 棋盘上。
// 结构：k 条线索，regions 为 {owners:[线索编号…], size}，只列非外部区域。
// 放置是线索到格的单射；由放置唯一确定的区域结构须与给定结构逐项相同。

function cellsAround(w,h,v,radius) {
  const x=v%w, y=Math.floor(v/w), out=[];
  for(let py=Math.max(0,y-radius);py<=Math.min(h-1,y+radius);py++)
    for(let px=Math.max(0,x-radius);px<=Math.min(w-1,x+radius);px++) if(px!==x || py!==y) out.push(px+py*w);
  return out;
}

// 由放置导出区域结构：键为排序后的拥有者编号串，值为格数。
function induced(w,h,position) {
  const at=new Map(position.map((v,t)=>[v,t])), regions=new Map();
  for(let v=0;v<w*h;v++) {
    if(at.has(v)) continue;
    const owners=cellsAround(w,h,v,1).filter(u=>at.has(u)).map(u=>at.get(u)).sort((a,b)=>a-b);
    if(!owners.length) continue;
    const key=owners.join(',');
    regions.set(key,(regions.get(key)??0)+1);
  }
  return regions;
}

// 定理 41：按共有图的广度优先顺序逐条放置，每条线索只在其父线索 2 格内取位。返回全部放置（可设上限）。
function placements(w,h,{k,regions},{root,limit=Infinity,stats}={}) {
  const target=new Map(regions.map(({owners,size})=>[owners.slice().sort((a,b)=>a-b).join(','),size]));
  const neighbors=Array.from({length:k},()=>new Set());
  for(const {owners} of regions) for(const a of owners) for(const b of owners) if(a!==b) neighbors[a].add(b);
  const order=[0], parent=[-1];
  for(let i=0;i<order.length;i++) for(const b of neighbors[order[i]]) if(!order.includes(b)) {order.push(b);parent.push(order[i]);}
  if(order.length!==k) throw Error('只处理共有图连通的结构');
  // 剪枝（定理 40）：任一格当前的拥有者集合，须含于某个目标区域的拥有者集合。
  const ownerSets=[...target.keys()].map(key=>new Set(key.split(',').map(Number)));
  // 定理 42：线索 t 拥有的区域总容量 need[t]，两条线索共同拥有的区域总容量 pair[a][b]。
  const need=new Array(k).fill(0), pair=Array.from({length:k},()=>new Array(k).fill(0));
  for(const {owners,size} of regions) for(const a of owners) {
    need[a]+=size;
    for(const b of owners) if(a!==b) pair[a][b]+=size;
  }
  const position=new Array(k).fill(-1), used=new Set(), found=[];
  // 每条未放置的线索至多占去一个空格，所以空格数减去需求不得超过剩余线索数，也不得为负。
  const conserved=remaining=>{
    const placed=position.map((v,t)=>[t,v]).filter(([,v])=>v>=0);
    for(const [a,va] of placed) {
      const around=cellsAround(w,h,va,1).filter(c=>!used.has(c));
      const spare=around.length-need[a];
      if(spare<0 || spare>remaining) return false;
      for(const [b,vb] of placed) if(b>a) {
        const near=cellsAround(w,h,vb,1);
        const extra=around.filter(c=>near.includes(c)).length-pair[a][b];
        if(extra<0 || extra>remaining) return false;
      }
    }
    return true;
  };
  // 某格的拥有者集合不含于任何目标区域时，该格只能留给尚未放置的某条线索；
  // 那条线索须在其已放置的共有邻居 2 格以内（定理 39.2）。
  const admissible=(v,i)=>{
    for(const c of cellsAround(w,h,v,1)) {
      if(used.has(c)) continue;
      const owners=cellsAround(w,h,c,1).filter(u=>used.has(u)).map(u=>position.indexOf(u));
      if(ownerSets.some(set=>owners.every(t=>set.has(t)))) continue;
      const host=order.slice(i+1).some(t=>[...neighbors[t]].every(b=>position[b]<0 || cellsAround(w,h,position[b],2).includes(c)));
      if(!host) return false;
    }
    return true;
  };
  (function place(i) {
    if(found.length>=limit) return;
    if(stats) stats.nodes=(stats.nodes??0)+1;
    if(i===k) {
      const got=induced(w,h,position);
      if(got.size===target.size && [...target].every(([key,size])=>got.get(key)===size)) found.push(position.slice());
      return;
    }
    const t=order[i];
    const candidates=i===0 ? (root===undefined ? [...Array(w*h).keys()] : [root]) :
      cellsAround(w,h,position[parent[i]],2).filter(v=>!used.has(v) &&
        [...neighbors[t]].every(b=>position[b]<0 || cellsAround(w,h,position[b],2).includes(v)));
    for(const v of candidates) {
      position[t]=v;used.add(v);
      if(admissible(v,i) && conserved(k-i-1)) place(i+1);
      position[t]=-1;used.delete(v);
    }
  })(0);
  return found;
}

// 定理 45、46、47：带状分段放置。parts 为线索编号的分段，slots[j] 为第 j 段允许的格，radius 为带宽 r。
// 要求各槽两两不交，且 |i−j| ≥ r+1 时两段的槽之间距离至少为 3；r=1 即链式分段。
// 返回实现目标结构的放置总数；给出 draw 时按均匀分布独立抽取 samples 个。
// 动态规划的状态是最近 2r 段的放置，第 j 段的区域只由第 j−r～j+r 段决定，因此无需回溯。
function chainPlacements(w,h,{k,regions},parts,slots,{draw,samples=1,radius=1}={}) {
  const target=new Map(regions.map(({owners,size})=>[owners.slice().sort((a,b)=>a-b).join(','),size]));
  const m=parts.length, r=radius, span=2*r;
  const dist=(a,b)=>Math.max(Math.abs(a%w-b%w),Math.abs(Math.floor(a/w)-Math.floor(b/w)));
  const shared=new Set();
  for(const {owners} of regions) for(const a of owners) for(const b of owners) if(a!==b) shared.add(a+','+b);
  // 每段的候选放置：段内互为共有者的线索相距不超过 2（定理 39.2）。
  const candidates=parts.map((part,j)=>{
    const out=[], position=[];
    (function visit(i) {
      if(i===part.length) {out.push(position.slice());return;}
      for(const v of slots[j]) {
        if(position.includes(v) || part.slice(0,i).some((t,q)=>shared.has(t+','+part[i]) && dist(position[q],v)>2)) continue;
        position.push(v);visit(i+1);position.pop();
      }
    })(0);
    return out;
  });
  // 第 i 段的检验：由第 i−r～i+r 段的放置导出与第 i 段相交的区域，须与目标中与第 i 段相交的区域逐项相同。
  const expected=parts.map(part=>{
    const own=new Set(part);
    return new Map([...target].filter(([key])=>key.split(',').some(t=>own.has(Number(t)))));
  });
  const check=(i,placed)=>{
    const at=new Map();
    for(const [q,position] of placed) parts[q].forEach((t,x)=>at.set(position[x],t));
    const mine=placed.find(([q])=>q===i)[1], got=new Map(), seen=new Set();
    for(const v of mine) for(const c of cellsAround(w,h,v,1)) {
      if(at.has(c) || seen.has(c)) continue;
      seen.add(c);
      const key=cellsAround(w,h,c,1).filter(u=>at.has(u)).map(u=>at.get(u)).sort((a,b)=>a-b).join(',');
      got.set(key,(got.get(key)??0)+1);
    }
    const want=expected[i];
    return got.size===want.size && [...want].every(([key,size])=>got.get(key)===size);
  };
  // indices 为第 last−indices.length+1～last 段的候选编号；取出检验第 i 段所需的窗口。
  const windowOf=(i,last,indices)=>{
    const first=last-indices.length+1, placed=[];
    for(let q=Math.max(0,i-r);q<=Math.min(m-1,i+r);q++) placed.push([q,candidates[q][indices[q-first]]]);
    return check(i,placed);
  };
  // levels[j]：键为第 j−2r+1～j 段的候选编号，值为前 j+1 段中检验已可进行的段都通过的放置数。
  const levels=[];
  let current=new Map([['',{indices:[],count:1}]]);
  for(let j=0;j<m;j++) {
    const next=new Map();
    for(const {indices,count} of current.values()) candidates[j].forEach((_,c)=>{
      const full=[...indices,c];
      if(j-r>=0 && !windowOf(j-r,j,full)) return;
      const kept=full.slice(-span), key=kept.join(',');
      const entry=next.get(key);
      if(entry) entry.count+=count; else next.set(key,{indices:kept,count});
    });
    levels.push(next);
    current=next;
  }
  // 最后 r 段的窗口在循环中尚未完整，到末尾统一检验。
  const closed=indices=>{
    for(let i=Math.max(0,m-r);i<m;i++) if(!windowOf(i,m-1,indices)) return false;
    return true;
  };
  const finals=[...current.values()].filter(({indices})=>closed(indices));
  const count=finals.reduce((s,{count:c})=>s+c,0);
  if(!draw || !count) return {count};
  const pick=items=>{
    let x=draw(items.reduce((s,{count:c})=>s+c,0));
    for(const item of items) {x-=item.count;if(x<0) return item;}
  };
  const assemble=chosen=>{
    const position=new Array(k).fill(-1);
    chosen.forEach((index,j)=>parts[j].forEach((t,x)=>{position[t]=candidates[j][index][x];}));
    return position;
  };
  // 自后向前按计数抽样，得到全体合法放置上的均匀分布。
  const one=()=>{
    const chosen=pick(finals).indices.slice();
    for(let j=m-1;j>=span;j--) {
      // chosen 的前 2r 项是第 j−2r+1～j 段，按前缀计数与第 j−r 段的检验抽取第 j−2r 段。
      const state=chosen.slice(0,span);
      const pool=[...levels[j-1].values()].filter(({indices})=>indices.slice(1).every((x,q)=>x===state[q]) &&
        windowOf(j-r,j,[...indices,state[span-1]]));
      chosen.unshift(pick(pool).indices[0]);
    }
    return assemble(chosen);
  };
  const drawn=Array.from({length:samples},one);
  return {count,sample:drawn[0],samples:drawn};
}

module.exports={cellsAround,induced,placements,chainPlacements};
