'use strict';

// 最短推导步骤：把最短证明的各条结论逐行写成公式，可分帧生成。
function makeShortestSteps(deps,parts) {
  const {element,format,equivalentGroups,proofRows,proofPreview,chip,formulaRegions,equationNumber,orderProofLines}=deps;
  const {equations=makeFormulaEquations,facts=makeFormulaFacts,differences=makeFormulaDifferences,conclusions=makeFormulaConclusions,chains=makeFormulaChains}=parts??{};

  function* prepareShortestSteps(game,proof,traces,stepTargets) {
    const list=element('ol','proof-steps');
    list.setAttribute('role','list');
    const {rows}=proof;
    if(rows.length+proof.steps>24) list.classList.add('proof-many-lines');
    const {areaChip,describe,matchesTerms,label}=formulaRegions(game,rows);
    const groups=equivalentGroups(rows);
    const jointAreas=new Map();
    const jointFacts=new Set();
    const subject=(cells,weights,standalone=true)=>{
      const areas=jointAreas.get(cells);
      return areas ? areas.flatMap((area,i)=>[i?' + ':'',areaChip(area,weights)])
        : [areaChip(cells,weights,{standalone})];
    };
    function line(parts,note,preview,kind) {
      const item=element('li',`proof-line${kind?` conclusion-${kind}`:''}`);
      const id=list.children.length+1;
      const formula=element('div',`formula${parts[0]?.classList?.contains('formula-chain-row')?' formula-chain':''}`);
      formula.append(...parts);
      const marker=equationNumber(id);
      marker.classList.add('equation-marker');
      item.append(marker,formula);
      if(note) {
        const explanation=element('small','proof-note');
        explanation.append(...(Array.isArray(note)?note:[note]));
        item.append(explanation);
      }
      proofRows.set(item,preview);
      list.append(item);
      return id;
    }
    function recordConclusion(number,cells) {
      const item=list.children[number-1], preview=proofRows.get(item);
      const conclusionCells=new Set(preview.conclusionCells);
      for(const cell of cells) conclusionCells.add(cell);
      proofRows.set(item,{...preview,conclusionCells});
    }
    for(const {vs,rhs,source} of rows) {
      const name=source<0?'全盘':format.coordinate(source,game.board.w);
      const displayed=source<0?game.p?.mines??game.board.mines:game.visible[source];
      const note=displayed>rhs?`已扣除 ${displayed-rhs} 个确认雷格` : null;
      line([chip(game,vs,name,{clueRegion:source>=0,total:source<0,focusCell:source}),` = ${rhs}`],note,
        proofPreview([[],vs],source<0));
      yield;
    }
    // 本次推导的公共状态。各组辅助按依赖顺序创建，后面的组只使用前面组与公共状态。
    const context={...deps,game,proof,traces,stepTargets,list,rows,areaChip,describe,matchesTerms,label,groups,jointAreas,jointFacts,subject,line,recordConclusion};
    for(const make of [equations,facts,differences,conclusions,chains]) Object.assign(context,make(context));
    const {combineClues,writeDirectDifference,renderTransfer,renderConclusion,renderCertificateChain,renderJointTransfer}=context;
    const joined=new Map();
    const indicesByTrace=new Map();
    for(const [i,trace] of (traces??[]).entries()) if(trace?.joint) {
      if(!indicesByTrace.has(trace)) indicesByTrace.set(trace,[]);
      indicesByTrace.get(trace).push(i);
    }
    if(proof.conclusions.length>1) {
      const {conclusions}=proof;
      const goalByCell=new Map();
      for(const [i,goal] of conclusions.entries()) for(const cell of goal.cells) goalByCell.set(cell,i);
      for(const [i,goal] of conclusions.entries()) {
        if(joined.has(i) || traces?.[i]?.kind==='difference' || !goal.tree?.factors) continue;
        yield;
        const combined=combineClues(goal.tree.factors);
        const {coefficients,rhs}=combined;
        const coefficient=coefficients.get(goal.cell);
        if(!coefficient) continue;
        const direction=coefficient>0n?1n:-1n;
        let extreme=0n;
        for(const k of coefficients.values()) {
          const weight=direction*k;
          if(goal.value?weight>0n:weight<0n) extreme+=weight;
        }
        // 离开格数边界会损失该格的权重，超过余量的同号格可一起确定。
        const slack=goal.value?extreme-direction*rhs:direction*rhs-extreme;
        if(slack<0n) continue;
        const indices=new Set();
        for(const [cell,k] of coefficients) {
          const i=goalByCell.get(cell);
          if(direction*k>slack && i!==undefined && !joined.has(i) && conclusions[i].value===goal.value) indices.add(i);
        }
        const matching=[...indices].filter(i=>conclusions[i].cells.every(cell=>direction*(coefficients.get(cell)??0n)>slack))
          .sort((a,b)=>a-b);
        if(matching.length<2 || !matching.includes(i)) continue;
        // 完整覆盖并扩大已有的推导链结论时，才替换它。
        const matched=new Set(matching);
        if(matching.some(i=>{
          if(traces?.[i]?.kind==='difference') return true;
          const existing=indicesByTrace.get(traces?.[i]);
          return existing && (existing.length===matching.length || existing.some(j=>!matched.has(j)));
        })) continue;
        const areas=matching.map(i=>conclusions[i].cells), cells=areas.flat();
        const paths=traces && matching.map(i=>({trace:traces[i],cells:conclusions[i].cells}));
        jointAreas.set(cells,areas);
        const weighted=paths && cells.some(cell=>coefficients.get(cell)!==coefficient);
        joined.set(matching[0],{...goal,cells,paths,weighted,combined});
        for(const i of matching.slice(1)) joined.set(i,null);
      }
    }
    for(const [trace,indices] of indicesByTrace) if(!joined.has(indices[0])) {
      jointAreas.set(trace.fact.cells,indices.map(i=>proof.conclusions[i].cells));
      jointFacts.add(trace.fact);
    }
    const renderedTraces=new Set();
    for(const [i,conclusion] of proof.conclusions.entries()) {
      yield;
      const trace=traces?.[i];
      if(joined.has(i)) {
        const whole=joined.get(i);
        if(whole) {
          if(whole.paths) recordConclusion(renderJointTransfer(whole),whole.cells);
          else yield* renderConclusion(whole);
        }
      } else if(trace?.kind==='difference') {
        if(renderedTraces.has(trace)) continue;
        renderedTraces.add(trace);
        writeDirectDifference(trace);
      } else if(trace?.joint) {
        if(renderedTraces.has(trace)) continue;
        renderedTraces.add(trace);
        const cells=trace.fact.cells;
        recordConclusion(renderTransfer({...conclusion,cells},trace),cells);
      } else if(trace) recordConclusion(renderTransfer(conclusion,trace),conclusion.cells);
      else if(traces) recordConclusion(yield* renderCertificateChain(conclusion),conclusion.cells);
      else yield* renderConclusion(conclusion);
    }
    orderProofLines(list,new Map(rows.map(({source},i)=>[i+1,source])));
    return list;
  }

  return {prepareShortestSteps};
}

if(typeof module!=='undefined') module.exports=makeShortestSteps;
