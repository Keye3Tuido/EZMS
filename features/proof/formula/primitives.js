'use strict';

// 公式基元：区域按钮、预览范围、方程编号与带符号项，供各类推导步骤共用。
function makeFormulaPrimitives(deps) {
  const {element,format,proofTargets,focusBoardCell,scrollToTotal,makeCompactor}=deps;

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
  function orderProofLines(list,sourceByLine,kept) {
    const lines=[...list.children];
    const sources=[];
    const ordered=[];
    for(const [index,line] of lines.entries()) {
      const id=index+1;
      if(kept && !kept.has(id)) continue;
      const numbers=[...line.querySelectorAll('[data-equation]')];
      const clues=new Set();
      if(sourceByLine.has(id)) clues.add(sourceByLine.get(id));
      for(const number of numbers.slice(1)) {
        for(const clue of sources[Number(number.dataset.equation)]) clues.add(clue);
      }
      sources[id]=clues;
      ordered.push({id,line,numbers,count:clues.size});
    }
    // 引用式的线索是当前式线索的子集。稳定排序让前置公式仍排在引用者之前。
    ordered.sort((a,b)=>a.count-b.count);
    const numbering=new Map(ordered.map(({id},i)=>[id,i+1]));
    for(const {numbers} of ordered) for(const number of numbers) {
      const id=String(numbering.get(Number(number.dataset.equation)));
      number.dataset.equation=number.textContent=id;
    }
    list.replaceChildren(...ordered.map(({line})=>line));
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

  return {proofPreview,signedProofPreview,chip,formulaRegions,regionChips,cancellationChip,equationNumber,orderProofLines,chainRow,reflectComparison,reverseSign,formulaTerm};
}

if(typeof module!=='undefined') module.exports=makeFormulaPrimitives;
