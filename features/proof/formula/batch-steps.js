'use strict';

// 批量推导步骤：把一步推导及其同组结论写成公式列表。
function makeBatchSteps(deps) {
  const {element,format,equivalentGroups,proofRows,signedProofPreview,chip,formulaRegions,cancellationChip,equationNumber,chainRow,reflectComparison,reverseSign,formulaTerm,prepareShortestSteps}=deps;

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

  return {steps};
}

if(typeof module!=='undefined') module.exports=makeBatchSteps;
