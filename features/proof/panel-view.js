// 推导面板与推理指标，返回棋盘高亮数据供应用转交给棋盘视图。
function makeReasonView({$,element,format,chip,steps,regionChips}) {
  function showVerification(game,editing,selectedClues) {
    const current=game?.current;
    const verification=game?.verification;
    const wholeGame=editing?verification:game?.openingVerification;
    const count=n=>n==null?'—':`${current.partial?'≥ ':''}${n}`;
    const texts={deducible:current?.clues?'有确定结论':'有确定结论，尚无可展示的最少线索推导',blocked:'无可解格',
      invalid:'数字与总雷数互相矛盾',budget:'尚未完成验证',finished:'所有安全格已开',error:'验证未完成',
      confirmed:'本轮已标齐，可以开格并插旗',
      'invalid-total':'请选择一个可行的总雷数','invalid-digits':'现有数字无法同时成立',
      'total-budget':'尚未算完可行总雷数','total-error':'可行总雷数计算失败','no-safe-cell':'局面至少需要一个安全格'};
    $('currentStatus').textContent=game?(current?texts[current.status]:'正在验证当前线索…'):'暂无棋局';
    $('reasonStatus').dataset.state=current?.status??'';
    $('currentSafe').textContent=count(current?.safe);
    $('currentMines').textContent=count(current?.mines);
    $('currentClueLabel').textContent=selectedClues===undefined?'本步最少线索':'所示步骤最少线索';
    $('currentClues').textContent=selectedClues??current?.clues??'—';
    $('averageClues').textContent=verification?.averageClues?.toFixed(2)??'—';
    $('peakClues').textContent=wholeGame?.peakClues??'—';
    const ratio=wholeGame?.multiClueRatio;
    $('multiClueRatio').textContent=ratio==null?'—':`${Number((ratio*100).toFixed(2))}%`;
    $('expandPosition').hidden=current?.status!=='blocked' || !!(game.numbers && !game.witness);
    const check=$('verificationStatus');
    const showCheck=game && !['finished','invalid','invalid-total','invalid-digits','total-budget','total-error','no-safe-cell'].includes(current?.status);
    check.textContent=!showCheck?'':verification?.status==='passed' ? (game.numbers?'可行雷图的无猜验证通过':'无猜验证通过') :
      verification?.status==='stuck' ? '局面推导卡住，未证实无猜可解' :
      verification?.status==='budget' ? '计算达到上限，尚未完成无猜验证' :
      verification ? '未能证实无猜可解' : '正在验证无猜通关…';
  }

  function readingPosition(panel) {
    const active=panel.ownerDocument.activeElement;
    const index=[...panel.querySelectorAll('button')].indexOf(active);
    return {top:panel.scrollTop,left:panel.scrollLeft,focus: index<0 ? null : {
      index,text:active.textContent,region:active.closest('.proof-top')?'top':'body',
      label:active.getAttribute('aria-label'),
    }};
  }

  function restoreReading(panel,position) {
    if(position.focus) {
      const {text,label,index,region}=position.focus;
      const buttons=[...panel.querySelectorAll('button')].filter(button=>!button.closest('[inert], [hidden]'));
      const equivalent=button=>button?.textContent===text && button.getAttribute('aria-label')===label;
      const sameRegion=button=>(button.closest('.proof-top')?'top':'body')===region;
      const target=buttons.find(button=>sameRegion(button)&&equivalent(button)) ??
        buttons.find(equivalent) ?? buttons[Math.min(index,buttons.length-1)] ?? $('closeProof');
      target.focus({preventScroll:true});
    }
    panel.scrollTop=position.top;
    panel.scrollLeft=position.left;
  }

  function captionText(move,style='core') {
    if(move.exact) return '由当前全部公开条件确定，最少线索公式尚未验证。';
    if(move.provisional) return `已找到 ${move.sources.length} 条线索的推导 · ${style==='chain'?'核心公式 ':''}${move.shortest.steps} 步`;
    const label=style==='chain'?'核心公式最短':'最短结论';
    return `最少 ${move.sources.length} 条线索${move.shortest?` · ${label} ${move.shortest.steps} 步`:''}`;
  }

  function updateCaption(move,style) {
    const caption=$('proof').querySelector('.proof-caption');
    if(caption) caption.textContent=captionText(move,style);
  }

  function display(game,a,weak,{preserveReading=false,style='core'}={}) {
    const panel=$('proof'), m=a.move;
    const position=preserveReading ? readingPosition(panel) : null;
    panel.replaceChildren();
    let highlight=null;
    if (!m) {
      panel.textContent = a.status === 'confirmed' && game.manual?.done ? '本轮已标记完毕，可以开格并插旗。'
        : a.status === 'confirmed' ? '本轮已无新的确定格。'
        : a.status === 'error' ? '推理提示计算失败，请重试。'
        : a.status === 'budget' ? '计算达到上限，尚未确认下一步。'
        : a.status === 'minimum-unavailable' ? '本次未能完成最少线索验证。'
        : a.status === 'batch-unavailable' ? '本次未能为这组线索的全部结论写出技巧证明。' : '现有技巧未找到下一步。';
    } else {
      const sources=[...new Set([...a.prior.flatMap(p=>p.sources),...m.sources])];
      const safe=m.safe.filter(v=>!game.manual?.marked.has(v));
      const mines=m.mines.filter(v=>!game.manual?.marked.has(v) && !game.flags.has(v));
      const weights=new Map(), stepsList=weak || m.exact?null:steps(game,m,weights,style);
      highlight = {sources,safe:weak?[]:safe,mines:weak?[]:mines,weights};
      const card=element('article','proof-card');
      const top=element('div','proof-top');
      top.append(element('h3','',weak?'相关线索':'本步结论'));
      if (!weak) {
        for(const [vs,kind,label] of [[safe,'safe','安全'],[mines,'mine','必雷']]) if(vs.length) {
          const targets=element('div',`proof-chips targets ${kind}`);
          targets.append(element('strong','target-label',label),...regionChips(game,vs,label,weights));
          top.append(targets);
        }
      }
      const body=element('div','proof-body'), clues=element('div','proof-chips clues');
      const tokens=ss=>ss.slice().sort((a,b)=>a-b).map(s=>chip(game,s,s<0?'总雷数':`${format.coordinate(s,game.board.w)} · ${game.visible[s]}`));
      clues.append(...tokens(weak?sources:m.sources));
      body.append(element('p','proof-caption',captionText(m,weak?'core':style)));
      if (weak) body.append(clues);
      if (!weak) {
        if(style==='chain' && !m.shortest) body.append(element('p','proof-chain-status','区域界使用经过核验的线索和结论。当前显示可用的推导。'));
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
          }
          prior.append(toggle,fold);
          body.append(prior);
        }
      }
      card.append(top,body);
      panel.append(card);
    }
    if(position) restoreReading(panel,position);
    else panel.scrollTop=0;
    return highlight;
  }

  return {display,showVerification,updateCaption};
}
