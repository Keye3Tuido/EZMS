'use strict';

// 已证事实：线性界、区域界、代入与共享关系的书写。
function makeFormulaFacts(deps) {
  const {proofPreview,equationNumber,chainRow,formulaTerm,proof,list,areaChip,describe,matchesTerms,jointAreas,jointFacts,subject,line,references,combineClues,signedPreview,expression,remainingExpression,signedNumber,transferLine,writeCombinedEquation,equationDivision,isolationOperation}=deps;

  const isExactSingleTermLinear=fact=>fact.kind==='linear' && !fact.rounded && !fact.terms.length;

  const isSettledCover=fact=>fact.kind==='settled' && fact.lower.sharedCover && fact.upper.sharedCover;

  function writeLinearBound(fact) {
    const {cells,divisor,constant,factors}=fact;
    const combined=combineClues(factors);
    const direct=isExactSingleTermLinear(fact);
    if(direct && divisor===1n) {
      // 单项等式统一写成区域雷数等于常数，供上下界和回代直接引用。
      const equation=combined.coefficients.get(cells[0])>0n ? combined
        : combineClues(factors.map(([i,k])=>[i,-k]));
      const {number}=writeCombinedEquation(equation,cells);
      list.children[number-1].classList.add('proof-transfer');
      return {number,exact:true};
    }
    const terms=fact.terms.slice().sort((a,b)=>Number(b.coefficient>0n)-Number(a.coefficient>0n));
    const inputs=terms.map(({from})=>writeFact(from));
    const original=writeCombinedEquation(combined);
    const coefficient=combined.coefficients.get(cells[0]);
    const operation=direct ? equationDivision(original,coefficient) : [...isolationOperation(original,coefficient),'。'];
    return writeBoundSubstitutions(fact,terms,inputs,['由 ',...operation],constant,divisor);
  }

  function writeBoundSubstitutions(fact,terms,inputs,reference,limit=0n,divisor=1n,kind) {
    const {cells,side,rounded}=fact;
    const prefix=divisor===1n?'':`1/${divisor} × (`;
    const close=divisor===1n?'':')';
    let exact=true;
    for(const [i,{coefficient,from}] of terms.entries()) {
      const remaining=terms.slice(i+1);
      if(!remaining.length) break;
      const {number,limit:next,exact:nextExact}=partialSubstitution(reference,subject(cells,undefined,false),
        {prefix,close,limit,side,exact,terms:remaining,coefficient,from,input:inputs[i]});
      limit=next;
      exact=nextExact;
      reference=['由式 ',equationNumber(number),'，'];
    }
    const term=terms.at(-1), input=inputs.at(-1);
    const note=reference.slice();
    const upper=side==='high';
    const formula=[chainRow('',...subject(cells,undefined,false))];
    let preview=positiveRegionPreview(cells);
    if(term) {
      const {from,coefficient}=term;
      if(terms.length===1) {
        preview=signedPreview([[coefficient,from.cells]]);
        const symbolic=formulaTerm(areaChip,coefficient,from.cells,preview.weights,limit!==0n);
        formula.push(chainRow(exact?'=':relation(fact),prefix,limit?String(limit):'',symbolic,close));
      }
      exact=exact && input.exact && !rounded;
      const margin=`${coefficient<0n?'−':'+'} ${(coefficient<0n?-coefficient:coefficient)*BigInt(from.value)}`;
      formula.push(chainRow(exact?'=':relation(fact),rounded?(upper?'⌊':'⌈'):'',prefix,
        `${limit} ${margin}`,close,rounded?(upper?'⌋':'⌉'):''),
        chainRow('=',String(fact.value)));
      note.push(...substitutionNote(from,input));
    } else {
      exact=!rounded;
      formula.push(chainRow('=',prefix,String(limit),close));
      if(divisor!==1n) formula.push(chainRow('=',String(fact.value)));
    }
    if(rounded) note.push(` 雷数为整数，${upper?'上界向下':'下界向上'}取整。`);
    if(kind) note.push(kind==='mine'?' 全部为雷。':' 全部安全。');
    const number=transferLine(formula,note,preview,kind);
    return {number,exact};
  }

  function substitutionNote(from,{number}) {
    if(!number) return from.trial?[' 检验 ',areaChip(from.cells),` ${relation(from)} ${from.value}。`]
      :[' 该项按格数取界，',areaChip(from.cells),` ${relation(from)} ${from.value}。`];
    return [isSettledCover(from)?' 回代共享区的雷数，见式 ':' 代入式 ',equationNumber(number),'。'];
  }

  function partialSubstitution(reference,subject,{prefix,close,limit,side,exact,terms,coefficient,from,input}) {
    const remaining=terms.map(({coefficient,from})=>[coefficient,from.cells]);
    const preview=signedPreview(remaining);
    limit+=coefficient*BigInt(from.value);
    exact=exact && input.exact;
    const number=transferLine([chainRow('',...subject),chainRow(exact?'=':relation({side}),prefix,
      limit?signedNumber(limit):'',...remainingExpression(remaining,!!limit),close)],
    [...reference,...substitutionNote(from,input)],preview);
    return {number,limit,exact};
  }

  const writtenFacts=new Map();

  const relation=fact=>fact.side==='low'?'≥':'≤';

  function writeFact(fact) {
    if(writtenFacts.has(fact)) return writtenFacts.get(fact);
    if(fact.kind==='clue') return {number:fact.row+1,exact:true};
    if(fact.kind==='capacity') return {number:null,exact:false};
    let number, exact=false;
    if(fact.kind==='linear') {
      const result=writeLinearBound(fact);
      if(jointFacts.has(fact)) result.exact=true;
      writtenFacts.set(fact,result);
      return result;
    }
    const region=describe(fact.cells);
    const area=subject(fact.cells);
    if(fact.kind==='settled') {
      const {lower,upper}=fact;
      if(jointFacts.has(fact) && (lower.kind==='capacity' || upper.kind==='capacity')) {
        const bound=lower.kind==='capacity'?upper:lower;
        jointAreas.set(bound.cells,jointAreas.get(fact.cells));
        const result={...writeFact(bound),exact:true};
        writtenFacts.set(fact,result);
        return result;
      }
      const direct=[lower,upper].find(isExactSingleTermLinear);
      if(direct) {
        const result=writeFact(direct);
        writtenFacts.set(fact,result);
        return result;
      }
      // 同一式子代入同一组已定值时，上下限共用一条等式。
      const sameEquation=lower.kind===upper.kind && (lower.kind==='bound' ||
        lower.kind==='linear' && lower.factors===upper.factors && !lower.rounded && !upper.rounded);
      const sameInputs=sameEquation && lower.terms.length===upper.terms.length &&
        lower.terms.every(({from,coefficient,sign},i)=>{
          const input=upper.terms[i];
          return from===input.from && coefficient===input.coefficient && sign===input.sign;
        });
      if(sameInputs) {
        const result=writtenFacts.get(upper)??writeFact(lower);
        if(result.exact) {
          for(const entry of [lower,upper,fact]) writtenFacts.set(entry,result);
          return result;
        }
      }
      const bounds=[lower,upper];
      const refs=bounds.map(bound=>writeFact(bound).number).filter(Boolean);
      const natural=bounds.find(bound=>bound.kind==='capacity');
      const basis=natural?['由 ',...references(refs),` 与格数给出的${natural.side==='high'?'上界':'下界'} ${natural.value}，`]
        : ['由 ',...references(refs),'，'];
      number=line([...area,` = ${fact.value}`],
        [...basis,isSettledCover(fact)?'两组线索给出的共享区上下界相同。':
          fact.shared.length>1?'共享区的上下界相同，可以沿相邻线索回代。':'区域的上下界相同，得到确切雷数。'],positiveRegionPreview(fact.cells));
      list.children[number-1].classList.add('proof-transfer');
      exact=true;
    } else {
      const terms=fact.terms.slice().sort((a,b)=>b.sign-a.sign);
      const inputs=terms.map(({from})=>writeFact(from));
      if(terms.length>2 && terms[0].sign===1 && terms.slice(1).every(({sign})=>sign===-1)) {
        // 每次只从当前区域减去一个包含于其中的子区。
        let remaining=terms[0].from, input=inputs[0];
        for(let i=1;i<terms.length;i++) {
          const term=terms[i], last=i===terms.length-1;
          const removed=new Set(term.from.cells);
          const next=last?fact:{cells:remaining.cells.filter(cell=>!removed.has(cell)),
            value:remaining.value-term.from.value,side:fact.side};
          input=writeRegionBound(next,[{sign:1,from:remaining},term],[input,inputs[i]]);
          remaining=next;
        }
        ({number,exact}=input);
      } else if(terms.length>1 && terms.every(({sign})=>sign===1)) {
        const summands=terms.map(({from})=>({coefficient:1n,from}));
        ({number,exact}=writeBoundSubstitutions(fact,summands,inputs,['按互不相交的区域分项。']));
      } else ({number,exact}=writeRegionBound(fact,terms,inputs));
    }
    const result={number,exact:exact || jointFacts.has(fact)};
    writtenFacts.set(fact,result);
    return result;
  }

  function writeRegionBound(fact,terms,inputs) {
    const region=describe(fact.cells), area=subject(fact.cells);
    const exact=inputs.every(input=>input.exact);
    const refs=[...new Set(inputs.map(input=>input.number).filter(Boolean))];
    const values=terms.map(({sign,from},i)=>`${i?(sign<0?' − ':' + '):sign<0?'−':''}${from.value}`).join('');
    const from=refs.length?['由 ',...references(refs),'，']:['取格数给出的自然界，'];
    const note=[...from,exact?'代入等式中的已知雷数。':'按各项的符号取界。'];
    const receivingClue=terms.find(({from})=>from.kind==='clue')?.from.row;
    for(const [i,{from}] of terms.entries()) {
      if(receivingClue===undefined || !from.shared?.includes(receivingClue) || from.shared.length<2) continue;
      const bound=inputs[i].exact?'已定雷数':from.side==='high'?'上界':'下界';
      note.push(' 将共享区 ',areaChip(from.cells),` 的${bound} ${from.value} 代入 `,equationNumber(receivingClue+1),'。');
    }
    // 差集公式保留两项的完整范围，由覆盖层绘制重叠的共享区。
    const positive=terms.filter(term=>term.sign>0).flatMap(({from})=>from.cells);
    const negative=terms.filter(term=>term.sign<0).flatMap(({from})=>from.cells);
    const preview=proofPreview([[],positive,negative]);
    const formula=[chainRow('',...area)];
    if(!exact || !matchesTerms(region,terms)) {
      const expression=terms.flatMap(({sign,from},i)=>[sign<0?' − ':i?' + ':'',areaChip(from.cells)]);
      formula.push(chainRow('=',...expression));
    }
    formula.push(chainRow(exact?'=':relation(fact),values),chainRow('=',String(fact.value)));
    const number=line(formula,note,preview);
    list.children[number-1].classList.add('proof-transfer');
    return {number,exact};
  }

  function writeSharedRelation(item,render) {
    if(!writtenFacts.has(item)) {
      const number=render();
      list.children[number-1].classList.add('proof-transfer');
      writtenFacts.set(item,{number,exact:true});
    }
    return writtenFacts.get(item).number;
  }

  // 独立结论区域的展示系数是 +1，雷数只决定结论类别。
  const positiveRegionPreview=cells=>proofPreview([[],cells,[]]);

  return {isExactSingleTermLinear,isSettledCover,relation,partialSubstitution,positiveRegionPreview,writeBoundSubstitutions,writtenFacts,writeRegionBound,writeLinearBound,writeFact,substitutionNote,writeSharedRelation};
}

if(typeof module!=='undefined') module.exports=makeFormulaFacts;
