const assert=require('node:assert/strict');
const test=require('node:test');
const {skip,withBrowser,until}=require('./harness.cjs');

test("浏览器实测（3/12）：chain-switching",{skip,timeout:150000},t=>withBrowser(t,async({t,send,page,size,click,waitForHits,loadGame,touch,tap})=>{

  await t.test('核心和推导链实时切换并保留正在验证的求解步骤',async()=>{
    await loadGame('!~!\':%6Y%');
    await page(`(() => {
      const send=Worker.prototype.postMessage;
      window.proofJobs=0;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind==='shortest') {
          proofJobs++;
          const receive=this.onmessage;
          this.onmessage=event=>{
            if(event.data.progress?.batchPending) window.finishChainProof=()=>receive.call(this,event);
            else if(event.data.progress) {
              const progress=structuredClone(event.data.progress);
              progress.move.shortest.steps+=2;
              receive.call(this,{data:{progress}});
              window.improveChainProof=()=>receive.call(this,event);
              window.repeatPreviousProof=()=>receive.call(this,{data:{progress}});
            } else window.finishChainBatch=()=>receive.call(this,event);
          };
        }
        return send.call(this,data,...rest);
      };
      q('reasonMenu').click();q('hint').click();
    })()`);
    await until(()=>page("!!window.finishChainBatch && q('proof').querySelector('.proof-caption')?.textContent.includes('已找到')"),'候选推导未显示');
    const targets="[...q('proof').querySelectorAll('.proof-top .proof-cell')].map(chip=>chip.textContent)";
    const core=await page(targets);
    await page("q('proofChain').click()");
    assert.equal(await page("q('proofChain').getAttribute('aria-pressed')"),'true');
    await until(()=>page("!!q('proof').querySelector('.proof-transfer')"),'后台推导链未就绪');
    assert.match(await page("q('proofProgress').textContent"),/尚未确认最短/);
    assert.equal(await page("q('board').getAttribute('aria-busy')"),'false');
    assert.equal(await page(`improveChainProof();repeatPreviousProof();
      const message=q('proofProgress').textContent;
      message.includes('找到了更短的方案') && message.includes('尚未确认最短') &&
      q('proof').querySelector('.proof-caption').textContent.includes('1 步')`),true);
    assert.deepEqual(await page(targets),core);
    await page("q('proofCore').click()");
    assert.equal(await page("q('proof').querySelectorAll('.proof-transfer').length"),0);
    await page("q('proofChain').click()");
    await until(()=>page("!!q('proof').querySelector('.proof-transfer')"),'改进候选的后台推导链未就绪');
    await page("window.visibleCertificate=q('proof').querySelector('.proof-card');finishChainProof()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证')"),'最短推导未就绪');
    assert.equal(await page("visibleCertificate===q('proof').querySelector('.proof-card') && q('proofProgress').textContent.includes('找到了更短的方案') && !q('proofProgress').textContent.includes('尚未确认最短')"),true);
    assert.equal(await page("proofJobs===1 && !!q('proof').querySelector('.proof-transfer') && !q('proof').querySelector('.proof-pending')"),true);
    assert.deepEqual(await page(targets),core);
    await page('finishChainBatch()');
    await until(async()=> (await page(targets)).length>core.length,'未补齐同组线索证实的其他结论');
    const fullBatch=await page(targets);
    await size(300,480);
    await waitForHits(['proofCore','proofChain','closeProof'],'窄屏推导模式开关');
    await click('proofCore');
    assert.equal(await page("q('proofCore').getAttribute('aria-pressed')"),'true');
    await click('proofChain');
    assert.deepEqual(await page(targets),fullBatch);
    await size(960,720);
    await page("q('focus').click()");
    assert.equal(await page("q('proofStyles').hidden"),true);
  });


  await t.test('推导链在实盘中从公开式取整，保留结论与公式区域高亮',async()=>{
    await loadGame('!~!+J:eVyiz!}');
    await page("q('reasonMenu').click();q('hint').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最短')"),'最短推导未就绪');
    const targets="[...q('proof').querySelectorAll('.proof-top .proof-cell')].map(chip=>chip.textContent)";
    const core=await page(targets);
    assert.ok(core.length);
    await page("q('proofChain').click()");
    await until(()=>page("!!q('proof').querySelector('.proof-transfer')"),'后台推导链未就绪');
    assert.deepEqual(await page(targets),core);
    const result=await page(`(() => {
      const proof=q('proof');
      const row=[...proof.querySelectorAll('.proof-transfer')].find(row=>row.textContent.includes('上界向下取整'));
      if(!row) return null;
      const lines=[...row.querySelectorAll('.formula-chain-row')];
      const term=lines[1].querySelector('.proof-cell');
      term.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
      const preview=q('board').querySelectorAll('.cell.proof-preview').length;
      const exactRows=[...proof.querySelectorAll('.proof-line')]
        .filter(row=>row.querySelector('.formula').textContent==='C1:C3 = 0');
      const conclusion=exactRows[0];
      conclusion?.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
      return {ops:lines.map(line=>line.firstElementChild.textContent),preview,
        exactCount:exactRows.length,isConclusion:conclusion?.classList.contains('conclusion-safe'),
        highlighted:[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>Number(cell.dataset.cell)),
        refuted:/若 |假设|反证|矛盾|排除/.test(proof.querySelector('.proof-steps').textContent)};
    })()`);
    assert.deepEqual(result?.ops,['','=','≤','=']);
    assert.ok(result.preview>0);
    assert.equal(result.exactCount,1);
    assert.equal(result.isConclusion,true);
    assert.deepEqual(result.highlighted,[2,8,14]);
    assert.equal(result.refuted,false);
  });


  await t.test('推导链重叠的黄色区域显示在完整的紫色轮廓内',async()=>{
    await loadGame('!~!)Bjjh`=e');
    await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链')"),'最短推导未就绪');
    const preview=await page(`(() => {
      const row=[...q('proof').querySelectorAll('.proof-transfer .formula-chain')]
        .find(formula=>formula.children[1]?.textContent==='=B1 − A1:B2');
      row.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
      const board=q('board'), overlay=board.querySelector('.board-proof');
      const purplePath=overlay.querySelector('.positive.boundary');
      const purple=purplePath.getBBox();
      const yellow=overlay.querySelector('.negative.boundary').getBBox();
      const fills=['positive','negative'].map(kind=>getComputedStyle(overlay.querySelector('.'+kind+':not(.boundary)')).fill);
      return {
        nested:yellow.x>purple.x && yellow.y>purple.y &&
          yellow.x+yellow.width<purple.x+purple.width && yellow.y+yellow.height<purple.y+purple.height,
        purpleContours:purplePath.getAttribute('d').split('M').length-1,
        fills,formula:[...row.children].map(line=>line.textContent),
        cells:[...board.querySelectorAll('.cell.proof-preview')].map(cell=>Number(cell.dataset.cell))
      };
    })()`);
    assert.deepEqual(preview,{
      nested:true,purpleContours:1,fills:['rgb(169, 117, 233)','rgb(241, 206, 70)'],
      formula:['C1:C2','=B1 − A1:B2','=1 − 1','=0'],cells:[0,2,6,7]
    });
  });


  await t.test('共享区回代保留数值代入，同到满格的区域只显示一条结论',async()=>{
    await loadGame('!~!/G%)&7c0[T@4r&');
    await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链')"),'最短推导未就绪');
    const arithmetic=await page(`(() => {
      const rows=[...q('proof').querySelectorAll('.proof-transfer')];
      const substitutions=note=>rows.filter(row=>row.querySelector('.proof-note')?.textContent.includes(note))
        .map(row=>[...row.querySelector('.formula').children].slice(1).map(line=>line.textContent));
      return {difference:substitutions('消去两条线索的公共区'),comparison:substitutions('对剩余格取界'),
        remainder:substitutions('回代到'),reversals:rows.filter(row=>row.textContent.includes('雷数差取相反数')).length};
    })()`);
    assert.deepEqual(arithmetic,{
      difference:[['=4 − 1','=3'],['=2 − 1','=1']],comparison:[['≥3 − 3 + 0','=0'],['≥1 − 1','=0']],
      remainder:[['=3 − 0','=3'],['=1 − 0','=1']],reversals:0,
    });
    const conclusion=await page(`(() => {
      const mines=[...q('proof').querySelectorAll('.proof-line.conclusion-mine')];
      const formula=mines[0].querySelector('.formula');
      const previews=[...formula.querySelectorAll('.proof-cell')].map(term=>{
        term.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
        return [...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>Number(cell.dataset.cell));
      });
      const rows=q('proof').querySelectorAll('.proof-steps > li');
      const sources=[...mines[0].querySelectorAll('.proof-note [data-equation]')]
        .map(ref=>rows[Number(ref.dataset.equation)-1].querySelector('.formula').textContent);
      return {count:mines.length,formula:formula.textContent,sources,previews};
    })()`);
    assert.deepEqual(conclusion,{
      count:1,formula:'A4 + E2:E4 = 4',sources:['A4=1 − 0=1','E2:E4 − A1:C1=3 − 0=3'],
      previews:[[15],[9,14,19]],
    });
  });


  await t.test('不同系数的三个必雷格在核心和推导链中共用一条结论',async()=>{
    await loadGame('!~!\':=t?[');
    await page("q('reasonMenu').click();q('hint').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最短结论')"),'核心未就绪');
    const inspect=()=>page(`(() => {
      const rows=[...q('proof').querySelectorAll('.proof-line.conclusion-mine')];
      const lines=[...rows[0].querySelectorAll('.formula-chain-row')];
      const cells=[...lines[0].querySelectorAll('.proof-cell')].flatMap(term=>{
        term.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
        return [...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>Number(cell.dataset.cell));
      }).sort((a,b)=>a-b);
      return {count:rows.length, bound:lines.at(-2).textContent,total:lines.at(-1).textContent,cells};
    })()`);
    const expected={count:1,bound:'≥4 − 1',total:'=3',cells:[0,11,15]};
    assert.deepEqual(await inspect(),expected);
    await page("q('proofChain').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链')"),'推导链未就绪');
    assert.deepEqual(await inspect(),expected);
  });


  await t.test('实盘按所用共享域逐步回代，同一等式只显示一次，核心输出一致',async()=>{
    await loadGame('!~!\':9NN!');
    await page("q('reasonMenu').click();q('hint').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证') && !q('proofProgress').textContent"),'核心未就绪');
    const core=()=>page(`(() => ({caption:q('proof').querySelector('.proof-caption').textContent,
      equations:q('proof').querySelector('.proof-steps').outerHTML}))()`);
    const before=await core();
    await page("q('proofChain').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链')"),'推导链未就绪');
    const chain=await page(`(() => {
      const stages=[...q('proof').querySelectorAll('.proof-transfer')];
      stages[0].querySelector('.formula .proof-cell')
        .dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
      return {formulas:stages.map(row=>row.querySelector('.formula').textContent),
        conclusion:stages.at(-1).classList.contains('conclusion-mine'),
        cells:[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>Number(cell.dataset.cell))};
    })()`);
    assert.deepEqual(chain,{formulas:['B3:D3=C2 − C1=2 − 1=1','D4=C4 − B3:D3=2 − 1=1'],conclusion:true,cells:[9,10,11]});
    await page("q('proofCore').click()");
    assert.deepEqual(await core(),before);
  });


  await t.test('两条线索相减直接定格时只显示一条结论',async()=>{
    await loadGame('!~!)B^,8zg&');
    await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链')"),'推导链未就绪');
    const rows=await page(`Array.from(q('proof').querySelectorAll('.proof-steps .proof-line'), row=>({
      formula:row.querySelector('.formula').textContent,safe:row.classList.contains('conclusion-safe')}))`);
    assert.deepEqual(rows,[{formula:'A4 = 1',safe:false},{formula:'B4 = 1',safe:false},
      {formula:'C3:C5=B4 − A4=1 − 1=0',safe:true}]);
  });


  await t.test('长推导的首行、中间行和末行都能看到完整的圆圈序号',async()=>{
    await loadGame("!~!Y$_%#/Xd/P8EPzjr&w'P8UtMAo9Fo=(Xs[`zKC~~g[9_gHEPtWphH/_$Xb|=X9xhZ/P//I,o:i7J)MO)ofQV1iwkj(-ev4f;CAq&J@e");
    await page("q('reasonMenu').click();q('hint').click()");
    for(const mode of ['core','chain']) {
      if(mode==='chain') await page("q('proofChain').click()");
      const caption=mode==='chain'?'共享域推导链':'已验证';
      await until(()=>page(`q('proof').querySelector('.proof-caption')?.textContent.includes(${JSON.stringify(caption)}) &&
        !q('proofProgress').textContent.includes('正在补齐') && !!q('proof').querySelector('.proof-many-lines')`),
        `${mode} 的长推导未就绪`,20000);
      const markers="[...q('proof').querySelectorAll('.proof-many-lines > .proof-line > .equation-marker')]";
      const sequence=await page(`${markers}.map(marker=>Number(marker.textContent))`);
      assert.ok(sequence.length>24);
      assert.deepEqual(sequence,Array.from({length:sequence.length},(_,i)=>i+1));
      for(const i of [0,Math.floor(sequence.length/2),sequence.length-1]) {
        await until(()=>page(`(async()=>{
          const marker=${markers}[${i}];
          marker.scrollIntoView({block:'center',inline:'nearest'});
          await new Promise(requestAnimationFrame);
          await new Promise(requestAnimationFrame);
          const {left,right,top,height}=marker.getBoundingClientRect();
          const y=top+height/2;
          return height>0 && [left+1,(left+right)/2,right-1].every(x=>document.elementFromPoint(x,y)===marker);
        })()`,true),`${mode} 的第 ${i+1} 个圆圈未完整显示`);
        if(i===0) {
          const [x,y]=await page(`(() => {
            const {left,top,width,height}=${markers}[0].getBoundingClientRect();
            return [left+width/2,top+height/2];
          })()`);
          await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
          await until(()=>page(`(${markers}[0]).parentElement.classList.contains('proof-active')`),
            `${mode} 中悬停序号未高亮对应公式`);
        }
      }
    }
  });


  await t.test('直接差式在同组结论补齐前后与求解一步确认相同的格子',async()=>{
    for(const phase of ['before','pending','after','core']) {
      await loadGame('!~!)B<PHKp1',undefined,()=>page(`(() => {
        const send=Worker.prototype.postMessage;
        Worker.prototype.postMessage=function(data,...rest) {
          if(data.kind==='shortest') {
            const receive=this.onmessage;
            this.onmessage=event=>{
              if(event.data.progress) receive.call(this,event);
              else window.completeProof=()=>{
                window.holdCompleteChain=true;
                receive.call(this,event);
              };
            };
          }
          if(data.kind==='proof-chain' && window.holdCompleteChain) {
            window.completeChain=()=>send.call(this,data,...rest);
            window.staleChain=()=>this.onmessage({data:{traces:data.conclusions.map(()=>null)}});
            return;
          }
          return send.call(this,data,...rest);
        };
      })()`));
      await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
      await until(()=>page(`window.completeProof &&
        q('proofProgress').textContent.includes('正在补齐同组结论') &&
        q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链')`),'主结论未就绪');
      const complete=phase==='after' || phase==='core';
      if(phase!=='before') {
        const tab=async()=>{
          const key={key:'Tab',code:'Tab',windowsVirtualKeyCode:9};
          await send('Input.dispatchKeyEvent',{type:'rawKeyDown',...key});
          await send('Input.dispatchKeyEvent',{type:'keyUp',...key});
        };
        await tab();
        await page(`{
          const formula=q('proof').querySelector('.proof-steps .proof-line:last-child .formula');
          [...formula.querySelectorAll('button')].find(button=>button.textContent==='C2').focus();
        }`);
        const focused=()=>page(`{
          const active=document.activeElement;
          [active.textContent,active.closest('.proof-line')?.querySelector('.equation-marker').textContent,
            active.matches(':focus-visible')];
        }`);
        assert.deepEqual(await focused(),['C2','3',true]);
        const pinnedCells="[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>cell.dataset.cell)";
        await page(`{
          const row=q('proof').querySelector('.proof-steps .proof-line:last-child');
          window.readingRow=row;
          row.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
          row.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
        }`);
        const pinned=await page(pinnedCells);
        assert.ok(pinned.length>1,'未固定整行范围');
        await page('completeProof()');
        await until(()=>page('!!window.completeChain'),'补齐后没有请求新的推导链');
        assert.equal(await page("window.readingRow===q('proof').querySelector('.proof-steps .proof-line:last-child')"),true);
        assert.deepEqual(await focused(),['C2','3',true]);
        assert.deepEqual(await page(pinnedCells),pinned);
        await tab();
        assert.deepEqual(await focused(),['C3','3',true]);
        if(phase==='core') {
          await page("q('proofCore').click();staleChain()");
          await until(()=>page(`q('proofCore').getAttribute('aria-pressed')==='true' &&
            !q('proofProgress').textContent.includes('正在补齐同组结论') &&
            q('proof').querySelector('.proof-caption')?.textContent.includes('已验证') &&
            q('proof').querySelector('.targets.safe')`),'切到核心后未应用已补齐的结论');
        } else if(complete) {
          await page('completeChain()');
          await until(()=>page(`!q('proofProgress').textContent.includes('正在补齐同组结论') &&
            q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链') &&
            q('proof').querySelector('.targets.safe')`),'同组结论未补齐');
          assert.deepEqual(await focused(),['C3','3',true]);
          await page('document.activeElement.blur()');
          assert.deepEqual(await page(pinnedCells),pinned,'等待后丢失固定的整行高亮');
        }
      }
      const rows=await page(`Array.from(q('proof').querySelectorAll('.proof-steps .proof-line'), row=>({
        formula:row.querySelector('.formula').textContent,safe:row.classList.contains('conclusion-safe'),
        mine:row.classList.contains('conclusion-mine')}))`);
      if(phase!=='core') assert.deepEqual(rows,[{formula:'C2 = 4',safe:false,mine:false},
        {formula:'C3 = 2',safe:false,mine:false},{formula:'B1:D1 − B4:C4=C2 − C3=4 − 2=2',safe:complete,mine:true}]);
      const targets=await page(`Array.from(q('board').querySelectorAll('.target-mine,.target-safe'),el=>Number(el.dataset.cell))`);
      assert.deepEqual(targets,complete?[1,3,16,17]:[1,3]);
      await page("q('apply').click()");
      await until(()=>page(`q('board').querySelector('[data-cell="1"]').getAttribute('aria-label').includes('已确认')`),
        '求解一步未落标');
      const applied=await page(`Array.from(q('board').querySelectorAll('[data-cell]'))
        .filter(el=>el.getAttribute('aria-label').includes('已确认')).map(el=>Number(el.dataset.cell))`);
      assert.deepEqual(applied,targets);
    }
  });


  for(const {target,operand,cells} of [
    {target:'结论整行',cells:[16,17]},
    {target:'结论中的 B4:C4',operand:'B4:C4',cells:[16,17]},
    {target:'整理式整行',cells:[1,3,16,17]},
    {target:'整理式中的 B4:C4',operand:'B4:C4',cells:[16,17]},
    {target:'整理式中的 B1:D1',operand:'B1:D1',cells:[1,3]},
  ]) await t.test(`线索式合并为共享域差式后保留${target}的固定高亮`,async()=>{
    await loadGame('!~!)B<PHKp1',undefined,()=>page(`(() => {
      const send=Worker.prototype.postMessage;
      let firstChain=true;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind==='shortest') {
          const receive=this.onmessage;
          this.onmessage=event=>{
            if(event.data.progress) receive.call(this,event);
            else window.completeProof=()=>receive.call(this,event);
          };
        }
        if(data.kind==='proof-chain' && firstChain) {
          firstChain=false;
          queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{
            data:{traces:data.conclusions.map(()=>null)}
          })));
          return;
        }
        return send.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
    await until(()=>page(`!!window.completeProof && q('proofProgress').textContent.includes('正在补齐同组结论') &&
      q('proof').querySelector('.proof-caption')?.textContent.includes('线索式推导') &&
      !!q('proof').querySelector('.conclusion-mine.proof-transfer')`),'线索式主结论未就绪');
    const tap=(completed=false)=>page(`(() => {
      const rows=[...q('proof').querySelectorAll('.proof-line')];
      const row=${completed || !target.startsWith('整理式')}
        ? rows.find(row=>row.matches('.conclusion-mine.proof-transfer'))
        : rows.find(row=>row.querySelector('.formula').textContent==='B1:D1−B4:C4 = 2');
      const selected=${!!operand}
        ? [...row.querySelectorAll('.formula .proof-cell')].find(button=>button.textContent===${JSON.stringify(operand)})
        : row.querySelector('.equation-marker');
      selected.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
      selected.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
    })()`);
    const preview=()=>page(`({
      cells:[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>+cell.dataset.cell),
      contours:[...q('board').querySelectorAll('.board-proof > path')].map(path=>[path.getAttribute('class'),path.getAttribute('d')])
    })`);
    await tap();
    const before=await preview();
    assert.deepEqual(before.cells,cells);
    assert.ok(before.contours.length);
    await page('completeProof()');
    await until(()=>page(`!q('proofProgress').textContent.includes('正在补齐同组结论') &&
      q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链') &&
      !!q('proof').querySelector('.conclusion-mine.conclusion-safe')`),'共享域差式未补齐');
    assert.deepEqual(await preview(),before,`${target}应保留原来固定的格子和轮廓`);
    assert.equal(await page("!!q('proof').querySelector('.conclusion-mine.conclusion-safe.proof-active')"),true);
    await page(`(() => {
      const row=q('proof').querySelector('.conclusion-mine.conclusion-safe');
      row.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
    })()`);
    assert.deepEqual((await preview()).cells,[1,3,16,17],'悬停合并行应预览完整结论');
    await page(`(() => {
      const row=q('proof').querySelector('.conclusion-mine.conclusion-safe');
      row.dispatchEvent(new PointerEvent('pointerout',{bubbles:true,pointerType:'mouse',relatedTarget:q('board')}));
    })()`);
    assert.deepEqual(await preview(),before,'移开鼠标应恢复固定的局部范围');
    await tap(true);
    assert.deepEqual((await preview()).cells,[],'再次点按应取消固定');
  });
}));
