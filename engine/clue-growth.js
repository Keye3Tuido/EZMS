'use strict';

function makeClueGrowth({random}) {
  // 每个数字都可继续向外接。新数字同时接到多个已有数字时，保留所有接缝。
  function growClues({w,h},ns,count,seed,sharedCount=0,{start,onStep,onPlace,junctions=false,preserveCancellation=false,allowed}={}) {
    const r=random(seed);
    if(!Number.isInteger(count) || count<1 || count>ns.length ||
      !Number.isInteger(sharedCount) || sharedCount<0 || sharedCount>count) return;
    if(start!=null && (!Number.isInteger(start) || start<0 || start>=ns.length)) return;
    const givens=[], weights=new Int8Array(ns.length);
    const ownerCount=new Uint8Array(ns.length), firstOwner=new Int32Array(ns.length);
    const coefficient=junctions || sharedCount>4 ? new Int8Array(ns.length) : undefined;
    let joined=false;
    function add(v,weight) {
      givens.push(v);
      onPlace?.(v,weight);
      weights[v]=weight;
      for(const cell of ns[v]) {
        const owners=ownerCount[cell]++;
        if(owners===0) firstOwner[cell]=v;
        if(coefficient) coefficient[cell]+=weight;
      }
    }
    const first=start??r(ns.length), x=first%w, y=Math.floor(first/w);
    // allowed 限定新数字只能落在给定格上（群岛续长时避开已有岛的邻域）。
    const within=choices=>allowed ? [...choices].filter(c=>allowed[c.v]) : choices;
    const choose=choices=>pickGrowthNode(within(choices),r,ns,v=>weights[v]!==0,w);
    function place({v,point,weight,contacts,source}) {
      if(source.junction) joined=true;
      onStep?.(point,v-point,contacts.slice(),source);
      add(v,weight || (r(2) ? 1 : -1));
    }
    if(sharedCount && !ns[first].length) return;
    add(first,1);
    if(sharedCount===3 || sharedCount===4) {
      // 以实际共同盖格限制接缝。只有两个盖格都能继续被新数字覆盖时，才保留该方向。
      let regions=[];
      for(const horizontal of [true,false]) for(const along of [-1,1]) for(const side of [-1,1]) {
        const sx=x+(horizontal?0:side), sy=y+(horizontal?side:0);
        const ex=sx+(horizontal?along:0), ey=sy+(horizontal?0:along);
        const farX=x+(horizontal?along:2*side), farY=y+(horizontal?2*side:along);
        if(farX<0 || farX>=w || farY<0 || farY>=h) continue;
        const a=sx+sy*w, b=ex+ey*w;
        const points=ns[a].filter(v=>v!==first && ns[b].includes(v));
        const order=v=>Math.floor(v/w)===y ? 0 : v%w===x ? 1 : 2;
        const region=points.sort((u,v)=>order(u)-order(v)).filter(v=>sharedCount===4 || order(v)<2)
          .map(v=>({v,weight:order(v)===2?1:-1}));
        regions.push(region);
      }
      while(regions.length && givens.length<sharedCount) {
        const choices=new Map(), contacts=givens.slice();
        for(const region of regions) for(const {v,weight} of region) {
          if(!weights[v]) choices.set(v,{v,weight,contacts});
        }
        const step=choose(choices.values());
        if(!step) return;
        place(step);
        regions=regions.filter(region=>region.some(({v})=>v===step.v));
      }
    }
    if(givens.length<sharedCount) {
      let centers=ns[first].filter(v=>ns[v].length>=sharedCount);
      if(!centers.length) return;
      while(givens.length<sharedCount) {
        const choices=new Map(), contacts=givens.slice();
        const weight=givens.length%2?-1:1;
        for(const center of centers) for(const v of ns[center]) {
          if(!weights[v]) choices.set(v,{v,weight,contacts});
        }
        const step=choose(choices.values());
        if(!step) return;
        place(step);
        centers=centers.filter(center=>ns[center].includes(step.v));
      }
    }
    if(givens.length===count) return result();
    const frontier=new Map(), junctionFrontier=junctions ? new Map() : undefined;
    let remainingProposals=30000;
    const seamOwners=new Int32Array(8), seamSizes=new Uint8Array(8);
    function contactAt(v) {
      if(ownerCount[v] || weights[v]) return;
      let count=0, weight=0;
      for(const cell of ns[v]) {
        if(!ownerCount[cell]) continue;
        const u=firstOwner[cell], opposite=-weights[u];
        // New seams may meet multiple clues only if all use the same opposite sign.
        if(ownerCount[cell]!==1 || weight && opposite!==weight) return;
        weight=opposite;
        let i=0;
        while(i<count && seamOwners[i]!==u) i++;
        if(i===count) {seamOwners[count++]=u;seamSizes[i]=0;}
        seamSizes[i]++;
      }
      if(!count) return;
      for(let i=0;i<count;i++) if(seamSizes[i]<2) return;
      const contacts=Array.from(seamOwners.subarray(0,count));
      return {v,weight,contacts};
    }
    function keepsCancellation(v) {
      // 初次配雷前，近邻加点须保留旧接缝中可以混配雷与空格的相消格。
      for(const cell of [v,...ns[v]]) {
        if(weights[cell] || ownerCount[cell]!==2 || coefficient[cell]) continue;
        const [a,b]=ns[cell].filter(u=>weights[u]);
        let untouched=0;
        for(const other of ns[a]) if(other!==v && !weights[other] && ownerCount[other]===2 &&
          !coefficient[other] && !ns[v].includes(other) && ns[b].includes(other)) untouched++;
        if(untouched<2) return false;
      }
      return true;
    }
    function junctionAt(v) {
      if(weights[v]) return;
      if(ownerCount[v]) {
        // 同一组旧数字必须至少有两个盖格继续被新线索覆盖。
        const cells=ns[v].filter(cell=>!weights[cell] && ownerCount[cell]>=2);
        if(cells.length>=2 && (!preserveCancellation || keepsCancellation(v))) {
          const regions=sharedGrowthRegions(v,ns,cell=>weights[cell]!==0);
          for(const [key,region] of regions) if(region.cells.length<2) regions.delete(key);
          if(regions.size) {
            const balance=ns[v].reduce((sum,cell)=>sum+(weights[cell]?0:Math.sign(coefficient[cell])),0);
            return {v,weight:-Math.sign(balance),contacts:[],regions};
          }
        }
      }
      if(ownerCount[v]) return;
      let count=0, weight=0, shared=0;
      for(const cell of ns[v]) {
        if(!ownerCount[cell]) continue;
        const opposite=-Math.sign(coefficient[cell]);
        if(opposite && weight && opposite!==weight) return;
        if(opposite) weight=opposite;
        if(ownerCount[cell]>1) {
          shared++;
          if(!opposite) {
            // 可以同时接到不同支路，每条旧接缝仍须保留其他相消格。
            if(sharedCount>4 || ownerCount[cell]!==2) return;
            const [a,b]=ns[cell].filter(u=>weights[u]);
            let preserved=0;
            for(const u of ns[a]) if(ownerCount[u]===2 && !coefficient[u] &&
              !weights[u] && !ns[v].includes(u) && ns[b].includes(u)) preserved++;
            if(preserved<2) return;
          }
          continue;
        }
        const u=firstOwner[cell];
        let i=0;
        while(i<count && seamOwners[i]!==u) i++;
        if(i===count) {seamOwners[count++]=u;seamSizes[i]=0;}
        seamSizes[i]++;
      }
      if(!shared) return;
      const contacts=[];
      for(let i=0;i<count;i++) {
        if(seamSizes[i]>=2 || sharedCount>4) contacts.push(seamOwners[i]);
        else if(sharedCount===0) return;
      }
      // 交汇位置也可由有独立接缝的数字提出。仅触碰旧交汇时由共享区提出。
      return {v,weight,contacts};
    }
    function crowdedFrontier() {
      const choices=new Map();
      for(const point of givens) for(const cell of ns[point]) {
        if(weights[cell]) continue;
        for(const v of ns[cell]) {
          if(weights[v] || ownerCount[v]) continue;
          let choice=choices.get(v);
          if(!choice) choices.set(v,choice={v,contacts:new Set()});
          choice.contacts.add(point);
        }
      }
      const steps=[];
      for(const {v,contacts} of choices.values()) {
        // 一个符号需要适用于所有旧接缝，已经相消的盖格不能重新带上系数。
        const seams=ns[v].filter(cell=>!weights[cell] && ownerCount[cell]);
        const sign=Math.sign(coefficient[seams[0]]);
        if(!sign || seams.some(cell=>Math.sign(coefficient[cell])!==sign)) continue;
        steps.push({v,contacts:[...contacts],weight:-sign});
      }
      return steps;
    }
    function updateFrontier(clue) {
      const x=clue%w, y=Math.floor(clue/w), radius=junctions?4:2;
      // 共享交汇还取决于旧接缝是否保留相消格，最远受四格外的新点影响。
      for(let py=Math.max(0,y-radius);py<=Math.min(h-1,y+radius);py++) {
        for(let px=Math.max(0,x-radius);px<=Math.min(w-1,x+radius);px++) {
          const v=px+py*w;
          if(Math.abs(py-y)<=2 && Math.abs(px-x)<=2) {
            if(--remainingProposals<0) return false;
            const contact=contactAt(v);
            if(contact) frontier.set(v,contact);
            else frontier.delete(v);
          }
          if(junctionFrontier) {
            const junction=junctionAt(v);
            if(junction) junctionFrontier.set(v,junction);
            else junctionFrontier.delete(v);
          }
        }
      }
      return true;
    }
    for(const v of givens) if(!updateFrontier(v)) return;
    while(givens.length<count) {
      const choices=frontier.size ? frontier.values() : sharedCount>4 ? crowdedFrontier() : [];
      // 共用节点从实际盖格独立提出落点，再与数字节点一起抽样。
      const step=pickGrowthNode(within(choices),r,ns,v=>weights[v]!==0,w,junctionFrontier && within(junctionFrontier.values()));
      if(!step) return;
      place(step);
      if(givens.length<count && !updateFrontier(step.v)) return;
    }
    return result();

    function result() {
      return {givens,weights:givens.map(v=>weights[v]),route:joined?'junction-transfer':sharedCount?'shared-transfer':'grown-transfer'};
    }
  }

  function sharedRegions(cells,ns,isOpen,minSize=1) {
    const regions=new Map();
    for(const cell of cells) {
      if(isOpen(cell)) continue;
      const owners=ns[cell].filter(isOpen);
      for(let i=0;i<owners.length;i++) for(let j=i+1;j<owners.length;j++) {
        const a=Math.min(owners[i],owners[j]), b=Math.max(owners[i],owners[j]), key=`${a},${b}`;
        let region=regions.get(key);
        if(!region) regions.set(key,region={owners:[a,b],cells:[]});
        region.cells.push(cell);
      }
    }
    if(minSize>1) for(const [key,region] of regions) if(region.cells.length<minSize) regions.delete(key);
    return regions;
  }

  function sharedGrowthRegions(v,ns,isOpen,minPairCells=2) {
    const cells=ns[v], regions=sharedRegions(cells,ns,isOpen,minPairCells);
    const fresh=cells.some(cell=>!isOpen(cell) && !ns[cell].some(isOpen));
    for(const cell of cells) {
      if(isOpen(cell)) continue;
      const nearby=ns[cell].filter(isOpen).sort((a,b)=>a-b);
      if(nearby.length<3) continue;
      for(const other of new Set(nearby.flatMap(owner=>ns[owner]))) {
        if(other===v || other===cell || isOpen(other)) continue;
        const owners=nearby.filter(owner=>ns[other].includes(owner));
        if(owners.length<3) continue;
        const key=owners.join(',');
        if(regions.has(key)) continue;
        const touched=cells.filter(u=>!isOpen(u) && owners.every(owner=>ns[u].includes(owner)));
        // 多格交汇可向只触及其中一格的外侧继续生长。
        if(touched.length>=2 || fresh) regions.set(key,{owners,cells:touched});
      }
    }
    return regions;
  }

  function countSharedIntersections({ns,opening}) {
    const open=new Set(opening), covered=new Set(opening.flatMap(v=>ns[v]));
    const parents=new Map();
    function root(cell) {
      while(parents.get(cell)!==cell) cell=parents.get(cell);
      return cell;
    }
    for(const cell of covered) {
      if(open.has(cell)) continue;
      const owners=ns[cell].filter(v=>open.has(v));
      if(owners.length<3) continue;
      const commonOwners=new Map();
      for(const owner of owners) for(const other of ns[owner]) {
        if(other<=cell || open.has(other)) continue;
        const count=(commonOwners.get(other)??0)+1;
        commonOwners.set(other,count);
        if(count!==3) continue;
        if(!parents.has(cell)) parents.set(cell,cell);
        if(!parents.has(other)) parents.set(other,other);
        // 两格由同一组三条线索覆盖。共用盖格的交汇归到同一区域。
        parents.set(root(other),root(cell));
      }
    }
    return new Set([...parents.keys()].map(root)).size;
  }

  function pickGrowthNode(choices,draw,ns,isOpen,width,junctions) {
    const nodes=new Map(), regionsByClue=new Map();
    function offer(key,owners,cells,choice,point,junction=false) {
      let node=nodes.get(key);
      if(!node) nodes.set(key,node={owners,directions:new Map()});
      if(!node.directions.has(choice.v)) node.directions.set(choice.v,{choice,point,cells,junction});
    }
    function offerShared(owners,cells,choice,point,junction=false) {
      // 多组数字可能覆盖完全相同的区域，按完整盖格交集只抽选一次。
      const [a,b]=owners;
      const pair=regionsOf(a).get(b);
      const full=owners.length===2 ? pair : pair?.filter(cell=>owners.every(v=>ns[cell].includes(v)));
      if(!full?.length) return;
      const key=full.join(',');
      const sharedOwners=nodes.get(key)?.owners??ns[full[0]].filter(v=>isOpen(v) && full.every(cell=>ns[cell].includes(v)));
      offer(key,sharedOwners,cells,choice,point,junction);
    }
    function regionsOf(point) {
      if(regionsByClue.has(point)) return regionsByClue.get(point);
      const regions=new Map();
      for(const cell of ns[point]) {
        if(isOpen(cell)) continue;
        for(const other of ns[cell]) {
          if(other===point || !isOpen(other)) continue;
          let cells=regions.get(other);
          if(!cells) regions.set(other,cells=[]);
          cells.push(cell);
        }
      }
      regionsByClue.set(point,regions);
      return regions;
    }
    for(const choice of choices) {
      for(const point of choice.contacts) {
        offer(point,[point],[],choice,point);
        if(junctions) continue;
        const x=choice.v%width, y=Math.floor(choice.v/width);
        // 普通候选保留从共同盖格外缘续接的方向。只有直接接触时才记为交汇。
        for(const [other,cells] of regionsOf(point)) {
          if(!cells.some(cell=>Math.abs(cell%width-x)<=2 && Math.abs(Math.floor(cell/width)-y)<=2)) continue;
          const owners=point<other?[point,other]:[other,point];
          offer(owners.join(','),owners,cells,choice,point);
        }
      }
    }
    for(const choice of junctions??[]) {
      for(const point of choice.contacts) offer(point,[point],[],choice,point);
      const regions=choice.regions??sharedRegions(ns[choice.v],ns,isOpen);
      for(const {owners,cells} of regions.values()) {
        const point=owners.find(v=>choice.contacts.includes(v))??owners[0];
        offerShared(owners,cells,choice,point,true);
      }
    }
    if(!nodes.size) return;
    const {owners,directions}=[...nodes.values()][draw(nodes.size)];
    const {choice,point,cells,junction}=[...directions.values()][draw(directions.size)];
    const contacts=choice.contacts.includes(point)?choice.contacts:[...choice.contacts,point];
    return {...choice,contacts,point,source:{owners,cells,junction}};
  }

  // 从实际坐标向外生长。每个接点贡献一个随机方向，优先保留紧凑的相消结构。
  function growDenseClues({w,h},count,draw,{tight=false,cross=false,onPlace,ns}={}) {
    ns??=Array.from({length:w*h},(_,v)=>localNeighbors(w,h,v));
    const first=draw(w*h), transpose=draw(2);
    const width=transpose?h:w, height=transpose?w:h;
    const x0=transpose?Math.floor(first/w):first%w;
    const y0=transpose?first%w:Math.floor(first/w);
    const columns=new Map([[0,x0]]), rows=new Map([[0,y0]]), occupied=new Set([first]);
    const givens=[first], weights=[1], grown=[{v:first,column:0,row:0,x:x0,y:y0}];
    const slack=tight?0:2+draw(7);
    const spread=tight?1:1+draw(3);
    const seamPreference=draw(4);
    let left=0,right=0,top=0,bottom=0,shortSeamColumn, shortSeamRow;
    onPlace?.(first);
    while(givens.length<count) {
      const choices=[];
      for(const point of grown) {
        function offer(column,row,x,y,seam) {
          if(x<0 || y<0 || x>=width || y>=height) return;
          const v=transpose?y+x*w:x+y*w;
          if(occupied.has(v)) return;
          const minColumn=Math.min(left,column), maxColumn=Math.max(right,column);
          const across=maxColumn-minColumn+1, down=Math.max(bottom,row)-Math.min(top,row)+1;
          const shortOnEdge=across>3 && (minColumn===shortSeamColumn || maxColumn===shortSeamColumn+1);
          const cost=across*down+spread*Math.abs(across-down)+(shortOnEdge?4:0);
          choices.push({v,x,y,column,row,seam,cost,contacts:[point.v]});
        }
        for(const direction of [-1,1]) {
          const row=point.row+direction;
          if(rows.has(row)) offer(point.column,row,point.x,rows.get(row));
          else {
            offer(point.column,row,point.x,point.y+2*direction);
            if(cross && shortSeamRow===undefined && rows.size>=2 && rows.size<=4) {
              offer(point.column,row,point.x,point.y+direction,'row');
            }
          }
        }
        for(const direction of [-1,1]) {
          const column=point.column+direction;
          if(columns.has(column)) offer(column,point.row,columns.get(column),point.y);
          else {
            offer(column,point.row,point.x+2*direction,point.y);
            // 先长出普通接缝，使短接缝有机会连接两侧的线索。
            if(shortSeamColumn===undefined && columns.size>=2 && (tight || columns.size<=4))
              offer(column,point.row,point.x+direction,point.y,'column');
          }
        }
      }
      if(!choices.length) return;
      let cheapest=Infinity;
      for(const choice of choices) cheapest=Math.min(cheapest,choice.cost);
      const pool=choices.filter(choice=>choice.cost<=cheapest+slack);
      const seams=pool.filter(choice=>choice.seam);
      const preferred=seams.length && (tight || seamPreference!==0 && draw(4)<seamPreference) ? seams : pool;
      const next=pickGrowthNode(preferred,draw,ns,v=>occupied.has(v),w);
      const {v,x,y,column,row,seam}=next;
      onPlace?.(v,next.point,next.source);
      occupied.add(v);
      givens.push(v);
      weights.push((column+row)%2?-1:1);
      grown.push(next);
      columns.set(column,x);
      rows.set(row,y);
      if(seam==='column') shortSeamColumn=column<left?column:column-1;
      if(seam==='row') shortSeamRow=row<top?row:row-1;
      left=Math.min(left,column);
      right=Math.max(right,column);
      top=Math.min(top,row);
      bottom=Math.max(bottom,row);
    }
    return {givens,weights};
  }

  function localNeighbors(w,h,v) {
    const x=v%w,y=Math.floor(v/w), cells=[];
    for(let py=Math.max(0,y-1);py<=Math.min(h-1,y+1);py++) {
      for(let px=Math.max(0,x-1);px<=Math.min(w-1,x+1);px++) if(px!==x || py!==y) cells.push(px+py*w);
    }
    return cells;
  }

  // Tight layouts may share one covered cell. The caller solves their cancellation weights.
  function growWithin(near,allowed,count,draw,{onPlace,ns,width}={}) {
    if(!count || allowed.length<count) return;
    const remaining=new Set(allowed), frontier=new Map();
    const first=allowed[draw(allowed.length)], grown=[first], occupied=new Set([first]);
    function expose(point) {
      remaining.delete(point);
      frontier.delete(point);
      for(const v of near[point]) if(remaining.has(v)) {
        let edge=frontier.get(v);
        if(!edge) frontier.set(v,edge={v,contacts:[]});
        edge.contacts.push(point);
      }
    }
    expose(first);
    onPlace?.(first);
    while(grown.length<count) {
      if(!frontier.size) return;
      const {v,point,source}=pickGrowthNode(frontier.values(),draw,ns,v=>occupied.has(v),width);
      grown.push(v);
      occupied.add(v);
      onPlace?.(v,point,source);
      expose(v);
    }
    return grown;
  }

  return {growClues,growDenseClues,growWithin,pickGrowthNode,sharedGrowthRegions,countSharedIntersections};
}

if(typeof module!=='undefined') module.exports=makeClueGrowth;
