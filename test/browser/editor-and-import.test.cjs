const assert=require('node:assert/strict');
const test=require('node:test');
const {skip,withBrowser,until}=require('./harness.cjs');

test("浏览器实测（7/12）：editor-and-import",{skip,timeout:150000},t=>withBrowser(t,async({t,send,page,size,click,loadGame})=>{

  await t.test('编辑器快捷键优先作用于悬停格并保留表单输入',async()=>{
    await loadGame();
    const shortcutHints=()=>page(`Array.from(q('editTools').querySelectorAll('.editor-shortcuts'))
      .filter(hint=>hint.getClientRects().length)
      .map(hint=>Array.from(hint.querySelectorAll('kbd'),key=>key.textContent))`);
    assert.deepEqual(await shortcutHints(),[]);
    await click('editMode');
    assert.deepEqual(await shortcutHints(),[['M','O','F','?']]);
    await page(`q('editWidth').value=3;q('editHeight').value=3;q('blankPosition').click();
      window.cell=i=>q('board').querySelector('[data-cell="'+i+'"]');
      cell(0).focus()`);
    const hover=async i=>{
      const point=await page(`(() => {const {x,y,width,height}=cell(${i}).getBoundingClientRect();
        return {x:x+width/2,y:y+height/2};})()`);
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
    };
    const press=async (key,code,extra={})=>{
      await send('Input.dispatchKeyEvent',{type:'keyDown',key,code,...extra});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key,code,...extra});
    };
    const has=(i,name)=>page(`cell(${i}).classList.contains('${name}')`);
    await hover(4);
    await press('m','KeyM');
    assert.equal(await has(4,'edit-mine'),true,'鼠标指向中心格时应直接标雷');
    assert.equal(await has(0,'edit-mine'),false);
    await press('m','KeyM',{autoRepeat:true});
    assert.equal(await has(4,'edit-mine'),true);
    await press('f','KeyF');
    assert.equal(await has(4,'flagged'),true);
    assert.equal(await has(0,'flagged'),false);
    assert.equal(await page("q('mineTools').querySelector('[aria-pressed=true]').dataset.edit"),'mine');
    await page(`q('markMenu').click();q('markFlower').querySelector('[data-ink="x"]').click()`);
    assert.equal(await page("q('board').classList.contains('writing-ink')"),true);
    await press('f','KeyF');
    assert.equal(await has(4,'flagged'),true,'画笔开启时不应切换旗子');
    await press('m','KeyM');
    assert.equal(await has(4,'edit-mine'),true,'画笔开启时不应改动雷位');
    await press('Escape','Escape');
    await hover(1);
    await press('o','KeyO');
    assert.equal(await has(1,'open'),true);
    assert.equal(await page('cell(1).textContent'),'1');
    await press('o','KeyO');
    assert.equal(await has(1,'covered'),true);

    await page(`q('editTools').querySelector('[data-draft="numbers"]').click();cell(0).focus()`);
    assert.deepEqual(await shortcutHints(),[['0–8','?','Delete','Backspace']]);
    await hover(4);
    await press('8','Numpad8',{isKeypad:true,location:3});
    assert.equal(await page('cell(4).textContent'),'8');
    assert.equal(await has(0,'covered'),true);
    await press('9','Numpad9',{isKeypad:true,location:3});
    assert.equal(await page('cell(4).textContent'),'8');
    await page("q('editWidth').focus()");
    await press('2','Numpad2',{isKeypad:true,location:3});
    assert.equal(await page('cell(4).textContent'),'8');
    await page('cell(0).focus()');
    await press('Delete','Delete');
    assert.equal(await has(4,'covered'),true);
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:0,y:0});
    await press('1','Digit1');
    assert.equal(await page('cell(0).textContent'),'1');
    await size(240,360);
    assert.deepEqual(await shortcutHints(),[['0–8','?','Delete','Backspace']]);
    assert.equal(await page(`(() => {
      const hint=q('numberTools').querySelector('.editor-shortcuts');
      return hint.scrollWidth<=hint.clientWidth && hint.getBoundingClientRect().right<=innerWidth;
    })()`),true,'窄屏快捷键提示应完整换行');
    await page("q('gameMode').click()");
    assert.deepEqual(await shortcutHints(),[]);
  });


  await t.test('设置区无常驻草稿标记校验，导出和载入均报告无法证实的旗标',async()=>{
    await loadGame();
    await click('editMode');
    await page(`q('editWidth').value=3;q('editHeight').value=3;q('blankPosition').click();
      const first=q('board').querySelector('[data-cell="0"]');
      first.click();
      q('mineTools').querySelector('[data-edit="flag"]').click();
      first.click()`);
    assert.equal(await page("!!q('draftMarkStatus')"),false);
    await page("q('exportPosition').click()");
    await until(()=>page("q('seedDialog').open || q('operationText').textContent.includes('局面未导出')"),'导出核验未结束');
    assert.equal(await page("q('seedDialog').open"),false,'无法证实的旗标不能随草稿导出');
    assert.match(await page("q('operationText').textContent"),/A1 的旗子尚不能由公开线索证实/);
    await page("q('playPosition').click()");
    await until(()=>page("q('operationText').textContent.includes('A1 的旗子尚不能由公开线索证实')"),'载入未报告无法证实的旗标');
    assert.equal(await page("q('editMode').getAttribute('aria-pressed')"),'true');
  });


  await t.test('草稿红标与公开线索冲突时拒绝导出和载入，修正后允许',async()=>{
    await loadGame();
    const importDraft=async seed=>{
      await page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
      await until(()=>page("!q('seedDialog').open && !q('playPosition').disabled"),'草稿未就绪');
    };
    for(const numbers of [false,true]) {
      await page("q('editMode').click()");
      const [wrong,correct]=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        const position=${numbers}?codec.numbers(3,1,1,'1..'):codec.create(3,1,'210');
        position.notes=[[[1,{symbol:'/',level:0}],[2,{symbol:'x',level:0}]]];
        const wrong=codec.encode(position);
        position.notes=[[[1,{symbol:'x',level:0}],[2,{symbol:'/',level:0}]]];
        return [wrong,codec.encode(position)];
      })()`);
      await importDraft(wrong);
      const checkConflict=label=>until(()=>page(`(() => {
        const status=q('operationText');
        return !status.hidden && status.dataset.tone==='error' &&
          status.textContent.includes(${JSON.stringify(label)}) &&
          status.textContent.includes('B1 的红斜杠与公开线索冲突') &&
          status.textContent.includes('C1 的红叉与公开线索冲突');
      })()`),`${label}时未报告冲突红标`);
      await page("q('exportPosition').click()");
      assert.equal(await page("q('seedDialog').open"),false,'核对通过之前不能打开导出窗口');
      await checkConflict('未导出');
      assert.equal(await page("q('seedDialog').open"),false);
      await page("q('playPosition').click()");
      await checkConflict('未载入');
      assert.equal(await page("q('editMode').getAttribute('aria-pressed')"),'true');

      await importDraft(correct);
      await page("q('exportPosition').click()");
      await until(()=>page("q('seedDialog').open && !q('copyPosition').hidden"),'正确的红标未能导出');
      assert.equal(await page("q('positionSeedText').value"),correct);
      await page("q('closeSeedDialog').click()");
      await until(()=>page("!q('seedDialog').open"),'种子窗口未关闭');
      await page("q('playPosition').click()");
      await until(()=>page("q('gameMode').getAttribute('aria-pressed')==='true' && q('operationText').textContent.includes('已将编辑局面载入游戏')"),
        '正确的红标未能载入游戏');
    }
  });


  await t.test('无法证实的草稿红标保留在编辑器，导出和载入均提示坐标',async()=>{
    await loadGame(undefined,()=>size(390,640));
    await click('editMode');
    const seed=await page(`(() => {
      const codec=makePositionSeeds(makeMinesEngine().adj);
      return codec.encode(codec.numbers(3,1,1,'.1.',[],[[0,0,0],[2,1,0]]));
    })()`);
    await page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
    await until(()=>page("!q('seedDialog').open && !q('playPosition').disabled"),'有未证实红标的草稿应可在编辑器继续编辑');
    for(const [button,label] of [['exportPosition','未导出'],['playPosition','未载入']]) {
      await page(`q('${button}').scrollIntoView({block:'center'});q('${button}').click()`);
      await until(()=>page(`q('seedDialog').open || (!q('${button}').disabled &&
        q('operationText').dataset.tone==='error' && q('operationText').textContent.includes('${label}'))`),
        `${label}时未结束核验`);
      assert.equal(await page("q('seedDialog').open"),false,'无法证实的红标不能随种子导出');
      assert.equal(await page("q('editMode').getAttribute('aria-pressed')"),'true');
      await until(()=>page(`(() => {
        const {top,bottom}=q('operationText').getBoundingClientRect();
        return top>=0 && bottom<=innerHeight;
      })()`),`${label}提示应在窄屏上可见`,1500);
      assert.match(await page("q('operationText').textContent"),/A1 的红叉尚不能由公开线索证实.*C1 的红斜杠尚不能由公开线索证实/);
    }
  });


  await t.test('多处旗标未证实时，三个入口仍优先显示红标冲突的坐标',async()=>{
    await loadGame();
    const seed=await page(`(() => {
      const codec=makePositionSeeds(makeMinesEngine().adj);
      return codec.encode(codec.numbers(10,1,3,'1.........',[2,3,4,5,6,7],[[1,1,0]]));
    })()`);
    const submit=()=>page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
    const conflict='B1 的红斜杠与公开线索冲突';
    const hint=/^局面未(?:导出|载入)：B1 的红斜杠与公开线索冲突；.*另有 1 处。$/;
    await click('editMode');
    await submit();
    await until(()=>page("!q('seedDialog').open && !q('playPosition').disabled"),'多标记草稿未就绪');
    for(const [button,action] of [['exportPosition','导出'],['playPosition','载入']]) {
      await page(`q('${button}').click()`);
      const message=await until(()=>page(`q('operationText').textContent.startsWith('局面未${action}：') && q('operationText').textContent`),`未报告${action}失败`);
      assert.match(message,hint,`${action}应优先报告 ${conflict}`);
      assert.equal(await page("!q('seedDialog').open && q('editMode').getAttribute('aria-pressed')==='true'"),true);
    }
    await page("q('gameMode').click()");
    await submit();
    const message=await until(()=>page("q('seedFeedback').dataset.tone==='error' && q('seedFeedback').textContent"),'游戏导入未报告冲突');
    assert.match(message,hint);
  });


  await t.test('矮屏导入失败自动显示批量冲突，并可用键盘重试',async()=>{
    const press=async(key,windowsVirtualKeyCode,modifiers=0)=>{
      const params={key,code:key,windowsVirtualKeyCode,modifiers};
      await send('Input.dispatchKeyEvent',{...params,type:'keyDown',...(key==='Enter'?{text:'\r'}:{})});
      await send('Input.dispatchKeyEvent',{...params,type:'keyUp'});
    };
    for(const height of [220,170]) {
      await loadGame(undefined,()=>size(240,height));
      await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        q('importPosition').click();
        q('positionSeedText').value=codec.encode(codec.numbers(10,1,3,'1.........',[2,3,4,5,6,7],[[1,1,0]]));
        q('confirmImport').focus();
        const post=Worker.prototype.postMessage;
        Worker.prototype.postMessage=function(data,...args) {
          if(data.kind!=='classify') return post.call(this,data,...args);
          Worker.prototype.postMessage=post;
          setTimeout(()=>post.call(this,data,...args),150);
        };
      })()`);
      await press('Enter',13);
      await until(()=>page(`(() => {
        const feedback=q('seedFeedback'), dialog=q('seedDialog');
        if(feedback.dataset.tone!=='error') return false;
        const message=feedback.getBoundingClientRect(), viewport=dialog.getBoundingClientRect();
        const visibleHeight=Math.min(message.height,dialog.clientHeight);
        return message.top>=viewport.top && message.top+visibleHeight<=viewport.bottom+1;
      })()`),`${height}px 高的导入窗口应从第一处冲突开始显示能容纳的提示`,1500);
      assert.match(await page("q('seedFeedback').textContent"),/^局面未载入：B1 的红斜杠与公开线索冲突/);
      assert.equal(await page("document.activeElement.id"),'seedFeedback','错误可见时键盘焦点应留在提示上');
      if(height===170) {
        const scroll=await page("q('seedDialog').scrollTop");
        await press('PageDown',34);
        await until(()=>page(`q('seedDialog').scrollTop>${scroll+10}`),'Page Down 未滚动弹窗内的错误提示',800);
      }
      await press('Tab',9,8);
      assert.equal(await page("document.activeElement===q('positionSeedText')"),true,'Shift+Tab 应回到种子输入框');
      await page("q('positionSeedText').select()");
      const corrected=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        return codec.encode(codec.create(3,1,'210'));
      })()`);
      await send('Input.insertText',{text:corrected});
      await press('Tab',9);
      assert.equal(await page("document.activeElement===q('confirmImport') && !q('confirmImport').disabled"),true);
      await press('Enter',13);
      await until(()=>page("!q('seedDialog').open && q('board').querySelectorAll('[data-cell]').length===3"),'键盘重试未导入修正后的种子');
    }
  });


  await t.test('矮屏导入核验失败时保留关闭按钮的键盘焦点',async()=>{
    await loadGame(undefined,()=>size(240,170));
    await page(`(() => {
      const codec=makePositionSeeds(makeMinesEngine().adj);
      q('importPosition').click();
      q('positionSeedText').value=codec.encode(codec.numbers(10,1,3,'1.........',[2,3,4,5,6,7],[[1,1,0]]));
      const post=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...args) {
        if(data.kind!=='classify') return post.call(this,data,...args);
        Worker.prototype.postMessage=post;
        window.resumeSeedCheck=()=>post.call(this,data,...args);
      };
      q('confirmImport').focus();
      q('confirmImport').click();
    })()`);
    await until(()=>page("typeof resumeSeedCheck==='function' && q('confirmImport').disabled"),'导入核验未开始');
    await page("q('positionSeedText').focus()");
    const back={key:'Tab',code:'Tab',windowsVirtualKeyCode:9,modifiers:8};
    await send('Input.dispatchKeyEvent',{...back,type:'keyDown'});
    await send('Input.dispatchKeyEvent',{...back,type:'keyUp'});
    assert.equal(await page("document.activeElement.id"),'closeSeedDialog');
    const scroll=await page("q('seedDialog').scrollTop");
    await page('resumeSeedCheck()');
    await until(()=>page("q('seedFeedback').dataset.tone==='error' && !q('confirmImport').disabled"),'无效种子没有报告核验失败');
    assert.match(await page("q('seedFeedback').textContent"),/B1 的红斜杠与公开线索冲突/);
    assert.equal(await page("document.activeElement.id"),'closeSeedDialog','错误提示不应抢走关闭按钮的焦点');
    assert.equal(await page("q('seedDialog').scrollTop"),scroll,'错误提示不应滚走当前操作');
    const enter={key:'Enter',code:'Enter',windowsVirtualKeyCode:13};
    await send('Input.dispatchKeyEvent',{...enter,type:'keyDown',text:'\r'});
    await send('Input.dispatchKeyEvent',{...enter,type:'keyUp'});
    await until(()=>page("!q('seedDialog').open"),'按 Enter 未关闭种子窗口');
  });


  await t.test('草稿导出核验可取消，忽略迟到结果且允许重试',async()=>{
    await loadGame();
    await click('editMode');
    const [invalid,valid]=await page(`(() => {
      const codec=makePositionSeeds(makeMinesEngine().adj);
      return [codec.encode(codec.numbers(3,1,1,'1..',[2],[[2,1,0]])),
        codec.encode(codec.numbers(3,1,1,'1..',[1],[[2,1,0]]))];
    })()`);
    const importSeed=async seed=>{
      await page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
      await until(()=>page("!q('seedDialog').open && !q('playPosition').disabled"),'种子未载入草稿');
    };
    await importSeed(invalid);
    await page("q('exportPosition').click()");
    await until(()=>page("q('seedDialog').open || q('operationText').textContent.includes('局面未导出')"),'混合标记未结束核验');
    assert.equal(await page("q('seedDialog').open"),false);
    assert.match(await page("q('operationText').textContent"),/C1 的旗子与公开线索冲突/);

    await importSeed(valid);
    await page(`(() => {
      const post=Worker.prototype.postMessage;
      window.exportProbe={paused:true,cancelled:0};
      Worker.prototype.postMessage=function(data,...args) {
        if(data.kind==='classify' && exportProbe.paused) {
          const receive=this.onmessage;
          const terminate=this.terminate.bind(this);
          this.terminate=()=>{exportProbe.cancelled++;terminate();};
          exportProbe.late=()=>receive({data:{status:'complete',state:['open','mine','safe']}});
          return;
        }
        return post.call(this,data,...args);
      };
    })()`);
    for(const [index,action] of ['button','escape'].entries()) {
      await page("q('exportPosition').click()");
      assert.equal(await page("q('board').getAttribute('aria-busy')"),'true');
      assert.equal(await page("q('cancelDraftCheck')?.hidden"),false,'核验期间应显示可用的取消按钮');
      assert.equal(await page("q('seedDialog').open"),false);
      if(action==='button') await click('cancelDraftCheck');
      else await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await until(()=>page("q('cancelDraftCheck').hidden && !q('editWidth').disabled && !q('gameMode').disabled"),'取消后未恢复草稿编辑');
      assert.equal(await page('exportProbe.cancelled'),index+1,'取消应终止本次核验');
      await page('exportProbe.late()');
      assert.equal(await page("q('seedDialog').open || q('operationText').dataset.tone==='error'"),false,'取消后的迟到结果不应打开窗口或报错');
    }
    await page("exportProbe.paused=false;q('exportPosition').click()");
    await until(()=>page("q('seedDialog').open && q('cancelDraftCheck').hidden"),'重试没有导出');
    assert.equal(await page("q('positionSeedText').value"),valid);
    await page("q('closeSeedDialog').click()");
    await until(()=>page("!q('seedDialog').open"),'导出窗口未关闭');
    await page(`q('gameMode').click();q('importPosition').click();q('positionSeedText').value=${JSON.stringify(valid)};q('confirmImport').click()`);
    await until(()=>page("!q('seedDialog').open && q('operationText').textContent==='已导入局面。'"),'正确种子未能重新导入游戏');
  });


  await t.test('载入游戏核验可在窄屏取消，保留草稿并忽略迟到结果',async()=>{
    await loadGame(undefined,()=>size(390,640));
    await click('editMode');
    await page(`(() => {
      const codec=makePositionSeeds(makeMinesEngine().adj);
      q('importPosition').click();
      q('positionSeedText').value=codec.encode(codec.numbers(3,1,1,'1..',[1],[[2,1,0]]));
      q('confirmImport').click();
    })()`);
    await until(()=>page("!q('seedDialog').open && !q('playPosition').disabled"),'草稿未就绪');
    await page(`(() => {
      const post=Worker.prototype.postMessage;
      window.loadProbe={paused:true,jobs:[]};
      Worker.prototype.postMessage=function(data,...args) {
        if(data.kind!=='classify' || !loadProbe.paused) return post.call(this,data,...args);
        const receive=this.onmessage, terminate=this.terminate.bind(this);
        const job={late:()=>receive({data:{status:'complete',state:['open','mine','safe']}})};
        loadProbe.jobs.push(job);
        this.terminate=()=>{job.cancelled=true;terminate();};
      };
    })()`);
    const start=async()=>{
      await page("q('playPosition').scrollIntoView({block:'center'})");
      await click('playPosition');
      assert.equal(await page("q('board').getAttribute('aria-busy')"),'true');
      assert.equal(await page("q('draftCheckStatus')?.textContent"),'载入前正在核对旗子和红标…');
      assert.equal(await page("q('cancelDraftCheck')?.hidden"),false);
    };
    await start();
    await click('cancelDraftCheck');
    const editing="q('editMode').getAttribute('aria-pressed')==='true'";
    const unlocked="!q('editWidth').disabled && !q('gameMode').disabled && q('board').getAttribute('aria-busy')==='false'";
    await until(()=>page(`${editing} && ${unlocked}`),'取消载入后未恢复编辑');
    assert.equal(await page("document.activeElement.id"),'playPosition');
    await page("q('board').querySelector('[data-cell=\"1\"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}))");
    assert.equal(await page("q('board').querySelector('[data-cell=\"1\"]').classList.contains('flagged')"),false,'取消后仍不能编辑旗标');
    await page("q('board').querySelector('[data-cell=\"1\"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}))");
    await start();
    await page('loadProbe.jobs[0].late()');
    assert.equal(await page(`${editing} && q('board').getAttribute('aria-busy')==='true' && !q('cancelDraftCheck').hidden`),true,'旧结果影响了新核验');
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await until(()=>page(`${editing} && ${unlocked} && q('cancelDraftCheck').hidden`),'Esc 未取消载入');
    await page('loadProbe.jobs[1].late()');
    assert.deepEqual(await page('loadProbe.jobs.map(job=>job.cancelled)'),[true,true]);
    assert.equal(await page(`${editing} && q('operationText').textContent==='已取消载入游戏。'`),true);
    await page("loadProbe.paused=false;q('playPosition').click()");
    await until(()=>page(`!(${editing}) && q('operationText').textContent==='已将编辑局面载入游戏。'`),'重试未载入游戏');
    assert.equal(await page("q('cancelDraftCheck').hidden && q('draftCheckStatus').hidden"),true);
  });


  await t.test('游戏导入重试时替换旧错误，核对期间锁定输入并可取消',async()=>{
    await loadGame();
    const seeds=await page(`(() => {
      const codec=makePositionSeeds(makeMinesEngine().adj);
      return [codec.encode(codec.numbers(3,1,1,'1..',[2])),
        codec.encode(codec.numbers(3,1,1,'1..',[1]))];
    })()`);
    const submit=seed=>page(`q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
    await page("q('importPosition').click()");
    await submit(seeds[0]);
    await until(()=>page("q('seedFeedback').textContent.includes('C1 的旗子与公开线索冲突')"),'无效种子没有报告旗标冲突');
    assert.equal(await page("q('positionSeedText').readOnly || q('confirmImport').disabled"),false,'失败后应允许修改种子');
    const originalSize=await page("q('size').textContent");
    await page(`(() => {
      const post=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(data,...args) {
        if(data.kind!=='classify') return post.call(this,data,...args);
        const receive=this.onmessage;
        window.finishOldImport=()=>receive({data:{status:'complete',state:['open','mine','safe']}});
        Worker.prototype.postMessage=post;
      };
    })()`);
    await submit(seeds[1]);
    assert.equal(await page("q('seedFeedback').textContent"),'正在核对局面，关闭窗口可取消。');
    assert.notEqual(await page("q('seedFeedback').dataset.tone"),'error');
    assert.equal(await page("q('positionSeedText').readOnly && q('confirmImport').disabled"),true,'核对期间应锁定本次提交的种子');
    await page("q('closeSeedDialog').click()");
    await until(()=>page("!q('seedDialog').open && !q('importPosition').disabled"),'取消后没有恢复导入入口');
    await page('finishOldImport()');
    assert.equal(await page("q('size').textContent"),originalSize,'取消后不应载入旧种子');
    await page("q('importPosition').click()");
    assert.equal(await page("q('positionSeedText').readOnly || q('confirmImport').disabled || !!q('seedFeedback').textContent"),false,'重新打开导入窗口应允许输入并清除状态');
    await submit(seeds[1]);
    await until(()=>page("!q('seedDialog').open && q('operationText').textContent==='已导入局面。'"),'重试没有载入正确种子');
    assert.equal(await page("q('board').querySelectorAll('[data-cell]').length"),3);
    assert.equal(await page("q('board').querySelector('[data-cell=\"1\"]').classList.contains('flagged')"),true);
  });
}));
