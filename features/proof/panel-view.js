// 推导面板与推理指标，返回棋盘高亮数据供应用转交给棋盘视图。
function makeReasonView({$,element,format,chip,steps,prepareShortestSteps,regionChips}) {
  function showVerification(game,editing,selectedClues,selectedSets) {
    const current=game?.current;
    const verification=game?.verification;
    const wholeGame=editing?verification:game?.openingVerification;
    const clueCount=selectedClues??current?.clues;
    const count=n=>n==null?'—':`${current.partial?'≥ ':''}${n}`;
    const texts={deducible:clueCount!=null?'有确定结论':current?.minimumStatus==='error'?'有确定结论，验证失败。打开推导可重试。':'有确定结论，正在验证最少线索…',blocked:'无可解格',
      invalid:'数字与总雷数互相矛盾',budget:current?.minimumStatus==='error'?'局面验证失败。打开推导可重试。':'正在精确验证当前线索…',finished:'所有安全格已开',error:'验证未完成',
      confirmed:'本轮已标齐，可以开格并插旗',
      'invalid-total':'请选择一个可行的总雷数','invalid-digits':'现有数字无法同时成立',
      'total-budget':'尚未算完可行总雷数','total-error':'可行总雷数计算失败','no-safe-cell':'局面至少需要一个安全格'};
    $('currentStatus').textContent=game?(current?texts[current.status]:'正在验证当前线索…'):'暂无棋局';
    $('reasonStatus').dataset.state=current?.status??'';
    $('currentSafe').textContent=count(current?.safe);
    $('currentMines').textContent=count(current?.mines);
    $('currentClueLabel').textContent=selectedClues===undefined?'本步最少线索':'所示步骤最少线索';
    $('currentMultiSetLabel').textContent=selectedClues===undefined?'本步多集合数':'所示步骤多集合数';
    const sets=selectedClues===undefined?current?.multiSets:selectedSets;
    $('currentMultiSets').textContent=sets??'—';
    // 最少线索未能证出时显示已证下界。
    const bound=(value,atLeast)=>value==null?'—':atLeast?`≥ ${value}`:value;
    $('currentClues').textContent=clueCount??bound(current?.cluesAtLeast,true);
    $('averageClues').textContent=bound(verification?.averageClues?.toFixed(2),verification?.atLeast?.averageClues);
    $('peakClues').textContent=bound(wholeGame?.peakClues,wholeGame?.atLeast?.clues);
    const ratio=wholeGame?.multiClueRatio;
    $('multiClueRatio').textContent=ratio==null?'—':`${Number((ratio*100).toFixed(2))}%`;
    $('multiSets').textContent=wholeGame?.multiSets??'—';
    $('multiSteps').textContent=wholeGame?.multiSteps??'—';
    $('expandPosition').hidden=current?.status!=='blocked' || !!(game.numbers && !game.witness);
    const check=$('verificationStatus');
    const showCheck=game && !['finished','invalid','invalid-total','invalid-digits','total-budget','total-error','no-safe-cell'].includes(current?.status);
    check.textContent=!showCheck?'':verification?.status==='passed' ? (game.numbers?'可行雷图的无猜验证通过':'无猜验证通过') :
      verification?.status==='stuck' ? '局面推导卡住，未证实无猜可解' :
      verification?.status==='budget' ? '计算达到上限，尚未完成无猜验证' :
      verification ? '未能证实无猜可解' : '正在验证无猜通关…';
  }

  const displacedFocus=new WeakMap();
  const buttonRegion=button=>button.closest('.proof-top')?'top':'body';
  const sameButton=(button,{text,label})=>button.textContent===text && button.getAttribute('aria-label')===label;
  const sameFormula=(button,{formula,region})=>buttonRegion(button)===region &&
    button.closest('.formula')?.textContent===formula;

  function readingPosition(panel,chain) {
    const active=panel.ownerDocument.activeElement;
    const buttons=panel.contains(active)?[...panel.querySelectorAll('button')]:[];
    const index=buttons.indexOf(active);
    let focus=chain?displacedFocus.get(active):undefined;
    if(index>=0 && !focus) {
      focus={index,text:active.textContent,region:buttonRegion(active),label:active.getAttribute('aria-label'),
        formula:chain?active.closest('.formula')?.textContent:undefined};
      if(focus.formula!==undefined) {
        focus.occurrence=buttons.slice(0,index).filter(button=>sameButton(button,focus) && sameFormula(button,focus)).length;
      }
    }
    return {top:panel.scrollTop,left:panel.scrollLeft,focus};
  }

  function restoreReading(panel,position,waitingForChain) {
    if(position.focus) {
      const {focus}=position;
      const buttons=[...panel.querySelectorAll('button')].filter(button=>!button.closest('[inert], [hidden]'));
      const equivalent=buttons.filter(button=>sameButton(button,focus));
      const original=focus.formula===undefined ? undefined :
        equivalent.filter(button=>sameFormula(button,focus))[focus.occurrence];
      const target=original ?? equivalent.find(button=>buttonRegion(button)===focus.region) ??
        equivalent[0] ?? buttons[Math.min(focus.index,buttons.length-1)] ?? $('closeProof');
      target.focus({preventScroll:true});
      // The core preview may briefly replace the chain. Keep the original anchor until it returns or the user moves on.
      if(waitingForChain && focus.formula!==undefined && !original && target.closest('.proof-card')) {
        displacedFocus.set(target,focus);
        target.addEventListener('blur',()=>displacedFocus.delete(target),{once:true});
      }
    }
    if(position.top) panel.scrollTop=position.top;
    if(position.left) panel.scrollLeft=position.left;
  }

  function captionText(move,style='core',clues=move.sources.length,hasPrerequisites=false) {
    if(move.exact) return '由当前全部公开条件确定，最少线索公式尚未验证。';
    if(style==='chain' || style==='certificate') return move.provisional || hasPrerequisites
      ? `已找到的推导链 · ${clues} 条线索` :
      `最少 ${clues} 条线索 · ${style==='chain'?'共享域推导链':'线索式推导'} · 已验证`;
    if(move.provisional || hasPrerequisites) return `已找到的最佳推导 · ${clues} 条线索${move.shortest?
      ` · ${move.shortest.steps} 步`:''}`;
    return `最少 ${clues} 条线索${move.shortest?` · 最短结论 ${move.shortest.steps} 步 · 已验证`:''}`;
  }

  function updateCaption(move) {
    const caption=$('proof').querySelector('.proof-caption');
    if(caption) caption.textContent=captionText(move,caption.dataset.style);
  }

  function* prepare(game,a,weak,style,traces) {
    const m=a.move;
    if (!m) {
      const content = a.status === 'confirmed' && game.manual?.done ? '本轮已标记完毕，可以开格并插旗。'
        : a.status === 'confirmed' ? '本轮已无新的确定格。'
        : a.status === 'blocked' ? '已核对全部公开线索，当前没有确定格。'
        : a.status === 'error' ? '推理提示计算失败，请重试。'
        : a.status === 'budget' ? '计算达到上限，尚未确认下一步。'
        : a.status === 'minimum-unavailable' ? '本次未能完成最少线索验证。'
        : a.status === 'batch-unavailable' ? '本次未能为这组线索的全部结论写出技巧证明。' : '现有技巧未找到下一步。';
      return {content,highlight:null};
    } else {
      const sources=[...new Set([...a.prior.flatMap(p=>p.sources),...m.sources])];
      const safe=m.safe.filter(v=>!game.manual?.marked.has(v));
      const mines=m.mines.filter(v=>!game.manual?.marked.has(v) && !game.flags.has(v));
      const weights=new Map();
      let stepsList;
      const chain=style==='chain' && !weak;
      if(!weak && !m.exact) {
        const chainTraces=chain?traces??undefined:undefined;
        if(m.shortest && prepareShortestSteps) {
          stepsList=yield* prepareShortestSteps(game,m.shortest,chainTraces,chainTraces?{safe,mines}:undefined);
        }
        else stepsList=steps(game,m,weights,chainTraces);
      }
      yield;
      const highlight = {sources,safe:weak?[]:safe,mines:weak?[]:mines,weights};
      const card=element('article','proof-card');
      const top=element('div','proof-top');
      top.append(element('h3','',weak?'相关线索':'本步结论'));
      if (!weak) {
        for(const [vs,kind,label] of [[safe,'safe','安全'],[mines,'mine','必雷']]) if(vs.length) {
          const targets=element('div',`proof-chips targets ${kind}`);
          targets.append(element('strong','target-label',label),...regionChips(game,vs,label,weights));
          top.append(targets);
          yield;
        }
      }
      const body=element('div','proof-body'), clues=element('div','proof-chips clues');
      const tokens=ss=>ss.slice().sort((a,b)=>a-b).map(s=>chip(game,s,s<0?'总雷数':`${format.coordinate(s,game.board.w)} · ${game.visible[s]}`));
      clues.append(...tokens(weak?sources:m.sources));
      const waitingForChain=chain && !!m.shortest && traces===undefined;
      let captionStyle='core';
      if(chain && traces) captionStyle=traces.some(Boolean)?'chain':'certificate';
      const caption=element('p','proof-caption',captionText(m,captionStyle,sources.length,a.prior.length>0));
      caption.dataset.style=captionStyle;
      body.append(caption);
      if (weak) body.append(clues);
      if (!weak) {
        if(chain && !traces) {
          const message=!m.shortest ? '区域界使用经过核验的线索和结论。当前显示可用的推导。' :
            traces===null ? '推导链暂未生成。当前显示核心证明。关闭并重新打开推导可重试。' :
              '正在生成推导链。当前显示核心证明。';
          body.append(element('p','proof-chain-status',message));
        }
        if(stepsList) body.append(stepsList);
        if(a.prior.length) {
          const prior=element('div','proof-detail');
          const toggle=element('button','proof-detail-toggle','本步之前证实的旗子');
          toggle.type='button';
          toggle.setAttribute('aria-controls','priorProof');
          toggle.setAttribute('aria-expanded','false');
          const fold=element('div','prior-fold');
          fold.id='priorProof';
          fold.inert=true;
          const content=element('div','prior-content');
          toggle.onclick=()=>{
            fold.inert=!fold.inert;
            toggle.setAttribute('aria-expanded',String(!fold.inert));
          };
          fold.append(content);
          for(const p of a.prior) {
            const previousWeights=new Map(), previousSteps=steps(game,p,previousWeights);
            const targets=element('div','proof-chips targets mine');
            targets.append(element('strong','target-label','必雷'),...regionChips(game,p.mines,'必雷',previousWeights));
            content.append(targets,previousSteps);
            yield;
          }
          prior.append(toggle,fold);
          body.append(prior);
        }
      }
      card.append(top,body);
      return {content:card,highlight,chain,waitingForChain};
    }
  }

  function showPrepared({content,highlight,chain,waitingForChain},preserveReading) {
    const panel=$('proof'), body=$('proofContent');
    const position=preserveReading && body.firstChild ? readingPosition(panel,chain) : null;
    if(!preserveReading && body.firstChild) panel.scrollTop=0;
    body.replaceChildren(content);
    if(position) restoreReading(panel,position,waitingForChain);
    return highlight;
  }

  function display(game,a,weak,{preserveReading=false,style='core',traces}={}) {
    const work=prepare(game,a,weak,style,traces);
    let step;
    do { step=work.next(); } while(!step.done);
    return showPrepared(step.value,preserveReading);
  }

  return {display,prepare,showPrepared,showVerification,updateCaption};
}

if(typeof module!=='undefined') module.exports=makeReasonView;
