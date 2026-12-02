'use strict';

// 证书链与联合传递：按证书写出推导链，并合并多条结论的联合传递。
function makeFormulaChains(deps) {
  const {proofPreview,equationNumber,chainRow,rows,areaChip,jointAreas,subject,references,combineClues,signedPreview,expression,signedNumber,groupTerms,transferLine,writeCombinedEquation,equationOperation,isSettledCover,relation,partialSubstitution,positiveRegionPreview,writtenFacts,writeFact,substitutionNote,writeRemainder,renderTransfer,strongestRegionBounds,isolateTerms,renderJointBounds}=deps;

  function* renderCertificateChain(goal) {
    const {cell,cells,value,tree}=goal;
    if(!tree.cells) return renderJointBounds(goal,false);
    const selected=[cell];
    const assumption=transferLine([areaChip(selected),` = ${1-value}`],
      '检验与结论相反的取值。',positiveRegionPreview(selected));
    const regionParts=({cells,side,value})=>[areaChip(cells),` ${relation({side})} ${value}`];
    function* reject(node,conditions,trial) {
      yield;
      const combined=combineClues(node.factors);
      const original=writeCombinedEquation(combined);
      const terms=groupTerms([...combined.coefficients].filter(([v,k])=>v!==cell && k));
      const side=node.relation==='≥'?'low':'high';
      const conditionsInUse=trial?[...conditions,{...trial,trial:true}]:conditions;
      const operands=terms.flatMap(([coefficient,cells])=>{
        const inputSide=(coefficient>0n)===(side==='low')?'low':'high';
        const bounds=strongestRegionBounds(cells,inputSide,conditionsInUse);
        const covered=new Set(bounds.flatMap(bound=>bound.cells));
        const rest=cells.filter(cell=>!covered.has(cell));
        if(rest.length) bounds.push({cells:rest,side:inputSide,value:inputSide==='low'?0:rest.length});
        return bounds.map(from=>({coefficient,from}));
      });
      const preview=signedPreview(terms);
      const subject=()=>terms.length?expression(terms,preview.weights):['0'];
      let reference=['由式 ',...equationOperation(original,'取界。')];
      if(combined.coefficients.get(cell)) {
        const number=transferLine([...subject(),` = ${signedNumber(node.rhs)}`],
          ['由式 ',...equationOperation(original,'移项。'),' 用 ',equationNumber(assumption),' 代入目标格。'],preview);
        reference=['由式 ',equationNumber(number),' 取界。'];
      }
      let limit=0n, exact=true;
      for(const [i,{coefficient,from}] of operands.entries()) {
        const remaining=operands.slice(i+1);
        if(!remaining.length) break;
        const {number,limit:next,exact:nextExact}=partialSubstitution(reference,subject(),
          {prefix:'',close:'',limit,side,exact,terms:remaining,coefficient,from,input:{number:from.number}});
        limit=next;
        exact=nextExact;
        reference=['由式 ',equationNumber(number),'，'];
      }
      const last=operands.at(-1)?.from;
      if(last) reference.push(...substitutionNote(last,last));
      reference.push(` 等式右侧须为 ${signedNumber(node.rhs)}，超出该范围。`);
      const formula=[chainRow('',...subject())];
      if(operands.length>1) {
        const {coefficient,from}=operands.at(-1);
        const margin=(coefficient<0n?-coefficient:coefficient)*BigInt(from.value);
        formula.push(chainRow(node.relation,`${signedNumber(limit)} ${coefficient<0n?'−':'+'} ${margin}`),
          chainRow('=',signedNumber(node.bound)));
      } else formula.push(chainRow(node.relation,signedNumber(node.bound)));
      return transferLine(formula,reference,preview);
    }

    function* prove(node,conditions) {
      if(!node.cells) return yield* reject(node,conditions);
      const lower={cells:node.cells,side:'high',value:node.threshold};
      const upper={cells:node.cells,side:'low',value:node.threshold+1};
      const preview=positiveRegionPreview(node.cells);
      if(node.cut) {
        const dropsLower=node.cut==='lower';
        const [trial,kept]=dropsLower?[lower,upper]:[upper,lower];
        const [witness,rest]=dropsLower?[node.lower,node.upper]:[node.upper,node.lower];
        const rejected=yield* reject(witness,conditions,trial);
        const number=transferLine(regionParts(kept),['由 ',equationNumber(rejected),
          ' 排除 ',...regionParts(trial),'，雷数为整数。'],preview);
        return yield* prove(rest,[...conditions,{...kept,number}]);
      }
      const rejects=[];
      for(const [range,child] of [[lower,node.lower],[upper,node.upper]]) {
        const number=transferLine(regionParts(range),['在假设 ',equationNumber(assumption),' 下检验这个范围。'],preview);
        rejects.push(yield* prove(child,[...conditions,{...range,number}]));
      }
      return transferLine([areaChip(node.cells),' 的两种取值范围均不成立'],
        ['由 ',...references(rejects),'，两种范围涵盖该区域的所有整数雷数。'],proofPreview([[],[],[],node.cells]));
    }
    const rejected=yield* prove(tree,[]);
    return transferLine([areaChip(cells,undefined,{standalone:true}),` = ${value*cells.length}`],
      ['由 ',...references([assumption,rejected]),' 排除试取值。',cells.length>1?'同组格子的线索条件相同。':''],
      positiveRegionPreview(cells),value?'mine':'safe');
  }

  function isSharedBound(fact) {
    return fact.kind!=='capacity' && (fact.shared?.length>1 || fact.sharedCover || isSettledCover(fact));
  }

  function jointDependencies(paths) {
    const facts=[], seen=new Set();
    const add=fact=>{
      if(seen.has(fact)) return;
      seen.add(fact);
      facts.push(fact);
    };
    for(const {trace} of paths) if(trace?.kind==='propagated') add(trace.fact);
    let hasTransfer=paths.some(({trace})=>trace?.kind==='related');
    for(const fact of facts) {
      const inputs=fact.kind==='settled' ? [fact.lower,fact.upper] : fact.terms?.map(({from})=>from)??[];
      // 只识别参与后续运算的共享区。目标本身碰巧在交集里不算传递。
      if(fact.terms && inputs.some(isSharedBound)) hasTransfer=true;
      for(const input of inputs) add(input);
    }
    return {facts,hasTransfer};
  }

  function jointClueSubstitution(cells,value,facts) {
    const target=new Set(cells);
    const side=value?'low':'high', remainderSide=value?'high':'low';
    const result=value*cells.length;
    for(const bound of facts) {
      if(bound.kind!=='bound') continue;
      const clue=bound.terms.find(({sign,from})=>sign===1 && from.kind==='clue');
      if(!clue || rows[clue.from.row].source<0 || !cells.every(cell=>clue.from.cells.includes(cell))) continue;
      const uncovered=new Set(clue.from.cells.filter(cell=>!target.has(cell)));
      // 已纳入合并结论的区域留在等式左边，只对线索的剩余格回代。
      const inputs=bound.terms.filter(term=>term!==clue && !term.from.cells.every(cell=>target.has(cell)));
      if(!inputs.some(({from})=>isSharedBound(from))) continue;
      if(!inputs.every(({sign,from})=>sign===-1 && (!from.side || from.side===remainderSide) &&
        from.cells.every(cell=>uncovered.delete(cell))) || uncovered.size) continue;
      const limit=inputs.reduce((total,{from})=>total-from.value,clue.from.value);
      if(limit===result) return {kind:'bound',cells,side,value:result,terms:[clue,...inputs]};
    }
  }

  function renderJointTransfer({cells,value,tree,paths,weighted,combined}) {
    const {facts,hasTransfer}=jointDependencies(paths);
    const fact=jointClueSubstitution(cells,value,facts);
    if(fact) return renderTransfer({cells,value},{kind:'propagated',fact});
    if(!hasTransfer) return renderJointBounds({cells,value,tree});
    if(weighted && paths.every(({trace})=>trace?.kind==='propagated')) {
      // 比较合并式所需的取界与重新展开的推导。已有公式可直接引用。
      const directSteps=1+isolateTerms(combined,cells).terms.length;
      const transferSteps=facts.filter(fact=>!writtenFacts.has(fact) &&
        fact.kind!=='clue' && fact.kind!=='capacity').length;
      if(directSteps<transferSteps) return renderJointBounds({cells,value,tree});
    }
    const untraced=[];
    const refs=new Set();
    for(const {trace,cells} of paths) {
      if(trace?.kind==='related') refs.add(writeRemainder(trace));
      else if(trace) refs.add(writeFact(trace.fact).number);
      else untraced.push(...cells);
    }
    if(untraced.length) {
      const regions=paths.filter(({trace})=>!trace).map(({cells})=>cells);
      if(regions.length>1) jointAreas.set(untraced,regions);
      refs.add(renderJointBounds({cells:untraced,value,tree},regions.length>1,false));
    }
    return transferLine([...subject(cells),` = ${value*cells.length}`],
      ['由 ',...references([...refs]),' 合并各区域的已证边界，',value?'每格都有雷。':'每格都安全。'],
      positiveRegionPreview(cells),value?'mine':'safe');
  }

  return {renderCertificateChain,isSharedBound,jointDependencies,jointClueSubstitution,renderJointTransfer};
}

if(typeof module!=='undefined') module.exports=makeFormulaChains;
