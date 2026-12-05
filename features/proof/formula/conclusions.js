'use strict';

// 结论推导：按分情况树隔离目标格，写出单个结论与联合边界。
function makeFormulaConclusions(deps) {
  const {element,format,proofPreview,equationNumber,chainRow,reflectComparison,reverseSign,game,proof,list,rows,areaChip,describe,label,jointAreas,subject,line,references,combineClues,signedPreview,expression,groupTerms,transferLine,writeCombinedEquation,equationOperation,equationDivision,isolationOperation,relation,positiveRegionPreview,writeBoundSubstitutions,differenceFormula,clueOperand}=deps;

  function strongestRegionBounds(cells,side,conditions) {
    const region=new Set(cells), bounds=new Map();
    // 分类条件来自互不相交的变量组。同组多次收紧时只取最强界。
    for(const condition of conditions) {
      if(condition.side!==side || !condition.cells.every(v=>region.has(v))) continue;
      const key=condition.cells.join(','), old=bounds.get(key);
      if(!old || (side==='low'?condition.value>old.value:condition.value<old.value)) bounds.set(key,condition);
    }
    return [...bounds.values()];
  }

  function regionBound(cells,side,conditions) {
    let value=side==='low'?0:cells.length;
    for(const bound of strongestRegionBounds(cells,side,conditions)) value+=bound.value-(side==='low'?0:bound.cells.length);
    return value;
  }

  function boundInputs(terms,resultSide,conditions) {
    return terms.map(([coefficient,cells])=>{
      const side=(resultSide==='low')===(coefficient>0n)?'low':'high';
      return {coefficient,value:regionBound(cells,side,conditions)};
    });
  }

  function isolateTerms(cert,target,excludedCell) {
    const coefficient=cert.coefficients.get(target[0])??0n;
    if(!coefficient) return null;
    const direction=coefficient>0n?1n:-1n;
    const divisor=jointAreas.has(target)?target.reduce((smallest,v)=>{
      const weight=direction*cert.coefficients.get(v);
      return weight<smallest?weight:smallest;
    },direction*coefficient):direction*coefficient;
    const targetSet=new Set(target);
    // 每个目标格在左侧保留同样的权重，多出的部分移到右侧取界。
    const terms=groupTerms([...cert.coefficients].filter(([v])=>v!==excludedCell)
      .map(([v,k])=>[v,(targetSet.has(v)?divisor:0n)-direction*k]).filter(([,k])=>k));
    return {direction,divisor,terms};
  }

  function isolate(cert,rhs,target,conditions,side,excludedCell) {
    const isolated=isolateTerms(cert,target,excludedCell);
    if(!isolated) return null;
    const {direction,divisor,terms}=isolated;
    const constant=direction*rhs;
    const preview=signedPreview(terms);
    const factor=divisor===1n?'':`1/${divisor} × (`;
    const close=divisor===1n?'':')';
    const formula=[chainRow('',...subject(target)),
      chainRow('=',factor,String(constant),...expression(terms,preview.weights,true),close)];
    const bounds=boundInputs(terms,side,conditions);
    const limit=bounds.reduce((sum,{coefficient,value})=>sum+coefficient*BigInt(value),constant);
    const rounded=limit%divisor!==0n;
    const upper=side==='high';
    const quotient=limit/divisor;
    const result=rounded && (upper?limit<0n:limit>0n)?quotient+(upper?-1n:1n):quotient;
    if(!bounds.length) {
      // 分数等式中的常数不参与放缩。整数取整在排除假设时单独说明。
      if(rounded) return {formula,preview,roundedResult:result};
      if(divisor!==1n) formula.push(chainRow('=',String(result)));
      return {formula,preview,exact:true,terms};
    }
    const values=bounds.map(({coefficient:k,value})=>`${k<0n?'−':'+'} ${(k<0n?-k:k)*BigInt(value)}`);
    formula.push(chainRow(relation({side}),rounded?(upper?'⌊':'⌈'):'',factor,[constant,...values].join(' '),close,rounded?(upper?'⌋':'⌉'):''));
    formula.push(chainRow('=',String(result)));
    return {formula,preview,terms};
  }

  function* renderConclusion({cell,cells,value,tree}) {
    const conclusion=()=>[areaChip([cell]),` = ${value}`];
    const preview=proofPreview([[],value?[]:cells,value?cells:[]]);
    const kind=value?'mine':'safe';
    const assumption=`${format.coordinate(cell,game.board.w)} = ${1-value}`;
    const describe=conditions=>[assumption,...conditions.map(({cells,side,value})=>`${label(cells)} ${relation({side})} ${value}`)].join('，');
    function certificate(node) {
      const combined=combineClues(node.factors);
      const remaining=[...combined.coefficients].filter(([v])=>v!==cell);
      let terms=groupTerms(remaining);
      const reflected=reflectComparison(node.bound,terms.length,terms[0]?.[0]);
      if(reflected) terms=groupTerms(remaining.map(([v,k])=>[v,-k]));
      const sign=reflected?reverseSign(node.relation):node.relation;
      const preview=signedPreview(terms);
      const parts=terms.length?expression(terms,preview.weights):['0'];
      return {...combined,formula:[...parts,` ${sign} ${reflected?-node.bound:node.bound}`],preview,reflected};
    }
    function contradiction(original,cert,rhs) {
      const reference={...original,reversed:original.reversed!==cert.reflected};
      return equationOperation(reference,`代入假设后要求等于 ${cert.reflected?-rhs:rhs}，与`);
    }
    function withBounds(note,conditions) {
      const numbers=conditions.map(condition=>condition.number).filter(Boolean);
      return numbers.length?[...note,' 沿用式 ',...references(numbers),' 的区域界。']:note;
    }
    function* emit(node,conditions,root=false) {
      yield;
      if(!node.cells) {
        const cert=certificate(node);
        const original=writeCombinedEquation(cert,root?cells:undefined);
        const context=describe(conditions);
        if(root) {
          const coefficient=cert.coefficients.get(cell)??0n;
          const shownUnit=original.reversed?-1n:1n;
          if(!conditions.length && cert.factors.length>1 && coefficient===shownUnit &&
            cert.rhs===shownUnit*BigInt(value*cells.length)) {
            const targets=new Set(cells);
            if(cells.every(v=>cert.coefficients.get(v)===shownUnit) &&
              [...cert.coefficients].every(([v,k])=>!k || targets.has(v))) {
              const item=list.children[original.number-1];
              item.classList.add(`conclusion-${kind}`);
              return original.number;
            }
          }
          const upper=(node.relation==='≥')===(coefficient>0n);
          // 直接证明中的等价格系数相同，可整体移项；分支条件仍按原反证变量解释。
          const target=conditions.length ? [cell] : cells;
          const isolated=isolate(cert,cert.rhs,target,conditions,upper?'high':'low');
          if(isolated) {
            const subject=target.length===1?'目标格':'目标区域';
            if(isolated.exact) {
              const note=coefficient===shownUnit
                ? ['式 ',equationNumber(original.number),` 只涉及 ${label(target)}。`]
                : ['由 ',...equationDivision(original,coefficient),`化简得${subject}的雷数。`];
              return line(isolated.formula,withBounds(note,conditions),preview,kind);
            }
            const contextNote=conditions.length
              ? `若 ${context}，得出的界与假设矛盾，故 ${label([cell])} = ${value}。`
              : `按格数放缩，${subject}只能取所示整数值。`;
            const comparison=isolated.preview.cells.size ? isolated.preview : preview;
            return line(isolated.formula,withBounds(['由 ',...equationOperation(original,'移项。'),contextNote],conditions),comparison,kind);
          }
        }
        return line(root?conclusion():cert.formula,
          withBounds([`若 ${context}，式 `,...contradiction(original,cert,node.rhs),
            ...(root?cert.formula:['上式']),'矛盾。'],conditions),
          root?preview:cert.preview,root?kind:undefined);
      }
      const region=label(node.cells);
      const lower=`≤ ${node.threshold}`, upper=`≥ ${node.threshold+1}`;
      const leftCondition={cells:node.cells,side:'high',value:node.threshold};
      const rightCondition={cells:node.cells,side:'low',value:node.threshold+1};
      if(node.cut) {
        const rejectsLower=node.cut==='lower';
        const [rejected,kept]=rejectsLower?[leftCondition,rightCondition]:[rightCondition,leftCondition];
        const [witness,rest]=rejectsLower?[node.lower,node.upper]:[node.upper,node.lower];
        const cert=certificate(witness);
        const original=writeCombinedEquation(cert);
        const isolated=isolate(cert,witness.rhs,node.cells,conditions,kept.side,cell);
        let number;
        if(isolated) {
          let inference='雷数是整数，因此';
          if(isolated.exact) inference='化简可得';
          if(isolated.roundedResult!==undefined) inference=`雷数是整数，按${rejectsLower?'下界向上':'上界向下'}取整得`;
          const note=[`若 ${describe(conditions)}，由式 `,...equationOperation(original,'代入假设并移项。'),
            `${inference} ${region} ${relation(kept)} ${isolated.roundedResult??kept.value}，与待排除的 ${region} ${relation(rejected)} ${rejected.value} 矛盾。`];
          number=line(isolated.formula,withBounds(note,conditions),isolated.preview);
        } else {
          const branch=[...conditions,rejected];
          const note=[`若 ${describe(branch)}，式 `,...contradiction(original,cert,witness.rhs),'上式矛盾。',
            `雷数是整数，因此 ${region} ${relation(kept)} ${kept.value}。`];
          number=line(cert.formula,withBounds(note,conditions),cert.preview);
        }
        return yield* emit(rest,[...conditions,{...kept,number}],root);
      }
      const left=yield* emit(node.lower,[...conditions,leftCondition]);
      const right=yield* emit(node.upper,[...conditions,rightCondition]);
      const parts=root?conclusion():[areaChip(node.cells),' 的两种取值范围均矛盾'];
      return line(parts,[equationNumber(left),' 和 ',equationNumber(right),` 覆盖 ${region} ${lower} 和 ${upper}。`],
        root?preview:proofPreview([[],[],[],node.cells]),root?kind:undefined);
    }
    yield* emit(tree,[],true);
  }

  function renderJointBounds({cells,value,tree},joint=true,conclusion=true) {
    const combined=combineClues(tree.factors);
    const original=writeCombinedEquation(combined,cells);
    const side=value?'low':'high';
    const {direction,divisor,terms}=isolateTerms(combined,cells);
    const kind=conclusion?(value?'mine':'safe'):undefined;
    const constant=direction*combined.rhs;
    if(!terms.length && divisor===1n && original.reversed===(direction<0n) && constant===BigInt(value*cells.length)) {
      if(kind) {
        const item=list.children[original.number-1], resultClass=`conclusion-${kind}`;
        if(!item.classList.contains(resultClass)) {
          item.classList.add(resultClass);
          item.classList.add('proof-transfer');
          // 两条线索已经证明极值时，在同一结论行展开减法。
          const factors=combined.factors.map(([index,weight])=>[index,direction*weight]);
          if(factors.length===2 && factors.some(([,weight])=>weight===1n) && factors.some(([,weight])=>weight===-1n)) {
            const [left,right]=(factors[0][1]===1n?factors:factors.slice().reverse()).map(([index])=>index);
            const formula=differenceFormula(subject(cells),rows[left].rhs,rows[right].rhs,constant);
            formula.splice(1,0,chainRow('=',clueOperand(left),' − ',clueOperand(right)));
            item.children[1].classList.add('formula-chain');
            item.children[1].replaceChildren(...formula);
          }
          const note=item.children[2]??element('small','proof-note');
          if(!item.children[2]) item.append(note);
          note.append(value?' 其中每格都有雷。':' 其中每格都安全。');
        }
      }
      return original.number;
    }
    if(terms.length>1) {
      const capacities=terms.map(([coefficient,cells])=>{
        const low=(side==='low')===(coefficient>0n);
        return {coefficient,from:{kind:'capacity',cells,side:low?'low':'high',value:low?0:cells.length}};
      });
      const limit=capacities.reduce((sum,{coefficient,from})=>sum+coefficient*BigInt(from.value),constant);
      const {number}=writeBoundSubstitutions({cells,side,rounded:limit%divisor!==0n,value:value*cells.length},
        capacities,capacities.map(()=>({number:null,exact:false})),
        ['由式 ',...isolationOperation(original,direction*divisor),'。'],constant,divisor,kind);
      return number;
    }
    const isolated=isolate(combined,combined.rhs,cells,[],side);
    const bounds=isolated.terms.map(([,area])=>line(['0 ≤ ',areaChip(area),` ≤ ${area.length}`],
      ['按区域格数取界。'],positiveRegionPreview(area)));
    const operation=terms.length?isolationOperation(original,direction*divisor):equationDivision(original,direction*divisor);
    const note=[joint?'合并区域界，由式 ':'由线索式 ',...operation];
    if(bounds.length) note.push('，代入式 ',...references(bounds),' 的格数界。');
    else if(terms.length) note.push('。');
    note.push(value?' 全部为雷。':' 全部安全。');
    const preview=isolated.preview.cells.size?isolated.preview:positiveRegionPreview(cells);
    return transferLine(isolated.formula,note,preview,kind);
  }

  return {strongestRegionBounds,regionBound,boundInputs,isolateTerms,isolate,renderConclusion,renderJointBounds};
}

if(typeof module!=='undefined') module.exports=makeFormulaConclusions;
