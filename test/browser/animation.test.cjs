const assert=require('node:assert/strict');
const test=require('node:test');
const {execFileSync}=require('node:child_process');
const {mkdtemp,rm,writeFile}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {skip,withBrowser,until}=require('./harness.cjs');

test('浏览器实测：/anm 自动求解动画',{skip,timeout:200000},t=>withBrowser(t,async({t,send,page,size,loadGame,watchAudio})=>{
  const dir=await mkdtemp(join(tmpdir(),'ezms-anm-'));
  try {
    await writeFile(join(dir,'dummy.apk'),'apk');
    execFileSync(join(__dirname,'..','..','scripts','build-site.sh'),[join(dir,'site')],
      {env:{...process.env,EZMS_PREBUILT_APK:join(dir,'dummy.apk')},stdio:'ignore'});
    await t.test('只显示棋盘，用游戏的自动求解每 0.8 秒一步，通关立刻播放效果并在 3 秒内换局',async()=>{
      await size(360,360);
      await send('Page.navigate',{url:pathToFileURL(join(dir,'site','anm','index.html')).href});
      await until(()=>page("document.querySelectorAll('#board [data-cell]').length>=36"),'首局未出现',10000);
      assert.equal(await page("getComputedStyle(document.querySelector('header')).visibility"),'hidden');
      // 浏览器要求先有一次用户操作才能发声；点一下页面后，自动求解的音效照常播放。
      await watchAudio();
      for(const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,x:180,y:180,button:'left',clickCount:1});
      await until(()=>page('pitches.length>0'),'动画模式没有音效',15000);
      // 逐帧记录：棋局规格、已开格数、旗数、红标进度、游戏是否通关、是否在播放通关效果。
      await page(`window.frames=[];let last='';(function sample(){
        const b=document.getElementById('board');
        const sig=[document.getElementById('size').textContent,b.querySelectorAll('.open').length,b.querySelectorAll('.flagged').length,
          document.getElementById('roundProgress').value,document.getElementById('operationText').textContent.includes('通关'),
          b.classList.contains('celebrating')].join('|');
        if(sig!==last){frames.push([sig,performance.now()]);last=sig;}
        requestAnimationFrame(sample);
      })()`);
      await until(()=>page(`(() => {
        const won=frames.findIndex(([s])=>s.endsWith('|true|true'));
        return won>=0 && frames.slice(won).some(([s])=>s.endsWith('|false|false'));
      })()`),'未播放到下一局',150000);
      const frames=(await page('frames')).map(([s,time])=>[s.split('|'),time]);
      const won=frames.findIndex(([s])=>s[4]==='true');
      assert.equal(frames[won][0][5],'true','通关时没有立刻播放效果');
      const next=frames.slice(won).find(([s])=>s[5]==='false');
      assert.ok(next[1]-frames[won][1]<=3000,`通关到下一局 ${Math.round(next[1]-frames[won][1])} 毫秒`);
      // 新一局开局后先停一秒才开始自动求解：开局帧之后的第一次变化不早于 0.9 秒。
      const shown=frames.slice(won).findIndex(([s])=>s[5]==='false')+won;
      const firstMove=frames.slice(shown+1).find(([s])=>s[0]===frames[shown][0][0]);
      if(firstMove) assert.ok(firstMove[1]-frames[shown][1]>=900,`开局后 ${Math.round(firstMove[1]-frames[shown][1])} 毫秒就开始求解`);
      const gaps=frames.slice(1,won).map(([,time],i)=>time-frames[i][1]).filter(gap=>gap>100);
      assert.ok(gaps.length>=2,'通关前步数过少');
      for(const gap of gaps) assert.ok(gap>=700,`步间隔 ${Math.round(gap)} 毫秒`);
    });
    await t.test('游戏里自动求解通关时同样立刻播放通关效果，重开后清除',async()=>{
      await loadGame();
      await page("q('solve').click()");
      await until(()=>page("q('operationText').textContent.includes('所有安全格已打开')"),'自动求解未通关',20000);
      assert.equal(await page("q('board').classList.contains('celebrating')"),true,'通关时没有播放效果');
      assert.ok(await page("q('board').getAnimations({subtree:true}).some(a=>a.animationName==='win-wave')"),'没有波纹动画');
      await page("q('restart').click()");
      await until(()=>page("q('operationText').textContent.includes('已恢复原始开局')"),'没有重开');
      assert.equal(await page("q('board').classList.contains('celebrating')"),false);
    });
  } finally { await rm(dir,{recursive:true,force:true}); }
}));
