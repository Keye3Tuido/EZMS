const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {join}=require('node:path');
const test=require('node:test');
const {skip,withBrowser,until}=require('./harness.cjs');

test("浏览器实测（11/12）：tools-and-generation",{skip,timeout:150000},t=>withBrowser(t,async({t,send,page,size,loadGame})=>{

  await t.test('悬浮工具入口使用圆形按钮',async()=>{
    await loadGame();
    const radii=await page(`[...q('toolDock').querySelectorAll('.launcher:not([hidden])')].map(button=>
      [button.id, getComputedStyle(button).borderTopLeftRadius])`);
    assert.deepEqual(radii,[['markMenu','50%'],['selectionMenu','50%'],['reasonMenu','50%']]);
  });


  await t.test('已保存关闭动画的浏览器仍播放动效且没有动画开关',async()=>{
    await page("localStorage.setItem('ms-motion-mode','reduced')");
    try {
      await loadGame(undefined,undefined,()=>page(`(() => {
        const board=q('board'), animate=board.animate;
        board.animate=function(...args){
          this.dataset.boardAnimationStarted='true';
          return animate.apply(this,args);
        };
      })()`));
      assert.equal(await page("q('board').dataset.boardAnimationStarted"),'true','载入棋局应播放动画');
      assert.equal(await page("!!q('motionToggle')"),false);
      assert.equal(await page("!!q('soundToggle')"),true);
      assert.ok(await page("getComputedStyle(q('markMenu')).transitionDuration.split(',').some(time=>parseFloat(time)>0)"),
        '悬浮按钮应保留过渡效果');
    } finally {
      await page("localStorage.removeItem('ms-motion-mode')");
    }
  });


  await t.test('默认参数通过并行搜索生成并载入棋局',async()=>{
    await send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await size(960,720);
    await send('Page.navigate',{url:pathToFileURL(join(__dirname,'..','..','index.html')).href});
    await until(()=>page("document.readyState==='complete' && typeof document.getElementById('importPosition')?.onclick==='function'"),'游戏未启动');
    const levels=await page(`[...document.querySelectorAll('#difficultyLevel input')].map(input=>[input.value,input.checked,input.parentElement.textContent])`);
    assert.deepEqual(levels,[['normal',true,'普通'],['network',false,'网络'],['weighted',false,'权解'],['integer',false,'数推'],['dense',false,'密排']]);
    await page(`(() => {
      Object.defineProperty(navigator,'hardwareConcurrency',{value:4});
      let seed=12;
      crypto.getRandomValues=values=>values.fill(seed++);
      window.searchErrors=[];
      window.Worker=class extends Worker {
        constructor(...args) {
          super(...args);
          this.addEventListener('message',({data})=>{if(data.error) searchErrors.push(data.error);});
        }
      };
      document.getElementById('generate').click();
    })()`);
    // 持续搜索期间最优候选以只读方式显示在棋盘上，点「开局」后开始游玩。
    await until(()=>page("!document.getElementById('useCandidate').disabled || document.getElementById('status').dataset.tone==='error'"),'默认参数搜索未返回候选');
    assert.equal(await page("document.getElementById('board').querySelectorAll('[data-cell]').length"),36);
    await page("document.getElementById('useCandidate').click()");
    const {tone,text,cells}=await page(`(() => {
      const status=document.getElementById('status');
      const board=document.getElementById('board');
      return {tone:status.dataset.tone,text:status.textContent,cells:board.querySelectorAll('[data-cell]').length};
    })()`);
    assert.deepEqual(await page('searchErrors'),[],'生成线程异常退出');
    assert.equal(tone,'success',text);
    assert.equal(cells,36);
  });


  await t.test('10×10 密排档持续搜索，开局采用当前最优候选',async()=>{
    await page(`(() => {
      window.q=id=>document.getElementById(id);
      let seed=3;
      crypto.getRandomValues=values=>values.fill(seed++);
      q('width').value=10;
      q('height').value=10;
      q('levelDense').click();
      q('generate').click();
    })()`);
    await until(()=>page(`q('generate').disabled && !q('useCandidate').disabled && q('levelDense').disabled &&
      q('board').querySelectorAll('[data-cell]').length===100 && Number(q('peakClues').textContent)>=10`),
    '10×10 密排档未显示候选',30000);
    const shown=await page("Number(q('peakClues').textContent)");
    assert.ok(shown>=10);
    await page("q('useCandidate').click()");
    await until(()=>page(`!q('generate').disabled && q('status').dataset.tone==='success' &&
      q('status').textContent.startsWith('已开局') && q('verificationStatus').textContent==='无猜验证通过'`),'未开局');
    assert.ok(Number(await page("q('peakClues').textContent"))>=shown);
    assert.deepEqual(await page('searchErrors'),[],'生成线程异常退出');
  });

  await t.test('20×20 密排档可继续搜索并开局更高峰值候选',async()=>{
    await page(`(() => {
      let seed=3;
      crypto.getRandomValues=values=>values.fill(seed++);
      q('width').value=20;
      q('height').value=20;
      q('generate').click();
    })()`);
    await until(()=>page(`q('generate').disabled && !q('useCandidate').disabled &&
      Number(q('status').textContent.match(/峰值线索数：(\\d+)/)?.[1])>=34`),
    '密排档未找到实际峰值至少 34 的候选',30000);
    await page("q('useCandidate').click()");
    await until(()=>page(`!q('generate').disabled && Number(q('peakClues').textContent)>=34 &&
      q('verificationStatus').textContent==='无猜验证通过' && q('status').textContent.startsWith('已开局')`),
    '未开局 20×20 的无猜候选');
    assert.deepEqual(await page('searchErrors'),[]);
  });

  await t.test('采用高峰候选后仍保留多个三线索多格交汇',async()=>{
    await page(`(() => {
      window.sharedCandidateReady=false;
      window.Worker=class extends Worker {
        constructor(...args) {
          super(...args);
          this.addEventListener('message',({data})=>{
            if(data.candidate?.sharedGrowth>=2) window.sharedCandidateReady=true;
          });
        }
      };
      crypto.getRandomValues=values=>values.fill(0);
      q('width').value=20;
      q('height').value=20;
      q('levelDense').click();
      q('generate').click();
    })()`);
    await until(()=>page("sharedCandidateReady && !q('useCandidate').disabled"),'线程未返回多盖格交汇',30000);
    const key=await page("q('useCandidate').click();q('exportPosition').click();q('positionSeedText').value");
    const {adj}=require('../../engine'), codec=require('../../features/seed/codec')(adj);
    const {board,visible}=codec.decode(key);
    const regions=[];
    for(const [a,neighbors] of board.ns.entries()) {
      if(visible[a]>=0) continue;
      const owners=neighbors.filter(v=>visible[v]>=0);
      if(owners.length<3) continue;
      for(let b=a+1;b<visible.length;b++) {
        if(visible[b]<0 && owners.filter(v=>board.ns[b].includes(v)).length>=3) regions.push([a,b]);
      }
    }
    assert.ok(regions.some(([a,b])=>regions.some(cells=>!cells.includes(a) && !cells.includes(b))));
    assert.ok(Number(await page("q('peakClues').textContent"))>=36);
    await page("q('closeSeedDialog').click()");
  });

  await t.test('生成尊重每次随机抽样，相同输入可以自然重复',async()=>{
    await send('Page.navigate',{url:pathToFileURL(join(__dirname,'..','..','index.html')).href});
    await until(()=>page("document.readyState==='complete' && typeof document.getElementById('importPosition')?.onclick==='function'"),'游戏未启动');
    await page(`(() => {
      window.q=id=>document.getElementById(id);
      Object.defineProperty(navigator,'hardwareConcurrency',{value:2});
      window.sample=0;
      crypto.getRandomValues=values=>values.fill(sample);
      q('width').value=6;
      q('height').value=6;
      q('levelNormal').click();
    })()`);
    // 同一抽样值的线程总生成同一棋局，持续搜索不会替换候选。
    const generate=async value=>{
      await page(`window.sample=${value};q('generate').click()`);
      await until(()=>page("!q('useCandidate').disabled"),'未显示候选');
      await page("q('useCandidate').click()");
      await until(()=>page(`!q('generate').disabled && q('status').dataset.tone==='success' &&
        q('verificationStatus').textContent==='无猜验证通过'`),'未开局已认证棋局');
      const seed=await page("q('exportPosition').click();q('positionSeedText').value");
      await page("q('closeSeedDialog').click()");
      await until(()=>page("!q('seedDialog').open"),'未关闭种子窗口');
      return seed;
    };
    const first=await generate(0), second=await generate(0), third=await generate(1);
    assert.ok(first && second && third);
    assert.equal(second,first);
    assert.notEqual(third,first);
  });

  await t.test('棋盘边长小于 6 时拒绝生成并聚焦对应输入',async()=>{
    await page(`(() => {
      window.q=id=>document.getElementById(id);
      q('width').value=5;q('height').value=5;
    })()`);
    await page("q('generate').click()");
    await until(()=>page("q('status').dataset.tone==='error'"),'未提示尺寸下限');
    assert.match(await page("q('status').textContent"),/宽度至少为 6。/);
    assert.equal(await page("document.activeElement===q('width')"),true,'应聚焦宽度输入');
    await page("q('width').value=6;q('height').value=5;q('generate').click()");
    await until(()=>page("q('status').textContent.includes('高度至少为 6。')"),'未提示高度下限');
    assert.equal(await page("document.activeElement===q('height')"),true,'应聚焦高度输入');
  });

  await t.test('6×6 最小棋盘连续生成互不相同',async()=>{
    await page(`(() => {
      window.q=id=>document.getElementById(id);
      Object.defineProperty(navigator,'hardwareConcurrency',{value:2});
      window.sample=0;
      crypto.getRandomValues=values=>values.fill(sample);
      q('width').value=6;
      q('height').value=6;
      q('levelNormal').click();
    })()`);
    const generate=async value=>{
      await page(`window.sample=${value};q('generate').click()`);
      await until(()=>page("!q('useCandidate').disabled"),'未显示候选');
      await page("q('useCandidate').click()");
      await until(()=>page(`!q('generate').disabled && q('status').dataset.tone==='success'`),'未开局已认证棋局');
      const seed=await page("q('exportPosition').click();q('positionSeedText').value");
      await page("q('closeSeedDialog').click()");
      await until(()=>page("!q('seedDialog').open"),'未关闭种子窗口');
      return seed;
    };
    const first=await generate(0), second=await generate(1);
    assert.ok(first && second);
    assert.notEqual(second,first);
  });
}));
