'use strict';

const makeProofSelectionExpression=typeof module==='undefined'?makeSelectionExpression:require('../selection/expression');

function makeProofRenderer({element,format,equivalentGroups,proofTargets,proofRows,focusBoardCell,scrollToTotal}) {
  const {makeCompactor}=makeProofSelectionExpression();
  function proofPreview(areas,total=false,weights) {
    return {areas:areas.map(vs=>new Set(vs)),cells:new Set(areas.flat()),total,weights};
  }

  function signedProofPreview(terms) {
    const weights=new Map();
    for(const {cells,coefficient} of terms) {
      for(const cell of cells) weights.set(cell,(weights.get(cell)??0)+coefficient);
    }
    const positive=[], negative=[];
    for(const [cell,weight] of weights) {
      if(weight>0) positive.push(cell);
      else if(weight<0) negative.push(cell);
    }
    return proofPreview([[],positive,negative],false,weights);
  }

  function chip(game,indices, label, {clueRegion, description, weights, focusCell, total = indices === -1} = {}) {
    const vs = indices === -1 ? [] : Array.isArray(indices) ? indices : [indices];
    const {w,h} = game.board;
    const text = label ?? (total ? '总雷数' : format.label(vs,w,h,game.visible));
    const button = element('button','proof-cell');
    button.type = 'button';
    if (clueRegion) {
      button.classList.add('clue-region');
      button.append(element('span','clue-coordinate',text));
    } else button.textContent = text;
    proofTargets.set(button,proofPreview([[],[],[],vs],total,weights));
    if (description) {
      button.title = description;
      button.setAttribute('aria-label',description);
    } else if (vs.length > 1) button.title = `${vs.length} 格的雷数`;
    button.onclick = () => total ? scrollToTotal() : focusBoardCell(focusCell ?? vs[0]);
    return button;
  }

  function formulaRegions(game,rows) {
    const {w,h,ns}=game.board, {visible}=game;
    const key=cells=>cells.slice().sort((a,b)=>a-b).join(',');
    const totalRow=rows.find(row=>row.source<0);
    const totalKey=totalRow && key(totalRow.vs);
    const totalCells=totalRow && new Set(totalRow.vs);
    const clues=new Map();
    for(const {source,vs} of rows) {
      if(source<0 || vs.length<2) continue;
      const id=key(vs);
      if(!clues.has(id)) clues.set(id,source);
    }
    const opened=new Map(), known=new Map();
    for(const [cell,value] of visible.entries()) {
      if(value>=0) opened.set(cell,0);
      if(value>=0 || (totalCells && !totalCells.has(cell))) known.set(cell,0);
    }
    const regionVisible=visible.map((value,cell)=>known.has(cell)?0:value);
    const compact=makeCompactor(visible,ns,known,w,format);
    const compactOpened=totalCells?makeCompactor(visible,ns,opened,w,format):compact;
    const wide=visible.length>=512 && rows.length>16;
    let regionNumber=0;
    const descriptions=new Map();
    function describe(cells) {
      if(cells.length<=1) return {label:format.label(cells,w,h,visible)};
      const id=key(cells);
      if(!descriptions.has(id)) descriptions.set(id,describeRegion(cells,id));
      return descriptions.get(id);
    }
    function describeRegion(cells,id) {
      if(id===totalKey && !format.rectangleBounds(cells,w,visible)) return {label:'全盘',total:true};
      const inTotal=!totalCells || cells.every(cell=>totalCells.has(cell));
      const fit=inTotal?compact:compactOpened;
      const geometry=inTotal?regionVisible:visible;
      if(wide) {
        // Keep exact hover targets while avoiding repeated signed-region searches for wide certificates.
        const source=clues.get(id);
        if(source!==undefined) return {label:format.coordinate(source,w),clueRegion:true,focusCell:source};
        const rectangle=format.rectangleBounds(cells,w,geometry);
        if(rectangle) return {label:format.rectangleLabel(rectangle,w)};
        const first=Number(id.split(',',1)[0]);
        return {label:`区域 ${++regionNumber}（${format.coordinate(first,w)} 等 ${cells.length} 格）`};
      }
      const {terms}=fit(new Map(cells.map(cell=>[cell,1])));
      if(terms.length===1) {
        const {clue,rectangle}=terms[0];
        if(clue!==undefined) return {label:format.coordinate(clue,w),clueRegion:true,focusCell:clue};
        return {label:rectangle?format.rectangleLabel(rectangle,w):format.label(cells,w,h,geometry)};
      }
      // 已扣除的格子可能只在原始线索式中有依据。
      const source=clues.get(id);
      if(source!==undefined) return {label:format.coordinate(source,w),clueRegion:true,focusCell:source};
      const parts=terms.map(({cells,coefficient,clue,rectangle})=>({
        cells,coefficient,clueRegion:clue!==undefined,
        label:clue!==undefined?format.coordinate(clue,w):rectangle?format.rectangleLabel(rectangle,w)
          :format.label(cells,w,h,geometry,{namedRegions:false}),
      }));
      const text=parts.map(({label,clueRegion},i)=>`${operator(parts[i],i)}${clueRegion?`${label} 邻域`:label}`).join('');
      return {label:`(${text})`,parts};
    }
    function operator({coefficient},index) {
      const sign=coefficient<0?(index?' − ':'−'):index?' + ':'';
      const magnitude=Math.abs(coefficient);
      return magnitude===1?sign:`${sign}${magnitude}·`;
    }
    function areaChip(cells,weights,{region=describe(cells),standalone=false}={}) {
      const {label,parts,clueRegion,focusCell,total}=region;
      const button=chip(game,cells,parts?'':label,{clueRegion,focusCell,total,weights});
      if(parts) {
        button.setAttribute('aria-label',standalone?label.slice(1,-1):label);
        if(!standalone) button.append('(');
        button.append(...parts.flatMap((part,i)=>[
          operator(part,i),part.clueRegion?element('span','clue-coordinate',part.label):part.label,
        ]));
        if(!standalone) button.append(')');
      }
      return button;
    }
    function matchesTerms(region,terms) {
      return region.parts?.length===terms.length && region.parts.every(({coefficient,cells},i)=>
        coefficient===terms[i].sign && key(cells)===key(terms[i].from.cells));
    }
    return {areaChip,describe,matchesTerms,label:cells=>describe(cells).label};
  }

  function regionChips(game,vs,kind,weights) {
    const {w,h}=game.board;
    const groups=format.regions(vs,w,h,game.visible);
    if(game.visible.length>=512 && groups.length>24) {
      const text=`${format.coordinate(groups[0][0],w)} 等 ${vs.length} 格`;
      return [chip(game,vs,text,{description:`${text}${kind}`,weights})];
    }
    return groups.map(group=>{
      const text=format.label(group,w,h,game.visible);
      return chip(game,group,text,{description:`${text}：${group.length} 格${kind}`,weights});
    });
  }

  function cancellationChip(inputs, reflected=false) {
    const {cancelled,positive,negative,weights}=format.cancellation(inputs,reflected);
    if (!cancelled.length) return '';
    const preview=element('button','proof-cell cancellation-chip','相消');
    preview.type='button';
    preview.title=`灰纹：相消 ${cancelled.length} 格；紫：正项 ${positive.length} 格；黄：负项 ${negative.length} 格`;
    preview.setAttribute('aria-label',preview.title);
    proofTargets.set(preview,proofPreview([cancelled,positive,negative],false,weights));
    preview.setAttribute('aria-pressed','false');
    return preview;
  }

  function equationNumber(id) {
    const number=element('span','equation-number',String(id));
    number.dataset.equation=String(id);
    return number;
  }
  function chainRow(operator,...parts) {
    const row=element('div','formula-chain-row');
    const expression=element('div','formula-chain-expression');
    expression.append(...parts);
    row.append(element('span','operator',operator),expression);
    return row;
  }

  const reflectComparison=(constant,count,first)=>constant<0 || (!constant && count===1 && first<0);
  const reverseSign=sign=>({'≤':'≥','≥':'≤','<':'>','>':'<','=':'='})[sign];

  function formulaTerm(areaChip,coefficient,cells,weights,showSign,standalone=false) {
    const term=element('span','formula-term');
    const negative=coefficient<0;
    const magnitude=negative?-coefficient:coefficient;
    if(showSign || negative) term.append(element('span','operator',negative?'−':'+'));
    if(magnitude!==1 && magnitude!==1n) term.append(element('span','operator',`${magnitude}·`));
    term.append(areaChip(cells,weights,{standalone}));
    return term;
  }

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
      const parts=partition?.previous?[reversed?'−(上一式左侧)':'上一式左侧']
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
        let left=['上一式左侧'];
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
      return writeEquation(combined,target,undefined,undefined,{note:['各分量均已相消。']});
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
    // 独立结论区域的展示系数是 +1，雷数只决定结论类别。
    const positiveRegionPreview=cells=>proofPreview([[],cells,[]]);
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
    function groupTerms(coefficients) {
      const weights=new Map(coefficients);
      const remainingGroups=groups.map(group=>group.filter(cell=>weights.has(cell)));
      return format.terms(coefficients,remainingGroups).map(({coefficient,cells})=>[coefficient,cells]);
    }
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
                return line(isolated.formula,note,preview,kind);
              }
              const contextNote=conditions.length
                ? `若 ${context}，沿用已收紧的区域界，得出的界与假设矛盾，故 ${label([cell])} = ${value}。`
                : `按格数放缩，${subject}只能取所示整数值。`;
              const comparison=isolated.preview.cells.size ? isolated.preview : preview;
              return line(isolated.formula,['由 ',...equationOperation(original,'移项。'),contextNote],comparison,kind);
            }
          }
          return line(root?conclusion():cert.formula,
            [`若 ${context}，式 `,...contradiction(original,cert,node.rhs),
              ...(root?cert.formula:['上式']),'矛盾。'],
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
          if(isolated) {
            let inference='雷数是整数，因此';
            if(isolated.exact) inference='化简可得';
            if(isolated.roundedResult!==undefined) inference=`雷数是整数，按${rejectsLower?'下界向上':'上界向下'}取整得`;
            line(isolated.formula,[`若 ${describe(conditions)}，由式 `,...equationOperation(original,'代入假设并移项。'),
              `${inference} ${region} ${relation(kept)} ${isolated.roundedResult??kept.value}，与待排除的 ${region} ${relation(rejected)} ${rejected.value} 矛盾。`],isolated.preview);
          } else {
            const branch=[...conditions,rejected];
            line(cert.formula,[`若 ${describe(branch)}，式 `,...contradiction(original,cert,witness.rhs),'上式矛盾。',
              `雷数是整数，因此 ${region} ${relation(kept)} ${kept.value}。`],cert.preview);
          }
          return yield* emit(rest,[...conditions,kept],root);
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
    function transferLine(parts,note,preview,kind) {
      const number=line(parts,note,preview,kind);
      list.children[number-1].classList.add('proof-transfer');
      return number;
    }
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
    return list;
  }

  function steps(game,batch,conclusionWeights=new Map(),traces) {
    if(batch.shortest) {
      const work=prepareShortestSteps(game,batch.shortest,traces);
      let step;
      do { step=work.next(); } while(!step.done);
      return step.value;
    }
    const list = element('ol','proof-steps'), rows = new Map(), emitted = new Map(), lines = [];
    list.setAttribute('role','list');
    const targets=new Map([...batch.safe.map(v=>[v,0]),...batch.mines.map(v=>[v,1])]);
    const covered=new Set();
    const visited = new Set();
    const gather = node => {
      if (visited.has(node)) return;
      visited.add(node);
      if (node.row) rows.set(node.row.source,node.row);
      else { gather(node.a); if (node.b) gather(node.b); }
    };
    for (const m of batch.proofs) {
      if (m.kind === 'count') rows.set(m.row.source,m.row);
      if (m.kind === 'difference') for (const row of [m.a,m.b]) rows.set(row.source,row);
      if (m.kind === 'resolution') for (const node of m.nodes) if (node.row) rows.set(node.row.source,node.row);
      if (m.inequality) gather(m.inequality);
    }
    const sources=[...rows.values()];
    const groups=equivalentGroups(sources);
    const {areaChip}=formulaRegions(game,sources);
    const ones = vs => vs.map(v => [v,1]);
    const rowNumbers = new Map();
    function arithmetic(refs, reflected=false) {
      return format.referenceTerms(refs,reflected).flatMap(({id,operator,factor},i)=>{
        const term=element('span','equation-ref');
        term.append(factor,equationNumber(id));
        const prefix=operator ? `${i?' ':''}${operator}${i?' ':''}` : '';
        return [prefix,term];
      });
    }
    function appendChainRow(formula,operator,...parts) {
      formula.append(chainRow(operator,...parts));
    }
    function termElements(terms,weights,leadingPlus=false) {
      return terms.map(({coefficient,cells},i)=>formulaTerm(areaChip,coefficient,cells,weights,i>0 || leadingPlus,
        !leadingPlus && terms.length===1 && coefficient===1));
    }
    function appendDerived(formula,kind,comparisonPreview,note,refs) {
      const line=element('li',`proof-line conclusion-${kind}`);
      proofRows.set(line,comparisonPreview);
      const id=list.children.length+1, marker=equationNumber(id);
      marker.classList.add('equation-marker');
      const explanation=element('small','proof-note');
      explanation.append(...note);
      line.append(marker,formula,explanation);
      list.append(line);
      lines.push({keep:true,refs});
    }
    function appendMixed(terms,weights,constant,fresh,sourceId) {
      const a=terms.filter(term=>term.coefficient>0);
      const b=terms.filter(term=>term.coefficient<0).map(term=>({...term,coefficient:-term.coefficient}));
      if(fresh.some(([,value])=>value===1)) {
        const aResult=element('div','formula formula-chain');
        appendChainRow(aResult,'',...termElements(a,weights));
        const comparisonPreview=signedProofPreview(b);
        appendChainRow(aResult,'=',String(constant),...termElements(b,comparisonPreview.weights,true));
        appendChainRow(aResult,'≥',[constant,...b.map(()=>0)].join(' + '));
        appendChainRow(aResult,'=',String(constant));
        appendDerived(aResult,'mine',comparisonPreview,
          ['由 ',equationNumber(sourceId),`，减项非负，正项至多为 ${constant}`],[sourceId]);
      }
      if(fresh.some(([,value])=>value===0)) {
        const comparisonPreview=signedProofPreview(a);
        const bResult=element('div','formula formula-chain');
        appendChainRow(bResult,'',...termElements(b,weights));
        appendChainRow(bResult,'=',...termElements(a,comparisonPreview.weights),element('span','operator',`− ${constant}`));
        const upperBounds=a.map(({coefficient,cells})=>coefficient*cells.length);
        appendChainRow(bResult,'≤',`${upperBounds.join(' + ')} − ${constant}`);
        appendChainRow(bResult,'=','0');
        appendDerived(bResult,'safe',comparisonPreview,
          ['由 ',equationNumber(sourceId),`，正项至多为 ${constant}，减项非负，故为 0`],[sourceId]);
      }
    }
    function appendIsolation(raw,sign,rhs,areas,value,sourceId) {
      const cells=areas.flat();
      const {divisor,constant,terms,relation,bound,limit}=format.isolateConclusion(raw,sign,rhs,cells,value);
      const isolated=format.terms(terms,groups.map(group=>group.filter(v=>!cells.includes(v))));
      const comparisonPreview=signedProofPreview(isolated);
      const targetWeights=new Map(cells.map(v=>[v,divisor]));
      const factor=divisor===1?'':`1/${divisor} × `;
      const formula=element('div','formula formula-chain');
      const fractional=limit%divisor!==0;
      const exactLimit=fractional?`${limit}/${divisor}`:String(limit/divisor);
      const roundSum=areas.length>1 && fractional;
      const roundingOpen=value?'⌈':'⌊', roundingClose=value?'⌉':'⌋';
      const roundedLimit=()=>String(value?Math.ceil(limit/divisor):Math.floor(limit/divisor));
      appendChainRow(formula,'',...areas.flatMap((area,i)=>[i?' + ':'',areaChip(area,targetWeights,{standalone:areas.length===1})]));
      if(roundSum && !isolated.length) {
        appendChainRow(formula,bound,`${roundingOpen}${exactLimit}${roundingClose}`);
        appendChainRow(formula,'=',roundedLimit());
      } else {
        appendChainRow(formula,relation,`${factor}(${constant}`,...termElements(isolated,comparisonPreview.weights,true),')');
      }
      if(isolated.length) {
        const substitutions=isolated.map(({coefficient,cells})=>{
          const count=(coefficient>0)===(value===0)?cells.length:0;
          return `${coefficient<0?'−':'+'} ${Math.abs(coefficient)*count}`;
        });
        const calculation=`${factor}(${[constant,...substitutions].join(' ')})`;
        appendChainRow(formula,bound,roundSum?`${roundingOpen}${calculation}${roundingClose}`:calculation);
        appendChainRow(formula,'=',roundSum?roundedLimit():exactLimit);
      } else if(!roundSum) {
        appendChainRow(formula,relation==='='?'=':bound,exactLimit);
      }
      appendDerived(formula,value?'mine':'safe',comparisonPreview,
        ['由 ',equationNumber(sourceId),`，雷数为 0 至 ${cells.length} 的整数`],[sourceId]);
    }
    function displayComparison(raw,sign,rhs) {
      const shown=format.comparison(raw,sign,rhs,groups);
      const reflected=reflectComparison(rhs,shown.terms.length,shown.terms[0]?.coefficient);
      if(reflected && !shown.constantFirst) {
        const [{coefficient,cells}]=shown.terms;
        return {...shown,sign:reverseSign(sign),terms:[{coefficient:-coefficient,cells}],reflected};
      }
      return {...shown,reflected};
    }
    function add(raw, sign, rhs, note, sourceRow, shown=displayComparison(raw,sign,rhs)) {
      const {key,flipped}=format.lineIdentity(raw,sign,rhs);
      if(emitted.has(key)) {
        const ref=emitted.get(key);
        return {...ref,reflected:ref.reflected!==(ref.flipped!==flipped)};
      }
      const fixed=format.fixedCells(raw,sign,rhs).filter(([v,value])=>targets.get(v)===value);
      const fresh=fixed.filter(([v])=>!covered.has(v));
      const {sign:comparison,constant,constantFirst,terms,reflected}=shown;
      const preview=signedProofPreview(terms), {weights}=preview;
      const mixed=sign==='=' && constant>0 && terms.some(t=>t.coefficient>0) && terms.some(t=>t.coefficient<0);
      const positiveCapacity=terms.reduce((sum,{coefficient,cells})=>sum+Math.max(0,coefficient)*cells.length,0);
      // 不同权重先移项，使结论左侧每格只计一次。
      const mixedConclusion=mixed && fresh.length>0 && positiveCapacity===constant &&
        new Set(terms.map(({coefficient})=>coefficient)).size===2;
      const isolate=!mixedConclusion && fresh.some(([v])=>Math.abs(weights.get(v))>1);
      const expanded=mixedConclusion || isolate;
      const line=element('li','proof-line'), formula=element('div','formula');
      for(const [v,value] of fresh) {
        if(!expanded) line.classList.add(value?'conclusion-mine':'conclusion-safe');
        covered.add(v);
        if(Math.abs(weights.get(v))>1) conclusionWeights.set(v,weights.get(v));
      }
      const id=list.children.length+1;
      const marker=equationNumber(id);
      marker.classList.add('equation-marker');
      if (sourceRow) {
        formula.classList.add('clue-equation');
        const s=sourceRow.source, clueRegion=s>=0, name=clueRegion?format.coordinate(s,game.board.w):'全盘';
        const scope=clueRegion?`${name} 的邻域`:name;
        formula.append(chip(game,sourceRow.vs,name,{clueRegion,total:!clueRegion,focusCell:clueRegion?s:undefined,
          description:`${scope}：${sourceRow.vs.length} 个格子计入本式`}),element('span','operator',`${sign} ${rhs}`));
      } else {
        if (constantFirst) formula.append(element('span','operator',`${constant} ${comparison}`));
        if (!terms.length) formula.append('0');
        formula.append(...termElements(terms,weights));
        if (!constantFirst) formula.append(element('span','operator',`${comparison} ${constant}`));
      }
      proofRows.set(line,preview);
      line.append(marker,formula);
      if (note) {
        const small = element('small','proof-note');
        small.append(...(Array.isArray(note) ? note : [note]));
        line.append(small);
      }
      list.append(line);
      lines.push({keep:!expanded && fresh.length>0,refs:[...line.querySelectorAll('.proof-note [data-equation]')]
        .map(number=>Number(number.dataset.equation))});
      if(mixedConclusion) appendMixed(terms,weights,constant,fresh,id);
      if(isolate) {
        for(const value of [0,1]) {
          const sameValue=fresh.filter(([,fixedValue])=>fixedValue===value);
          const targetTerms=sameValue.map(([v])=>[v,weights.get(v)]);
          const targetCells=new Set(targetTerms.map(([v])=>v));
          const targetGroups=groups.map(group=>group.filter(v=>targetCells.has(v)));
          const bySign=new Map();
          for(const {cells,coefficient} of format.terms(targetTerms,targetGroups)) {
            const direction=Math.sign(coefficient);
            if(!bySign.has(direction)) bySign.set(direction,[]);
            bySign.get(direction).push(cells);
          }
          for(const areas of bySign.values()) appendIsolation(raw,sign,rhs,areas,value,id);
        }
      }
      const ref={id,reflected,exact:comparison==='=',flipped};
      emitted.set(key,ref);
      return ref;
    }
    for (const row of rows.values()) {
      const shown = row.source < 0 ? game.board.mines : game.visible[row.source];
      const details=[];
      if (shown!==row.rhs) details.push(`${shown} − ${shown-row.rhs}（扣除已知雷）`);
      if ([...game.manual?.marked??[]].some(([v,kind])=>kind==='safe' &&
        (row.source<0 || game.board.ns[row.source].includes(v)))) details.push('已确认安全格计 0');
      rowNumbers.set(row.source,add(ones(row.vs),'=',row.rhs,details.join('，'),row).id);
    }
    for(const m of batch.proofs) {
    const saturated=m.kind==='linear' && m.slack===0;
    if(m.symmetric.every(v=>covered.has(v)) &&
      (!saturated || m.inequality.terms.every(([v])=>covered.has(v)))) continue;
    if (m.kind === 'difference') {
      const shared = new Set(m.shared);
      const capacity = row => row.vs.filter(v => !shared.has(v)).length;
      const a = rowNumbers.get(m.a.source), b = rowNumbers.get(m.b.source);
      const inside=m.vs.every(v => shared.has(v));
      if(!inside && (!capacity(m.a) || !capacity(m.b))) {
        const [large,small]=capacity(m.a)?[m.a,m.b]:[m.b,m.a];
        const note=[equationNumber(rowNumbers.get(large.source)),' − ',equationNumber(rowNumbers.get(small.source)),
          ' ',cancellationChip([ones(large.vs),small.vs.map(v=>[v,-1])])];
        add(ones(m.vs),'=',m.value ? m.vs.length : 0,note);
      } else {
        // A single bound saturates the target; the other direction is its capacity.
        const useLower=inside===Boolean(m.value);
        const bound=useLower
          ? add(ones(m.shared),'≥',m.low,['max(0, ',equationNumber(a),` − ${capacity(m.a)}, `,equationNumber(b),` − ${capacity(m.b)})`])
          : add(ones(m.shared),'≤',m.high,[`min(${m.shared.length}, `,equationNumber(a),', ',equationNumber(b),')']);
        if (!inside) {
          const row = m.vs.every(v => m.a.vs.includes(v)) ? a : b;
          add(ones(m.vs),m.value?'≥':'≤',m.value?m.lower:m.upper,
            [equationNumber(row),' − ',equationNumber(bound.id)]);
        }
      }
    } else if (m.kind === 'resolution') {
      const numbers = [];
      for (const n of m.nodes) {
        const terms = [...ones(n.positive),...n.negative.map(v => [v,-1])];
        const rhs=1-n.negative.length;
        if (n.row && terms.length===n.row.vs.length && (n.positive.length?n.row.rhs:-n.row.rhs)===rhs) {
          numbers.push(rowNumbers.get(n.row.source));
          continue;
        }
        const note = n.row ? [equationNumber(rowNumbers.get(n.row.source)),`，取区外${n.positive.length?'上':'下'}界`]
          : [equationNumber(numbers[n.from[0]]),'、',equationNumber(numbers[n.from[1]]),' 取整消去 ',chip(game,n.pivot)];
        numbers.push(add(terms,'≥',rhs,note).id);
      }
    } else if (m.inequality) {
      const inequality=format.simplifyInequality(m.inequality);
      const labels = new Map();
      const visit = r => {
        if (labels.has(r)) return labels.get(r);
        let ref;
        if (r.row) {
          ref={id:rowNumbers.get(r.row.source),k:r.k,exact:true};
        } else if (r.kind==='sum') {
          const parts=format.summands(r), refs=parts.map(visit);
          const sign=refs.every(ref=>ref.exact)?'=':'≤';
          const shown=displayComparison(r.terms,sign,r.rhs);
          const note=[...arithmetic(refs,shown.reflected),' ',cancellationChip(parts.map(part=>part.terms),shown.reflected)];
          ref={...add(r.terms,sign,r.rhs,note,undefined,shown),k:1};
        } else {
          const a=visit(r.a), shown=displayComparison(r.terms,'≤',r.rhs);
          const note=[...arithmetic([a],shown.reflected),` ÷ 2，系数与常数${format.rounding(shown.reflected)}`];
          ref={...add(r.terms,'≤',r.rhs,note,undefined,shown),k:1};
        }
        labels.set(r,ref);
        return ref;
      };
      visit(inequality);
    }
    const group=m.symmetric.filter(v=>!m.vs.includes(v) && !covered.has(v));
    if(group.length) add(ones(group),'=',m.value?group.length:0,['与 ',chip(game,m.vs),' 等价']);
    }
    const numbering=new Map(format.usedLines(lines).map((id,i)=>[id,i+1]));
    for(const [i,line] of [...list.children].entries()) {
      if(!numbering.has(i+1)) line.remove();
      else for(const number of line.querySelectorAll('[data-equation]')) {
        number.textContent=String(numbering.get(Number(number.dataset.equation)));
      }
    }
    return list;
  }

  return {steps,prepareShortestSteps,chip,regionChips,proofPreview};
}

if(typeof module!=='undefined') module.exports=makeProofRenderer;
