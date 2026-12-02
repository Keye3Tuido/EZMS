const compareSharedRegions=typeof module==='undefined'?sharedRegionConclusions:require('./region-relations').sharedRegionConclusions;

// 区域界传递只读取证明中的公开等式。每个端点记录推导所实际引用的端点。
function buildProofChain(rows,conclusions) {
  const regions=[], byCells=new Map(), equations=[];
  const maxEquations=4096, maxUpdates=12000, maxLinearEquations=64;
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

  const clueAtoms=clues.map(clue=>[...new Set(clue.cells.map(cell=>atoms.get(cell)))]);

  function sharedClues(area) {
    return area.shared??=(members.get(area.cells[0])??[]).filter(i=>
      rows[i].source!==-1 && area.cells.every(cell=>clues[i].set.has(cell)));
  }
  for(const area of new Set(atoms.values())) sharedClues(area);

  const partitions=new Set(), overlapping=[];
  const targets=new Map(), differences=[];
  for(const [i,goal] of conclusions.entries()) for(const cell of goal.cells) targets.set(cell,i);
  function considerDifference(i,j,positive,negative) {
    let rhs=rows[i].rhs-rows[j].rhs;
    if(!positive.length && !negative.length) return;
    if(rhs!==positive.length && rhs!==-negative.length) return;
    if(rhs<0 || rhs===0 && positive.length) {
      [i,j]=[j,i];
      [positive,negative]=[negative,positive];
      rhs=positive.length;
    }
    // 差式达到自然上界时，所有正项全雷，所有负项全安全。
    const indices=[];
    for(const [cells,value] of [[positive,1],[negative,0]]) {
      const set=new Set(cells);
      for(const k of new Set(cells.map(cell=>targets.get(cell)))) {
        const goal=conclusions[k];
        if(goal?.value===value && goal.cells.every(cell=>set.has(cell))) indices.push(k);
      }
    }
    if(indices.length) differences.push({indices,trace:{kind:'difference',positive,negative,rhs,rows:[i,j]}});
  }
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
      const leftOnly=left.cells.filter(cell=>!shared.set.has(cell));
      const rightOnly=right.cells.filter(cell=>!shared.set.has(cell));
      considerDifference(i,j,leftOnly,rightOnly);
      for(const [clue,index,rest] of [[left,i,leftOnly],[right,j,rightOnly]]) if(clue!==shared) {
        partition(clue,[shared,region(rest)]);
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
  function propagate(start=equations.keys()) {
    const queued=new Set(start);
    function tighten(area,side,fact) {
      const bound=limits[area.id];
      const {value}=fact;
      bound[side]=fact;
      if(bound.low.value>bound.high.value) return true;
      const shared=sharedClues(area);
      if(bound.low.value===bound.high.value &&
        (shared.length>1 || bound.low.kind==='linear' || bound.high.kind==='linear')) {
        const settled={kind:'settled',cells:area.cells,value,shared,lower:bound.low,upper:bound.high};
        bound.low=bound.high=settled;
      }
      for(const next of area.links) queued.add(next);
      return false;
    }
    // 两个覆盖式先在共同区域合界，随后再把定值代回两侧。
    for(const id of [...queued]) {
      const equation=equations[id];
      if(remaining<=0) break;
      if(equation.sharedCover) {
        remaining--;
        if(linearBounds(equation,tighten,equation.sharedCover)) return true;
      }
    }
    for(const id of queued) {
      queued.delete(id);
      if(remaining--<=0) break;
      const equation=equations[id];
      if(equation.factors) {
        if(linearBounds(equation,tighten)) return true;
        continue;
      }
      // 同一轮使用同一组端点。先求和，只在确定可收紧时保存依赖。
      const endpoints=equation.map(({area,sign})=>{
        const {low,high}=limits[area.id];
        return sign>0?{min:low,max:high}:{min:high,max:low};
      });
      for(const extreme of ['min','max']) {
        const sum=equation.reduce((total,{sign},i)=>total+sign*endpoints[i][extreme].value,0);
        for(const [i,{area,sign}] of equation.entries()) {
          const side=(extreme==='min')===(sign>0)?'high':'low';
          const bound=limits[area.id];
          const value=endpoints[i][extreme].value-sign*sum;
          if(side==='low'?value<=bound.low.value:value>=bound.high.value) continue;
          const terms=equation.flatMap((term,j)=>j===i?[]:[{sign:-term.sign*sign,from:endpoints[j][extreme]}]);
          const shared=sharedClues(area);
          if(tighten(area,side,{kind:'bound',cells:area.cells,side,value,terms,shared})) return true;
        }
      }
    }
    return false;
  }

  const linkedGroups=new Set(), linearSignatures=new Set();
  function groupAtoms(parts) {
    if(parts.length===1) return parts[0];
    const area=region(parts.flatMap(part=>part.cells));
    limits[area.id]??={low:capacity(area,'low'),high:capacity(area,'high')};
    partition(area,parts);
    return area;
  }
  function linkClues(area) {
    if(linkedGroups.has(area)) return;
    linkedGroups.add(area);
    for(const i of members.get(area.cells[0])) {
      if(clues[i]===area || !area.cells.every(cell=>clues[i].set.has(cell))) continue;
      const rest=groupAtoms(clueAtoms[i].filter(atom=>!area.set.has(atom.cells[0])));
      partition(clues[i],[area,rest]);
    }
  }
  function registerLinearEquation(terms,rhs,factors,sharedCover) {
    if(!terms.length || equations.length>=maxEquations) return false;
    const id=equations.length;
    equations.push({terms,rhs,factors,sharedCover});
    for(const {area} of terms) area.links.push(id);
    return true;
  }
  function addLinearEquation(input) {
    const factors=input.slice().sort(([a],[b])=>a-b);
    const key=factors.map(([i,k])=>`${i}:${factors[0][1]<0n?-k:k}`).join(',');
    if(linearSignatures.has(key)) return false;
    linearSignatures.add(key);
    const coefficients=new Map();
    let rhs=0n;
    for(const [i,k] of factors) {
      rhs+=k*BigInt(rows[i].rhs);
      for(const atom of clueAtoms[i]) {
        coefficients.set(atom,(coefficients.get(atom)??0n)+k);
      }
    }
    // 同系数的格子先合为一个区域，再把收紧后的整数界传给子区域。
    const byCoefficient=new Map();
    for(const [atom,k] of coefficients) if(k) {
      if(!byCoefficient.has(k)) byCoefficient.set(k,[]);
      byCoefficient.get(k).push(atom);
    }
    const terms=[];
    for(const [coefficient,parts] of byCoefficient) {
      const area=groupAtoms(parts);
      if(parts.length>1) linkClues(area);
      terms.push({area,coefficient});
    }
    return registerLinearEquation(terms,rhs,factors);
  }

  const sharedCovers=new Set();
  function addSharedCoverEquations(factors) {
    if(factors.length<3) return false;
    const weight=factors[0][1];
    if(!weight || factors.some(([,k])=>k!==weight && k!==-weight)) return false;
    const covers=[{atoms:new Set(),factors:[],rhs:0},{atoms:new Set(),factors:[],rhs:0}];
    for(const [i,k] of factors) {
      const cover=covers[Number(k!==weight)];
      cover.factors.push([i,1n]);
      cover.rhs+=rows[i].rhs;
      // 每一侧内部必须互斥，才能把两侧重复覆盖的格子作为同一个区域。
      for(const atom of clueAtoms[i]) {
        if(cover.atoms.has(atom)) return false;
        cover.atoms.add(atom);
      }
    }
    const [left,right]=covers;
    const common=[...left.atoms].filter(atom=>right.atoms.has(atom));
    if(!common.length) return false;
    const shared=new Set(common);
    for(const cover of covers) {
      cover.exclusive=[...cover.atoms].filter(atom=>!shared.has(atom));
      cover.capacity=cover.exclusive.reduce((sum,atom)=>sum+atom.cells.length,0);
    }
    const size=common.reduce((sum,atom)=>sum+atom.cells.length,0);
    const lower=Math.max(0,left.rhs-left.capacity,right.rhs-right.capacity);
    const upper=Math.min(size,left.rhs,right.rhs);
    // 只有同一共享区的两侧格数界能闭合，才先走这条回代路径。
    if(lower!==upper || lower<=0 || upper>=size || covers.some(cover=>!cover.capacity)) return false;
    const key=covers.map(cover=>cover.factors.map(([i])=>i).sort((a,b)=>a-b).join(',')).sort().join('|');
    if(sharedCovers.has(key)) return false;
    sharedCovers.add(key);
    const area=groupAtoms(common);
    const sides=covers.map(cover=>groupAtoms(cover.exclusive));
    if(equations.length+2>maxEquations) return false;
    return covers.every(({rhs,factors},i)=>registerLinearEquation(
      [{area,coefficient:1n},{area:sides[i],coefficient:1n}],BigInt(rhs),factors,area));
  }

  // 从核心证书只取公开等式的系数，不使用分支条件或假设后的常数。
  function addCertificateEquations(trees,add) {
    const pending=trees.slice(), visited=new Set();
    let added=0;
    while(pending.length && added<maxLinearEquations && equations.length<maxEquations) {
      const node=pending.pop();
      if(!node || visited.has(node)) continue;
      visited.add(node);
      if(!node.factors) {
        pending.push(node.upper,node.lower);
        continue;
      }
      if(node.factors.length>=2 && add(node.factors)) added++;
    }
  }

  function* nearbyCombinations(pending) {
    // 优先考虑覆盖待求格的线索，再补入与它们共享格子的线索。
    const direct=new Set(pending.flatMap(({cell})=>members.get(cell)??[]));
    const nearby=new Set(direct);
    for(const i of direct) {
      if(nearby.size>=8) break;
      for(const cell of clues[i].cells) {
        for(const j of members.get(cell)) nearby.add(j);
        if(nearby.size>=8) break;
      }
    }
    const indices=[...nearby].slice(0,8);
    for(const [index,a] of indices.entries()) {
      for(const b of indices.slice(index+1)) yield [[a,1n],[b,-1n]];
    }
    // 一条线索减去两条相邻线索，可能留下单靠共享区传界无法得到的加权式。
    for(const [index,a] of indices.entries()) {
      for(let j=index+1;j<indices.length;j++) for(const c of indices.slice(j+1)) {
        const b=indices[j];
        yield [[a,1n],[b,-1n],[c,-1n]];
        yield [[a,-1n],[b,1n],[c,-1n]];
        yield [[a,-1n],[b,-1n],[c,1n]];
      }
    }
  }

  function linearBounds({terms,rhs,factors,sharedCover},tighten,target) {
    for(const extreme of ['low','high']) {
      const endpoints=terms.map(({area,coefficient})=>
        limits[area.id][coefficient>0n?extreme:extreme==='low'?'high':'low']);
      const sum=terms.reduce((total,{coefficient},i)=>total+coefficient*BigInt(endpoints[i].value),0n);
      for(const [i,{area,coefficient}] of terms.entries()) {
        if(target && area!==target) continue;
        const direction=coefficient>0n?1n:-1n, divisor=direction*coefficient;
        const side=(extreme==='low')===(direction>0n)?'high':'low';
        const dividend=direction*(rhs-sum)+divisor*BigInt(endpoints[i].value);
        const remainder=dividend%divisor;
        const rounded=remainder!==0n;
        const quotient=dividend/divisor;
        const value=quotient+(side==='low' && remainder>0n?1n:side==='high' && remainder<0n?-1n:0n);
        const bound=limits[area.id];
        if(side==='low'?value<=BigInt(bound.low.value):value>=BigInt(bound.high.value)) continue;
        if(side==='low'?value>BigInt(bound.high.value):value<BigInt(bound.low.value)) return true;
        const inputs=terms.flatMap((term,j)=>j===i?[]:[{coefficient:-direction*term.coefficient,from:endpoints[j]}]);
        const fact={kind:'linear',cells:area.cells,side,value:Number(value),terms:inputs,
          factors,constant:direction*rhs,divisor,rounded,shared:sharedClues(area)};
        if(area===sharedCover) fact.sharedCover=true;
        if(tighten(area,side,fact)) return true;
      }
    }
    return false;
  }

  if(propagate()) return conclusions.map(()=>null);
  function goalFact({cell,value}) {
    const area=atoms.get(cell);
    if(!area) return null;
    const fact=limits[area.id][value?'low':'high'];
    return fact.value===(value?area.cells.length:0)?fact:null;
  }
  function propagateNew(first) {
    return propagate(Array.from({length:equations.length-first},(_,i)=>first+i));
  }
  const direct=new Map();
  // 同一个式子能同时覆盖多组时优先复用，已有界也可以采用更短的证明。
  for(const {indices,trace} of differences.sort((a,b)=>b.indices.length-a.indices.length)) {
    for(const i of indices) if(!direct.has(i) && goalFact(conclusions[i])?.kind!=='clue') direct.set(i,trace);
  }
  const needsComparison=new Map();
  for(const [i,conclusion] of conclusions.entries()) {
    if(!direct.has(i) && atoms.has(conclusion.cell) && !goalFact(conclusion)) {
      needsComparison.set(conclusion.cell,conclusion.value);
    }
  }
  const related=needsComparison.size?compareSharedRegions(rows,overlapping,atoms,needsComparison):new Map();
  let pending=conclusions.filter(({cell})=>needsComparison.has(cell) && !related.has(cell));
  for(const add of [addSharedCoverEquations,addLinearEquation]) if(pending.length && remaining>0) {
    const first=equations.length;
    addCertificateEquations(pending.map(({tree})=>tree),add);
    if(propagateNew(first)) return conclusions.map(()=>null);
    pending=pending.filter(conclusion=>!goalFact(conclusion));
  }
  if(pending.length) for(const factors of nearbyCombinations(pending)) {
    if(remaining<=0 || equations.length>=maxEquations) break;
    const first=equations.length;
    addLinearEquation(factors);
    if(propagateNew(first)) return conclusions.map(()=>null);
    pending=pending.filter(conclusion=>!goalFact(conclusion));
    if(!pending.length) break;
  }
  // A bound on a whole sum can settle several distinct target regions at once.
  const joint=new Map();
  if(conclusions.length>1) for(const {id,cells,set} of regions.slice().sort((a,b)=>b.cells.length-a.cells.length)) {
    if(cells.length<2) break;
    const {low,high}=limits[id];
    if(low.value!==cells.length && high.value!==0) continue;
    const value=Number(low.value===cells.length);
    const fact=value?low:high;
    const forcing=fact.kind==='settled' ? value?fact.lower:fact.upper : fact;
    // Summing already determined subregions would repeat their deductions.
    if(forcing.kind==='clue' || forcing.kind==='bound' && forcing.terms.every(({sign})=>sign===1)) continue;
    const indices=new Set(cells.map(cell=>targets.get(cell)));
    if(indices.size<2 || indices.has(undefined) || [...indices].some(i=>direct.has(i) || joint.has(i) ||
      conclusions[i].value!==value || !conclusions[i].cells.every(cell=>set.has(cell)))) continue;
    const trace={kind:'propagated',fact,joint:true};
    for(const i of indices) joint.set(i,trace);
  }
  return conclusions.map((conclusion,i)=>{
    if(direct.has(i)) return direct.get(i);
    if(joint.has(i)) return joint.get(i);
    if(related.has(conclusion.cell)) return related.get(conclusion.cell);
    const fact=goalFact(conclusion);
    return fact?{kind:'propagated',fact}:null;
  });
}

const proofChainWorkerCode=`
const compareSharedRegions=${compareSharedRegions.toString()};
${buildProofChain.toString()}
onmessage=({data:{rows,conclusions}})=>{
  try { postMessage({traces:buildProofChain(rows,conclusions)}); }
  catch { postMessage({status:'error'}); }
};`;

if(typeof module!=='undefined') module.exports={buildProofChain};
