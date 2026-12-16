const assert=require('node:assert/strict');
const test=require('node:test');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {skip,withBrowser,until}=require('./harness.cjs');

test('浏览器实测：自动求解动画页',{skip,timeout:150000},t=>withBrowser(t,async({t,send,page,size})=>{
  await t.test('首局很快出现，每 0.8 秒一步，通关特效后 3 秒内换到下一局',async()=>{
    await size(360,360);
    const started=Date.now();
    await send('Page.navigate',{url:pathToFileURL(join(__dirname,'..','..','anm','index.html')).href});
    await until(()=>page("document.querySelectorAll('#board .cell').length>=36"),'首局未出现',8000);
    assert.ok(Date.now()-started<8000);
    // 逐帧记录棋盘变化：已开格数、旗数和通关状态。
    await page(`window.frames=[];let last='';(function sample(){
      const b=document.getElementById('board');
      const sig=[b.children.length,b.querySelectorAll('.open').length,b.querySelectorAll('.flagged').length,b.classList.contains('won')].join(':');
      if(sig!==last){frames.push([sig,performance.now()]);last=sig;}
      requestAnimationFrame(sample);
    })()`);
    await until(()=>page("frames.some(([s],i)=>i>0 && s.endsWith(':true')) && frames.at(-1)[0].endsWith(':false')"),'未播放到下一局',100000);
    const frames=await page('frames');
    const won=frames.findIndex(([s])=>s.endsWith(':true'));
    const next=frames.slice(won).find(([s])=>s.endsWith(':false'));
    assert.ok(next[1]-frames[won][1]<=3000,`通关到下一局间隔 ${Math.round(next[1]-frames[won][1])} 毫秒`);
    const steps=frames.slice(1,won).map(([,time],i)=>time-frames[i][1]);
    assert.ok(steps.length>=2,'通关前步数过少');
    for(const gap of steps) assert.ok(gap>=700 && gap<=1000,`步间隔 ${Math.round(gap)} 毫秒`);
  });
}));
