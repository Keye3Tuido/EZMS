'use strict';

// 生成 enumerate-fast.cpp 读取的形状表（docs/cores-enumeration.md）：k 条线索的连通摆法按 8 种对称去重，
// 编号顺序与 enumerate.cjs 一致。每条记录：k×(int16 x, int16 y) 线索坐标，区域数 r，r×(掩码, 格数)；
// 区域按 collect.cjs 复原时相同的顺序排列（按线索、邻格顺序首次出现）。
// 用法：node scripts/cores/shapes.cjs <clues> <out.bin>
const fs=require('fs');
const ring=[[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];
const near=[];for(let x=-2;x<=2;x++) for(let y=-2;y<=2;y++) if(x||y) near.push([x,y]);
const symmetries=[[1,0,0,1],[0,1,-1,0],[-1,0,0,-1],[0,-1,1,0],[-1,0,0,1],[1,0,0,-1],[0,1,1,0],[0,-1,-1,0]];
function* placements(k) {
  const key=(x,y)=>x*1000+y, cells=[], used=new Set([key(0,0)]);
  function* rec(untried) {
    if(cells.length===k) {yield cells.slice();return;}
    const list=untried.slice();
    while(list.length) {
      const c=list.pop(); cells.push(c);
      const add=[];
      for(const [a,b] of near) {
        const x=c[0]+a, y=c[1]+b, k2=key(x,y);
        if(y<0 || y===0 && x<0 || used.has(k2)) continue;
        used.add(k2); add.push([x,y]);
      }
      yield* rec([...list,...add]);
      for(const [x,y] of add) used.delete(key(x,y));
      cells.pop();
    }
  }
  yield* rec([[0,0]]);
}
// 与 enumerate.cjs 相同：按 8 种对称去重，保留首次出现的摆法，编号顺序一致。
const shapeKey=pts=>{
  let best=null;
  for(const [a,b,c,d] of symmetries) {
    const q=pts.map(([x,y])=>[a*x+b*y,c*x+d*y]), mx=Math.min(...q.map(p=>p[0])), my=Math.min(...q.map(p=>p[1]));
    const key=q.map(([x,y])=>`${x-mx},${y-my}`).sort().join(';');
    if(best===null || key<best) best=key;
  }
  return best;
};
const seen=new Set();
const K=+process.argv[2]||6, out=process.argv[3]||'shapes6.bin';
const buf=[];
let n=0;
for(const pos of placements(K)) {
  const sk=shapeKey(pos); if(seen.has(sk)) continue; seen.add(sk);
  // 平移归一到 min=0
  const mx=Math.min(...pos.map(p=>p[0])), my=Math.min(...pos.map(p=>p[1]));
  const pts=pos.map(([x,y])=>[x-mx,y-my]);
  // 区域计算
  const clueSet=new Set(pts.map(p=>p.join()));
  const byCell=new Map();
  pts.forEach(([x,y],t)=>{for(const [a,b] of ring){const c=(x+a)+','+(y+b);
    if(!clueSet.has(c)){byCell.set(c,(byCell.get(c)??0)|(1<<t));}}});
  const agg=new Map();
  for(const [,m] of byCell){agg.set(m,(agg.get(m)??0)+1);}
  // 输出
  const rec=[];
  pts.forEach(([x,y])=>{rec.push(x&255,(x>>8)&255,y&255,(y>>8)&255);}); // K×int16 LE
  const regions=[...agg.entries()];
  rec.push(regions.length);
  for(const [m,s] of regions){rec.push(m,s);}
  buf.push(Buffer.from(rec));
  n++;
  if(n%200000===0) process.stderr.write(`${n} 形状\n`);
}
const total=buf.reduce((s,b)=>s+b.length,0);
const head=Buffer.alloc(8); head.writeUInt32LE(n,0); // 数量低 32 位（未来更多用不到）
head.writeUInt32LE(0,4);
fs.writeFileSync(out,Buffer.concat([head,...buf]));
console.error(`写入 ${n} 形状，${total+8} 字节`);
