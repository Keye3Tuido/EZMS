const assert=require('node:assert/strict');
const test=require('node:test');
const {skip,withBrowser,until}=require('./harness.cjs');

const seed="!~!7_#*)s|4.)u4J(l>zce.F'";

test('浏览器实测：求解等待与取消',{skip,timeout:45000},t=>withBrowser(t,async({t,loadGame,page})=>{
  const intercept=()=>page(`(() => {
    const post=Worker.prototype.postMessage;
    Worker.prototype.postMessage=function(data,...rest) {
      const receive=this.onmessage;
      if(data.kind==='shortest' && !window.minimumStarted) {
        window.minimumStarted=true;
        this.onmessage=event=>{
          if(!event.data.progress) window.releaseMinimum=()=>receive.call(this,event);
        };
        window.failMinimum=()=>receive.call(this,{data:{status:'error'}});
      }
      if(data.kind==='classify' && window.holdJudgment) {
        window.judgmentRequests=(window.judgmentRequests??0)+1;
        this.onmessage=event=>{
          window.releaseJudgment=()=>{this.onmessage=receive;receive.call(this,event);};
        };
      }
      if(data.kind==='hint' && data.preview && !window.releaseCandidate) this.onmessage=event=>{
        window.releaseCandidate=()=>receive.call(this,event);
        window.noCandidate=()=>receive.call(this,{data:{status:'minimum-unavailable'}});
      };
      if(data.kind==='hint' && !data.preview && !window.releaseOrdinary) this.onmessage=event=>{
        window.ordinaryStatus=event.data.status;
        window.releaseOrdinary=()=>{
          this.onmessage=receive;
          receive.call(this,event);
        };
        if(!window.holdOrdinary) window.releaseOrdinary();
      };
      return post.call(this,data,...rest);
    };
  })()`);
  async function openPendingProof() {
    await loadGame(seed,undefined,intercept);
    await page("q('reasonMenu').click();q('hint').click()");
    await until(()=>page("!!window.releaseCandidate && !!q('proof').querySelector('.proof-pending')"),'未进入等待首份推导的局面');
  }
  async function waitForOrdinary(busy=false) {
    await until(()=>page(`!!window.releaseOrdinary && q('board').getAttribute('aria-busy')==='${busy}'`),'普通提示未返回');
    assert.equal(await page('window.ordinaryStatus'),'minimum-unavailable');
  }
  const roundProgress=()=>page("q('roundProgress').value");
  const frames=()=>page('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',true);
  async function assertD3Confirmed() {
    await until(async()=>await roundProgress()===1,'没有确认 D3');
    assert.deepEqual(await page("[...q('board').querySelectorAll('[data-cell]')].filter(el=>el.ariaLabel.includes('已确认')).map(el=>Number(el.dataset.cell))"),[19]);
  }

  await t.test('自动求解在普通提示无结论后继续等待并确认 D3',async()=>{
    await openPendingProof();
    await page("q('solve').click()");
    await waitForOrdinary();
    assert.match(await page("q('solve').textContent"),/停止求解/);
    await page('releaseCandidate()');
    await assertD3Confirmed();
    await page("q('solve').click()");
  });

  await t.test('推导先显示时，手动求解不等迟到的普通提示',async()=>{
    await openPendingProof();
    await page("window.holdOrdinary=true;q('apply').click()");
    await waitForOrdinary(true);
    await page('releaseCandidate()');
    await assertD3Confirmed();
    await page('releaseOrdinary()');
    await frames();
    assert.equal(await roundProgress(),1);
    assert.equal(await page("q('apply').disabled"),false);
  });

  await t.test('最短性核验先报错时，手动求解仍采用随后显示的 D3',async()=>{
    await openPendingProof();
    await page("q('apply').click()");
    await waitForOrdinary();
    await page('failMinimum()');
    await frames();
    assert.equal(await page("q('apply').disabled"),true,'面板仍有请求时结束了手动等待');
    await page('releaseCandidate()');
    await assertD3Confirmed();
  });

  for(const close of [false,true]) await t.test(close?'核验报错后关窗可结束等待':'核验报错且面板无结论时解锁',async()=>{
    await openPendingProof();
    await page("q('apply').click()");
    await waitForOrdinary();
    await page('failMinimum()');
    await frames();
    assert.equal(await page("q('apply').disabled"),true);
    await page(close?"q('closeProof').click()":'noCandidate()');
    await until(()=>page("!q('apply').disabled"),'候选不再可用后未解锁');
    await page('releaseCandidate()');
    await frames();
    assert.equal(await roundProgress(),0);
  });

  await t.test('停止正在等待面板的自动求解，迟到推导不会落标',async()=>{
    await openPendingProof();
    await page("q('solve').click()");
    await waitForOrdinary();
    await page("q('solve').click()");
    assert.equal(await page("q('apply').disabled"),false);
    await page('releaseCandidate()');
    await until(()=>page("q('proof').querySelector('.proof-top .targets')?.textContent.includes('D3')"),'停止后未继续显示面板推导');
    assert.equal(await roundProgress(),0);
    await page("q('apply').click()");
    await assertD3Confirmed();
  });

  await t.test('开启答案不打断正在等待候选的手动求解，并共用盘面核对',async()=>{
    await openPendingProof();
    await page("window.holdJudgment=true;q('apply').click()");
    await waitForOrdinary();
    await page("q('answers').click()");
    await until(()=>page('!!window.releaseJudgment'),'未开始答案核对');
    await page('releaseCandidate()');
    await until(()=>page("q('proof').querySelector('.proof-top .targets')?.textContent.includes('D3')"),'未显示 D3');
    assert.equal(await roundProgress(),0);
    await page('releaseJudgment()');
    await assertD3Confirmed();
    assert.equal(await page('window.judgmentRequests'),1);
    assert.equal(await page("q('answers').getAttribute('aria-pressed')"),'true');
  });

  for(const open of [false,true]) await t.test(open?'面板打开时自动求解可继续提交依赖精确分类的回合':'关窗时自动求解也能确认普通提示错过的安全格',async()=>{
    if(open) {
      await openPendingProof();
      await page('releaseCandidate()');
      await until(()=>page("q('proof').querySelector('.proof-top .targets')?.textContent.includes('D3')"),'未显示起始推导');
    } else {
      await loadGame(seed);
      await page("q('reasonMenu').click()");
    }
    assert.match(await page("q('board').querySelector('[data-cell=\"19\"]').ariaLabel"),/未开/);
    await page("q('solve').click()");
    await until(()=>page("q('board').querySelector('[data-cell=\"19\"]').classList.contains('open')"),'自动求解提前停止，未打开 D3');
    await page("if(q('solve').textContent.includes('停止求解'))q('solve').click()");
  });

  await t.test('重开棋局后迟到的核验不落标，新点击仍可求解',async()=>{
    await loadGame('!~!\':%6Y%',undefined,intercept);
    await page("q('reasonMenu').click();q('apply').click()");
    await until(()=>page("!!window.releaseMinimum && q('apply').disabled && !q('restart').disabled"),'未进入手动核验等待');
    await page("q('restart').click()");
    await until(()=>page("!q('apply').disabled && q('roundProgress').value===0"),'重开后未恢复按钮');
    await page('releaseMinimum()');
    await frames();
    assert.equal(await roundProgress(),0);
    await page("q('reasonMenu').click();q('apply').click()");
    await until(async()=>await roundProgress()===3,'重开后无法手动求解');
  });
}));
