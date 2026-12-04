'use strict';

// 核心库（docs/difficulty-model.md §8）：按推理层次存放离线收集的最小核心，供层次零件放置。
// 核心以「核心块」为单位加入：每块是 engine/cores/blocks/ 下的一个文件，由 scripts/cores/add-block.cjs 写入。
// 每个核心按行写格子，行间用 / 分隔：0 为线索，* 为雷，. 为安全格，空格不属于核心；线索的全部邻格都在核心内，
// 线索值由核心内的雷决定。同一层次内按文本去重，块的先后不影响结果。
function makeCoreLibrary(blocks=[]) {
  const layers=new Map(), names=[];
  const valid=t=>typeof t==='string' && /^[0*. /]+$/.test(t) && t.includes('0');
  for(const block of blocks) {
    if(!block || typeof block.layer!=='string' || !Array.isArray(block.cores)) continue;
    names.push(block.name);
    if(!layers.has(block.layer)) layers.set(block.layer,new Map());
    const list=layers.get(block.layer);
    for(const text of block.cores) if(valid(text) && !list.has(text)) list.set(text,parse(text));
  }
  // 返回 [[x,y,格子],...]，格子为 '0'、'*' 或 '.'。
  function parse(text) {
    return text.split('/').flatMap((row,y)=>[...row].flatMap((c,x)=>c===' '?[]:[[x,y,c]]));
  }
  const templates=layer=>[...(layers.get(layer)?.values()??[])];
  const count=layer=>layers.get(layer)?.size??0;
  return {templates,count,parse,blocks:()=>names.slice()};
}

if(typeof module!=='undefined') module.exports=makeCoreLibrary;
