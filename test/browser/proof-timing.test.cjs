const assert=require('node:assert/strict');
const test=require('node:test');
const {skip,withBrowser,until}=require('./harness.cjs');

test("浏览器实测（5/12）：proof-timing",{skip,timeout:150000},t=>withBrowser(t,async({t,send,page,click,loadGame,touch})=>{

  await t.test('普通提示没有结论时等待面板候选并应用 D3',async()=>{
    await loadGame("!~!7_#*)s|4.)u4J(l>zce.F'",undefined,()=>page(`(() => {
      const send=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        const receive=this.onmessage;
        if(data.kind==='shortest' && !window.minimumStarted) {
          window.minimumStarted=true;
          this.onmessage=()=>{};
        }
        if(data.kind==='hint') this.onmessage=event=>{
          if(data.preview) window.releaseCandidate=()=>receive.call(this,event);
          else {
            window.ordinaryStatus=event.data.status;
            receive.call(this,event);
          }
        };
        return send.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click()");
    await until(()=>page("window.minimumStarted && !!window.releaseCandidate && !!q('proof').querySelector('.proof-pending')"),'未建立面板等待状态');
    await page("q('apply').click()");
    await until(()=>page("!!window.ordinaryStatus && q('board').getAttribute('aria-busy')==='false'"),'普通提示未返回');
    assert.equal(await page('window.ordinaryStatus'),'minimum-unavailable');
    assert.equal(await page("q('roundProgress').value"),0);
    await page('releaseCandidate()');
    await until(()=>page("q('roundProgress').value>0 && !q('apply').disabled"),'普通提示未给出结论后丢掉了本次点击');
    const confirmed=await page("[...q('board').querySelectorAll('[data-cell]')].filter(el=>el.ariaLabel.includes('已确认')).map(el=>Number(el.dataset.cell))");
    assert.deepEqual(confirmed,[19]);
  });


  await t.test('停止自动求解立即解锁手动按钮，迟到核验不会应用旧请求',async()=>{
    for(const retry of [false,true]) {
      await loadGame('!~!\':%6Y%',undefined,()=>page(`(() => {
        const send=Worker.prototype.postMessage;
        window.minimumRequests=0;
        Worker.prototype.postMessage=function(data,...rest) {
          const receive=this.onmessage;
          if(data.kind==='shortest' && ++window.minimumRequests===1) {
            this.onmessage=event=>{
              if(!event.data.progress) window.releaseMinimum=()=>{
                this.onmessage=receive;
                receive.call(this,event);
              };
            };
          }
          return send.call(this,data,...rest);
        };
      })()`));
      await page("q('reasonMenu').click();q('apply').click()");
      await until(()=>page("!!window.releaseMinimum && q('apply').disabled && !q('solve').disabled"),'手动求解未进入等待');
      assert.deepEqual(await page(`(() => {
        q('solve').click();
        const started=q('solve').textContent.includes('停止求解');
        q('solve').click();
        return {started,label:q('solve').textContent.trim(),disabled:q('apply').disabled};
      })()`),{started:true,label:'自动求解',disabled:false});
      assert.equal(await page("q('roundProgress').value"),0);
      if(retry) await page("q('apply').click()");
      if(retry) assert.equal(await page("q('apply').disabled"),true,'新的求解未接手等待');
      assert.equal(await page('window.minimumRequests'),1,'同一盘面应复用原核验');
      await page('releaseMinimum()');
      if(retry) await until(()=>page("q('roundProgress').value===3 && !q('apply').disabled"),'新点击未应用核验结果');
      else {
        await page('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',true);
        assert.equal(await page("q('roundProgress').value"),0,'已取消的手动求解错误落标');
      }
    }
  });


  await t.test('大盘准备核心公式时切到推导链，保留旧结论直到新链就绪',async()=>{
    const seed="!~!y$T&7+`[jEMZjxD|./!Vp]}9{YV),tvNy./='Sb@j%D;9ZTC~~:l+PrZzO>kBdZ.^n=VOK=xRdQ8]PIm,SfE^f?)&%*-m%j-G)R|28u0:7^_;y(CWuJTO*X;Ci_zo*udbwpmkZ";
    await loadGame(seed,undefined,()=>page(`(() => {
      const frame=requestAnimationFrame;
      window.requestAnimationFrame=callback=>{
        if(window.holdProofFrame && callback.name==='frame') {
          window.deliverProofFrame=()=>{
            window.holdProofFrame=false;
            callback(performance.now());
          };
          return;
        }
        return frame(callback);
      };
      const post=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        const receive=this.onmessage;
        if('hasVerification' in data) this.onmessage=event=>{
          if(!event.data.current) receive.call(this,event);
        };
        if(data.kind==='shortest') this.onmessage=event=>{
          if(!event.data.progress) window.deliverFinalProof=()=>receive.call(this,event);
        };
        if(data.kind==='proof-chain') this.onmessage=event=>{
          window.deliverChainProof=()=>receive.call(this,event);
        };
        return post.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click()");
    const caption="q('proof').querySelector('.proof-caption')?.textContent";
    const snapshot=()=>page(`({formula:q('proofContent').textContent,clues:q('currentClues').textContent,
      targets:[...q('board').querySelectorAll('.target-safe,.target-mine')].map(cell=>cell.dataset.cell)})`);
    await until(()=>page(`window.deliverFinalProof && ${caption}?.includes('最佳推导')`),'未显示大盘候选公式');
    const before=await snapshot();
    await page('window.holdProofFrame=true;deliverFinalProof()');
    await until(()=>page("typeof deliverProofFrame==='function'"),'正式核心公式未开始分帧准备');
    await page("q('proofChain').click();deliverProofFrame()");
    await until(()=>page("typeof deliverChainProof==='function'"),'切换到共享域模式后未开始准备推导链');
    assert.deepEqual(await snapshot(),before,'新共享域公式就绪前仍应显示上一份推导、应用格和摘要');
    await page('deliverChainProof()');
    await until(()=>page(`${caption}?.includes('共享域推导链 · 已验证') && !!q('proof').querySelector('.proof-transfer')`),
      '新共享域公式和结论未一起显示');
  });


  await t.test('较晚的盘面检查保留已核验的共享域公式和线索数',async()=>{
    await loadGame('!~!+J:eVyiz!}',undefined,()=>page(`(() => {
      const post=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        const receive=this.onmessage;
        if('hasVerification' in data) this.onmessage=event=>{
          if(event.data.current) {
            // Simulate an inspection that completes late after reaching its analysis budget.
            const current={...event.data.current,clues:undefined,partial:true};
            window.deliverInspection=()=>receive.call(this,{data:{current}});
          } else if(event.data.verification) window.deliverWhole=()=>receive.call(this,event);
          else if(event.data.done) window.deliverInspectionDone=()=>receive.call(this,event);
          else receive.call(this,event);
        };
        return post.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
    const caption="q('proof').querySelector('.proof-caption')?.textContent";
    const snapshot=()=>page(`({caption:${caption},formula:q('proofContent').textContent,clues:q('currentClues').textContent,
      status:q('currentStatus').textContent,safe:q('currentSafe').textContent,mines:q('currentMines').textContent,
      targets:[...q('proof').querySelectorAll('.proof-top .proof-cell')].map(cell=>cell.textContent),applyDisabled:q('apply').disabled})`);
    await until(()=>page(`typeof deliverInspectionDone==='function' && typeof deliverWhole==='function' && typeof deliverInspection==='function' &&
      ${caption}?.includes('共享域推导链') && ${caption}?.includes('已验证') && !q('proofProgress').textContent.includes('正在补齐') &&
      q('currentClues').textContent==='6'`),
      '未等到共享域证明或延迟的盘面检查');
    await page(`(() => {
      const term=q('proof').querySelector('.proof-transfer .proof-cell');
      term.dispatchEvent(new PointerEvent('pointerdown',{pointerType:'touch',bubbles:true}));
      term.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
    })()`);
    const highlighted="[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>cell.dataset.cell)";
    const pinned=await page(highlighted);
    assert.ok(pinned.length);
    const checked=await snapshot();
    await page('deliverInspection()');
    assert.deepEqual(await snapshot(),checked,'已经显示的推导、摘要和应用状态应保持一致');
    await page('deliverWhole();deliverInspectionDone()');
    assert.notEqual(await page("q('verificationStatus').textContent"),'正在验证无猜通关…');
    assert.deepEqual(await snapshot(),checked);
    assert.deepEqual(await page(highlighted),pinned);
  });


  await t.test('无确定格的精确结论与摘要同时显示，无需等待盘面初查',async()=>{
    await loadGame('!~!&6#$^',undefined,()=>page(`(() => {
      const post=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        const receive=this.onmessage;
        if('hasVerification' in data) {
          const held=[];
          window.deliverBlockedInspection=()=>held.forEach(event=>receive.call(this,event));
          this.onmessage=event=>held.push(event);
        }
        return post.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click()");
    await until(()=>page(`q('proof').textContent.includes('当前没有确定格') && typeof deliverBlockedInspection==='function'`),
      '未等到精确无解结论或延迟的初查');
    assert.equal(await page("q('currentStatus').textContent"),'无可解格');
    assert.equal(await page("q('expandPosition').hidden"),false);
    await page('deliverBlockedInspection()');
  });


  await t.test('新结论的共享域链仍在后台计算时继续展示当前结论和推导',async()=>{
    await loadGame('!~!+J:eVyiz!}',undefined,()=>page(`(() => {
      const send=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind==='shortest') {
          const receive=this.onmessage;
          this.onmessage=event=>{
            if(!event.data.progress) window.releaseVerified=()=>{
              window.holdVerifiedChain=true;
              receive.call(this,event);
            };
          };
        } else if(data.kind==='proof-chain' && window.holdVerifiedChain) {
          window.releaseVerifiedChain=()=>send.call(this,data,...rest);
          return;
        }
        return send.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
    const panel="q('proofContent')";
    const snapshot=()=>page(`({
      targets:${panel}.querySelector('.proof-top')?.textContent,
      steps:[...${panel}.querySelectorAll('.formula')].map(row=>row.textContent),
      board:[...q('board').querySelectorAll('.target-safe,.target-mine')].map(cell=>cell.dataset.cell)
    })`);
    await until(()=>page(`window.releaseVerified && ${panel}.querySelector('.proof-top .targets') &&
      ${panel}.querySelector('.formula') && q('proofProgress').textContent.includes('尚未确认最短')`),
    '当前结论与推导未在后台核验期间显示');
    const before=await snapshot();
    assert.ok(before.board.length);
    await page(`window.previousProofCard=${panel}.querySelector('.proof-card'); releaseVerified()`);
    await until(()=>page("typeof releaseVerifiedChain==='function'"),'后台没有准备新结论的推导链');
    assert.equal(await page(`${panel}.contains(previousProofCard)`),true,'新链未就绪时替换了当前推导');
    assert.deepEqual(await snapshot(),before,'新链未就绪时结论、公式和棋盘高亮应保持一致');
    await page('releaseVerifiedChain()');
    await until(()=>page(`!${panel}.contains(previousProofCard) &&
      ${panel}.querySelector('.proof-caption')?.textContent.includes('已验证') &&
      !${panel}.querySelector('.proof-chain-status')`),'新结论和推导链未同时显示');
    const after=await snapshot();
    assert.ok(after.targets && after.steps.length && after.board.length);
    assert.notDeepEqual(after.steps,before.steps);
  });


  await t.test('大棋盘同步显示结论和目标高亮，关窗同帧清除',async()=>{
    await loadGame('!~!)w%!!#!$',undefined,()=>page(`(() => {
      const post=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind==='hint' && data.preview) return;
        if(data.kind==='shortest') {
          const receive=this.onmessage;
          this.onmessage=event=>{if(!event.data.progress) window.releaseExact=()=>receive.call(this,event);};
        }
        return post.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
    await until(()=>page("typeof releaseExact==='function'"),'未取到精确证明');
    const shown=await page(`(()=>{
      const count=()=>q('board').querySelectorAll('.target-safe').length;
      return new Promise(resolve=>{
        const observer=new MutationObserver(()=>{
          if(q('proofContent').querySelector('.targets.safe') && q('proofContent').querySelector('.formula')) {
            observer.disconnect(); resolve(count());
          }
        });
        observer.observe(q('proofContent'),{childList:true,subtree:true});
        window.releaseExact();
      });
    })()`,true);
    assert.equal(shown,525,'推导公式出现时棋盘上的结论应全部可见');
    const closed=await page(`(() => {
      q('closeProof').click();
      return {closed:q('proofPane').inert,count:q('board').querySelectorAll('.target-safe,.target-mine').length};
    })()`);
    assert.deepEqual(closed,{closed:true,count:0},'面板关闭后棋盘仍然显示旧结论');
  });


  await t.test('最少线索摘要和对应的推导同时更新',async()=>{
    await loadGame('!~!+J:eVyiz!}',undefined,()=>page(`(() => {
      const post=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        const receive=this.onmessage;
        if('hasVerification' in data) this.onmessage=event=>{
          if(!event.data.current) receive.call(this,event);
        };
        if(data.kind==='shortest') this.onmessage=event=>{
          if(!event.data.progress) window.releaseVerified=()=>{
            window.holdVerifiedChain=true; receive.call(this,event);
          };
        };
        if(data.kind==='proof-chain' && window.holdVerifiedChain) {
          window.releaseVerifiedChain=()=>post.call(this,data,...rest);
          return;
        }
        return post.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
    const panel="q('proofContent')";
    await until(()=>page(`window.releaseVerified && ${panel}.querySelector('.targets') &&
      ${panel}.querySelector('.formula') && q('proofProgress').textContent.includes('尚未确认最短')`),'未显示候选');
    const snapshot=()=>page(`({clues:q('currentClues').textContent,status:q('currentStatus').textContent,
      pending:q('proofProgress').textContent,caption:${panel}.querySelector('.proof-caption')?.textContent})`);
    const before=await snapshot();
    await page('releaseVerified()');
    await until(()=>page("typeof releaseVerifiedChain==='function'"),'未继续请求新链');
    const pending=await snapshot();
    await page('releaseVerifiedChain()');
    await until(()=>page(`${panel}.querySelector('.proof-caption')?.textContent.includes('已验证')`),'未展示新链');
    const after=await snapshot();
    assert.equal(before.clues,'—');
    assert.deepEqual(pending,before);
    assert.equal(after.clues,'6');
    assert.equal(after.pending,'');
  });


  for(const phase of ['open','primary','final']) {
    const title=phase==='open' ? '核验同一候选时等共享域公式就绪再更新标题与摘要' :
      `关窗期间收到${phase==='primary'?'主证明':'完整证明'}后复用已生成的共享域链`;
    await t.test(title,async()=>{
      await loadGame('!~!)B^,8zg&',undefined,()=>page(`(() => {
        const post=Worker.prototype.postMessage;
        window.chainRequestsSeen=0;
        Worker.prototype.postMessage=function(data,...rest) {
          const receive=this.onmessage;
          if('hasVerification' in data) this.onmessage=event=>{
            if(!event.data.current) receive.call(this,event);
          };
          if(data.kind==='hint' && data.preview) return;
          if(data.kind==='shortest') this.onmessage=event=>{
            if(event.data.progress?.move.provisional) receive.call(this,event);
            else if(event.data.progress?.batchPending) window.releasePrimary=()=>receive.call(this,event);
            else if(!event.data.progress) window.releaseExact=()=>receive.call(this,event);
          };
          if(data.kind==='proof-chain') {
            window.chainRequestsSeen++;
            window.releaseChain=()=>post.call(this,data,...rest);
            return;
          }
          return post.call(this,data,...rest);
        };
      })()`));
      await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
      const caption="q('proof').querySelector('.proof-caption')?.textContent";
      const summary=()=>page(`({caption:${caption},clues:q('currentClues').textContent,progress:q('proofProgress').textContent})`);
      await until(()=>page(`window.releaseExact && window.releasePrimary && window.releaseChain && ${caption}?.includes('已找到的最佳推导')`),'未展示待链的候选');
      const steps=()=>page("q('proof').querySelector('.proof-steps')?.outerHTML");
      const ready=()=>page(`q('proof').querySelector('.proof-caption')?.dataset.style==='chain' && !!q('proof').querySelector('.proof-transfer')`);
      if(phase!=='open') {
        await page('releaseChain()');
        await until(ready,'候选的共享域链未完成');
        const candidateSteps=await steps();
        await page("q('closeProof').click();releasePrimary()");
        if(phase==='final') await page('releaseExact()');
        await until(()=>page("q('currentClues').textContent==='2'"),'关窗期间核验未完成');
        await page("q('hint').click()");
        await until(steps,'重开时未显示已核验证明');
        assert.equal(await page('chainRequestsSeen'),1,'关窗期间核验同一证书后重复请求了链');
        assert.equal(await steps(),candidateSteps,'重开时应直接恢复同一证书的共享域公式');
        if(phase==='primary') {
          assert.match((await summary()).progress,/正在补齐同组结论/);
          await page('releaseExact()');
        }
        await until(()=>page(`${caption}?.includes('已验证') && !q('proofProgress').textContent`),'最终核验未显示');
        assert.equal(await page('chainRequestsSeen'),1);
        return;
      }
      const candidate=await summary();
      await page('(async()=>{releasePrimary();await new Promise(requestAnimationFrame);releaseExact();await new Promise(requestAnimationFrame);})()',true);
      assert.deepEqual(await summary(),candidate,'共享域公式就绪前仍显示候选状态');
      assert.equal(await page('chainRequestsSeen'),1,'核验同一证书应复用正在计算的链');
      await page('releaseChain()');
      await until(()=>page(`${caption}?.includes('共享域推导链') && q('currentClues').textContent==='2' &&
        !q('proofProgress').textContent && !!q('proof').querySelector('.proof-transfer')`),'核验摘要与共享域公式未一起更新');

      const verifiedSteps=await steps();
      await page("q('closeProof').click();q('hint').click()");
      await until(steps,'重开时未显示已核验证明');
      assert.equal(await page('chainRequestsSeen'),1,'重开同一证书时重复请求了共享域推导链');
      assert.equal(await steps(),verifiedSteps,'重开后应直接显示已生成的共享域推导链');
    });
  }


  await t.test('手动求解一步在等待棋盘核对时采用已展示的最新结论',async()=>{
    await loadGame('!~!)B<PHKp1',undefined,()=>page(`(() => {
      const post=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        const receive=this.onmessage;
        if(data.kind==='shortest' && !window.releasedExact) this.onmessage=event=>{
          if(!event.data.progress) window.releaseExact=()=>{
            window.releasedExact=true; receive.call(this,event);
          };
        };
        if(data.kind==='classify') {
          window.releaseJudgment=()=>post.call(this,data,...rest);
          return;
        }
        return post.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
    const targetCells="[...q('board').querySelectorAll('.target-safe,.target-mine')].map(cell=>cell.dataset.cell)";
    await until(()=>page(`window.releaseExact && ${targetCells}.length && q('proofProgress').textContent.includes('尚未确认最短')`),
      '未展示待核验的推导');
    const initial=await page(targetCells);
    await page("q('apply').click()");
    await until(()=>page("typeof releaseJudgment==='function'"),'未进入棋盘核对');
    await page('releaseExact()');
    await until(()=>page("!q('proofProgress').textContent && q('proofContent').querySelector('.targets.safe') && q('proofContent').querySelector('.targets.mine')"),
      '未更新为完整推导');
    const verified=await page(targetCells);
    assert.notDeepEqual(verified,initial,'需覆盖候选结论和核验结论不相同的棋局');
    await page('releaseJudgment()');
    await until(()=>page("q('roundProgress').value>0 && !q('operationRound').hidden"),'未确认棋格');
    const marked=await page("[...q('board').querySelectorAll('[data-cell]')].filter(cell=>cell.getAttribute('aria-label').includes('已确认')).map(cell=>cell.dataset.cell)");
    assert.deepEqual(marked,verified,'应确认刚才显示的已核验结论');
  });


  await t.test('首份推导尚未显示时启动自动求解，仍按随后显示的结论落标',async()=>{
    await loadGame('!~!)B<PHKp1',undefined,()=>page(`(() => {
      const post=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        const receive=this.onmessage;
        if(data.kind==='shortest') this.onmessage=event=>{
          if(!event.data.progress) window.deliverFirstVerified=()=>receive.call(this,event);
        };
        if(data.kind==='hint' && data.preview) return;
        if(data.kind==='classify' && !window.deliverAutoJudgment) {
          window.deliverAutoJudgment=()=>post.call(this,data,...rest);
          return;
        }
        return post.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
    await until(()=>page("typeof deliverFirstVerified==='function' && !!q('proof').querySelector('.proof-pending')"),
      '未等到尚未发布的第一份证明');
    await page("q('solve').click()");
    await until(()=>page("typeof deliverAutoJudgment==='function'"),'自动求解未开始核对其普通提示');
    await page('deliverFirstVerified()');
    const targets="[...q('board').querySelectorAll('.target-safe,.target-mine')].map(cell=>cell.dataset.cell)";
    await until(()=>page(`q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链 · 已验证') &&
      ${targets}.length===4`),'自动求解等待核对时未显示已核验的另一组结论');
    const expected=await page(targets);
    await page('deliverAutoJudgment()');
    await until(()=>page("q('roundProgress').value>0"),'自动求解未落标');
    assert.deepEqual(await page("[...q('board').querySelectorAll('[data-cell]')].filter(cell=>cell.getAttribute('aria-label').includes('已确认')).map(cell=>cell.dataset.cell)"),
      expected,'自动求解应确认已展示的四格结论');
    await page("q('solve').click()");
  });


  await t.test('首份证明仍在等待时，自动求解显示并落标所用普通提示的结论',async()=>{
    await loadGame('!~!)B<PHKp1',undefined,()=>page(`(() => {
      const post=Worker.prototype.postMessage;
      let ordinaryHints=0;
      Worker.prototype.postMessage=function(data,...rest) {
        const receive=this.onmessage;
        if(data.kind==='shortest') this.onmessage=event=>{
          if(!event.data.progress) window.deliverFirstVerified=()=>receive.call(this,event);
        };
        if(data.kind==='hint' && (data.preview || ++ordinaryHints>1)) return;
        if(data.kind==='classify' && !window.deliverAutoJudgment) {
          window.deliverAutoJudgment=()=>post.call(this,data,...rest);
          return;
        }
        return post.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
    await until(()=>page("typeof deliverFirstVerified==='function' && !!q('proof').querySelector('.proof-pending')"),
      '未等到尚未发布的第一份证明');
    await page("q('solve').click()");
    await until(()=>page("typeof deliverAutoJudgment==='function'"),'自动求解未开始核对其普通提示');
    await page('deliverAutoJudgment()');
    await until(()=>page("q('roundProgress').value>0"),'后台核验未结束时普通提示没有落标');
    const marked=await page("[...q('board').querySelectorAll('[data-cell]')].filter(cell=>cell.getAttribute('aria-label').includes('已确认')).map(cell=>cell.dataset.cell)");
    assert.deepEqual(marked,['11','13']);
    const proofState=`({formula:q('proof').querySelector('.proof-steps')?.textContent,
      targets:q('proof').querySelector('.proof-top .targets')?.textContent,
      board:[...q('board').querySelectorAll('.target-safe,.target-mine')].map(cell=>cell.dataset.cell)})`;
    const shown=await page(proofState);
    assert.ok(shown.formula,'没有显示用于落标的公式');
    assert.match(shown.targets??'',/必雷/,'面板丢失了本步结论');
    assert.deepEqual(shown.board,marked,'棋盘高亮与落标的结论不同');
    await page("q('solve').click();deliverFirstVerified()");
    await page('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',true);
    assert.deepEqual(await page(proofState),shown,'迟到的上一份证明覆盖了本步结论');
    const resumed=await page(`(() => {
      q('solve').click();
      return {pending:!!q('proofContent').querySelector('.proof-pending'),
        targets:q('board').querySelectorAll('.target-safe,.target-mine').length,
        clueLabel:q('currentClueLabel').textContent};
    })()`);
    assert.deepEqual(resumed,{pending:true,targets:0,clueLabel:'本步最少线索'},'正在等待新一步时仍显示上一步的结论或线索数');
    await page("q('solve').click()");
  });
}));
