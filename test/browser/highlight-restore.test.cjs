const assert=require('node:assert/strict');
const test=require('node:test');
const {skip,withBrowser,until}=require('./harness.cjs');

test("浏览器实测（4/11）：highlight-restore",{skip,timeout:150000},t=>withBrowser(t,async({t,send,page,click,loadGame,touch,tap})=>{

  for(const {name,seed,kind,initial,final,operand,nextOperand,cells,hoverCells,occurrences=1,restored=true,replaceRoles,holdShortest=false} of [
    {name:'同一区域换写',seed:'B@5ob4c',kind:'proof-chain',initial:'B1 − A2:B2=-3+A3:B4≤-3 + 3=0',
      final:'A3:B4 − (B1 − A2:B2)=A3 − B1=4 − 1=3',operand:'B1 − A2:B2',nextOperand:'(B1 − A2:B2)',
      cells:[0,2,7],hoverCells:[0,2,7]},
    {name:'中间式并入更大的结论',seed:'J%EHb{=wS9',kind:'shortest',initial:'A4=(A4 + C5) − C5≤0 − 0=0',
      final:'A4 + C5=B4 − C3:C4=1 − 1=0',cells:[18,26],hoverCells:[14,18,20,26]},
    {name:'补齐新增同式',seed:':%6Y%',kind:'shortest',initial:'B3 − A3:B4=3 − 1=2',
      final:'B3 − A3:B4=3 − 1=2',cells:[5,6,8,10,13,14],hoverCells:[5,6,8,10,13,14],occurrences:2},
    {name:'同一区域同时用于中间式和结论',seed:':=t?[',kind:'proof-chain',initial:'D3=4−A1−2·D4≥4 − 1 − 2=1',
      final:'D3 = 1',operand:'D3',nextOperand:'D3',cells:[11],hoverCells:[11],holdShortest:true},
    {name:'补齐后原式消失且同一区域出现在多条新式',seed:'B4HRr?p',kind:'shortest',
      initial:'A3=A2 − A1:B2≤2 − 2=0',final:'A3 + C3:C5 = 0',operand:'A3',nextOperand:'A3',
      cells:[10],hoverCells:[10],restored:false},
    {name:'补齐后同范围的定值式不继承减项',seed:':=t?[',kind:'shortest',
      initial:'B3:D3=C4 − D4≥3 − 1=2',final:'C4 = 3',
      cells:[9,10,11,15],hoverCells:[9,10,11,15],restored:false,replaceRoles:['positive']},
    {name:'链生成后扩大范围的减法不继承减项格子的正色',seed:':UM=|',kind:'proof-chain',holdShortest:true,
      initial:'A2=1+(C2 − B1:C2)≥1 + 0=1',final:'A2 − (C2 − B1:C2)=B1 − C2=2 − 1=1',
      cells:[3,7,9],hoverCells:[3,4,7,9],restored:false,replaceRoles:['positive','negative']},
  ]) await t.test(replaceRoles?name:`${name}后保留原固定高亮`,async()=>{
    await loadGame(seed,undefined,()=>page(`(() => {
      const send=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind===${JSON.stringify(kind)} || (${holdShortest} && data.kind==='shortest')) {
          const receive=this.onmessage;
          this.onmessage=event=>{
            if(event.data.progress) receive.call(this,event);
            else if(data.kind===${JSON.stringify(kind)}) window.releaseProofUpdate=()=>receive.call(this,event);
          };
        }
        return send.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
    const findTarget=(formula,button)=>`(() => {
      const row=[...q('proof').querySelectorAll('.proof-line')].find(row=>
        row.querySelector('.formula').textContent===${JSON.stringify(formula)});
      return ${button===undefined}
        ? row?.querySelector('.equation-marker')
        : [...(row?.querySelectorAll('.formula .proof-cell')??[])].find(button=>button.textContent===${JSON.stringify(button)});
    })()`;
    const tap=async target=>{
      const [x,y]=await page(`(() => {
        const node=${target};
        node.scrollIntoView({block:'center'});
        const r=node.getBoundingClientRect();
        return [r.x+r.width/2,r.y+r.height/2];
      })()`);
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    };
    const preview=()=>page(`({
      cells:[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>+cell.dataset.cell),
      contours:[...q('board').querySelectorAll('.board-proof > path')].map(path=>[path.getAttribute('class'),path.getAttribute('d')])
    })`);
    const oldTarget=findTarget(initial,operand), newTarget=findTarget(final,nextOperand);
    await until(()=>page(`typeof window.releaseProofUpdate==='function' && !!(window.fixedBeforeUpdate=${oldTarget})`),
      '可固定的原公式未显示');
    await tap(oldTarget);
    const before=await preview();
    assert.deepEqual(before.cells,cells);
    assert.ok(before.contours.length);
    await page('releaseProofUpdate()');
    await until(()=>page(`!window.fixedBeforeUpdate.isConnected && q('proof').querySelector('.proof-caption')?.dataset.style==='chain' &&
      !!${newTarget}`),'补齐后的公式未显示');
    assert.equal(await page(`[...q('proof').querySelectorAll('.proof-line .formula')].filter(formula=>
      formula.textContent===${JSON.stringify(final)}).length`),occurrences);
    assert.deepEqual(await preview(),before,'补齐必须保留原格子和轮廓');
    const targetIsActive=()=>page(`(${newTarget}).closest('.proof-line').classList.contains('proof-active')`);
    if(restored) assert.equal(await targetIsActive(),true);
    else assert.equal(await page("!!q('proof').querySelector('.proof-active')"),false);
    await page(`(${newTarget}).dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}))`);
    const hovered=await preview();
    assert.deepEqual(hovered.cells,hoverCells);
    if(replaceRoles) {
      assert.notDeepEqual(hovered.contours,before.contours);
      assert.deepEqual(hovered.contours.map(([role])=>role),replaceRoles.flatMap(role=>[role,`${role} boundary`]));
    }
    await page(`(${newTarget}).dispatchEvent(new PointerEvent('pointerout',{bubbles:true,pointerType:'mouse',relatedTarget:q('board')}))`);
    assert.deepEqual(await preview(),before,'鼠标移开应恢复原固定高亮');
    await tap(newTarget);
    if(replaceRoles) {
      assert.deepEqual(await preview(),hovered,'点按不同公式应切换到该式自己的正负项');
      await tap(newTarget);
    }
    assert.deepEqual(await preview(),{cells:[],contours:[]},'再次点按同一个固定公式应取消');
  });


  await t.test('补齐后按公式和位置恢复重复区域的固定高亮',async()=>{
    const result=await page(`(() => {
      const panel=document.createElement('div');
      document.body.append(panel);
      try {
        const proofTargets=new WeakMap(), proofRows=new WeakMap();
        const game={};
        const view=makeProofHoverView({$:()=>null,document:panel,proofPanel:panel,boardView:{buttons:[]},
          boardOverlays:{paintProofAreas(){}},feedback:{sound(){}},proofTargets,proofRows,
          getGame:()=>game,getProofHighlight:()=>null,getSelectionPreview:()=>null,getDefaultSelection:()=>null});
        function populate(reverse,weight) {
          panel.innerHTML=['甲','乙'].sort((a,b)=>reverse?b.localeCompare(a):a.localeCompare(b)).map(label=>
            '<div class="proof-line" data-label="'+label+'"><span class="formula"><button class="proof-cell">B4:C4</button>'+label+
            '<button class="proof-cell">B4:C4</button></span></div>').join('');
          for(const button of panel.querySelectorAll('button')) proofTargets.set(button,{
            areas:[new Set(),new Set(),new Set(),new Set([16,17])],cells:new Set([16,17]),total:false,weights:new Map([[16,weight],[17,weight]])
          });
        }
        const tap=button=>{
          button.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
          button.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
        };
        const second=()=>panel.querySelectorAll('[data-label="乙"] .proof-cell')[1];
        populate(false,1);
        tap(second());
        const before=view.areaPreview?.weights.get(16);
        view.replaceKeepingPin(()=>populate(true,2),true);
        const after=view.areaPreview?.weights.get(16);
        const row=panel.querySelector('.proof-active')?.dataset.label;
        tap(second());
        return {before,after,row,cleared:view.areaPreview===null};
      } finally { panel.remove(); }
    })()`);
    assert.deepEqual(result,{before:1,after:1,row:'乙',cleared:true});
  });


  await t.test('分阶段补齐暂时找不到原区域时仍保留高亮并可取消',async()=>{
    const result=await page(`(() => {
      const panel=document.createElement('div');
      document.body.append(panel);
      try {
        const proofTargets=new WeakMap(), proofRows=new WeakMap(), game={};
        const view=makeProofHoverView({$:()=>null,document,proofPanel:panel,boardView:{buttons:[]},
          boardOverlays:{paintProofAreas(){}},feedback:{sound(){}},proofTargets,proofRows,
          getGame:()=>game,getProofHighlight:()=>null,getSelectionPreview:()=>null,getDefaultSelection:()=>null});
        const initial={areas:[new Set([4,5])],cells:new Set([4,5]),total:false};
        const other={areas:[new Set([8])],cells:new Set([8]),total:false};
        function populate(preview,title) {
          panel.innerHTML='<div class="proof-line"><div class="formula"><button class="proof-cell"></button></div></div>';
          const button=panel.querySelector('.proof-cell');
          button.textContent=title;
          proofTargets.set(button,preview);
          return button;
        }
        const tap=button=>{
          button.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
          button.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
        };
        tap(populate(initial,'原区域'));
        const waiting=view.replaceKeepingPin(()=>populate(other,'临时区域'),true);
        const retained=view.areaPreview===initial;
        waiting.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
        const duringHover=view.areaPreview===other;
        waiting.dispatchEvent(new PointerEvent('pointerout',{bubbles:true,pointerType:'mouse',relatedTarget:document.body}));
        const afterHover=view.areaPreview===initial;
        const resumed=view.replaceKeepingPin(()=>populate(initial,'换写的原区域'),true);
        const reattached=resumed.closest('.proof-line').classList.contains('proof-active');
        tap(resumed);
        const cancelled=view.areaPreview===null;
        tap(resumed);
        view.replaceKeepingPin(()=>populate(other,'临时区域'),true);
        document.body.click();
        const outsideCleared=view.areaPreview===null;
        tap(populate(initial,'区域'));
        const different=view.replaceKeepingPin(()=>populate(other,'区域'),true);
        tap(different);
        const switched=view.areaPreview===other;
        tap(different);
        const switchedCleared=view.areaPreview===null;
        return {retained,duringHover,afterHover,reattached,cancelled,outsideCleared,switched,switchedCleared};
      } finally { panel.remove(); }
    })()`);
    assert.deepEqual(result,{retained:true,duringHover:true,afterHover:true,reattached:true,cancelled:true,
      outsideCleared:true,switched:true,switchedCleared:true});
  });


  await t.test('扩大后恢复原式及多个真实合并候选的取消',async()=>{
    const result=await page(`(() => {
      const panel=document.createElement('div');
      document.body.append(panel);
      try {
        const proofRows=new WeakMap(), game={};
        const view=makeProofHoverView({$:()=>null,document,proofPanel:panel,boardView:{buttons:[]},
          boardOverlays:{paintProofAreas(){}},feedback:{sound(){}},proofRows,proofTargets:new WeakMap(),
          getGame:()=>game,getProofHighlight:()=>null,getSelectionPreview:()=>null,getDefaultSelection:()=>null});
        function populate(...entries) {
          panel.replaceChildren();
          for(const [formula,positive,negative,concluded] of entries) {
            const row=document.createElement('div');
            row.className=concluded?'proof-line conclusion-safe':'proof-line';
            const content=document.createElement('div');
            content.className='formula';
            content.textContent=formula;
            row.append(content);
            panel.append(row);
            proofRows.set(row,{areas:[new Set(),new Set(positive),new Set(negative)],
              cells:new Set([...positive,...negative]),total:false,conclusionCells:concluded&&new Set(concluded)});
          }
        }
        const tap=index=>{
          const row=panel.children[index];
          row.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
          row.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
        };
        const active=()=>panel.querySelector('.proof-active .formula')?.textContent??null;
        const original=['原式',[1],[]];
        const merged=['合并式',[2],[1],[1,2]];
        populate(original);
        tap(0);
        const initial=view.areaPreview;
        view.replaceKeepingPin(()=>populate(merged),true);
        const expanded=active();
        view.replaceKeepingPin(()=>populate(merged,original),true);
        const restored=active();
        view.replaceKeepingPin(()=>populate(merged,['另一条合并式',[3],[1],[1,3]]),true);
        const ambiguous=active();
        const retained=view.areaPreview===initial;
        tap(1);
        const cleared=view.areaPreview===null;
        return {expanded,restored,ambiguous,retained,cleared};
      } finally { panel.remove(); }
    })()`);
    assert.deepEqual(result,{expanded:'合并式',restored:'原式',ambiguous:null,retained:true,cleared:true});
  });


  await t.test('刷新推理状态时保留提示按钮的命中节点',async()=>{
    await loadGame(':%6Y%');
    await page(`window.reasonIconBefore=q('reasonMenu').querySelector('svg');
      q('reasonMenu').click();q('answers').click()`);
    await until(()=>page("q('answers').getAttribute('aria-pressed')==='true' && q('board').getAttribute('aria-busy')==='false'"),'答案未打开');
    assert.equal(await page("q('reasonMenu').querySelector('svg')===window.reasonIconBefore"),true);
  });


  await t.test('同一份推导核验完成时保留选中的公式和棋盘高亮',async()=>{
    await loadGame(':%6Y%');
    await page(`(() => {
      const send=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind==='shortest') {
          const receive=this.onmessage;
          this.onmessage=event=>{
            if(event.data.progress?.move.provisional) receive.call(this,event);
            else if(event.data.progress?.batchPending) window.finishProof=()=>receive.call(this,event);
            else window.completeProof=()=>receive.call(this,event);
          };
        }
        return send.call(this,data,...rest);
      };
      q('reasonMenu').click();q('hint').click();
    })()`);
    await until(()=>page("!!window.completeProof && q('proof').querySelector('.proof-caption')?.textContent.includes('已找到')"),'候选推导未显示');
    const pinned=await page(`(() => {
      const proof=q('proof');
      window.pinnedProofToken=proof.querySelector('.proof-body .proof-cell');
      pinnedProofToken.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
      pinnedProofToken.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
      return [...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>cell.dataset.cell);
    })()`);
    assert.ok(pinned.length,'点击公式未高亮棋盘');
    await page('finishProof()');
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最短')"),'最短推导未显示');
    assert.deepEqual(await page("[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>cell.dataset.cell)"),pinned);
    assert.equal(await page("q('proof').contains(window.pinnedProofToken) && !q('proof').querySelector('.proof-pending')"),true);
    await page('completeProof()');
    await until(()=>page("q('proof').querySelector('.proof-top .targets.mine')"),'未补齐其他结论');
    assert.deepEqual(await page("[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>cell.dataset.cell)"),pinned);
    assert.equal(await page("!!q('proof').querySelector('.proof-active')"),true);
  });


  await t.test('快速提示晚于精确核验时也实时显示候选和最短证明',async()=>{
    await loadGame(':%6Y%',undefined,()=>page(`(() => {
      const send=Worker.prototype.postMessage;
      const terminate=Worker.prototype.terminate;
      let quickWorker;
      window.quickProofTerminated=false;
      Worker.prototype.terminate=function() {
        if(this===quickWorker) window.quickProofTerminated=true;
        return terminate.call(this);
      };
      Worker.prototype.postMessage=function(data,...rest) {
        const receive=this.onmessage;
        if(data.kind==='hint' && data.preview) {
          quickWorker=this;
          this.onmessage=event=>window.releaseQuickProof=()=>receive.call(this,event);
        } else if(data.kind==='shortest') {
          const exact=[];
          window.releasePrimaryProof=()=>receive.call(this,exact.shift());
          window.releaseCompleteProof=()=>receive.call(this,exact.shift());
          this.onmessage=event=>{
            if(event.data.progress?.move.provisional) receive.call(this,event);
            else {
              exact.push(event);
              if(!event.data.progress) window.completeProofReady=true;
            }
          };
        }
        return send.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click()");
    const caption="q('proof').querySelector('.proof-caption')?.textContent";
    await until(()=>page(`!!window.releaseQuickProof && ${caption}?.includes('最佳推导') && q('proofProgress').textContent.includes('尚未确认最短')`),
      '快速提示未返回时未显示候选');
    assert.equal(await page('quickProofTerminated'),false,'只有候选时仍应保留快速提示');
    await until(()=>page('window.completeProofReady'),'后台核验未完成');
    await page('releasePrimaryProof()');
    await until(()=>page(`${caption}?.includes('已验证') && q('proofProgress').textContent.includes('补齐同组结论')`),'尚未补齐时未显示已核验主证明');
    assert.equal(await page('quickProofTerminated'),true,'主证明已核验，快速提示仍在占用独立后台线程');
    await page('releaseCompleteProof()');
    await until(()=>page("q('proof').querySelector('.proof-top .targets.mine')"),'停止快速提示后未补齐其余结论');
    const shortest=await until(()=>page(`${caption}?.includes('已验证') && ${caption}`),'快速提示未返回时未显示已验证方案');
    await page('releaseQuickProof()');
    assert.equal(await page(caption),shortest,'迟到的快速提示覆盖了已验证方案');
  });


  for(const minimumFirst of [false,true]) {
    const name=minimumFirst ? '求解一步等待期间已展示后台证明，普通求解无结果时直接落标' :
      '尚无候选时求解一步未落标，窗口仍接收已核验的证明';
    await t.test(name,async()=>{
      await loadGame(':%6Y%',undefined,()=>page(`(() => {
        const send=Worker.prototype.postMessage;
        Worker.prototype.postMessage=function(data,...rest) {
          const receive=this.onmessage;
          if(data.kind==='hint') {
            if(!data.preview) window.deliverStep=()=>receive.call(this,{data:{status:'minimum-unavailable'}});
            return;
          }
          if(data.kind==='shortest') {
            const held=[];
            this.onmessage=event=>{
              held.push(event);
              if(!event.data.progress) {
                window.deliverPendingMinimum=()=>{
                  for(const message of held) receive.call(this,message);
                };
              }
            };
          }
          return send.call(this,data,...rest);
        };
      })()`));
      await page("q('reasonMenu').click();q('hint').click()");
      await until(()=>page(`!!window.deliverPendingMinimum && !!q('proof').querySelector('.proof-pending') &&
        q('proofProgress').textContent.includes('尚未确认最短')`),'测试未建立等待后台证明的状态');
      await page("q('apply').click()");
      await until(()=>page("!!window.deliverStep && q('apply').disabled"),'普通求解未进入等待状态');
      const showMinimum=async()=>{
        await page('deliverPendingMinimum()');
        await until(()=>page(`q('proof').querySelector('.proof-caption')?.textContent.includes('已验证') &&
          !!q('proof').querySelector('.proof-top .targets.mine')`),'窗口未显示已核验的证明');
      };
      if(minimumFirst) await showMinimum();
      assert.equal(await page("q('roundProgress').value"),0);
      await page('deliverStep()');
      await until(()=>page("!q('apply').disabled"),'求解一步未返回');
      if(minimumFirst) {
        await until(()=>page("q('roundProgress').value > 0"),'求解一步没有用已经显示的证明落标');
      } else {
        await showMinimum();
        assert.equal(await page("q('roundProgress').value"),0);
      }
    });
  }


  for(const exactFirst of [false,true]) {
    const name=exactFirst?'完整证明取代未显示的候选时同步发布摘要':'第一份候选公式与侧栏摘要同时显示';
    await t.test(name,async()=>{
      const seed="T&7+`[jEMZjxD|./!Vp]}9{YV),tvNy./='Sb@j%D;9ZTC~~:l+PrZzO>kBdZ.^n=VOK=xRdQ8]PIm,SfE^f?)&%*-m%j-G)R|28u0:7^_;y(CWuJTO*X;Ci_zo*udbwpmkZ";
      await loadGame(seed,undefined,()=>page(`(() => {
        const frame=requestAnimationFrame;
        const post=Worker.prototype.postMessage;
        window.requestAnimationFrame=callback=>{
          if(window.holdFrames && callback.name==='frame') {
            window.releaseFrame=()=>{window.holdFrames=false;callback(performance.now());};
            return 0;
          }
          return frame(callback);
        };
        Worker.prototype.postMessage=function(data,...rest) {
          const receive=this.onmessage;
          if('hasVerification' in data) this.onmessage=event=>receive.call(this,event.data.current?{data:{current:{status:'budget'}}}:event);
          if(data.kind==='shortest') this.onmessage=event=>{
            if(event.data.progress?.move.provisional) window.releaseCandidate??=()=>{
              window.holdFrames=true;
              receive.call(this,event);
            };
            if(!event.data.progress) window.releaseExact=()=>receive.call(this,event);
          };
          if(data.kind==='hint' && data.preview) return;
          return post.call(this,data,...rest);
        };
      })()`));
      await until(()=>page("typeof releaseCandidate==='function' && typeof releaseExact==='function'"),'未等到待发布的候选和完整证明');
      await page("q('reasonMenu').click();q('hint').click()");
      const summary=`({status:q('currentStatus').textContent,safe:q('currentSafe').textContent,mines:q('currentMines').textContent})`;
      const before=await page(summary);
      assert.equal(before.safe,'—');
      await page('releaseCandidate()');
      await until(()=>page("typeof releaseFrame==='function' && !!q('proof').querySelector('.proof-pending')"),'未暂停候选公式的绘制');
      assert.deepEqual(await page(summary),before,'首份候选证明未显示时提前更新了盘面摘要');
      if(exactFirst) {
        await page('releaseExact();Promise.resolve()',true);
        assert.deepEqual(await page(summary),before,'完整证明还未显示时提前更新了盘面摘要');
      }
      const first=await page(`(() => new Promise(resolve=>{
        const observer=new MutationObserver(()=>{
          if(!q('proof').querySelector('.formula')) return;
          observer.disconnect();
          resolve({summary:${summary},caption:q('proof').querySelector('.proof-caption').textContent});
        });
        observer.observe(q('proofContent'),{childList:true});
        releaseFrame();
      }))()`,true);
      assert.deepEqual([first.summary.safe,first.summary.mines],['0','2'],'公式和盘面摘要应一起更新');
      assert.match(first.caption,exactFirst?/已验证/:/最佳推导/);
      if(!exactFirst) await page('releaseExact()');
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证')"),'完整证明未显示');
    });
  }
}));
