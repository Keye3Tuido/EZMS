'use strict';

// 区域作差：两条线索的差、区域比较、余量与区域传递的书写。
function makeFormulaDifferences(deps) {
  const {format,proofRows,proofPreview,chip,equationNumber,chainRow,reflectComparison,game,proof,stepTargets,list,rows,areaChip,describe,matchesTerms,groups,line,recordConclusion,references,signedNumber,equationOperation,relation,positiveRegionPreview,writeFact,writeSharedRelation}=deps;

  function reflectDifference({positive,negative,rhs}) {
    return reflectComparison(rhs,Number(!!positive.length)+Number(!!negative.length),positive.length?1:-1);
  }

  function regionDifference(positive,negative,reversed=false) {
    if(reversed) [positive,negative]=[negative,positive];
    const parts=[];
    if(positive.length) parts.push(areaChip(positive));
    if(negative.length) parts.push(positive.length?' − ':'−',areaChip(negative));
    return {parts:parts.length?parts:['0'],preview:proofPreview([[],positive,negative])};
  }

  function differenceFormula(parts,left,right,result) {
    if(left<0 && right<0) [left,right]=[-right,-left];
    const subtrahend=right<0?`(${signedNumber(right)})`:signedNumber(right);
    return [chainRow('',...parts),chainRow('=',`${signedNumber(left)} − ${subtrahend}`),chainRow('=',signedNumber(result))];
  }

  function writeDifference(equation) {
    return writeSharedRelation(equation,()=>{
      const {positive,negative,rhs,rows:indices}=equation;
      const reversed=reflectDifference(equation);
      const {parts,preview}=regionDifference(positive,negative,reversed);
      const [left,right]=reversed?indices.slice().reverse():indices;
      return line(differenceFormula(parts,rows[left].rhs,rows[right].rhs,reversed?-rhs:rhs),
        ['式 ',equationNumber(left+1),' 减去 ',equationNumber(right+1),'，消去两条线索的公共区。'],preview);
    });
  }

  function clueOperand(index) {
    const {vs,source}=rows[index];
    return source<0 || vs.length===1?areaChip(vs)
      :chip(game,vs,format.coordinate(source,game.board.w),{clueRegion:true,focusCell:source});
  }

  let actionable;

  function writeDirectDifference({positive,negative,rhs,rows:[left,right]}) {
    actionable??=stepTargets
      ? [new Set(stepTargets.safe),new Set(stepTargets.mines)]
      : [0,1].map(value=>new Set(proof.conclusions.flatMap(goal=>goal.value===value?goal.cells:[])));
    const mines=positive.filter(cell=>actionable[1].has(cell));
    const safe=negative.filter(cell=>actionable[0].has(cell));
    const full=mines.length===positive.length && safe.length===negative.length;
    const both=positive.length && negative.length;
    function operand(cells) {
      const set=new Set(cells);
      const areas=groups.filter(group=>set.has(group[0]));
      if(areas.length===1) return [areaChip(cells,undefined,{standalone:!both})];
      const terms=areas.flatMap((area,i)=>[i?' + ':'',areaChip(area)]);
      return both?['(',...terms,')']:terms;
    }
    const parts=both?[...operand(positive),' − ',...operand(negative)]:operand(positive.length?positive:negative);
    const boundary=both?'前项达到格数上界，后项达到下界 0':positive.length?'达到格数上界':'差为 0';
    const note=[boundary];
    if(full) note.push(both?'，故前项每格都有雷，后项每格都安全。':positive.length?'，其中每格都有雷。':'，其中每格都安全。');
    else {
      note.push('。');
      if(mines.length) note.push(' 本步确认 ',areaChip(mines,undefined,{standalone:true}),' 有雷。');
      if(safe.length) note.push(' 本步确认 ',areaChip(safe,undefined,{standalone:true}),' 安全。');
    }
    // 单侧全安全时写成非负区域本身等于 0。
    if(!positive.length) [left,right]=[right,left];
    const formula=differenceFormula(parts,rows[left].rhs,rows[right].rhs,rhs);
    const terms=[{sign:1,from:{cells:rows[left].vs}},{sign:-1,from:{cells:rows[right].vs}}];
    if(both || !matchesTerms(describe(positive.length?positive:negative),terms)) {
      formula.splice(1,0,chainRow('=',clueOperand(left),' − ',clueOperand(right)));
    }
    const preview=both?proofPreview([[],positive,negative]):positiveRegionPreview(positive.length?positive:negative);
    const number=line(formula,['式 ',equationNumber(left+1),' 减去 ',equationNumber(right+1),
      '，消去公共区。',...note],preview);
    const item=list.children[number-1];
    item.classList.add('proof-transfer');
    if(mines.length) item.classList.add('conclusion-mine');
    if(safe.length) item.classList.add('conclusion-safe');
    recordConclusion(number,[...mines,...safe]);
  }

  function equalRegions(left,right,delta,note) {
    const {parts,preview}=regionDifference(left,right,delta<0);
    return delta===0
      ? line([areaChip(left),' = ',areaChip(right)],note,preview)
      : line([...parts,` = ${Math.abs(delta)}`],note,preview);
  }

  function writeComparison(edge) {
    return writeSharedRelation(edge,()=>{
      const {left,right,minimum,positiveRestMax,equation}=edge;
      const difference=writeDifference(equation);
      const hasNegativeRest=equation.negative.length>right.length;
      if(!positiveRestMax && !hasNegativeRest) return difference;
      const reversed=minimum<0;
      const values=[signedNumber(reversed?-equation.rhs:equation.rhs)];
      if(positiveRestMax) values.push(`${reversed?'+':'−'} ${positiveRestMax}`);
      if(hasNegativeRest) values.push(reversed?'− 0':'+ 0');
      const {parts,preview}=regionDifference(left,right,reversed);
      const original={number:difference,reversed:reversed!==reflectDifference(equation)};
      return line([chainRow('',...parts),chainRow(reversed?'≤':'≥',values.join(' ')),chainRow('=',String(Math.abs(minimum)))],
        ['由 ',...equationOperation(original,'移项并对剩余格取界。')],preview);
    });
  }

  function writeRemainder({remainder,equality}) {
    const relation=writeSharedRelation(equality,()=>{
      const refs=[writeComparison(equality.lower),writeComparison(equality.upper)];
      return equalRegions(equality.lower.left,equality.lower.right,equality.delta,
        ['由 ',...references(refs),'，两个方向的约束闭合，得到共享区的雷数关系。']);
    });
    return writeSharedRelation(remainder,()=>{
      const {positive,negative,rhs,equation,sharedDifference}=remainder;
      const original=writeDifference(equation), reversed=reflectDifference(remainder);
      const {parts,preview}=regionDifference(positive,negative,reversed);
      const direction=reversed?-1:1, substituted=direction*sharedDifference;
      const from=reversed!==reflectDifference(equation)?' 两边同乘 −1 后的式子。':'。';
      return line(differenceFormula(parts,direction*equation.rhs,substituted,direction*rhs),
        ['将共享区关系 ',equationNumber(relation),substituted<0?' 取相反数后回代到 ':' 回代到 ',
          equationNumber(original),from],preview);
    });
  }

  function renderTransfer({cells,value},trace) {
    const kind=value?'mine':'safe';
    const preview=positiveRegionPreview(cells);
    const result=`其中每格${value?'都有雷':'都安全'}。`;
    let note;
    if(trace.kind==='related') {
      const remainder=writeRemainder(trace);
      note=['由 ',equationNumber(remainder),' 达到区域雷数的取值边界，',result];
    } else {
      const {fact}=trace;
      const {number,exact}=writeFact(fact);
      if(trace.joint || fact.kind!=='clue' && fact.cells.length===cells.length && cells.every(cell=>fact.cells.includes(cell))) {
        const item=list.children[number-1];
        item.classList.add(`conclusion-${kind}`);
        item.children[2].append(exact?' ':' 与格数界相合，',result);
        const [,positive,negative]=proofRows.get(item).areas;
        if(!positive.size && !negative.size) proofRows.set(item,preview);
        return number;
      }
      const reason=exact?`算得区域雷数等于 ${fact.value}`:value?'达到区域的格数':'把区域上界压到 0';
      note=['由 ',equationNumber(number),`，${reason}，`,result];
    }
    return line([areaChip(cells,undefined,{standalone:true}),` = ${value*cells.length}`],note,preview,kind);
  }

  return {reflectDifference,regionDifference,differenceFormula,writeDifference,clueOperand,writeDirectDifference,equalRegions,writeComparison,writeRemainder,renderTransfer};
}

if(typeof module!=='undefined') module.exports=makeFormulaDifferences;
