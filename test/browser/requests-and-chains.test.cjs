const assert=require('node:assert/strict');
const test=require('node:test');
const {skip,withBrowser,until}=require('./harness.cjs');

test("浏览器实测（2/12）：requests-and-chains",{skip,timeout:150000},t=>withBrowser(t,async({t,send,page,size,click,loadGame,touch})=>{

  await t.test('推导请求发送失败或无法读取返回值时，棋盘解锁并可重试',async()=>{
    for(const fault of ['send','receive']) {
      await loadGame();
      await page(`(() => {
        const send=Worker.prototype.postMessage;
        const failed=new Set();
        Worker.prototype.postMessage=function(data,...rest) {
          if((data.kind==='hint' || data.kind==='shortest') && !failed.has(data.kind)) {
            failed.add(data.kind);
            if(${JSON.stringify(fault)}==='send') throw new DOMException('模拟无法发送','DataCloneError');
            setTimeout(()=>this.dispatchEvent(new MessageEvent('messageerror')),0);
            return;
          }
          return send.call(this,data,...rest);
        };
        q('reasonMenu').click();q('hint').click();
      })()`);
      await until(()=>page("q('board').getAttribute('aria-busy')==='false' && q('proofContent').textContent.includes('计算失败')"),`提示失败后未解锁 ${fault}`);
      await page("q('hint').click();q('hint').click()");
      await until(()=>page("!!q('proof').querySelector('.proof-line')"),'重试未渲染推导');
      await page("q('hint').click()");
    }
  });

  await t.test('自动求解接手当前已验证的推导时保留公式、焦点和高亮',async()=>{
    await loadGame('!~!\':%6Y%');
    await page("q('reasonMenu').click();q('hint').click()");
    await until(()=>page(`q('proof').querySelector('.proof-caption')?.textContent.includes('已验证') &&
      !!q('proof').querySelector('.proof-top .targets.mine')`),'未显示完整的已验证推导');
    const snapshot=await page(`(() => {
      const card=q('proof').querySelector('.proof-card');
      const token=card.querySelector('.proof-steps .proof-cell');
      token.focus({preventScroll:true});
      token.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
      const highlighted=()=>[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>cell.dataset.cell);
      const before=highlighted();
      q('solve').click();
      return {before,after:highlighted(),sameCard:q('proof').contains(card),
        focused:document.activeElement===token,started:q('solve').textContent.includes('停止求解')};
    })()`);
    assert.equal(snapshot.started,true);
    assert.ok(snapshot.before.length,'测试未显示焦点公式的高亮');
    assert.equal(snapshot.sameCard,true,'自动求解重复重建了已经显示的证明');
    assert.equal(snapshot.focused,true,'自动求解重置了正在阅读的公式焦点');
    assert.deepEqual(snapshot.after,snapshot.before,'自动求解接手同一证明时丢失了焦点公式的高亮');
    await until(()=>page("q('roundProgress').value > 0"),'自动求解没有使用当前证明落标');
    await page("q('solve').click()");
  });


  await t.test('停止正在计算的自动求解时解锁一次并忽略迟到的提示',async()=>{
    await loadGame();
    await click('reasonMenu');
    assert.deepEqual(await page(`(() => {
      const sendWorkerMessage=Worker.prototype.postMessage;
      let request;
      Worker.prototype.postMessage=function(data,...args) {
        if(data.kind==='hint') {request=this;return;}
        return sendWorkerMessage.call(this,data,...args);
      };
      try {
        q('solve').click();
        const board=q('board');
        const started=!!request && board.getAttribute('aria-busy')==='true';
        const observer=new MutationObserver(()=>{});
        observer.observe(board,{attributeFilter:['aria-busy'],attributeOldValue:true});
        q('solve').click();
        request?.onmessage({data:{status:'error'}});
        const busyUpdates=observer.takeRecords().map(record=>record.oldValue);
        observer.disconnect();
        return {started,busyUpdates,busy:board.getAttribute('aria-busy'),label:q('solve').textContent};
      } finally {
        Worker.prototype.postMessage=sendWorkerMessage;
      }
    })()`),{started:true,busyUpdates:['true'],busy:'false',label:'自动求解'});
  });


  await t.test('总雷数高亮留出文字边距且页头不抖动',async()=>{
    await loadGame('!~!+J:eVyiz!}');
    const geometry=`JSON.stringify(['totalMines','board','restart'].map(id=>{
      const {offsetLeft,offsetTop,offsetWidth,offsetHeight}=q(id);
      return [offsetLeft,offsetTop,offsetWidth,offsetHeight];
    }))`;
    const before=await page(geometry);
    await click('reasonMenu');
    await page("q('focus').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最短') && q('totalMines').classList.contains('clue-total')"),'总雷数未高亮');
    const paddedFrame=`(() => {
      const total=q('totalMines');
      const frame=getComputedStyle(total,'::before');
      const prefix=document.createRange();
      prefix.selectNode(q('size').firstChild);
      const frameLeft=total.getBoundingClientRect().left+parseFloat(frame.left);
      return frame.content!=='none' && frameLeft>=prefix.getBoundingClientRect().right-.5 &&
        ['top','right','bottom','left'].every(side=>
          -parseFloat(frame[side])-parseFloat(frame.getPropertyValue('border-'+side+'-width'))>=2);
    })()`;
    assert.equal(await page(paddedFrame),true,'高亮边框压在文字边缘');
    assert.equal(await page(geometry),before);
    await page("q('hint').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最短') && [...q('proof').querySelectorAll('.proof-cell')].some(el=>el.textContent==='全盘')"),'缺少全盘线索公式');
    const token="[...q('proof').querySelectorAll('.proof-cell')].find(el=>el.textContent==='全盘')";
    await page(`(${token}).scrollIntoView({block:'nearest'})`);
    const [x,y]=await until(()=>page(`(() => {
      const token=${token};
      const {left,top,width,height}=token.getBoundingClientRect();
      const x=left+width/2, y=top+height/2;
      return token.contains(document.elementFromPoint(x,y))?[x,y]:null;
    })()`),'全盘线索公式未能命中');
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    await until(()=>page("q('totalMines').classList.contains('proof-hover')"),'悬停全盘线索未高亮总雷数');
    assert.equal(await page(paddedFrame),true,'悬停边框压在文字边缘');
    assert.equal(await page(geometry),before);
  });


  await t.test('F\'!.; 的选区和推导共用矩形减法，推导只高亮等价安全格',async()=>{
    await loadGame("!~!'F'!.;");
    const expected=Array.from({length:30},(_,cell)=>cell)
      .filter(cell=>![6,7,8,11,12,13,16,17,18].includes(cell));
    await page(`q('selectionMenu').click();q('selectionAdd').click();
      for(const cell of ${JSON.stringify(expected)}) q('board').querySelector('[data-cell="'+cell+'"]').click();`);
    await until(()=>page("q('selectionTerms').textContent==='A1:E6 − B2:D4'"),'选区未整理为相同的矩形差');
    await page("q('reasonMenu').click();q('hint').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最短')"),'最短推导未就绪');
    const area="q('proof').querySelector('.conclusion-safe .formula .proof-cell')";
    for(const style of ['proofCore','proofChain']) {
      await page(`q('${style}').click()`);
      assert.deepEqual(await page(`(() => {
        const area=${area};
        area.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
        return {text:area.textContent,
          cells:[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>Number(cell.dataset.cell))};
      })()`),{text:'A1:E6 − B2:D4',cells:expected});
    }
  });


  await t.test('关闭推导后同一局面的候选和核验任务可以复用',async()=>{
    await loadGame('!~!\':%6Y%');
    await page(`(() => {
      window.proofJobs=0;window.finishProof=[];
      const send=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind==='shortest') {
          proofJobs++;
          const receive=this.onmessage;
          this.onmessage=event=>{
            if(event.data.progress?.move.provisional) receive.call(this,event);
            else finishProof.push(()=>receive.call(this,event));
          };
        }
        return send.call(this,data,...rest);
      };
      q('reasonMenu').click();q('hint').click();
    })()`);
    const caption="q('proof').querySelector('.proof-caption')?.textContent";
    await until(()=>page(`finishProof.length===2 && ${caption}?.includes('已找到的最佳推导')`),'候选推导未显示');
    const candidate=await page(caption);
    await page("q('hint').click()");
    assert.equal(await page("q('proofPane').inert && q('board').getAttribute('aria-busy')==='false'"),true);
    await page("q('hint').click()");
    await until(()=>page(caption),'重开后未显示缓存的推导');
    assert.equal(await page(caption),candidate);
    assert.equal(await page('proofJobs'),1);
    await page("q('hint').click();finishProof.forEach(deliver=>deliver())");
    assert.equal(await page("q('proofPane').inert"),true);
    await page("q('hint').click()");
    await until(()=>page(`${caption}?.includes('已验证')`),'重开后未显示关窗期间完成的核验');
    assert.equal(await page('proofJobs'),1);
  });


  await t.test('补齐失败后重试期间反复开关仍显示已验证证明',async()=>{
    await loadGame('!~!\':%6Y%');
    await page(`(() => {
      const send=Worker.prototype.postMessage;
      window.retryJobs=0;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind==='shortest') {
          if(++retryJobs>1) return;
          const receive=this.onmessage;
          this.onmessage=event=>{
            if(event.data.progress) receive.call(this,event);
            else receive.call(this,{data:{status:'error'}});
          };
        }
        return send.call(this,data,...rest);
      };
      q('reasonMenu').click();q('hint').click();
    })()`);
    await until(()=>page("q('proofProgress').textContent.includes('未能补齐同组结论')"),'未显示补齐失败');
    const caption="q('proof').querySelector('.proof-caption')?.textContent";
    const verified=await page(caption);
    assert.match(verified,/3 条线索.*1 步.*已验证/);
    await page("q('hint').click();q('hint').click()");
    await until(()=>page('retryJobs===2'),'后台重试未启动');
    await page("q('hint').click();q('hint').click()");
    await until(()=>page(caption),'重开后没有显示原证明');
    assert.equal(await page(caption),verified);
    assert.match(await page("q('proofProgress').textContent"),/正在补齐同组结论/);
    assert.equal(await page("retryJobs===2 && q('board').getAttribute('aria-busy')==='false'"),true);
  });


  await t.test('生成失败后保留原棋盘及其后台核验',async()=>{
    await loadGame('!~!\':JY=N');
    await page(`(() => {
      const send=Worker.prototype.postMessage, terminate=Worker.prototype.terminate;
      Worker.prototype.terminate=function() {
        if(this===window.heldProofWorker) window.proofWorkerStopped=true;
        return terminate.call(this);
      };
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind==='shortest') {
          window.heldProofWorker=this;
          window.releaseProofWorker=()=>send.call(this,data,...rest);
          return;
        }
        if(data.originalTarget!==undefined) throw Error('模拟生成启动失败');
        return send.call(this,data,...rest);
      };
      q('reasonMenu').click();q('hint').click();
    })()`);
    await until(()=>page("!!window.heldProofWorker && !q('generate').disabled"),'后台推导未启动');
    const board=await page("[...q('board').querySelectorAll('[data-cell]')].map(cell=>cell.getAttribute('aria-label'))");
    await page("q('generate').click()");
    assert.equal(await page("window.proofWorkerStopped===true"),false,'生成失败后丢掉了原盘面的核验');
    assert.equal(await page("!q('generate').disabled && q('proofPane').inert"),true,'生成失败后仍留着旧推导窗口');
    assert.deepEqual(await page("[...q('board').querySelectorAll('[data-cell]')].map(cell=>cell.getAttribute('aria-label'))"),board);
    await page("window.releaseProofWorker();if(q('reasonFlower').inert)q('reasonMenu').click();q('hint').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最短')"),'生成失败后无法继续原盘面的核验');
  });


  await t.test('求解一步在打开、关闭或未打开面板时都确认同一批格子',async()=>{
    for(const mode of ['open','closed','unopened']) {
      await loadGame('!~!\':JY=N');
      await page("q('reasonMenu').click()");
      if(mode!=='unopened') {
        await page("q('hint').click()");
        await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证') && !q('proofProgress').textContent"),'最短推导未就绪');
        const targets=await page("[...q('proof').querySelectorAll('.proof-top .proof-cell')].map(el=>el.textContent)");
        assert.deepEqual(targets,['B3']);
        if(mode==='closed') await page("q('hint').click()");
      }
      await page("q('apply').click()");
      await until(()=>page("q('roundProgress').value>0"),'求解一步未落标');
      assert.deepEqual(await page("[...q('board').querySelectorAll('[data-cell]')].flatMap((el,i)=>el.getAttribute('aria-label').includes('已确认')?[i]:[])"),[9],mode);
      assert.equal(await page("q('hint').getAttribute('aria-pressed')"),String(mode==='open'),mode);
    }
  });


  await t.test('关窗后仍应用同一盘面最后展示的候选，即使后台已补齐',async()=>{
    for(const close of [false,true]) {
      await loadGame('!~!\':%6Y%',undefined,()=>page(`(() => {
        const send=Worker.prototype.postMessage;
        Worker.prototype.postMessage=function(data,...rest) {
          if(data.kind==='hint' && data.preview) return;
          if(data.kind==='shortest' && !window.releaseMinimum) {
            const receive=this.onmessage;
            this.onmessage=event=>{
              if(event.data.progress) {
                if(!event.data.progress.batchPending) receive.call(this,event);
              } else window.releaseMinimum=()=>{
                this.onmessage=receive;
                receive.call(this,event);
              };
            };
          }
          return send.call(this,data,...rest);
        };
      })()`));
      await page("q('reasonMenu').click();q('hint').click()");
      await until(()=>page(`!!window.releaseMinimum && !q('apply').disabled &&
        q('proof').querySelector('.proof-caption')?.textContent.includes('最佳推导')`),'候选未展示');
      assert.deepEqual(await page("[...q('proof').querySelectorAll('.proof-top .proof-cell')].map(el=>el.textContent)"),['B2']);
      if(close) await page("q('closeProof').click();releaseMinimum()");
      await page("q('apply').click()");
      await until(()=>page("q('roundProgress').value>0 && !q('apply').disabled"),'候选未落标');
      const confirmed=await page("[...q('board').querySelectorAll('[data-cell]')].filter(el=>el.ariaLabel.includes('已确认')).map(el=>Number(el.dataset.cell))");
      assert.deepEqual(confirmed,[5],close?'关闭面板':'保持面板打开');
      if(close) {
        await page("q('apply').click()");
        await until(()=>page("q('roundProgress').value>1 && !q('apply').disabled"),'盘面确认格子后未采用新的推导');
      }
    }
  });


  await t.test('求解一步等待期间可直接应用新展示的候选',async()=>{
    await loadGame('!~!\':%6Y%',undefined,()=>page(`(() => {
      const send=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        const receive=this.onmessage;
        if(data.kind==='shortest' && !window.minimumRequested) {
          window.minimumRequested=true;
          this.onmessage=event=>{
            if(!event.data.progress) window.minimumHeld=true;
          };
        }
        if(data.kind==='hint') this.onmessage=event=>{
          if(data.preview) window.showCandidate=()=>receive.call(this,event);
          else {
            receive.call(this,event);
            window.ordinaryDelivered=!!event.data.move;
          }
        };
        return send.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click()");
    await until(()=>page("window.minimumHeld && !!window.showCandidate && !q('apply').disabled"),'未建立等待候选的状态');
    await page("q('apply').click()");
    await until(()=>page("window.ordinaryDelivered && q('apply').disabled"),'求解未进入核验等待');
    assert.equal(await page("q('roundProgress').value"),0);
    await page('showCandidate()');
    await until(()=>page("q('roundProgress').value>0 && !q('apply').disabled"),'候选已返回，求解仍在等待最终核验');
    const confirmed=await page("[...q('board').querySelectorAll('[data-cell]')].filter(el=>el.ariaLabel.includes('已确认')).map(el=>Number(el.dataset.cell))");
    assert.deepEqual(confirmed,[5,7,15]);
  });


  await t.test('推导链在独立后台计算，等待时可继续查看核心证明和操作棋盘',async()=>{
    await loadGame('!~!\':%6Y%');
    await page("q('reasonMenu').click();q('hint').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证') && !q('proofProgress').textContent"),'最终证明未就绪');
    await page(`(() => {
      const post=Worker.prototype.postMessage;
      window.heldChains=[];
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind==='proof-chain') {
          heldChains.push({worker:this,release:()=>post.call(this,data,...rest)});
          return;
        }
        return post.call(this,data,...rest);
      };
      q('proofChain').click();
    })()`);
    await until(()=>page(`heldChains.length===1 && q('proof').textContent.includes('正在生成推导链') &&
      !!q('proof').querySelector('.proof-steps .proof-line') && !q('proof').querySelector('.proof-transfer')`),
      '切换到推导链后没有在后台等待并保留核心证明');
    assert.equal(await page(`(async()=>{
      for(let i=0;i<3;i++) await new Promise(requestAnimationFrame);
      const board=q('board');
      board.querySelector('[data-cell="0"]').focus();
      return board.contains(document.activeElement) && board.getAttribute('aria-busy')==='false' && !q('apply').disabled;
    })()`,true),true,'等待推导链时棋盘未响应');
    await page(`q('proofCore').click();heldChains[0].worker.dispatchEvent(new MessageEvent('message',
      {data:{traces:[null]}}));q('proofChain').click()`);
    await until(()=>page("heldChains.length===2 && heldChains[0].worker!==heldChains[1].worker"),'切回核心后旧请求没有独立作废');
    const pinnedCells="[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>cell.dataset.cell)";
    await page(`(() => {
      const target=q('proof').querySelector('.proof-top .targets.safe button');
      target.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
      target.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
    })()`);
    const pinned=await page(pinnedCells);
    assert.ok(pinned.length,'触屏点击未固定结论区域');
    await page("heldChains[1].worker.dispatchEvent(new MessageEvent('message',{data:{status:'error'}}))");
    await until(()=>page(`!!q('proof').querySelector('.proof-transfer') && !q('proof').querySelector('.proof-chain-status')`),
      '后台失败后没有自动完成推导链');
    assert.equal(await page('heldChains.length'),2,'后台失败时重复提交了请求');
    assert.deepEqual(await page(pinnedCells),pinned,'推导链回填时丢失了仍存在的固定高亮');
  });


  await t.test('推导链线程无响应时自动恢复，迟到结果无效',async()=>{
    await loadGame('!~!\':%6Y%');
    await page("q('reasonMenu').click();q('hint').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证') && !q('proofProgress').textContent"),
      '最终证明未就绪');
    await page(`(() => {
      const send=Worker.prototype.postMessage, stop=Worker.prototype.terminate;
      Worker.prototype.terminate=function() {
        if(this===window.silentChainWorker) window.silentChainStopped=true;
        return stop.call(this);
      };
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind!=='proof-chain') return send.call(this,data,...rest);
        window.silentChainWorker=this;
        window.lateChainReply=()=>this.onmessage({data:{traces:data.conclusions.map(()=>null)}});
      };
      q('proofChain').click();
    })()`);
    await until(()=>page("!!window.silentChainWorker && !!q('proof').querySelector('.proof-chain-status')"),'未进入等待');
    await until(()=>page("!!window.silentChainStopped && !!q('proof').querySelector('.proof-transfer')"),
      '后台线程无响应后没有自动恢复',8000);
    const chain=()=>page("q('proof').querySelector('.proof-steps').outerHTML");
    const before=await chain();
    await page('lateChainReply()');
    assert.equal(await chain(),before);
  });


  for(const failures of [1,2]) {
    const title=failures===1 ? '后台和本地都失败后自动重试共享域推导链' :
      '推导链持续失败时保留证明，重开后恢复';
    await t.test(title,async()=>{
      await loadGame('!~!\':%6Y%');
      await page("q('reasonMenu').click();q('hint').click()");
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证') && !q('proofProgress').textContent"),
        '最终证明未就绪');
      const proofBody=()=>page(`[...q('proof').querySelectorAll('.proof-top .targets, .proof-steps')]
        .map(el=>el.outerHTML)`);
      const core=await proofBody();
      assert.ok(core.length>=2,'测试棋局应有结论和公式');
      await page(`(() => {
        const send=Worker.prototype.postMessage;
        const sort=Array.prototype.sort;
        window.chainWorkers=[];
        window.localChainFailures=0;
        Worker.prototype.postMessage=function(data,...rest) {
          if(data.kind==='proof-chain' && chainWorkers.push(this)<=${failures}) {
            queueMicrotask(()=>this.dispatchEvent(new ErrorEvent('error')));
            return;
          }
          return send.call(this,data,...rest);
        };
        Array.prototype.sort=function(...args) {
          if(new Error().stack.includes('at buildProofChain')) {
            if(++localChainFailures===${failures}) Array.prototype.sort=sort;
            throw new Error('本地回退失败');
          }
          return sort.apply(this,args);
        };
        q('proofChain').click();
      })()`);
      if(failures===2) {
        await until(()=>page("q('proof').querySelector('.proof-chain-status')?.textContent.includes('暂未生成')"),
          '持续失败后未显示可重试状态');
        assert.deepEqual(await proofBody(),core,'推导链失败后没有保留原有结论与核心公式');
        assert.equal(await page("q('proof').querySelector('.proof-caption').dataset.style"),'core');
        assert.equal(await page(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>
          resolve(chainWorkers.length))))`,true),2,'持续失败后仍在自动重试');
        await page("q('closeProof').click();q('hint').click()");
      }
      await until(()=>page("q('proof').querySelector('.proof-caption')?.dataset.style==='chain' && !!q('proof').querySelector('.proof-transfer')"),
        '重试后未恢复共享域推导链');
      assert.deepEqual(await page('[chainWorkers.length,new Set(chainWorkers).size,localChainFailures]'),
        [failures+1,failures+1,failures]);
      assert.equal(await page("!!q('proof').querySelector('.proof-chain-status')"),false);
    });
  }


  await t.test('共享域传递未覆盖结论时仍显示有依据的线索式推导',async()=>{
    await loadGame('!~!)B^,8zg&');
    await page("q('reasonMenu').click();q('hint').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证') && !q('proofProgress').textContent"),
      '最终证明未就绪');
    const formulas=()=>page("[...q('proof').querySelectorAll('.formula')].map(el=>el.textContent)");
    const core=await formulas();
    await page(`(() => {
      const send=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind!=='proof-chain') return send.call(this,data,...rest);
        queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{
          data:{traces:data.conclusions.map(()=>null)}
        })));
      };
      q('proofChain').click();
    })()`);
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('线索式推导')"),
      '缺少共享域传递时未展示线索式推导');
    const proof=await page(`(() => {
      const panel=q('proof');
      const rows=[...panel.querySelectorAll('.proof-steps .proof-line')];
      const conclusion=rows.find(row=>row.classList.contains('conclusion-safe'));
      return {formula:conclusion?.querySelector('.formula').textContent,
        refs:conclusion?.querySelectorAll('.proof-note [data-equation]').length,
        pending:!!panel.querySelector('.proof-chain-status')};
    })()`);
    assert.equal(proof.formula,'C3:C5=B4 − A4=1 − 1=0');
    assert.equal(proof.refs,2,'差式应引用两条完整线索等式');
    assert.notDeepEqual(await formulas(),core,'线索式推导复用了核心正文');
    assert.equal(proof.pending,false);
  });
}));
