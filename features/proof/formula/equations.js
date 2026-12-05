'use strict';

// 合并方程：线索的加权组合、合并后的方程与分区方程的书写。
function makeFormulaEquations(deps) {
  const {element,format,signedProofPreview,chip,equationNumber,chainRow,reflectComparison,formulaTerm,game,proof,traces,list,rows,areaChip,label,groups,jointAreas,subject,line}=deps;

  const references=ids=>ids.flatMap((id,i)=>[i?'、':'',equationNumber(id)]);

  function weightedReferences(factors) {
    return factors.slice().sort(([,a],[,b])=>Number(b>0n)-Number(a>0n)).flatMap(([i,k],index)=>{
      const term=element('span','equation-ref');
      const magnitude=k<0n?-k:k;
      term.append(magnitude===1n?'':`${magnitude}·`,equationNumber(i));
      return [k<0n?' − ':index?' + ':'',term];
    });
  }

  function combineClues(factors) {
    const coefficients=new Map();
    let rhs=0n;
    for(const [i,k] of factors) {
      rhs+=k*BigInt(rows[i].rhs);
      for(const cell of rows[i].vs) coefficients.set(cell,(coefficients.get(cell)??0n)+k);
    }
    return {coefficients,rhs,factors};
  }

  function signedPreview(terms) {
    // 精确系数用于公式，阴影只需要有限的明暗等级。
    return signedProofPreview(terms.map(([k,cells])=>({
      cells,coefficient:k>16n?16:k< -16n?-16:Number(k),
    })));
  }

  function expression(terms,weights,leadingPlus=false) {
    return terms.map(([k,vs],i)=>formulaTerm(areaChip,k,vs,weights,i>0 || leadingPlus));
  }

  function remainingExpression(terms,hasConstant,name) {
    if(!terms.length || terms.length===1 && !name) return expression(terms,signedPreview(terms).weights,hasConstant);
    const preview=signedPreview(terms);
    const description=terms.map(([coefficient,cells],i)=>{
      const sign=coefficient<0n?'−':i?' + ':'';
      const magnitude=coefficient<0n?-coefficient:coefficient;
      return `${sign}${magnitude===1n?'':`${magnitude}·`}${label(cells)}`;
    }).join('');
    return [hasConstant?' + ':'',chip(game,[...preview.cells],name??'剩余项',{description,weights:preview.weights})];
  }

  const combinedEquations=new Map();

  function writeCombinedEquation(combined,target) {
    const {factors}=combined;
    if(factors.length===1 && factors[0][1]===1n) return {number:factors[0][0]+1,reversed:false};
    const ordered=factors.slice().sort(([a],[b])=>a-b);
    const direction=ordered[0][1]<0n?-1n:1n;
    const key=ordered.map(([i,k])=>`${i}:${direction*k}`).join(',');
    const shown=combinedEquations.get(key);
    if(shown) return {number:shown.number,reversed:shown.direction!==direction};
    if(!traces || factors.length===1) return writeEquation(combined,target);
    let inputs=factors.map(([i,weight])=>({factors:[[i,weight]],number:i+1,weight,scope:rows[i].vs}));
    while(inputs.length>1) {
      const byCell=new Map();
      for(const input of inputs) for(const cell of input.scope) {
        if(!byCell.has(cell)) byCell.set(cell,[]);
        byCell.get(cell).push(input);
      }
      let local=[];
      for(const sharing of byCell.values()) if(sharing.length>local.length) local=sharing;
      if(local.length<2) break;
      const shared=local[0].scope.filter(cell=>local.every(input=>input.scope.includes(cell)));
      if(local.length===inputs.length) return writeEquation(combined,target,inputs,shared);
      const partial=combineClues(local.flatMap(input=>input.factors));
      const {number,reversed}=writeEquation(partial,undefined,local,shared);
      const scope=[...partial.coefficients].filter(([,k])=>k).map(([cell])=>cell);
      const used=new Set(local);
      inputs=inputs.filter(input=>!used.has(input));
      inputs.push({factors:partial.factors,number,weight:reversed?-1n:1n,scope});
    }
    return writePartitionEquation(combined,target,inputs);
  }

  function writeEquation({coefficients,rhs,factors},target,inputs,shared,partition) {
    const ordered=factors.slice().sort(([a],[b])=>a-b);
    const direction=ordered[0][1]<0n?-1n:1n;
    const key=ordered.map(([i,k])=>`${i}:${direction*k}`).join(',');
    const shown=combinedEquations.get(key);
    if(shown) return {number:shown.number,reversed:shown.direction!==direction};
    const byCoefficient=new Map();
    for(const [cell,k] of coefficients) {
      if(!k) continue;
      if(!byCoefficient.has(k)) byCoefficient.set(k,[]);
      byCoefficient.get(k).push(cell);
    }
    const reversed=reflectComparison(rhs,byCoefficient.size,byCoefficient.keys().next().value);
    const terms=[...byCoefficient].map(([k,cells])=>[reversed?-k:k,cells.sort((a,b)=>a-b)])
      .sort(([a,cellsA],[b,cellsB])=>Number(b>0n)-Number(a>0n) || cellsA[0]-cellsB[0]);
    const preview=signedPreview(terms);
    const singleArea=terms.length===1 && terms[0][0]===1n;
    const parts=partition?.previous?[reversed?'−(式 ':'式 ',equationNumber(partition.previous),reversed?' 左侧)':' 左侧']
      :singleArea?subject(jointAreas.has(target) && target.length===terms[0][1].length?target:terms[0][1],preview.weights)
        :terms.length?expression(terms,preview.weights):['0'];
    let note;
    if(partition) {
      note=partition.note;
      if(reversed) note.push(' 将结果两边同乘 −1。');
    } else {
      const operands=inputs?.map(({number,weight})=>[number,weight])??factors.map(([i,k])=>[i+1,k]);
      const displayed=reversed?operands.map(([i,k])=>[i,-k]):operands;
      note=['线索式 ',...weightedReferences(displayed),'，合并同类项。'];
      if(shared?.length) note.push(' 公共格为 ',areaChip(shared), '。');
    }
    const number=line([...parts,` = ${reversed?-rhs:rhs}`],note,preview);
    combinedEquations.set(key,{number,direction:reversed?-direction:direction});
    return {number,reversed};
  }

  function writePartitionEquation(combined,target,inputs) {
    // 各分量互不相交。沿区域分解逐个代入，每次只用一个分量的等式。
    const remaining=new Map([...combined.coefficients].filter(([,weight])=>weight));
    const components=inputs.filter(({scope})=>scope.length);
    let previous, subtotal=0n;
    for(const [i,{number,scope,factors,weight}] of components.entries()) {
      const local=combineClues(factors);
      subtotal+=local.rhs;
      for(const cell of scope) remaining.delete(cell);
      const note=previous?['由式 ',equationNumber(previous),'，']:['按互不相交的区域分项。'];
      note.push(' 在 ',areaChip(scope),' 内代入式 ',equationNumber(number));
      if(weight!==1n) note.push(` 的 ${signedNumber(weight)} 倍`);
      note.push('。');
      if(i===components.length-1) return writeEquation(combined,target,undefined,undefined,{note,previous});
      const rest=groupTerms([...remaining]);
      let left=previous?['式 ',equationNumber(previous),' 左侧']:[];
      if(!previous) {
        const coefficient=local.coefficients.get(scope[0]);
        const active=scope.every(cell=>local.coefficients.get(cell)===coefficient)
          ? expression([[coefficient,scope]],undefined)
          : remainingExpression(groupTerms(scope.map(cell=>[cell,local.coefficients.get(cell)])),false,'本次代入项');
        left=[...active,...remainingExpression(rest,true,'剩余项')];
      }
      previous=transferLine([chainRow('',...left),
        chainRow('=',signedNumber(subtotal),...remainingExpression(rest,true,'剩余项'))],note,signedPreview(rest));
    }
    return writeEquation(combined,target,inputs);
  }

  const signedNumber=value=>String(value).replace(/^-/,'−');

  function equationOperation({number,reversed},operation) {
    return [equationNumber(number),reversed?` 两边同乘 −1 并${operation}`:` ${operation}`];
  }

  function equationDivision({number,reversed},coefficient) {
    const divisor=reversed?-coefficient:coefficient;
    return [equationNumber(number),` 两边同除以 ${signedNumber(divisor)}。`];
  }

  function isolationOperation({number,reversed},coefficient) {
    const divisor=reversed?-coefficient:coefficient;
    const scaling=divisor===1n?'':divisor===-1n?'并将两边同乘 −1':`并将两边同除以 ${signedNumber(divisor)}`;
    return [equationNumber(number),` 移项${scaling}`];
  }

  function groupTerms(coefficients) {
    const weights=new Map(coefficients);
    const remainingGroups=groups.map(group=>group.filter(cell=>weights.has(cell)));
    return format.terms(coefficients,remainingGroups).map(({coefficient,cells})=>[coefficient,cells]);
  }

  function transferLine(parts,note,preview,kind) {
    const number=line(parts,note,preview,kind);
    list.children[number-1].classList.add('proof-transfer');
    return number;
  }

  return {references,weightedReferences,combineClues,signedPreview,expression,remainingExpression,combinedEquations,writeEquation,signedNumber,groupTerms,transferLine,writePartitionEquation,writeCombinedEquation,equationOperation,equationDivision,isolationOperation};
}

if(typeof module!=='undefined') module.exports=makeFormulaEquations;
