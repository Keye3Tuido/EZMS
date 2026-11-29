'use strict';

function boundaryLoops(cells,width,height,canJoin=()=>false) {
  const set=new Set(cells),edges=[];
  const key=(x,y)=>`${x},${y}`;
  for(const i of set) {
    const x=i%width,y=Math.floor(i/width);
    if(y===0||!set.has(i-width)) edges.push({x,y,d:0});
    if(x===width-1||!set.has(i+1)) edges.push({x:x+1,y,d:1});
    if(y===height-1||!set.has(i+width)) edges.push({x:x+1,y:y+1,d:2});
    if(x===0||!set.has(i-1)) edges.push({x,y:y+1,d:3});
  }
  const outgoing=new Map();
  edges.forEach((edge,index)=>{
    const list=outgoing.get(key(edge.x,edge.y))??[];
    list.push(index);outgoing.set(key(edge.x,edge.y),list);
  });
  const used=new Set(),loops=[];
  for(let start=0;start<edges.length;start++) {
    if(used.has(start)) continue;
    const first=edges[start],ring=[[first.x,first.y]];
    let edgeIndex=start,closed=false;
    while(!used.has(edgeIndex)) {
      used.add(edgeIndex);
      const edge=edges[edgeIndex];
      const x=edge.x+(edge.d===0?1:edge.d===2?-1:0);
      const y=edge.y+(edge.d===1?1:edge.d===3?-1:0);
      ring.push([x,y]);
      const candidates=outgoing.get(key(x,y))??[];
      if(!candidates.length) break;
      const turn=candidates.length===2 && canJoin(x,y) ? 3 : 1;
      edgeIndex=candidates.find(i=>(edges[i].d-edge.d+4)%4===turn)??candidates[0];
      if(edgeIndex===start) {closed=true;break;}
    }
    if(closed&&ring.length>=5) loops.push(ring);
  }
  return loops;
}

function contour(cells,width,height,{x,y,dx,dy,radius,inset},opposing=new Set()) {
  // Keep both colors separate where two diagonal pairs share one junction.
  const canJoin=(column,row)=>{
    const cell=row*width+column;
    return !(opposing.has(cell-1)&&opposing.has(cell-width) ||
      opposing.has(cell)&&opposing.has(cell-width-1));
  };
  const toward=(point,next,distance)=>{
    const length=Math.hypot(next[0]-point[0],next[1]-point[1]);
    return point.map((value,axis)=>value+(next[axis]-value)*distance/length);
  };
  return boundaryLoops(cells,width,height,canJoin).map(loop=>{
    const walk=loop.slice(0,-1), count=walk.length;
    const points=walk.flatMap(([column,row],index)=>{
      const [px,py]=walk[(index+count-1)%count], [nx,ny]=walk[(index+1)%count];
      if(nx-px===0 || ny-py===0) return [];
      // The selected area is on the right of each edge, including around holes.
      return [[x+column*dx-(ny-py)*inset,y+row*dy+(nx-px)*inset]];
    });
    const corners=points.map((point,index)=>{
      const previous=points[(index+points.length-1)%points.length];
      const next=points[(index+1)%points.length];
      return {point,entry:toward(point,previous,radius),exit:toward(point,next,radius)};
    });
    const curves=corners.map(({point,entry,exit},index)=>
      `${index?`L${entry}`:`M${entry}`}Q${point} ${exit}`);
    return curves.join('')+'Z';
  }).join('');
}

if(typeof module!=='undefined') module.exports={boundaryLoops,contour};
