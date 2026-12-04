'use strict';

// 核心库（docs/difficulty-model.md §8）：按推理层次存放离线收集的最小核心，供层次零件放置。
// 核心以「核心块」为单位加入：每块是 engine/cores/blocks/ 下的一个文件，由 scripts/cores/add-block.cjs 写入。
// 每个核心按行写格子，行间用 / 分隔：0 为线索，* 为雷，. 为安全格，空格不属于核心；线索的全部邻格都在核心内，
// 线索值由核心内的雷决定。同一层次内按 8 种对称与平移归一后去重，块的先后不影响结果。
// 标有 canonical 的块已由 add-block.cjs 归一，直接按文本去重；核心在第一次取用时才解析，核心多时建库仍很快。
function makeCoreLibrary(blocks=[]) {
  const symmetries=[[1,0,0,1],[0,1,-1,0],[-1,0,0,-1],[0,-1,1,0],[-1,0,0,1],[1,0,0,-1],[0,1,1,0],[0,-1,-1,0]];
  const layers=new Map(), names=[];
  const valid=t=>typeof t==='string' && /^[0*. /]+$/.test(t) && t.includes('0');
  for(const block of blocks) {
    if(!block || typeof block.layer!=='string' || !Array.isArray(block.cores)) continue;
    names.push(block.name);
    if(!layers.has(block.layer)) layers.set(block.layer,new Map());
    const list=layers.get(block.layer);
    for(const text of block.cores) {
      if(!valid(text)) continue;
      const key=block.canonical ? text : canonical(text);
      if(!list.has(key)) list.set(key,text);
    }
  }
  // 返回 [[x,y,格子],...]，格子为 '0'、'*' 或 '.'。
  function parse(text) {
    return text.split('/').flatMap((row,y)=>[...row].flatMap((c,x)=>c===' '?[]:[[x,y,c]]));
  }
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
  // 按序号取核心：返回 [[x,y,格子],...]，第一次取用时解析并缓存。
  const texts=new Map(), parsed=new Map();
  const listOf=layer=>{if(!texts.has(layer)) texts.set(layer,[...(layers.get(layer)?.values()??[])]);return texts.get(layer);};
  function template(layer,index) {
    const text=listOf(layer)[index];
    if(text===undefined) return;
    if(!parsed.has(text)) parsed.set(text,parse(text));
    return parsed.get(text);
  }
  const count=layer=>layers.get(layer)?.size??0;
  return {template,count,parse,canonical,blocks:()=>names.slice()};
}

if(typeof module!=='undefined') module.exports=makeCoreLibrary;
