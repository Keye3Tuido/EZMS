const assert=require('node:assert/strict');
const test=require('node:test');
const {skip,withBrowser,until}=require('./harness.cjs');

test("浏览器实测（6/12）：answers-and-editor",{skip,timeout:150000},t=>withBrowser(t,async({t,send,page,watchAudio,size,click,loadGame})=>{

  await t.test('提交后答案核对未完成时，下一步推导仍可显示',async()=>{
    await loadGame('!~!)B<PHKp1',undefined,()=>page(`(() => {
      const post=Worker.prototype.postMessage;
      let classifications=0;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind==='classify' && ++classifications===2) {
          window.releaseAnswers=()=>post.call(this,data,...rest);
          return;
        }
        return post.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('answers').click()");
    await until(()=>page("q('board').querySelectorAll('.target-safe,.target-mine').length && q('board').getAttribute('aria-busy')==='false'"),'未显示本轮答案');
    await page(`(async()=>{
      const targets=[...q('board').querySelectorAll('.target-safe,.target-mine')]
        .map(cell=>({cell,mine:cell.classList.contains('target-mine')}));
      for(const {cell,mine} of targets) {
        if(mine) cell.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}));
        else cell.click();
        await Promise.resolve();
      }
    })()`,true);
    await until(()=>page("q('roundProgress').hasAttribute('data-complete')"),'未确认本轮');
    await page("q('hint').click();q('proofChain').click()");
    await until(()=>page("q('proofContent').textContent.includes('本轮已标记完毕')"),'未显示待提交状态');
    await page("q('commitMarks').click()");
    await until(()=>page("typeof releaseAnswers==='function'"),'开格后未开始核对答案');
    const proofState=`({conclusion:q('proof').querySelector('.proof-top .targets')?.textContent,
      formula:q('proof').querySelector('.proof-steps')?.textContent,
      caption:q('proof').querySelector('.proof-caption')?.textContent,
      progress:q('proofProgress').textContent})`;
    let before;
    await until(async()=>{
      before=await page(proofState);
      return before.conclusion && before.formula && before.caption?.includes('已验证') &&
        before.caption.includes('共享域推导链') && !before.progress.includes('正在补齐');
    },'答案核对阻塞了新局面经验证的结论或公式');
    assert.equal(await page("q('roundProgress').value"),0);
    await page('releaseAnswers()');
    await until(()=>page("q('board').getAttribute('aria-busy')==='false'"),'答案核对未结束');
    assert.deepEqual(await page(proofState),before,'答案核对完成时覆盖了新局面的推导');
  });


  await t.test('核对答案期间可从推导切换到相关线索，并继续完成核验',async()=>{
    await loadGame('!~!)B<PHKp1',undefined,()=>page(`(() => {
      const post=Worker.prototype.postMessage;
      window.heldQuick=[];
      Worker.prototype.postMessage=function(data,...rest) {
        const receive=this.onmessage;
        if(data.kind==='hint' && data.preview) {
          this.onmessage=event=>heldQuick.push(()=>receive.call(this,event));
        } else if(data.kind==='shortest') {
          this.onmessage=event=>{if(!event.data.progress) window.releaseShortest=()=>receive.call(this,event);};
        } else if(data.kind==='classify') {
          window.releaseAnswers=()=>post.call(this,data,...rest);
          return;
        }
        return post.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click();q('answers').click()");
    await until(()=>page("heldQuick.length===1 && typeof releaseShortest==='function' && typeof releaseAnswers==='function'"),
      '未建立提示、最短证明和答案核对的并发状态');
    assert.equal(await page("q('focus').disabled"),false,'相关线索入口应可用');
    await page("q('focus').click()");
    assert.equal(await page("q('focus').getAttribute('aria-pressed')"),'true','选择线索没有切换窗口');
    await page("q('hint').click();q('focus').click();heldQuick[0]();releaseShortest()");
    await until(()=>page("q('proofContent').querySelector('.proof-top h3')?.textContent==='相关线索' && q('proofContent').querySelector('.clues .proof-cell')"),
      '旧窗口取消后，新窗口没有收到核验结果');
    assert.equal(await page("q('proofContent').querySelector('.proof-steps')===null && q('board').getAttribute('aria-busy')==='true'"),true);
    assert.equal(await page("q('board').querySelectorAll('.target-safe,.target-mine').length"),0);
    await page('releaseAnswers()');
    await until(()=>page("q('board').getAttribute('aria-busy')==='false' && q('board').querySelectorAll('.target-safe,.target-mine').length"),'答案未正常显示');
    const answers="[...q('board').querySelectorAll('.target-safe,.target-mine')].map(cell=>cell.dataset.cell)";
    const visibleAnswers=await page(answers);
    await page("q('closeProof').click()");
    assert.deepEqual(await page(answers),visibleAnswers,'关窗不应移除独立的答案高亮');
  });


  await t.test('等待自动求解核对时继续同步展示后台核验与推导',async()=>{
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
        if(data.kind==='classify' && !window.resumeJudgment) {window.judgmentWaiting=true; return;}
        return post.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
    const caption="q('proofContent').querySelector('.proof-caption')?.textContent";
    const snapshot=()=>page(`({clues:q('currentClues').textContent,caption:${caption},
      progress:q('proofProgress').textContent})`);
    await until(()=>page(`window.releaseVerified && ${caption} && q('proofProgress').textContent.includes('尚未确认最短')`),
      '未展示后台核验前的推导');
    const before=await snapshot();
    await page('releaseVerified()');
    await until(()=>page("typeof releaseVerifiedChain==='function'"),'未取得待展示的新链');
    await page("q('solve').click()");
    await until(()=>page('window.judgmentWaiting'),'自动求解未开始核对当前棋盘');
    assert.deepEqual(await snapshot(),before,'自动求解核对期间推进了摘要或清除了核验状态');
    await page('releaseVerifiedChain()');
    await until(()=>page(`q('currentClues').textContent==='6' && ${caption}?.includes('共享域推导链') &&
      !q('proofProgress').textContent`),'自动求解等待期间未同时展示已核验的新链及摘要');
    const verified=await snapshot();
    await page("q('solve').click()");
    assert.deepEqual(await snapshot(),verified,'停止自动求解后丢失了已经核验的推导');
    await page("window.resumeJudgment=true;q('solve').click()");
    await until(()=>page("q('roundProgress').value>0 && !q('operationRound').hidden"),'恢复自动求解后没有确认格子');
  });


  await t.test('完整结论已到达时跳过尚未展示的旧主证明链',async()=>{
    await loadGame('!~!)B<PHKp1',undefined,()=>page(`(() => {
      const post=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        const receive=this.onmessage;
        if(data.kind==='shortest') this.onmessage=event=>{
          if(event.data.progress?.batchPending) window.releasePrimary=()=>{
            window.holdPrimary=true; receive.call(this,event);
          };
          if(!event.data.progress) window.releaseBatch=()=>{
            receive.call(this,event);
          };
        };
        if(data.kind==='proof-chain' && window.holdPrimary) {
          if(data.conclusions.length===1) {window.primaryWaiting=true; return;}
          window.finalRequested=true;
        }
        return post.call(this,data,...rest);
      };
    })()`));
    await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
    await until(()=>page("window.releasePrimary && window.releaseBatch && q('proofContent').querySelector('.formula')"),'未取得快速和精确证明');
    await page('releasePrimary()');
    await until(()=>page('window.primaryWaiting'),'未开始计算主证明链');
    await page('releaseBatch()');
    await until(()=>page('window.finalRequested'),'旧链未结束时没有开始请求完整结论的推导',3000);
    await until(()=>page("!q('proofProgress').textContent && q('proofContent').querySelector('.targets.safe') && q('proofContent').querySelector('.targets.mine')"),
      '完整推导和结论未展示');
  });


  await t.test('后台核验更新时保留公式按钮焦点和阅读位置',async()=>{
    await loadGame('!~!+J:eVyiz!}');
    await page(`(() => {
      const send=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind==='shortest') {
          const receive=this.onmessage;
          this.onmessage=event=>{if(!event.data.progress) window.deliverShortest=()=>receive.call(this,event);};
        }
        return send.call(this,data,...rest);
      };
      q('reasonMenu').click();q('hint').click();
    })()`);
    await until(()=>page("!!window.deliverShortest && !!q('proof').querySelector('.proof-cell')"),'后台结果未就绪');
    await page("q('proof').style.maxHeight='100px';q('proof').querySelector('.proof-cell').focus({preventScroll:true});q('proof').scrollTop=35");
    assert.equal(await page("q('proof').scrollTop"),35);
    await page('deliverShortest()');
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最短')"),'后台结果未显示');
    assert.equal(await page("q('proof').contains(document.activeElement)"),true);
    assert.equal(await page("q('proof').scrollTop"),35);
  });


  await t.test('等待最短推导时，技巧提示仍按结论第二行联动高亮',async()=>{
    await loadGame();
    await page(`const sendLegacyTest=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...rest) {
        if(data.kind!=='shortest') return sendLegacyTest.call(this,data,...rest);
      };
      q('reasonMenu').click(); q('hint').click()`);
    // 暂停精确结果，独立核验计算期间保留的技巧推导。
    await until(()=>page("!!q('proof').querySelector('.conclusion-safe .formula-chain')"),'连续结论未渲染');
    const preview=await page(`(() => {
      const board=q('board');
      const [first,second]=q('proof').querySelector('.conclusion-safe .formula-chain').children;
      const hover=target=>target.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
      const cells=()=>[...board.querySelectorAll('.cell.proof-preview')].map(cell=>Number(cell.dataset.cell));
      const fill=kind=>{const path=board.querySelector('.board-proof path.'+kind+':not(.boundary)');
        return path ? getComputedStyle(path).fill : null;};
      hover(first);
      const whole={cells:cells(),positive:fill('positive'),negative:fill('negative')};
      hover(first.querySelector('.proof-cell'));
      const answer=cells();
      hover(second.querySelector('.proof-cell'));
      return {whole,answer,term:cells()};
    })()`);
    assert.deepEqual(preview,{
      whole:{cells:[3,4,8,11,15,20,21],positive:'rgb(169, 117, 233)',negative:'rgb(241, 206, 70)'},
      answer:[9],term:[11]
    });
    await page("q('closeProof').click();Worker.prototype.postMessage=sendLegacyTest");
  });


  await t.test('最短推导先展示整理后的原式，再逐行移项、放缩和高亮',async()=>{
    await loadGame();
    await page("q('reasonMenu').click();q('hint').click()");
    await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最短')"),'最短推导未就绪');
    const proof=await page(`(() => {
      const row=q('proof').querySelector('.conclusion-safe');
      const lines=[...row.querySelectorAll('.formula-chain-row')];
      const references=[...row.querySelectorAll('.proof-note .equation-number')];
      const original=row.previousElementSibling;
      const originalRefs=[...original.querySelectorAll('.proof-note .equation-number')];
      const hover=target=>target.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
      const cells=()=>[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>Number(cell.dataset.cell));
      hover(original);
      const board=q('board');
      const positive=board.querySelector('.board-proof .positive:not(.boundary)');
      const originalHighlight={cells:cells(),fill:positive && getComputedStyle(positive).fill,
        negative:!!board.querySelector('.board-proof .negative')};
      hover(lines[0]);
      const whole=cells();
      hover(lines[0].querySelector('.proof-cell'));
      return {
        operators:lines.map(line=>line.firstElementChild.textContent),
        final:lines.at(-1).lastElementChild.textContent,
        refs:references.map(el=>Number(el.textContent)),
        originalRefs:originalRefs.map(el=>Number(el.textContent)),
        originalFormula:original.querySelector('.formula').textContent,originalHighlight,
        circled:references.every(el=>getComputedStyle(el).borderTopWidth==='1px' && parseFloat(getComputedStyle(el).borderTopLeftRadius)>0),
        markers:[...q('proof').querySelectorAll('.proof-line')].map(el=>el.querySelectorAll('.equation-marker').length),
        whole, answer:cells(),
      };
    })()`);
    assert.match(proof.originalFormula,/^[^−]+ = 1$/);
    delete proof.originalFormula;
    assert.deepEqual(proof,{
      operators:['','=','≤','='],final:'0',refs:[6],originalRefs:[3,5,1,2,4],circled:true,markers:[1,1,1,1,1,1,1],
      originalHighlight:{cells:[2,3,4,8,9,15,20,21],fill:'rgb(169, 117, 233)',negative:false},
      whole:[2,3,4,8,15,20,21],answer:[9],
    });
  });


  await t.test('点击棋盘坐标按矩形增加或减去选区',async()=>{
    await loadGame();
    await watchAudio();
    await click('selectionMenu');
    await until(()=>page('pitches.length>0'),'音频未随点击解锁');
    assert.equal(await page('pitches.at(-1)'),700,'普通点击应使用单音');
    await page(`window.axis=name=>q('board').querySelector('button.axis[aria-label="'+name+'"]');
      window.areas=[];
      const post=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...args) {
        if(data.rectangleWeights instanceof Map && data.weights instanceof Map) areas.push([...data.weights].sort((a,b)=>a[0]-b[0]));
        return post.call(this,data,...args);
      };`);
    const expectArea=weights=>until(()=>page(`JSON.stringify(areas.at(-1))===${JSON.stringify(JSON.stringify(weights))}`),
      `选区未更新为 ${JSON.stringify(weights)}`);
    const corner='选择全盘', row='选择第 1 行', column='选择 B 列';
    const names=[corner,row,column];
    assert.equal(await page(`${JSON.stringify(names)}.every(name=>axis(name)?.disabled)`),true);
    const cellGeometry=`JSON.stringify([...q('board').querySelectorAll('[data-cell]')].map(el=>
      [el.offsetLeft,el.offsetTop,el.offsetWidth,el.offsetHeight]))`;
    const before=await page(cellGeometry);
    await page("q('selectionAdd').click()");
    assert.equal(await page(cellGeometry),before);
    const clickAxis=async name=>{
      const [x,y,hit]=await page(`(() => {
        const el=axis(${JSON.stringify(name)}), {x,y,width,height}=el.getBoundingClientRect();
        const cx=x+width/2,cy=y+height/2;
        return [cx,cy,document.elementFromPoint(cx,cy)?.closest('button')===el && !el.disabled];
      })()`);
      assert.equal(hit,true,`${name}不可点击`);
      for(const type of ['mousePressed','mouseReleased']) {
        await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
      }
    };
    await page('pitches.length=0');
    await clickAxis(row);
    assert.deepEqual(await page('pitches'),[520],'坐标轴添加选区不应叠加普通点击音');
    await expectArea([[1,1],[2,1],[3,1],[4,1]]);
    await until(()=>page("q('selectionTerms').textContent==='A1:E1'"),'整行没有按首尾坐标显示');
    await page("q('selectionUndo').click()");
    assert.equal(await page("q('selectionReadout').hidden"),true);
    await page("q('selectionRedo').click();q('selectionSubtract').click()");
    await page('pitches.length=0');
    await clickAxis(column);
    assert.deepEqual(await page('pitches'),[680],'减去选区有独立反馈');
    const subtracted=[[2,1],[3,1],[4,1],[11,-1],[16,-1],[21,-1]];
    await expectArea(subtracted);
    await page("pitches.length=0;q('selectionUndo').click()");
    assert.deepEqual(await page('pitches'),[520],'撤销减去选区时播放上滑音');
    await expectArea([[1,1],[2,1],[3,1],[4,1]]);
    await page("pitches.length=0;q('selectionRedo').click()");
    assert.deepEqual(await page('pitches'),[680],'重做减去选区时播放下滑音');
    await expectArea(subtracted);
    await page("q('selectionUndo').click();q('selectionUndo').click();q('selectionAdd').click()");
    await size(375,720);
    await page('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',true);
    const alignment=await page(`(() => {
      const mid=el=>{const {x,y,width,height}=el.getBoundingClientRect();return [x+width/2,y+height/2];};
      const [corner,row,column]=${JSON.stringify(names)}.map(name=>mid(axis(name)));
      const first=mid(q('board').querySelector('[data-cell="0"]'));
      const second=mid(q('board').querySelector('[data-cell="1"]'));
      return [corner[0]-row[0],corner[1]-column[1],first[1]-row[1],second[0]-column[0]];
    })()`);
    assert.ok(alignment.every(delta=>Math.abs(delta)<.5),`坐标轴未对齐：${alignment}`);
    await clickAxis(corner);
    const covered=[1,2,3,4,5,8,9,11,13,15,16,17,18,20,21,23,24];
    await expectArea(covered.map(cell=>[cell,1]));
    await until(()=>page("q('selectionBounds').textContent==='6'"),'全盘雷数未正确显示');
    await until(()=>page("q('selectionTerms').textContent==='A1:E5'"),'全盘没有合并为一个矩形');
    await page("q('selectionUndo').click()");
    await clickAxis('选择 C 列');
    await until(()=>page("q('selectionTerms').textContent==='C1:C5'"),'整列没有按首尾坐标显示');
    await page("q('selectionAdd').click();q('editMode').click()");
    assert.equal(await page(`${JSON.stringify(names)}.every(name=>axis(name)?.disabled)`),true);
  });


  await t.test('编辑器红标历史按恢复和移除播放音效',async()=>{
    await loadGame();
    await watchAudio();
    await click('editMode');
    await until(()=>page('pitches.length>0'),'音频未随点击解锁');
    const results=await page(`(() => {
      const cell=q('board').querySelector('[data-cell="1"]');
      q('markMenu').click();
      q('markFlower').querySelector('[data-ink="x"]').click();
      return [cell,cell,q('undoMark'),q('redoMark')].map(button=>{
        pitches.length=0;
        button.click();
        return [[...pitches],!!q('board').querySelector('.board-ink .red')];
      });
    })()`);
    assert.deepEqual(results,[[[410,615],true],[[615,410],false],[[410,615],true],[[615,410],false]]);
  });


  await t.test('编辑器可新建和编辑局面，回到游戏时恢复原棋盘',async()=>{
    await loadGame();
    const snapshot=()=>page(`({size:q('size').textContent,cells:[...q('board').querySelectorAll('[data-cell]')]
      .map(node=>node.getAttribute('aria-label'))})`);
    const playing=await snapshot();
    await click('editMode');
    await page(`q('editWidth').value=4;q('editHeight').value=3;q('blankPosition').click()`);
    await until(()=>page("q('board').querySelectorAll('[data-cell]').length===12"),'编辑器未新建棋盘');
    await page(`q('board').querySelector('[data-cell="0"]').click()`);
    assert.equal(await page("q('totalMines').textContent"),'1 雷');
    assert.equal(await page(`q('board').querySelector('[data-cell="0"]').classList.contains('edit-mine')`),true);
    await page(`q('mineTools').querySelector('[data-edit="open"]').click();q('board').querySelector('[data-cell="1"]').click()`);
    assert.equal(await page(`q('board').querySelector('[data-cell="1"]').textContent`),'1');
    await page(`q('editTools').querySelector('[data-draft="numbers"]').click()`);
    assert.equal(await page("q('numberTools').hidden"),false);
    await until(()=>page("!q('draftMines').disabled && !!q('draftMines').querySelector('option[value=\"2\"]')"),'未计算出可选总雷数');
    await page(`q('draftMines').value=2;q('draftMines').dispatchEvent(new Event('change'))`);
    assert.equal(await page("q('totalMines').textContent"),'2 雷');
    await click('gameMode');
    assert.deepEqual(await snapshot(),playing);
  });
}));
