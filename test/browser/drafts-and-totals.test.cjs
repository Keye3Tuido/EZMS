const assert=require('node:assert/strict');
const test=require('node:test');
const {skip,withBrowser,until}=require('./harness.cjs');

test("浏览器实测（8/12）：drafts-and-totals",{skip,timeout:150000},t=>withBrowser(t,async({t,send,page,watchAudio,click,loadGame})=>{

  await t.test('关闭导出窗口后，迟到的复制结果不影响种子导入',async()=>{
    for(const finishCopy of ['resolve','reject']) {
      await loadGame();
      await page(`(() => {
        window.copyProbe={fallbacks:0};
        Object.defineProperty(navigator,'clipboard',{value:{
          writeText:()=>new Promise((resolve,reject)=>Object.assign(copyProbe,{resolve,reject}))
        }});
        document.execCommand=()=>{copyProbe.fallbacks++;return true;};
        q('exportPosition').click();
        q('copyPosition').click();
      })()`);
      assert.equal(await page('typeof copyProbe.resolve'), 'function');
      await page('copyProbe.resolve()');
      await until(()=>page("q('seedFeedback').textContent==='已复制。'"),'当前导出窗口没有报告复制成功');
      await page("q('copyPosition').click();q('closeSeedDialog').click()");
      await until(()=>page("!q('seedDialog').open"),'导出窗口未关闭');
      await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        const post=Worker.prototype.postMessage;
        Worker.prototype.postMessage=function(data,...args) {
          if(data.kind!=='classify') return post.call(this,data,...args);
          Worker.prototype.postMessage=post;
          window.resumeImportCheck=()=>post.call(this,data,...args);
        };
        q('importPosition').click();
        const box=q('positionSeedText');
        box.value=codec.encode(codec.numbers(3,1,1,'1..',[],[[1,1,0]]));
        box.setSelectionRange(1,1);
        q('confirmImport').click();
        q('closeSeedDialog').focus();
      })()`);
      await until(()=>page("typeof resumeImportCheck==='function'"),'红标核验未开始');
      await page(`copyProbe.${finishCopy}()`);
      assert.deepEqual(await page("[q('seedFeedback').textContent,copyProbe.fallbacks,document.activeElement.id,q('positionSeedText').selectionEnd]"),
        ['正在核对局面，关闭窗口可取消。',0,'closeSeedDialog',1],`迟到的复制 ${finishCopy} 干扰了导入`);
      await page('resumeImportCheck()');
      await until(()=>page("q('seedFeedback').textContent.includes('B1 的红斜杠与公开线索冲突')"),'无效种子没有报告红标冲突');
    }
  });


  await t.test('数字草稿实时更新精确总雷数并保留有效选择',async()=>{
    await loadGame();
    await click('editMode');
    const seed=await page(`(() => {
      const codec=makePositionSeeds(makeMinesEngine().adj);
      return codec.encode(codec.numbers(4,4,4,'.....3.21..2.11.'));
    })()`);
    await page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
    const options=()=>page(`[...q('draftMines').options].map(o=>o.value).filter(Boolean)`);
    await until(async()=> (await options()).join(',')==='3,5,6','离散的总雷数未显示');
    assert.equal(await page("q('draftMines').value"),'');
    assert.equal(await page("q('totalMines').textContent"),'— 雷');
    assert.equal(await page("q('playPosition').disabled"),true);
    await page(`q('draftMines').value='5';q('draftMines').dispatchEvent(new Event('change'))`);
    assert.equal(await page("q('totalMines').textContent"),'5 雷');
    await page(`q('digitPalette').querySelector('[data-digit="-1"]').click();
      q('board').querySelector('[data-cell="5"]').click()`);
    await until(async()=> (await options()).length>3,'盖回数字后没有更新总雷数');
    assert.equal(await page("q('draftMines').value"),'5');
    await page(`q('editWidth').value=3;q('editHeight').value=1;q('blankPosition').click()`);
    await until(async()=> (await options()).join(',')==='0,1,2,3','空白草稿未提供所有总雷数');
    await page(`q('digitPalette').querySelector('[data-digit="2"]').click();q('board').querySelector('[data-cell="1"]').click()`);
    await until(()=>page("q('draftMines').value==='2' && q('totalMines').textContent==='2 雷'"),'唯一总雷数未自动选中');
  });


  await t.test('大幅数字草稿在可无猜的总雷数下通过验证并可载入游戏',async()=>{
    const seed='!~!o%n&>U-!%}*J+.+@,!,w-?.O.s/@/f0-0A0S0f0v1=1a242Y3j405!5b5t6V;+?V@:@LA.B&BKC[D!DLDrE9EME`ErF%FIFmG@GfHvI<J.JnK#KcP7TcUFUXV:W2WWXhY.YXY~~ZEZYZlZ~~[1[U[y]L]r_%_H`:`za/aofDkZ';
    await loadGame();
    await click('editMode');
    await page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
    await until(()=>page("q('draftMines').value==='511' && q('currentStatus').textContent.includes('有确定结论')"),
      '未能分析原设总雷数下的开局');
    await page(`q('draftMines').value='148';q('draftMines').dispatchEvent(new Event('change'))`);
    await until(()=>page("q('verificationStatus').textContent==='可行雷图的无猜验证通过' && !q('playPosition').disabled"),
      '148 雷的数字草稿未通过验证');
    await page("q('playPosition').click()");
    await until(()=>page("q('gameMode').getAttribute('aria-pressed')==='true' && q('verificationStatus').textContent==='无猜验证通过'"),
      '148 雷的游戏局面未通过验证');
    await page("q('hint').click()");
    await until(()=>page("q('proof').textContent.includes('由当前全部公开条件确定') && !q('apply').disabled"),
      '推导没有显示公开约束给出的结论');
    assert.equal(await page("q('currentClues').textContent"),'—');
    assert.equal(await page(`(() => {
      const token=q('proof').querySelector('.proof-top .targets.safe button');
      window.hoverSafetyGroup=token;
      token.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
      return q('board').querySelectorAll('.proof-preview').length<467;
    })()`),true,'大区域在单次悬停事件内全部重绘');
    await until(()=>page("q('board').querySelectorAll('.proof-preview').length===467"),'未绘制完整安全区');
    await page(`hoverSafetyGroup.dispatchEvent(new PointerEvent('pointerout',{
      bubbles:true,pointerType:'mouse',relatedTarget:q('proof'),
    }))`);
    await until(()=>page("!q('board').querySelector('.proof-preview') && !q('board').querySelector('.board-proof path')"),
      '离开大区域后残留高亮');
    assert.equal(await page(`(async()=>{
      hoverSafetyGroup.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
      hoverSafetyGroup.dispatchEvent(new PointerEvent('pointerout',{
        bubbles:true,pointerType:'mouse',relatedTarget:q('proof'),
      }));
      for(let frame=0;frame<3;frame++) await new Promise(requestAnimationFrame);
      return !q('board').querySelector('.proof-preview,.board-proof path');
    })()`,true),true,'快速移开时绘制了已退出的区域');
    await page("q('apply').click()");
    await until(()=>page(`q('board').querySelector('[data-cell="0"]').ariaLabel.includes('已确认安全')`),
      '求解一步没有确认公开线索确定的安全格');
    // The 35-clue candidate can arrive before the first click and only stage the 467 safe cells.
    const roundComplete="q('roundProgress').hasAttribute('data-complete')";
    if(!await page(roundComplete)) {
      await until(()=>page("!q('apply').disabled"),'求解一步未恢复可用');
      await page("q('apply').click()");
      await until(()=>page(roundComplete),'求解一步没有补齐首轮标记');
    }
    await until(()=>page("!q('apply').disabled"),'标齐后求解一步仍不可用');
    await page("q('apply').click()");
    await until(()=>page("q('operationText').textContent.includes('本轮已打开') && !q('solve').disabled"),
      '标齐后求解一步没有提交首轮');
    await page("q('solve').click()");
    await until(()=>page("q('operationText').textContent.includes('所有安全格已打开')"),
      '自动求解接手已有进度后没有按整轮确认并通关');

    await page("q('restart').click()");
    await until(()=>page("q('operationText').textContent.includes('已恢复原始开局') && !q('solve').disabled"),
      '没有恢复原局面');
    await page(`(() => {
      const progress=q('roundProgress');
      const pause=new MutationObserver(()=>{
        if(!progress.hasAttribute('data-complete') || q('solve').textContent!=='停止求解') return;
        pause.disconnect();
        q('solve').click();
      });
      pause.observe(progress,{attributes:true,attributeFilter:['data-complete']});
      q('solve').click();
    })()`);
    await until(()=>page("q('operationText').textContent==='已停止自动求解。' && q('roundProgress').hasAttribute('data-complete')"),
      '自动求解没有在首轮已确认时暂停');
    await page("q('solve').click()");
    await until(()=>page("q('operationText').textContent.includes('所有安全格已打开')"),
      '恢复自动求解后没有按整轮确认并通关');

    await page("q('restart').click()");
    await until(()=>page("q('operationText').textContent.includes('已恢复原始开局') && !q('answers').disabled"),
      '没有恢复原局面供手动确认');
    await page("q('answers').click()");
    await until(()=>page("q('board').querySelectorAll('.target-safe,.target-mine').length===505"),
      '未显示首轮全部确定格');
    await page(`(async()=>{
      const targets=[...q('board').querySelectorAll('.target-safe,.target-mine')]
        .map(cell=>({cell,mine:cell.classList.contains('target-mine')}));
      q('answers').click();
      for(const {cell,mine} of targets) {
        if(mine) cell.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}));
        else cell.click();
        await Promise.resolve();
      }
    })()`,true);
    await until(()=>page("q('roundProgress').hasAttribute('data-complete') && !q('commitMarks').disabled"),
      '直接标记棋盘未完成首轮确认');
    await watchAudio();
    await page("q('commitMarks').click()");
    await until(()=>page("q('operationText').textContent.includes('本轮已打开') && !q('solve').disabled"),
      '手动提交首轮未开格');
    assert.deepEqual(await page('pitches'),[478,690,310,940],'提交只播放开格和插旗组合音');
    await page("q('solve').click()");
    await until(()=>page("q('operationText').textContent.includes('所有安全格已打开')"),
      '直接标记并提交首轮后，自动求解没有按整轮确认并通关');
    assert.deepEqual(await page('pitches.slice(-4)'),[523,659,784,1047],'实际通关播放独立旋律');

    await page("q('restart').click()");
    await until(()=>page("q('currentStatus').textContent.includes('正在验证最少线索') && q('proofPane').inert"),
      '未自动开始后台验证最少线索');
    assert.equal(await page(`(async()=>{
      const deadline=performance.now()+350;
      let frames=0;
      while(performance.now()<deadline) {
        await new Promise(requestAnimationFrame);
        frames++;
        if(q('board').getAttribute('aria-busy')!=='false' || q('reasonMenu').disabled || q('editMode').disabled) return false;
      }
      q('reasonMenu').click();
      return frames>=5 && !q('reasonFlower').inert && q('currentClues').textContent==='—';
    })()`,true),true,'后台搜索期间页面未持续响应');
    await until(()=>page("q('proofPane').inert && q('currentClues').textContent==='35' && q('currentStatus').textContent==='有确定结论'"),
      '关闭推导时后台未自动给出 35 条最少线索',30000);
    await page("q('hint').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最少 35 条线索')"),
      '重新打开推导未直接复用已验证的证明');

    await page("q('restart').click()");
    await until(()=>page("q('currentStatus').textContent.includes('正在验证最少线索') && q('proofPane').inert"),
      '未开始新一轮验证');
    await send('Emulation.setCPUThrottlingRate',{rate:4});
    try {
      await page(`(() => {
        window.proofPerformance={started:performance.now(),frames:0,longTasks:[]};
        const measure=proofPerformance;
        measure.observer=new PerformanceObserver(list=>measure.longTasks.push(...list.getEntries()
          .filter(task=>task.startTime>=measure.started).map(task=>task.duration)));
        measure.observer.observe({type:'longtask'});
        function sample() {
          if(measure.done) return;
          measure.frames++;
          if(q('board').getAttribute('aria-busy')!=='false' || q('reasonMenu').disabled) measure.locked=true;
          requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
        q('hint').click();
      })()`);
      const caption="q('proof').querySelector('.proof-caption')?.textContent";
      await until(()=>page(`${caption}?.includes('最佳推导') && q('proofProgress').textContent.includes('尚未确认最短')`),
        '四倍 CPU 降速时未显示候选',12000);
      await until(()=>page(`${caption}?.includes('最少 35 条线索') && ${caption}?.includes('1 步')`),
        '四倍 CPU 降速时未显示已核验的 35 条线索、1 步',35000);
      await page("q('proofChain').click()");
      await until(()=>page(`${caption}?.includes('最少 35 条线索') && ${caption}?.includes('共享域推导链')`),
        '四倍 CPU 降速时推导链未呈现同一份已验证的证明',10000);
      const {frames,locked,longTasks}=await page(`(async()=>{
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        const measure=proofPerformance;
        measure.done=true;
        measure.observer.disconnect();
        return {frames:measure.frames,locked:!!measure.locked,longTasks:measure.longTasks};
      })()`,true);
      assert.ok(frames>10 && !locked,'后台推导时棋盘未保持响应');
      assert.ok(longTasks.every(duration=>duration<95),`后台推导出现长任务 ${JSON.stringify(longTasks)} ms`);
    } finally {
      await send('Emulation.setCPUThrottlingRate',{rate:1});
    }
  });


  await t.test('总雷数计算超出预算仍可原样导出数字草稿',async()=>{
    await loadGame();
    await click('editMode');
    const seed=await page(`(() => {
      const {adj,random}=makeMinesBoard(), codec=makePositionSeeds(adj);
      const ns=adj(60,60), r=random(432), bombs=ns.map(()=>r(100)<22);
      const digits=ns.map((row,i)=>!bombs[i] && r(100)<30?row.filter(v=>bombs[v]).length:'.').join('');
      return codec.encode(codec.numbers(60,60,bombs.filter(Boolean).length,digits));
    })()`);
    await page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
    await until(()=>page("!q('seedDialog').open && q('reasonStatus').dataset.state==='total-budget'"),'未复现总雷数预算耗尽');
    assert.equal(await page("q('playPosition').disabled"),true);
    assert.equal(await page("q('exportPosition').disabled"),false);
    await page("q('exportPosition').click()");
    assert.equal(await page("q('positionSeedText').value"),seed);
  });


  await t.test('数字草稿可在整局验证返回前查看当前推导',async()=>{
    await loadGame();
    await click('editMode');
    await page(`(() => {
      const send=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.numbers && 'hasVerification' in data) {
          const receive=this.onmessage;
          const pending=[];
          this.onmessage=event=>{
            if('witness' in event.data || pending.length) pending.push(event);
            else receive.call(this,event);
          };
          window.releaseDraftReport=()=>{
            this.onmessage=receive;
            for(const event of pending) receive.call(this,event);
          };
        }
        return send.call(this,data,...rest);
      };
      const codec=makePositionSeeds(makeMinesEngine().adj);
      q('importPosition').click();
      q('positionSeedText').value=codec.encode(codec.numbers(6,1,1,'0.....'));
      q('confirmImport').click();
    })()`);
    await until(()=>page("!!window.releaseDraftReport && !q('draftProof').disabled"),
      '可推导的数字草稿被整局验证阻塞');
    const switchToMines="q('editTools').querySelector('[data-draft=mine]')";
    assert.equal(await page(`${switchToMines}.disabled && q('playPosition').disabled`),true);
    await page("q('draftProof').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证')"),
      '未显示当前局面的最短证明');
    await page('releaseDraftReport()');
    await until(()=>page(`!${switchToMines}.disabled && !q('playPosition').disabled`),
      '取得可用雷图后未恢复载入与标雷');
  });


  await t.test('快速检查超限时数字草稿可先查看后台候选',async()=>{
    await loadGame();
    await click('editMode');
    await page(`(() => {
      const send=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        const receive=this.onmessage;
        if(data.numbers && 'hasVerification' in data) {
          this.onmessage=event=>receive.call(this,event.data.current ? {data:{current:{status:'budget'}}} : event);
        } else if(data.kind==='shortest') {
          const pending=[];
          this.onmessage=event=>{
            pending.push(event);
            if(event.data.progress?.move.provisional) window.draftCandidateReady=true;
          };
          window.releaseDraftCandidate=()=>receive.call(this,pending.shift());
          window.releaseDraftProof=()=>{
            this.onmessage=receive;
            for(const event of pending) receive.call(this,event);
          };
        }
        return send.call(this,data,...rest);
      };
      const codec=makePositionSeeds(makeMinesEngine().adj);
      q('importPosition').click();
      q('positionSeedText').value=codec.encode(codec.numbers(4,4,7,'....1....3.41...'));
      q('confirmImport').click();
    })()`);
    await until(()=>page("window.draftCandidateReady && q('reasonStatus').dataset.state==='budget'"),'快速检查和候选未就绪');
    assert.equal(await page("q('draftProof').disabled"),true);
    await page('releaseDraftCandidate()');
    assert.equal(await page("q('draftProof').disabled"),false,'找到候选后应该立即可以打开推导');
    assert.equal(await page("q('currentClues').textContent"),'—');
    await page("q('draftProof').click()");
    const caption="q('proof').querySelector('.proof-caption')?.textContent";
    await until(()=>page(`${caption}?.includes('最佳推导 · 3 条线索') && q('proofProgress').textContent.includes('尚未确认最短')`),
      '未显示等待核验的后台候选');
    await page('releaseDraftProof()');
    await until(()=>page(`${caption}?.includes('最少 3 条线索') && ${caption}?.includes('已验证') && q('currentClues').textContent==='3'`),
      '最短性核验完成后未更新草稿的推导和摘要');
  });


  await t.test('数字草稿的初步盘面检查失败后自动验证最少线索',async()=>{
    await loadGame();
    await click('editMode');
    await page(`(() => {
      const send=Worker.prototype.postMessage;
      window.inspectionFailures=0;
      window.shortestAttempts=0;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.numbers && 'hasVerification' in data && ++inspectionFailures===1) {
          queueMicrotask(()=>this.dispatchEvent(new MessageEvent('messageerror')));
          return;
        }
        if(data.kind==='shortest' && data.p.w===4 && data.p.h===4 && data.p.mines===7) shortestAttempts++;
        return send.call(this,data,...rest);
      };
      const codec=makePositionSeeds(makeMinesEngine().adj);
      q('importPosition').click();
      q('positionSeedText').value=codec.encode(codec.numbers(4,4,7,'....1....3.41...'));
      q('confirmImport').click();
    })()`);
    await until(()=>page(`inspectionFailures===1 && shortestAttempts===1 && !q('draftProof').disabled &&
      q('currentClues').textContent==='3' && q('proofPane').inert`),'盘面检查失败后没有自动核验并恢复草稿推导');
    await page("q('draftProof').click()");
    await until(()=>page(`q('proof').querySelector('.proof-caption')?.textContent.includes('最少 3 条线索') &&
      q('proof').querySelector('.proof-caption')?.textContent.includes('已验证')`),'未复用后台已核验的推导');
    assert.equal(await page('shortestAttempts'),1);
  });


  await t.test('回到游戏后恢复后台最少线索核验，即使开局检查尚未完成',async()=>{
    await loadGame('!~!\':%6Y%',undefined,()=>page(`(() => {
      const send=Worker.prototype.postMessage;
      window.inspections=[];
      window.minimumAttempts=0;
      Worker.prototype.postMessage=function(data,...rest) {
        if('hasVerification' in data) {
          inspections.push({hasCurrent:data.hasCurrent,needsOpening:!!data.original});
          if(inspections.length===1) {
            queueMicrotask(()=>this.dispatchEvent(new ErrorEvent('error')));
            return;
          }
          const receive=this.onmessage;
          this.onmessage=event=>{
            receive.call(this,event);
            if(event.data.openingVerification) window.openingCheckFinished=true;
          };
          window.resumeOpeningCheck=()=>send.call(this,data,...rest);
          return;
        }
        if(data.kind==='shortest' && ++minimumAttempts===1) {
          this.onmessage=({data})=>{
            if(!data.progress) window.firstMinimumReady=true;
          };
        }
        return send.call(this,data,...rest);
      };
    })()`));
    await until(()=>page('window.firstMinimumReady'),'初步检查失败后没有启动精确核验');
    assert.equal(await page("q('currentStatus').textContent"),'正在精确验证当前线索…');
    await page("q('editMode').click(); q('gameMode').click()");
    await until(()=>page("q('gameMode').getAttribute('aria-pressed')==='true' && inspections.length===2"),'返回后没有恢复开局检查');
    assert.deepEqual(await page('inspections[1]'),{hasCurrent:true,needsOpening:true});
    await until(()=>page(`minimumAttempts===2 && q('proofPane').inert && q('currentClues').textContent==='3' &&
      q('currentStatus').textContent==='有确定结论'`),'切回游戏后，后台精确核验没有恢复并更新棋盘摘要');
    await page('resumeOpeningCheck()');
    await until(()=>page('window.openingCheckFinished'),'独立的开局检查未完成');
    assert.equal(await page("q('currentClues').textContent"),'3');
  });


  await t.test('切回同一局面后先显示已核验的推导',async()=>{
    await loadGame('!~!\':%6Y%',undefined,()=>page(`(() => {
      const send=Worker.prototype.postMessage;
      window.holdProofJobs=false;
      window.requestsAfterReturn=[];
      Worker.prototype.postMessage=function(data,...rest) {
        if(holdProofJobs && (data.kind==='shortest' || data.kind==='hint' && data.preview)) {
          requestsAfterReturn.push(data.kind);
          return;
        }
        return send.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click(); q('hint').click()");
    const caption="q('proof').querySelector('.proof-caption')?.textContent";
    const proof=await until(()=>page(`${caption}?.includes('已验证') && !q('proofProgress').textContent && ${caption}`),'第一次未得到完整核验的推导');
    assert.match(proof,/3 条线索/);
    await page("holdProofJobs=true; q('editMode').click(); q('gameMode').click(); q('reasonMenu').click(); q('hint').click()");
    assert.equal(await page("q('proofPane').inert"),false);
    const state=await page(`({caption:${caption}??null,progress:q('proofProgress').textContent,summary:q('currentClues').textContent,requests:requestsAfterReturn})`);
    assert.equal(state.summary,'3');
    assert.equal(state.caption,proof,JSON.stringify(state));
    assert.deepEqual(state.requests,[],'已核验的推导不应触发重新搜索');
    await page("q('apply').click()");
    await until(()=>page("q('roundProgress').value>0"),'已验证的推导没有正确落标');
    assert.notEqual(await page(`${caption}??null`),proof,'落标后仍显示原盘面的推导');
    await page("q('editMode').click(); q('gameMode').click(); q('reasonMenu').click(); q('hint').click()");
    assert.notEqual(await page(`${caption}??null`),proof,'重新挂载改变后的盘面恢复了过时的推导');
  });
}));
