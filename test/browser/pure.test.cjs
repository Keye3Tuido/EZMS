const assert=require('node:assert/strict');
const test=require('node:test');
const {execFileSync}=require('node:child_process');
const {mkdtemp,rm,writeFile}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {skip,withBrowser,until}=require('./harness.cjs');

// 页面内的辅助函数：命中检测、元素位置与可见性、接口事件记录，以及反复求解一格直到满足条件。
const helpers=`
  window.q=id=>document.getElementById(id);
  window.center=id=>{const {x,y,width,height}=q(id).getBoundingClientRect();
    const cx=x+width/2,cy=y+height/2;
    return [cx,cy,document.elementFromPoint(cx,cy)?.closest('button')?.id??null];};
  window.box=sel=>{const r=document.querySelector(sel).getBoundingClientRect();return [r.left,r.top,r.right,r.bottom];};
  window.seen=sel=>{const el=document.querySelector(sel);return !!el && el.checkVisibility({visibilityProperty:true,checkVisibilityCSS:true});};
  window.events=[];
  for(const type of ['game','wrong','marked','unflagged','committing','committed','won']) ezmsPure.on(type,detail=>events.push([type,detail]));
  window.settled=()=>{const s=ezmsPure.state();return s.status==='playing' && s.countdown===null;};
  window.progressed=()=>{const s=ezmsPure.state();return s.visible.filter(v=>v>=0).length+s.flags.length;};
  window.sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  window.solveUntil=async(stop,limit=8000)=>{
    for(let n=0;n<limit;n++) {
      if(stop()) return true;
      if(!settled()) {await sleep(50);continue;}
      const result=await ezmsPure.solveOne();
      if(stop()) return true;
      if(!result.ok) await sleep(50);
    }
    return false;
  };
  // 本轮标齐的一刻记下时间和已开格加旗数，之后记录局面第一次变化（自动开格）的时刻。
  window.watchCommit=()=>{
    const start=performance.now(), before=progressed(), covered=ezmsPure.state().visible.findIndex(v=>v<0);
    window.mark={number:q('pureCountdownNumber').textContent,seen:seen('#pureCountdown'),busy:ezmsPure.open(covered)};
    const timer=setInterval(()=>{if(progressed()!==before){mark.after=performance.now()-start;clearInterval(timer);}},10);
  };`;

test('浏览器实测：/pure 弹幕扫雷',{skip,timeout:300000},t=>withBrowser(t,async({t,send,page,size,phoneSize,click,tap,watchAudio})=>{
  const dir=await mkdtemp(join(tmpdir(),'ezms-pure-'));
  const frame=()=>page('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',true);
  const settle=(message='对局未回到可操作状态',timeout=20000)=>until(()=>page("settled() && !q('pureHint').disabled"),message,timeout);
  async function layout() {
    await frame();
    return page("({board:box('#board'),head:box('.pure-head'),hint:box('#pureHint'),solve:box('#pureSolveOne'),w:innerWidth,h:innerHeight})");
  }
  function inside({board,w,h}) {
    assert.ok(board[0]>=-.5 && board[1]>=-.5 && board[2]<=w+.5 && board[3]<=h+.5,`棋盘 ${board.map(Math.round)} 超出视口 ${w}×${h}`);
  }
  function landscape(l) {
    inside(l);
    assert.ok(l.head[0]>=l.board[2]-.5,'横屏时信息栏不在棋盘右侧');
    assert.ok(l.hint[0]>=l.board[2]-.5 && l.solve[0]>=l.board[2]-.5,'横屏时按钮不在棋盘右侧');
  }
  function portrait(l) {
    inside(l);
    assert.ok(l.head[3]<=l.board[1]+.5,'竖屏时信息不在棋盘上方');
    assert.ok(l.hint[1]>=l.board[3]-.5 && l.solve[1]>=l.board[3]-.5,'竖屏时按钮不在棋盘下方');
  }
  async function checkCommit(message) {
    const mark=await until(()=>page('window.mark?.after!==undefined && mark'),`${message}：倒计时后没有自动开格`,10000);
    assert.equal(mark.seen,true,`${message}：标齐后没有显示倒计时`);
    assert.equal(mark.number,'3');
    assert.deepEqual(mark.busy,{ok:false,reason:'busy'},`${message}：倒计时期间仍可开格`);
    assert.ok(mark.after>=2600 && mark.after<=3600,`${message}：标齐 ${Math.round(mark.after)} 毫秒后才开格`);
  }
  try {
    await writeFile(join(dir,'dummy.apk'),'apk');
    execFileSync(join(__dirname,'..','..','scripts','build-site.sh'),[join(dir,'site')],
      {env:{...process.env,EZMS_PREBUILT_APK:join(dir,'dummy.apk')},stdio:'ignore'});
    await size(960,540);
    await send('Page.navigate',{url:pathToFileURL(join(dir,'site','pure','index.html')).href});
    await until(()=>page("typeof window.ezmsPure==='object'"),'接口未挂到 window 上',10000);
    await page(helpers);
    await until(()=>page("ezmsPure.state().status==='playing' && document.querySelectorAll('#board [data-cell]').length>=36"),'首局未出现',20000);

    await t.test('只显示棋盘与 pure 面板',async()=>{
      for(const sel of ['header','.setup-bar','#toolDock','#markHistory','#proofPane','#gameTime','#restart','#commitMarks','.site-footer'])
        assert.equal(await page(`seen('${sel}')`),false,`${sel} 仍可见`);
      for(const id of ['pureHint','pureSolveOne']) {
        assert.equal(await page(`seen('#${id}')`),true,`${id} 不可见`);
        const [, ,hit]=await page(`center('${id}')`);
        assert.equal(hit,id,`${id} 被遮挡`);
      }
      assert.equal(await page("q('pureHint').textContent.trim()"),'提示');
      assert.equal(await page("q('pureSolveOne').textContent.trim()"),'求解一格');
      // 坐标轴清晰可见，方便观众报格子。
      assert.equal(await page("seen('#board > .axis:nth-child(2)')"),true,'坐标轴不可见');
      assert.ok(await page("parseFloat(getComputedStyle(document.querySelector('#board > .axis:nth-child(2)')).fontSize)")>=14,'坐标轴字号过小');
      const s=await page('ezmsPure.state()');
      const levels={normal:'普通',network:'网络',weighted:'权解',integer:'数推',dense:'密排'};
      assert.equal(await page("q('pureSize').textContent"),`${s.w} × ${s.h} · ${s.mines} 雷`);
      assert.equal(await page("q('pureLevel').textContent"),levels[s.level]);
      assert.equal(await page("q('pureRemaining').textContent"),String(s.mines-s.flags.length));
    });

    await t.test('横屏用 A、竖屏用 C',async()=>{
      landscape(await layout());
      await size(390,844);
      portrait(await layout());
      await size(960,540);
      landscape(await layout());
    });

    await t.test('点错闪红并提示',async()=>{
      // 离已开格最远的未开格通常还不能确定安全，打开它会被拒绝；若恰好已能确定安全，则换下一格。
      const cells=await page(`(() => {
        const s=ezmsPure.state(), w=s.w, open=s.visible.flatMap((v,i)=>v>=0?[i]:[]);
        const dist=i=>Math.min(...open.map(j=>Math.max(Math.abs(i%w-j%w),Math.abs(Math.floor(i/w)-Math.floor(j/w)))));
        return s.visible.flatMap((v,i)=>v<0 && !s.flags.includes(i)?[i]:[]).sort((a,b)=>dist(b)-dist(a));
      })()`);
      let rejected;
      for(const cell of cells.slice(0,12)) {
        await settle();
        const before=await page('ezmsPure.state().confirmed');
        const w=await page('ezmsPure.state().w');
        const result=await page(`ezmsPure.open('${String.fromCharCode(65+cell%w)}${Math.floor(cell/w)+1}')`);
        assert.deepEqual(result,{ok:true});
        const outcome=await until(()=>page(`q('board').querySelector('[data-cell="${cell}"] [data-effect="rejected"]') ? 'rejected' :
          ezmsPure.state().confirmed!==${before} ? 'marked' : false`),'点格没有反馈');
        if(outcome==='rejected') {rejected=cell;break;}
      }
      assert.notEqual(rejected,undefined,'没有找到会点错的格子');
      assert.equal(await page("seen('#operationText')"),true,'点错提示不可见');
      assert.match(await page("q('operationText').textContent"),/可能有雷/);
      assert.equal(await page(`events.some(([type,d])=>type==='wrong' && d.cell===${rejected} && /可能有雷/.test(d.reason))`),true,'没有发出点错事件');
    });

    await t.test('提示不打开推导窗口',async()=>{
      await settle();
      await click('pureHint');
      await until(()=>page("!!q('board').querySelector('.cell.clue')"),'提示没有高亮线索');
      assert.equal(await page("q('proofPane').inert"),true,'提示打开了推导窗口');
      assert.equal(await page("q('gameViewport').classList.contains('mobile-proof-split')"),false);
      // 局面变化（落标）时清除高亮，再在触屏手机上点一次提示。
      await page('ezmsPure.solveOne()',true);
      await until(()=>page("!q('board').querySelector('.cell.clue')"),'落标后提示高亮未清除');
      await send('Emulation.setTouchEmulationEnabled',{enabled:true});
      try {
        await phoneSize(390,844);
        await frame();
        await settle();
        await tap('pureHint');
        await until(()=>page("!!q('board').querySelector('.cell.clue')"),'触屏提示没有高亮线索');
        await frame();
        assert.equal(await page("q('proofPane').inert"),true,'触屏提示打开了推导窗口');
        assert.equal(await page("q('gameViewport').classList.contains('mobile-proof-split')"),false,'触屏提示切成了上下分屏');
        portrait(await layout());
      } finally {
        await send('Emulation.setTouchEmulationEnabled',{enabled:false});
        await size(960,540);
      }
    });

    await t.test('求解一格只多确认一格',async()=>{
      await settle();
      const before=await page('ezmsPure.state().confirmed');
      await click('pureSolveOne');
      await until(()=>page(`ezmsPure.state().confirmed!==${before}`),'求解一格没有确认格子');
      assert.equal(await page('ezmsPure.state().confirmed'),before+1);
      await page('sleep(400)',true);
      assert.equal(await page('ezmsPure.state().confirmed'),before+1,'求解一格确认了不止一格');
    });

    await t.test('有音效',async()=>{
      await watchAudio();
      const [x,y]=await page("center('pureSize')");
      for(const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
      await settle();
      await page('ezmsPure.solveOne()',true);
      await until(()=>page('pitches.length>0'),'没有音效');
    });

    await t.test('标齐后 3 秒倒计时并自动开格',async()=>{
      assert.equal(await page("solveUntil(()=>ezmsPure.state().status==='committing').then(ok=>ok && (watchCommit(),true))",true),true,'未能标齐本轮');
      await checkCommit('横屏');
    });

    await t.test('旋转时排版切换且倒计时不中断',async()=>{
      await page('window.mark=undefined');
      assert.equal(await page("solveUntil(()=>ezmsPure.state().status==='committing').then(ok=>ok && (watchCommit(),true))",true),true,'未能标齐本轮');
      await size(390,844);
      portrait(await layout());
      assert.equal(await page("seen('#pureCountdown')"),true,'旋转后倒计时消失');
      await checkCommit('旋转');
      await size(960,540);
      landscape(await layout());
    });

    await t.test('倒计时期间右键已插旗的格不拔旗，倒计时后照常开格',async()=>{
      const cellCenter=cell=>page(`(() => {const r=q('board').querySelector('[data-cell="${cell}"]').getBoundingClientRect();
        return [r.x+r.width/2,r.y+r.height/2];})()`);
      const rightClick=async cell=>{
        const [x,y]=await cellCenter(cell);
        for(const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,x,y,button:'right',clickCount:1});
      };
      await page('window.mark=undefined');
      assert.equal(await page("solveUntil(()=>ezmsPure.state().status==='committing' && ezmsPure.state().flags.length>0).then(ok=>ok && (watchCommit(),true))",true),true,'未能在有旗时标齐本轮');
      const flag=await page('ezmsPure.state().flags[0]');
      await rightClick(flag);
      await frame();
      assert.equal(await page(`ezmsPure.state().flags.includes(${flag})`),true,'倒计时期间右键拔掉了旗');
      assert.equal(await page("events.some(([type])=>type==='unflagged')"),false,'倒计时期间发出了拔旗事件');
      await checkCommit('右键');
      // 对照：倒计时结束后右键同一格会拔旗并发出 unflagged 事件。
      await settle();
      await rightClick(flag);
      await until(()=>page(`!ezmsPure.state().flags.includes(${flag})`),'倒计时结束后右键没有拔旗');
      assert.equal(await page(`events.some(([type,d])=>type==='unflagged' && d.cell===${flag})`),true,'拔旗没有发出事件');
    });

    await t.test('通关后 10 秒倒计时再换局',async()=>{
      await page(`(() => {
        window.win=null;
        const games=()=>events.filter(([type])=>type==='game').length, count=games();
        const timer=setInterval(()=>{
          const s=ezmsPure.state();
          if(!win && s.status==='won') win={start:performance.now(),celebrating:q('board').classList.contains('celebrating'),
            number:q('pureCountdownNumber').textContent,seen:seen('#pureCountdown'),visible:s.visible.join()};
          if(win && games()>count) {win.after=performance.now()-win.start;win.next=ezmsPure.state();clearInterval(timer);}
        },10);
      })()`);
      assert.equal(await page('solveUntil(()=>!!win)',true),true,'未能通关');
      const win=await until(()=>page('win.after!==undefined && win'),'通关后没有换局',15000);
      assert.equal(win.celebrating,true,'通关时没有播放通关效果');
      assert.equal(win.seen,true,'通关时没有显示倒计时');
      assert.equal(win.number,'10');
      assert.ok(win.after>=9500 && win.after<=11500,`通关 ${Math.round(win.after)} 毫秒后才换局`);
      assert.equal(win.next.status,'playing');
      assert.notEqual(win.next.visible.join(),win.visible,'没有换到新局');
      assert.equal(await page("q('board').classList.contains('celebrating')"),false);
    });
  } finally { await rm(dir,{recursive:true,force:true}); }
}));
