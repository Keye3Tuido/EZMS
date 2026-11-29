'use strict';

function makeClueComposition({random}) {
  function composeClues({w,h},count,seed,{balanced=false,preferLoops=false,splitNearHalf=false,exploreSplit=false,placementBudget=Infinity,blocks}={}) {
    if(!Number.isInteger(count) || count<1 || count>w*h) return null;
    const r=random(seed), uniform=n=>{
      const limit=4294967296-4294967296%n;
      let value;
      do {value=r(4294967296);} while(value>=limit);
      return value%n;
    };
    const key=(x,y)=>`${x},${y}`;
    function normalize(points) {
      const left=Math.min(...points.map(([x])=>x)), top=Math.min(...points.map(([,y])=>y));
      const shifted=points.map(([x,y])=>[x-left,y-top]).sort(([a,b],[c,d])=>b-d || a-c);
      return {points:shifted,w:Math.max(...shifted.map(([x])=>x))+1,h:shifted.at(-1)[1]+1};
    }
    function covered(x,y,clipped=false) {
      const cells=[];
      for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) if(dx || dy) {
        const a=x+dx,b=y+dy;
        if(!clipped || a>=0 && a<w && b>=0 && b<h) cells.push(key(a,b));
      }
      return cells;
    }
    function connected(points,clipped=false) {
      const occupied=new Set(points.map(([x,y])=>key(x,y))), owners=new Map();
      const links=points.map(()=>new Map());
      for(const [i,[x,y]] of points.entries()) for(const cell of covered(x,y,clipped)) {
        if(occupied.has(cell)) continue;
        if(!owners.has(cell)) owners.set(cell,[i]);
        else {
          const group=owners.get(cell);
          if(balanced && group.length>1) return false;
          const other=group[0], count=(links[i].get(other)??0)+1;
          links[i].set(other,count);links[other].set(i,count);
          group.push(i);
        }
      }
      const queue=[0], signs=new Map([[0,1]]);
      for(const i of queue) for(const [j,count] of links[i]) {
        const sign=-signs.get(i);
        if(balanced && (count<2 || signs.has(j) && signs.get(j)!==sign)) return false;
        if(!signs.has(j)) {signs.set(j,sign);queue.push(j);}
      }
      return signs.size===points.length;
    }
    function join(left,right,onBoard) {
      const occupied=new Set(left.points.map(([x,y])=>key(x,y)));
      const leftCells=new Map();
      for(const [i,[x,y]] of left.points.entries()) for(const cell of covered(x,y)) {
        if(!occupied.has(cell) && !leftCells.has(cell)) leftCells.set(cell,i);
      }
      const oriented=new Set(), placements=[], multiple=[];
      orientations: for(const swap of [false,true]) for(const sx of [1,-1]) for(const sy of [1,-1]) {
        const block=normalize(right.points.map(([x,y])=>swap?[sx*y,sy*x]:[sx*x,sy*y]));
        const id=block.points.join(';');
        if(oriented.has(id)) continue;
        oriented.add(id);
        if(block.w>w || block.h>h) continue;
        // 每个朝向只计算一次未开邻格。同一邻格可同时形成多条接缝。
        const open=new Set(block.points.map(([x,y])=>key(x,y))), boundary=new Map();
        for(const [i,[x,y]] of block.points.entries()) for(const cell of covered(x,y)) {
          if(open.has(cell)) continue;
          if(boundary.has(cell)) boundary.get(cell).shared=true;
          else {
            const [a,b]=cell.split(',').map(Number);
            boundary.set(cell,{a,b,owner:i,shared:false});
          }
        }
        const cells=[...boundary.values()];
        for(let dy=Math.max(-block.h-1,left.h-h);dy<=Math.min(left.h+1,h-block.h);dy++) {
          for(let dx=Math.max(-block.w-1,left.w-w);dx<=Math.min(left.w+1,w-block.w);dx++) {
            if(placementBudget--<=0) break orientations;
            if(block.points.some(([x,y])=>occupied.has(key(x+dx,y+dy)))) continue;
            let leftOwner, rightOwner, multi=false;
            for(const {a,b,owner,shared} of cells) {
              const other=leftCells.get(key(a+dx,b+dy));
              if(other===undefined) continue;
              if(preferLoops && (shared || leftOwner!==undefined && (leftOwner!==other || rightOwner!==owner))) {
                multi=true;
                break;
              }
              leftOwner=other;
              rightOwner=owner;
              if(!preferLoops) break;
            }
            if(!multi && leftOwner===undefined) continue;
            (multi?multiple:placements).push(block.points.map(([x,y])=>[x+dx,y+dy]));
          }
        }
      }
      // 在所有候选对接位置中随机选，允许多接缝，不能让新线索截断传递图。
      for(const options of [multiple,placements]) while(options.length) {
        const i=uniform(options.length), merged=left.points.concat(options[i]);
        options[i]=options.at(-1);
        options.pop();
        if(!connected(merged)) continue;
        const shape=normalize(merged);
        if(!onBoard) return shape;
        const givens=place(shape);
        if(givens) return {...shape,givens};
      }
      return null;
    }
    function build(size,reuse=true) {
      const cached=reuse && blocks?.get(size);
      if(cached) return {...cached.geometry,cached};
      if(size===1) return {points:[[0,0]],w:1,h:1};
      const half=Math.floor(size/2);
      let a=splitNearHalf?half:1+uniform(half);
      if(blocks && (reuse || !exploreSplit)) {
        const sizes=[...blocks.keys()].sort((a,b)=>b-a);
        // 优先选两边都能复用的拆分。否则用最大的已有子块，递归补齐余下部分。
        const pairs=sizes.filter(n=>n<size && n>=size-n && blocks.has(size-n));
        if(pairs.length) a=size-(splitNearHalf?pairs.at(-1):pairs[uniform(pairs.length)]);
        else a=size-sizes.find(n=>n<size);
      }
      const b=size-a, left=build(a), right=left && build(b);
      if(!right) return null;
      let merged=join(left,right,!reuse);
      // 长方形棋盘上，交换两轴后可用的接缝可能不同。
      if(!merged && placementBudget>0 && w!==h && left.w<=h && left.h<=w) {
        const transposed=normalize(left.points.map(([x,y])=>[y,x]));
        if(transposed.points.join(';')!==left.points.join(';')) merged=join(transposed,right,!reuse);
      }
      if(!merged) return null;
      const split=[a,b];
      if(!blocks) return {...merged,split};
      const parts=[left.cached,right.cached];
      if(reuse) {
        const child={geometry:merged,split,parts};
        blocks.set(size,child);
        return {...merged,cached:child};
      }
      return {...merged,split,parts};
    }
    function place(shape) {
      const spareX=w-shape.w, spareY=h-shape.h;
      const firstX=uniform(spareX+1), firstY=uniform(spareY+1);
      // 每轴只比较贴两侧边缘和留一格边距，其他偏移裁去的邻格相同。
      function offsets(first,spare) {
        const choices=new Set([first,0,spare]);
        if(spare>1 && (first===0 || first===spare)) choices.add(1);
        return choices;
      }
      const xs=offsets(firstX,spareX), ys=offsets(firstY,spareY);
      for(const y of ys) for(const x of xs) {
        const placed=shape.points.map(([dx,dy])=>[x+dx,y+dy]);
        if(connected(placed,true)) return placed.map(([a,b])=>a+b*w);
      }
    }
    const shape=build(count,false);
    if(!shape) return null;
    const {points,w:width,h:height,split=[],parts,givens=place(shape)}=shape;
    return blocks?{givens,split,parts,geometry:{points,w:width,h:height}}:{givens,split};
  }

  // 每个数字都可继续向外接。新数字同时接到多个已有数字时，保留所有接缝。
  function growClues({w,h},ns,count,seed,sharedCount) {
    const r=random(seed);
    const givens=[], weights=new Map(), degree=new Map(), owners=new Map();
    function add(v,weight,contacts) {
      givens.push(v);
      weights.set(v,weight);
      degree.set(v,contacts.length);
      for(const u of contacts) degree.set(u,degree.get(u)+1);
      for(const cell of ns[v]) {
        if(!owners.has(cell)) owners.set(cell,[]);
        owners.get(cell).push(v);
      }
    }
    const x=Math.floor(w/2)+r(3)-1, y=Math.floor(h/2)+r(3)-1;
    const first=x+y*w;
    add(first,1,[]);
    if(sharedCount) {
      // 三个或四个数字共同覆盖两个未开格。第四个数字把共享格的系数抵消到零。
      const horizontal=r(2), signX=r(2)?1:-1, signY=r(2)?1:-1;
      const a=horizontal?signX:signX*w, b=horizontal?2*signY*w:2*signY;
      if(x+(horizontal?signX:2*signY)<0 || x+(horizontal?signX:2*signY)>=w ||
        y+(horizontal?2*signY:signX)<0 || y+(horizontal?2*signY:signX)>=h) return;
      add(first+a,-1,[first]);
      add(first+b,-1,[first,first+a]);
      if(sharedCount===4) add(first+a+b,1,[first,first+a,first+b]);
    }
    const frontier=new Map();
    let remainingProposals=30000;
    function contactAt(v) {
      if(owners.has(v) || weights.has(v)) return;
      const seams=new Map();
      let weight=0;
      for(const cell of ns[v]) {
        const covered=owners.get(cell);
        if(!covered) continue;
        const [u]=covered, opposite=-weights.get(u);
        // 保留已连接的交集。所有新接缝都必须能用同一个系数相消。
        if(covered.length!==1 || weight && opposite!==weight) return;
        weight=opposite;
        seams.set(u,(seams.get(u)??0)+1);
      }
      if(seams.size && [...seams.values()].every(size=>size>=2)) return {v,weight,contacts:[...seams.keys()]};
    }
    function updateFrontier(clue) {
      const x=clue%w, y=Math.floor(clue/w);
      // 两格之外的落点不会与新数字共享未开格，接缝判断可以复用。
      for(let py=Math.max(0,y-2);py<=Math.min(h-1,y+2);py++) {
        for(let px=Math.max(0,x-2);px<=Math.min(w-1,x+2);px++) {
          if(--remainingProposals<0) return false;
          const v=px+py*w, contact=contactAt(v);
          if(contact) frontier.set(v,contact);
          else frontier.delete(v);
        }
      }
      return true;
    }
    for(const v of givens) if(!updateFrontier(v)) return;
    let fused=false;
    const begin=givens.length;
    while(givens.length<count) {
      if(!frontier.size) return;
      const choices=[...frontier.values()], branches=[], fusions=[];
      for(const contact of choices) {
        if(contact.contacts.length>1) fusions.push(contact);
        else if(degree.get(contact.contacts[0])>=2) branches.push(contact);
      }
      const canFuse=givens.length>=begin+3 && fusions.length>0;
      const pool=canFuse && r(fused?4:2)===0 ? fusions : branches.length && r(3)===0 ? branches : choices;
      const {v,weight,contacts}=pool[r(pool.length)];
      add(v,weight,contacts);
      if(contacts.length>1) fused=true;
      if(givens.length<count && !updateFrontier(v)) return;
    }
    return {givens,weights:givens.map(v=>weights.get(v)),route:sharedCount?'shared-transfer':'grown-transfer'};
  }

  return {composeClues,growClues};
}

if(typeof module!=='undefined') module.exports=makeClueComposition;
