const assert=require('node:assert/strict');
const test=require('node:test');
const {skip,withBrowser,until}=require('./harness.cjs');

test("浏览器实测（9/12）：draft-restore",{skip,timeout:150000},t=>withBrowser(t,async({t,send,page,click,loadGame})=>{

  await t.test('切回同一局面后恢复未完成推导并隔离过期结果',async()=>{
    for(const verifiedPrimary of [false,true]) {
      await loadGame('!~!\':%6Y%',undefined,()=>page(`(() => {
        const send=Worker.prototype.postMessage;
        window.afterSwitch=false;
        Worker.prototype.postMessage=function(data,...rest) {
          if(data.kind==='hint' && data.preview) return;
          if(data.kind==='shortest') {
            if(afterSwitch) {
              window.submitNewSearch=()=>send.call(this,data,...rest);
              return;
            }
            const receive=this.onmessage, held=[];
            this.onmessage=event=>{
              if(event.data.progress && (${verifiedPrimary} || event.data.progress.move.provisional)) receive.call(this,event);
              else held.push(event);
              if(!event.data.progress) window.deliverOldReplies=()=>held.forEach(event=>receive.call(this,event));
            };
          }
          return send.call(this,data,...rest);
        };
      })()`));
      await page("q('reasonMenu').click(); q('hint').click()");
      const caption="q('proof').querySelector('.proof-caption')?.textContent";
      const label=verifiedPrimary?'已验证':'最佳推导';
      const candidate=await until(()=>page(`window.deliverOldReplies && ${caption}?.includes('${label}') && ${caption}`),
        '原盘面的推导未展示');
      await page("afterSwitch=true; q('editMode').click(); q('gameMode').click()");
      await until(()=>page("q('proofPane').inert && typeof window.submitNewSearch==='function'"),'关着推导窗时没有恢复搜索');
      await page("q('reasonMenu').click(); q('hint').click()");
      const progress=await page("q('proofProgress').textContent");
      assert.match(progress,verifiedPrimary?/正在补齐同组结论/:/尚未确认最短/);
      const beforeOld=await page(`${caption}??null`);
      await page('deliverOldReplies()');
      const afterOld=await page(`${caption}??null`);
      await page('submitNewSearch()');
      const verified=await until(()=>page(`${caption}?.includes('已验证') && !q('proofProgress').textContent && ${caption}`),
        '重算未发布完整核验结果');
      assert.match(verified,/3 条线索/);
      assert.equal(afterOld,beforeOld,'迟到的结果覆盖新窗口');
      assert.equal(beforeOld,candidate,'切回时丢掉先前已显示的真实候选');
    }
  });


  await t.test('切回同一数字草稿并核对总雷数后复用已核验的推导',async()=>{
    await loadGame();
    await click('editMode');
    await page(`(() => {
      const codec=makePositionSeeds(makeMinesEngine().adj);
      q('importPosition').click();
      q('positionSeedText').value=codec.encode(codec.numbers(4,4,7,'....1....3.41...'));
      q('confirmImport').click();
    })()`);
    await until(()=>page("!q('draftProof').disabled"),'草稿推导未就绪');
    await page("q('draftProof').click()");
    const caption="q('proof').querySelector('.proof-caption')?.textContent";
    const proof=await until(()=>page(`${caption}?.includes('已验证') && !q('proofProgress').textContent && ${caption}`),
      '数字草稿未显示已验证的推导');
    await page(`(() => {
      const send=Worker.prototype.postMessage;
      window.draftSearches=0;
      Worker.prototype.postMessage=function(data,...rest) {
        if((data.kind==='shortest' || data.kind==='hint' && data.preview) && data.p.w===4 && data.p.h===4) {
          draftSearches++;
          return;
        }
        return send.call(this,data,...rest);
      };
      q('gameMode').click(); q('editMode').click();
    })()`);
    await until(()=>page("!q('draftMines').disabled && !q('draftProof').disabled"),'切回数字草稿后未恢复推导入口');
    await page("q('draftProof').click()");
    assert.equal(await page(`${caption}??null`),proof,'重新核对相同总雷数后丢失了草稿的已验证推导');
    assert.equal(await page('draftSearches'),0);
  });


  for(const quick of [false,true]) {
    await t.test(`总雷数核对完即可恢复数字草稿的${quick?'快速提示':'精确搜索'}候选`,async()=>{
      await loadGame();
      await click('editMode');
      await page(`(() => {
        const send=Worker.prototype.postMessage;
        window.returned=false;
        Worker.prototype.postMessage=function(data,...args) {
          if(returned && data.numbers && 'hasVerification' in data) {
            const receive=this.onmessage;
            this.onmessage=event=>{
              receive.call(this,event);
              if(event.data.done) window.inspectionDone=true;
            };
            window.releaseInspection=()=>send.call(this,data,...args);
            return;
          }
          if(returned && !data.kind && data.p?.w===4 && data.p.h===4 && data.visible) {
            window.releaseTotals=()=>send.call(this,data,...args);
            return;
          }
          if(data.kind==='shortest' && data.p.w===4 && data.p.h===4 && data.p.mines===7) {
            if(returned) {
              window.releaseMinimum=()=>send.call(this,data,...args);
              return;
            }
            if(${quick}) return;
            const receive=this.onmessage;
            this.onmessage=event=>{
              if(!event.data.progress?.move.provisional) return;
              window.originalCandidate=event.data.progress;
              receive.call(this,event);
            };
          }
          if(data.kind==='hint' && data.preview) {
            if(!${quick}) return;
            const receive=this.onmessage;
            this.onmessage=event=>{
              window.originalCandidate=event.data;
              receive.call(this,event);
            };
          }
          return send.call(this,data,...args);
        };
        const codec=makePositionSeeds(makeMinesEngine().adj);
        q('importPosition').click();
        q('positionSeedText').value=codec.encode(codec.numbers(4,4,7,'....1....3.41...'));
        q('confirmImport').click();
      })()`);
      await until(()=>page("!q('draftMines').disabled && q('draftMines').value==='7' && !q('draftProof').disabled"),'首次草稿候选入口无法打开');
      await page("q('draftProof').click()");
      const caption="q('proof').querySelector('.proof-caption')?.textContent";
      const candidate=await until(()=>page(`window.originalCandidate?.move && ${caption}?.includes('最佳推导') && ${caption}`),'原局面未显示真实候选');
      assert.equal(await page('!!originalCandidate.position'),!quick);
      assert.match(await page("q('proofProgress').textContent"),/尚未确认最短/);
      await page("returned=true; q('gameMode').click(); q('editMode').click()");
      await until(()=>page('window.releaseTotals'),'切回草稿后未重新核对总雷数');
      assert.equal(await page("q('draftProof').disabled"),true,'总雷数未确认时开放了推导');
      await page('releaseTotals()');
      await until(()=>page("window.releaseMinimum && window.releaseInspection && !q('draftMines').disabled && q('draftMines').value==='7'"),
        '切回草稿后没有确认总雷数并启动两项检查');
      assert.equal(await page("q('draftProof').disabled"),false,'总雷数已确认，但仍无法查看已有候选');
      await page("q('draftProof').click()");
      assert.equal(await page(caption),candidate);
      assert.match(await page("q('proofProgress').textContent"),/尚未确认最短/);
      assert.equal(await page("q('currentClues').textContent"),'—');
      await page('releaseMinimum()');
      await until(()=>page(`${caption}?.includes('最少 3 条线索') && ${caption}?.includes('已验证') && !q('proofProgress').textContent`),
        '盘面检查仍在等待时未发布正式核验结果');
      await page('releaseInspection()');
      await until(()=>page('window.inspectionDone'),'盘面检查未完成');
      assert.equal(await page("q('currentClues').textContent"),'3');
    });
  }


  await t.test('盘面检查失败后精确无解结论恢复摘要和开扩入口',async()=>{
    await loadGame();
    const seed=await page(`(() => {
      const codec=makePositionSeeds(makeMinesEngine().adj);
      return codec.encode(codec.create(3,2,'100000'));
    })()`);
    await loadGame(seed,undefined,()=>page(`(() => {
      const send=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        if('hasVerification' in data) {
          queueMicrotask(()=>this.dispatchEvent(new ErrorEvent('error')));
          return;
        }
        if(data.kind==='shortest') {
          const receive=this.onmessage;
          this.onmessage=event=>window.releaseBlockedProof=()=>receive.call(this,event);
        }
        return send.call(this,data,...rest);
      };
    })()`));
    await until(()=>page("typeof window.releaseBlockedProof==='function'"),'初步检查失败后没有启动精确核验');
    assert.equal(await page("q('currentStatus').textContent"),'正在精确验证当前线索…');
    assert.equal(await page("q('expandPosition').hidden"),true);
    await page("q('hint').click(); releaseBlockedProof()");
    await until(()=>page(`q('proof').textContent.includes('当前没有确定格') &&
      q('currentStatus').textContent==='无可解格' && !q('expandPosition').hidden`),'无可解格结论未同步到摘要或开扩入口');
  });


  await t.test('草稿开扩后关闭旧推导，重新打开时显示新盘面的证明',async()=>{
    await loadGame();
    await click('editMode');
    await page(`(() => {
      const send=Worker.prototype.postMessage;
      let firstInspection=true,firstMinimum=true;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.p?.w===3 && data.p.h===2) {
          if('hasVerification' in data && firstInspection) {
            firstInspection=false;
            queueMicrotask(()=>this.dispatchEvent(new ErrorEvent('error')));
            return;
          }
          if(data.kind==='shortest' && firstMinimum) {
            firstMinimum=false;
            queueMicrotask(()=>this.dispatchEvent(new ErrorEvent('error')));
            return;
          }
        }
        return send.call(this,data,...rest);
      };
      const codec=makePositionSeeds(makeMinesEngine().adj);
      q('importPosition').click();
      q('positionSeedText').value=codec.encode(codec.create(3,2,'100000'));
      q('confirmImport').click();
    })()`);
    await until(()=>page("q('currentStatus').textContent.includes('打开推导可重试') && !q('draftProof').disabled"),'未进入可重试状态');
    await page("q('draftProof').click()");
    await until(()=>page(`!q('proofPane').inert && q('proof').textContent.includes('当前没有确定格') &&
      !q('expandPosition').hidden && !q('expandPosition').disabled`),'重试未返回旧盘面的无确定格结论');
    await page("q('expandPosition').click()");
    await until(()=>page("q('operationText').textContent.includes('已开扩') && q('currentStatus').textContent==='有确定结论'"),'草稿没有开扩为可推理的盘面');
    assert.equal(await page("q('proofPane').inert"),true,'开扩后仍显示旧盘面的无确定格结论');
    await page("q('draftProof').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证')"),'重开推导没有显示新盘面的已验证证明');
  });


  await t.test('数字草稿的后台核验失败后可打开推导重试',async()=>{
    await loadGame();
    await click('editMode');
    await page(`(() => {
      const send=Worker.prototype.postMessage;
      window.draftProofAttempts=0;
      Worker.prototype.postMessage=function(data,...rest) {
        const receive=this.onmessage;
        if(data.numbers && 'hasVerification' in data) {
          this.onmessage=event=>receive.call(this,event.data.current ? {data:{current:{status:'budget'}}} : event);
        } else if(data.kind==='shortest' && data.p.w===4 && data.p.h===4 && data.p.mines===7) {
          if(++window.draftProofAttempts===1) {
            queueMicrotask(()=>this.dispatchEvent(new ErrorEvent('error')));
            return;
          }
          const pending=[];
          this.onmessage=event=>pending.push(event);
          window.releaseRetriedDraftProof=()=>{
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
    await until(()=>page("q('currentStatus').textContent.includes('打开推导可重试')"),'首次核验失败没有提示');
    assert.equal(await page("q('draftProof').disabled"),false,'失败提示要求打开推导，但入口不可用');
    await page("q('draftProof').click()");
    const caption="q('proof').querySelector('.proof-caption')?.textContent";
    await until(()=>page(`draftProofAttempts===2 && ${caption}?.includes('最佳推导 · 3 条线索') && q('proofProgress').textContent.includes('尚未确认最短')`),
      '重试期间未显示快速推导');
    assert.equal(await page("q('currentClues').textContent"),'—');
    await page("q('draftProof').click();q('draftProof').click()");
    await until(()=>page(`draftProofAttempts===2 && q('proofPane').classList.contains('is-open') && ${caption}?.includes('最佳推导 · 3 条线索')`),
      '核验期间关闭再打开推导应复用已显示的方案');
    await page('releaseRetriedDraftProof()');
    await until(()=>page(`${caption}?.includes('最少 3 条线索') && ${caption}?.includes('已验证') && q('currentClues').textContent==='3'`),
      '重试完成后未更新为已验证的最少线索');
  });


  await t.test('标雷切换等待数字草稿验证，矛盾确认前保留原草稿',async()=>{
    const seed='!~!8S#2!!o###6$3$F$W%V%h%{';
    await loadGame();
    await click('editMode');
    await page(`window.draftTest={Worker:window.Worker,confirm:window.confirm,prompts:0};
      window.confirm=()=>{draftTest.prompts++;return false;};
      window.Worker=class extends draftTest.Worker {
        postMessage(data,...args) {
          if(!data.numbers || !('hasVerification' in data)) return super.postMessage(data,...args);
          draftTest.pending={release:()=>super.postMessage(data,...args),fail:()=>this.dispatchEvent(new ErrorEvent('error'))};
        }
      };`);
    const mine="q('editTools').querySelector('[data-draft=mine]')";
    const digits=()=>page(`[...q('board').querySelectorAll('[data-cell]')]
      .filter(cell=>/^[0-8]$/.test(cell.textContent)).map(cell=>[cell.dataset.cell,cell.textContent])`);
    const importDraft=async seed=>{
      await page(`draftTest.pending=null;q('importPosition').click();
        q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
      await until(()=>page("!q('seedDialog').open && !!draftTest.pending"),'数字草稿未进入验证');
    };
    try {
      await importDraft(seed);
      const opening=await digits();
      assert.equal(opening.length,9);
      await page(`${mine}.click()`);
      assert.equal(await page('draftTest.prompts'),0);
      assert.equal(await page(`${mine}.disabled`),true);
      assert.deepEqual(await digits(),opening);
      await page('draftTest.pending.fail()');
      await until(()=>page("q('verificationStatus').textContent==='未能证实无猜可解'"),'未收到整局验证错误');
      assert.equal(await page("q('playPosition').disabled"),true);
      await page(`${mine}.click()`);
      assert.equal(await page('draftTest.prompts'),0);
      assert.deepEqual(await digits(),opening);

      await importDraft(seed);
      await page('draftTest.pending.release()');
      await until(()=>page(`!${mine}.disabled && !q('playPosition').disabled`),'验证通过后未恢复标雷按钮');
      await page(`${mine}.click()`);
      await until(()=>page("!q('mineTools').hidden"),'验证通过后未切到标雷');
      assert.deepEqual(await digits(),opening);
      assert.equal(await page('draftTest.prompts'),0);

      const numericSeed=(mines,digits)=>page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        return codec.encode(codec.numbers(3,1,${mines},${JSON.stringify(digits)}));
      })()`);
      await importDraft(await numericSeed(1,'...'));
      await page(`${mine}.click()`);
      assert.equal(await page("q('numberTools').hidden"),false);
      assert.equal(await page("q('totalMines').textContent"),'1 雷');
      await page('draftTest.pending.release()');
      await until(()=>page(`!${mine}.disabled`),'总雷数草稿未完成验证');
      await page(`${mine}.click()`);
      assert.equal(await page("q('board').querySelectorAll('.edit-mine').length"),1);

      const invalid=await numericSeed(0,'2..');
      await page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(invalid)};q('confirmImport').click()`);
      await until(()=>page(`!q('seedDialog').open && q('reasonStatus').dataset.state==='invalid-digits' && !${mine}.disabled`),
        '未收到数字矛盾结果');
      await page(`${mine}.click()`);
      assert.equal(await page('draftTest.prompts'),1);
      assert.deepEqual(await digits(),[['0','2']]);
    } finally {
      await page('window.Worker=draftTest.Worker;window.confirm=draftTest.confirm;delete window.draftTest');
    }
  });
}));
