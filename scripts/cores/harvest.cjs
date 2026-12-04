'use strict';

// 变异游走收集核心（docs/difficulty-model.md §8）：从库中某层次的一个核心出发，每次翻转一格雷或增删、移动一条线索，
// 仍是该层次才接受；每接受 15 次删到最小一次，按对称归一去重。每台机器、每个进程用不同的 --seed。
// 用法：node scripts/cores/harvest.cjs --layer weighted --seconds 3600 --seed 1 --out cores-1.json [--start 序号]
const fs=require('node:fs');
const {layerOf,parse,layerOfClues,canonical,board}=require('./judge.cjs');

function options(argv) {
  const o={layer:'weighted',seconds:600,seed:1,out:'cores.json',start:null};
  for(let i=0;i<argv.length;i+=2) o[argv[i].replace(/^--/,'')]=argv[i+1];
  return {...o,seconds:+o.seconds,seed:+o.seed,start:o.start===null?null:+o.start};
}

function harvest({layer,seconds,seed,start}) {
  const want=layerOf[layer], W=19, ns=board.adj(W,W);
  let st=BigInt(seed)||1n;
  const rnd=()=>{st^=st<<13n;st^=st>>7n;st^=st<<17n;st&=(1n<<64n)-1n;return Number(st>>11n)/2**53;};
  const all=require('../../engine/cores/blocks').filter(b=>b.layer===layer).flatMap(b=>b.cores);
  if(!all.length) throw new Error(`库中没有 ${layer} 核心`);
  const first=parse(all[start??Math.floor(rnd()*all.length)]);
  const at=([x,y])=>(y+6)*W+x+6, state={w:W,h:W,ns,bombs:new Array(W*W).fill(false)};
  for(const c of first) if(c[2]==='*') state.bombs[at(c)]=true;
  let clues=first.filter(c=>c[2]==='0').map(at), bombs=state.bombs;
  const inBox=v=>{const x=v%W,y=Math.floor(v/W);return x>=2 && y>=2 && x<W-2 && y<W-2;};
  const judgeOf=(cl,bm)=>cl.some(c=>bm[c]) ? 3 : layerOfClues({...state,bombs:bm},cl);
  const textOf=(cl,bm)=>{
    const cells=new Set(cl); for(const c of cl) for(const u of ns[c]) cells.add(u);
    const xs=[...cells].map(v=>v%W), ys=[...cells].map(v=>Math.floor(v/W)), x0=Math.min(...xs), y0=Math.min(...ys);
    const rows=[];
    for(let y=y0;y<=Math.max(...ys);y++) {let l='';for(let x=x0;x<=Math.max(...xs);x++){const v=y*W+x;l+=!cells.has(v)?' ':cl.includes(v)?'0':bm[v]?'*':'.';}rows.push(l);}
    return canonical(rows.join('/'));
  };
  const minimize=(cl,bm)=>{
    let cur=cl.slice(), changed=true;
    while(changed) {changed=false;for(const c of cur.slice().sort(()=>rnd()-.5)) {const t=cur.filter(x=>x!==c);if(t.length>=3 && judgeOf(t,bm)===want){cur=t;changed=true;}}}
    return cur;
  };
  const found=new Set(); let steps=0, accepted=0; const t0=Date.now();
  while(Date.now()-t0<seconds*1000) {
    steps++;
    const c2=clues.slice(), b2=bombs.slice(), u=rnd();
    const near=[...new Set(c2.flatMap(c=>ns[c]))].filter(v=>!c2.includes(v));
    if(u<.45) {const v=near[Math.floor(rnd()*near.length)];b2[v]=!b2[v];}
    else if(u<.65) {const v=near.filter(v=>!b2[v] && inBox(v));if(!v.length) continue;c2.push(v[Math.floor(rnd()*v.length)]);}
    else if(u<.85) {if(c2.length<=4) continue;c2.splice(Math.floor(rnd()*c2.length),1);}
    else {const i=Math.floor(rnd()*c2.length), v=ns[c2[i]].filter(v=>!c2.includes(v) && !b2[v] && inBox(v));if(!v.length) continue;c2[i]=v[Math.floor(rnd()*v.length)];}
    // 未知格过多时精确判定太慢，放弃这一步。
    if(new Set(c2.flatMap(c=>ns[c])).size>48 || judgeOf(c2,b2)!==want) continue;
    clues=c2; bombs=b2; accepted++;
    if(accepted%15===0) {
      const m=minimize(clues,bombs);
      found.add(textOf(m,bombs));
      if(clues.length>16 && rnd()<.5) clues=m;
    }
  }
  return {layer,seed,steps,accepted,cores:[...found]};
}

if(require.main===module) {
  const o=options(process.argv.slice(2)), result=harvest(o);
  fs.writeFileSync(o.out,JSON.stringify(result));
  console.log(JSON.stringify({...result,cores:result.cores.length}));
}

module.exports={harvest};
