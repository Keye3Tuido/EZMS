const compareSharedRegions=typeof module==='undefined'?sharedRegionConclusions:require('./region-relations').sharedRegionConclusions;

// 区域界传递只读取证明中的公开等式。每个端点记录推导所实际引用的端点。
function buildProofChain(rows,conclusions) {
  const regions=[], byCells=new Map(), equations=[];
  const maxEquations=4096, maxUpdates=12000;
  function region(cells) {
    const ordered=cells.slice().sort((a,b)=>a-b), key=ordered.join(',');
    if(!byCells.has(key)) {
      const item={id:regions.length,cells:ordered,set:new Set(ordered),links:[]};
      byCells.set(key,item);
      regions.push(item);
    }
    return byCells.get(key);
  }
  const clues=rows.map(row=>region(row.vs));
  const members=new Map();
  clues.forEach((clue,i)=>{
    for(const cell of clue.cells) {
      if(!members.has(cell)) members.set(cell,[]);
      members.get(cell).push(i);
    }
  });
  const signatures=new Map(), atoms=new Map();
  for(const [cell,ids] of members) {
    const key=ids.join(',');
    if(!signatures.has(key)) signatures.set(key,[]);
    signatures.get(key).push(cell);
  }
  for(const cells of signatures.values()) {
    const atom=region(cells);
    for(const cell of cells) atoms.set(cell,atom);
  }

  function sharedClues(area) {
    return area.shared??=(members.get(area.cells[0])??[]).filter(i=>
      rows[i].source!==-1 && area.cells.every(cell=>clues[i].set.has(cell)));
  }
  for(const area of new Set(atoms.values())) sharedClues(area);

  const partitions=new Set(), overlapping=[];
  function partition(whole,parts) {
    const pieces=parts.filter(part=>part.cells.length);
    if(pieces.length<2 || equations.length>=maxEquations) return;
    const key=`${whole.id}=${pieces.map(part=>part.id).sort((a,b)=>a-b).join(',')}`;
    if(partitions.has(key)) return;
    partitions.add(key);
    const terms=[{area:whole,sign:1},...pieces.map(area=>({area,sign:-1}))];
    const id=equations.length;
    equations.push(terms);
    for(const {area} of terms) area.links.push(id);
  }
  const overlaps=clues.map(()=>new Set());
  // 通过格子的所属线索定位相交对，避免枚举所有互不相交的线索。
  for(const [i,left] of clues.entries()) {
    const neighbours=new Set(left.cells.flatMap(cell=>members.get(cell)).filter(j=>j>i));
    for(const j of neighbours) {
      if(equations.length>=maxEquations) break;
      const right=clues[j];
      if(rows[i].source!==-1 && rows[j].source!==-1) overlapping.push([i,j]);
      const shared=region(left.cells.filter(cell=>right.set.has(cell)));
      for(const [clue,index] of [[left,i],[right,j]]) if(clue!==shared) {
        partition(clue,[shared,region(clue.cells.filter(cell=>!shared.set.has(cell)))]);
        if(rows[index].source!==-1) overlaps[index].add(shared);
      }
    }
  }
  // 在中间线索内连接两侧的交集。同一格被两侧共享时，先拆成互斥部分。
  for(const [i,clue] of clues.entries()) {
    const shared=[...overlaps[i]];
    for(let a=0;a<shared.length && equations.length<maxEquations;a++) {
      for(let b=0;b<a && equations.length<maxEquations;b++) {
        const left=shared[a], right=shared[b];
        const common=region(left.cells.filter(cell=>right.set.has(cell)));
        const leftOnly=region(left.cells.filter(cell=>!right.set.has(cell)));
        const rightOnly=region(right.cells.filter(cell=>!left.set.has(cell)));
        partition(left,[common,leftOnly]);
        partition(right,[common,rightOnly]);
        const rest=region(clue.cells.filter(cell=>!left.set.has(cell) && !right.set.has(cell)));
        partition(clue,[left,rightOnly,rest]);
        if(common.cells.length) partition(clue,[right,leftOnly,rest]);
      }
    }
  }
  for(const area of regions) partition(area,[...new Set(area.cells.map(cell=>atoms.get(cell)))]);

  function capacity(area,side) {
    return {kind:'capacity',cells:area.cells,side,value:side==='low'?0:area.cells.length};
  }
  const limits=regions.map(area=>({low:capacity(area,'low'),high:capacity(area,'high')}));
  for(const [i,area] of clues.entries()) {
    const fact={kind:'clue',cells:area.cells,row:i,value:rows[i].rhs};
    limits[area.id]={low:fact,high:fact};
  }
  let remaining=maxUpdates;
  function propagate(bounds,changed) {
    const queued=new Set(changed?changed.links:equations.keys());
    for(const id of queued) {
      queued.delete(id);
      if(--remaining<0) return;
      const equation=equations[id];
      // 同一轮使用同一组端点。先求和，只在确定可收紧时保存依赖。
      const endpoints=equation.map(({area,sign})=>{
        const {low,high}=bounds[area.id];
        return sign>0?{min:low,max:high}:{min:high,max:low};
      });
      for(const extreme of ['min','max']) {
        const sum=equation.reduce((total,{sign},i)=>total+sign*endpoints[i][extreme].value,0);
        for(const [i,{area,sign}] of equation.entries()) {
          const side=(extreme==='min')===(sign>0)?'high':'low';
          const bound=bounds[area.id];
          const value=endpoints[i][extreme].value-sign*sum;
          if(side==='low'?value<=bound.low.value:value>=bound.high.value) continue;
          const terms=equation.flatMap((term,j)=>j===i?[]:[{sign:-term.sign*sign,from:endpoints[j][extreme]}]);
          const shared=sharedClues(area);
          bound[side]={kind:'bound',cells:area.cells,side,value,terms,shared};
          if(bound.low.value>bound.high.value) return {low:bound.low,high:bound.high};
          if(bound.low.value===bound.high.value && shared.length>1) {
            const settled={kind:'settled',cells:area.cells,value,shared,lower:bound.low,upper:bound.high};
            bound.low=bound.high=settled;
          }
          for(const next of area.links) queued.add(next);
        }
      }
    }
  }
  if(propagate(limits)) return conclusions.map(()=>null);
  const needsComparison=new Map();
  for(const {cell,value} of conclusions) {
    const area=atoms.get(cell);
    if(area && limits[area.id][value?'low':'high'].value!==(value?area.cells.length:0)) needsComparison.set(cell,value);
  }
  const related=needsComparison.size?compareSharedRegions(rows,overlapping,atoms,needsComparison):new Map();
  return conclusions.map(({cell,value})=>{
    const area=atoms.get(cell);
    if(!area) return null;
    const {low,high}=limits[area.id];
    const goal=value?area.cells.length:0;
    const fact=value?low:high;
    if(fact.value===goal) return {kind:'propagated',fact};
    if(related.has(cell)) return related.get(cell);
    if(remaining<=0) return null;
    // 仍有空档时测试相反的整数界。若传播让上下界交叉，可沿依赖回溯排除该界。
    const side=value?'high':'low';
    const assumption={kind:'assumption',cells:area.cells,side,value:value?goal-1:1};
    const branch=limits.map(bound=>({...bound}));
    branch[area.id][side]=assumption;
    const contradiction=propagate(branch,area);
    return contradiction?{kind:'refuted',assumption,contradiction}:null;
  });
}

if(typeof module!=='undefined') module.exports={buildProofChain};
