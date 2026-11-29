'use strict';

// 两条线索先消去公共区，再从余下的区域推得共享区之间的雷数差。
function sharedRegionConclusions(rows,pairs,atoms,targets) {
  const comparisons=new Map(), conclusions=new Map();
  const proofBudget=4096;
  let compared=0;
  const difference=(cells,other)=>cells.filter(cell=>!other.has(cell));

  function closeEquality(lower,upper) {
    const equality={lower,upper,delta:lower.minimum};
    for(const edge of [lower,upper]) {
      const {equation,left,right,minimum}=edge;
      const positive=difference(equation.positive,new Set(left));
      const negative=difference(equation.negative,new Set(right));
      const rhs=equation.rhs-minimum;
      const remainder={positive,negative,rhs,equation,sharedDifference:minimum};
      const highest=rhs===positive.length, lowest=rhs===-negative.length;
      if(!highest && !lowest) continue;
      for(const [cells,value] of [[positive,Number(highest)],[negative,Number(lowest)]]) {
        for(const cell of cells) {
          const previous=conclusions.get(cell);
          // 在可解释同一结论的关系中，优先展示直接相等的两个共享区。
          if(targets.get(cell)===value && (!previous || previous.equality.delta!==0 && equality.delta===0)) {
            conclusions.set(cell,{kind:'related',equality,remainder});
          }
        }
      }
    }
  }

  for(const [first,second] of pairs) {
    for(const [i,j] of [[first,second],[second,first]]) {
      const leftSet=new Set(rows[i].vs), rightSet=new Set(rows[j].vs);
      const positive=difference(rows[i].vs,rightSet), negative=difference(rows[j].vs,leftSet);
      const rhs=rows[i].rhs-rows[j].rhs;
      const equation={positive,negative,rhs,rows:[i,j]};
      function candidates(cells) {
        const subset=new Set(cells);
        return [...new Set(cells.map(cell=>atoms.get(cell)))].filter(area=>
          area.shared?.length>1 && area.cells.every(cell=>subset.has(cell)));
      }
      const leftCandidates=candidates(positive), rightCandidates=candidates(negative);
      for(const left of leftCandidates) for(const right of rightCandidates) {
        if(++compared>proofBudget) return conclusions;
        const positiveRestMax=positive.length-left.cells.length;
        const minimum=rhs-positiveRestMax;
        const key=`${left.id}:${right.id}`;
        const current=comparisons.get(key), reverse=comparisons.get(`${right.id}:${left.id}`);
        const edge={left:left.cells,right:right.cells,minimum,positiveRestMax,equation};
        // 等强下界的余项可能不同。差值确定前保留各个算式，闭合时逐一回代。
        const closes=reverse?.minimum===-minimum;
        if(closes) {
          for(const counterpart of reverse.edges) closeEquality(counterpart,edge);
          // 已回代的同向算式只保留一个，供后续反向算式确定同一个差值。
          reverse.edges.length=1;
        }
        if(!current || current.minimum<minimum) {
          comparisons.set(key,{minimum,edges:[edge]});
        } else if(current.minimum===minimum && !closes) {
          current.edges.push(edge);
        }
      }
    }
  }
  return conclusions;
}

if(typeof module!=='undefined') module.exports={sharedRegionConclusions};
