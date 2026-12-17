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
    const start=performance.now(), before=progressed();
    window.mark={seen:false};
    const look=setInterval(()=>{if(seen('#pureCountdown')) mark.seen=true; if(mark.after!==undefined) clearInterval(look);},20);
    const timer=setInterval(()=>{if(progressed()!==before){mark.after=performance.now()-start;clearInterval(timer);}},5);
  };
  // 标齐时立即记录，避免轮询错过从标齐到开格完成的一瞬间。
  ezmsPure.on('committing',()=>{if(window.armCommit) {window.armCommit=false;watchCommit();}});`;

test('浏览器实测：/pure 弹幕扫雷',{skip,timeout:300000},t=>withBrowser(t,async({t,send,page,size,phoneSize,click,tap,watchAudio})=>{
  const dir=await mkdtemp(join(tmpdir(),'ezms-pure-'));
  const frame=()=>page('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',true);
  const settle=(message='对局未回到可操作状态',timeout=20000)=>until(()=>page("settled() && !q('pureHint').disabled"),message,timeout);
  async function layout() {
    await frame();
    return page("({board:box('#board'),head:box('.pure-head'),status:box('#pureStatus'),hint:box('#pureHint'),solve:box('#pureSolveOne'),w:innerWidth,h:innerHeight})");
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
    assert.ok(l.head[3]<=l.status[1]+.5,'竖屏时信息栏压住了状态行');
    assert.ok(l.head[3]<=l.board[1]+.5,'竖屏时信息不在棋盘上方');
    assert.ok(l.hint[1]>=l.board[3]-.5 && l.solve[1]>=l.board[3]-.5,'竖屏时按钮不在棋盘下方');
  }
  async function checkCommit(message) {
    const mark=await until(()=>page('window.mark?.after!==undefined && mark'),`${message}：标齐后没有自动开格`,10000);
    assert.equal(mark.seen,false,`${message}：标齐后不应显示倒计时`);
    assert.ok(mark.after>=850 && mark.after<=2000,`${message}：标齐 ${Math.round(mark.after)} 毫秒后开格，应约 1 秒`);
  }
  // 反复求解一格直到本轮标齐；标齐瞬间由 committing 事件开始计时。
  const solveToCommit=(extra='true')=>page(`(window.mark=undefined,window.armCommit=true,
    solveUntil(()=>!!window.mark && (${extra})))`,true);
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
      assert.doesNotMatch(await page("q('operationText').textContent"),/等待生成/,'pure 模式不应显示普通游戏的初始提示');
      assert.equal(await page("q('pureWrong').textContent"),'0');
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
      assert.equal(await page("q('pureSize').textContent"),`${s.w} × ${s.h} · ${s.mines} 雷`);
      assert.equal(await page("seen('#pureLevel')"),false,'不应显示难度');
      // 种子显示为本局开局局面的编码，导入后与当前局一致。
      assert.equal(await page("q('pureSeed').textContent"),s.seed);
      assert.equal(await page('ezmsPure.seed()'),s.seed,'seed() 与信息栏不一致');
      assert.ok(s.seed && s.seed.length>4,'没有种子');
      assert.equal(await page(`(() => {const seeds=makePositionSeeds(makeMinesEngine().adj), p=seeds.decode(${JSON.stringify(s.seed)});
        return p.board.w===${s.w} && p.board.h===${s.h} && p.board.mines===${s.mines};})()`),true,'种子与当前局不符');
      assert.equal(await page("q('pureRemaining').textContent"),String(s.mines-s.flags.length));
      // 用时显示为分:秒，并随时间增加。
      assert.equal(await page("seen('#pureTime')"),true,'用时不可见');
      const first=await page("q('pureTime').textContent");
      assert.match(first,/^\d+:\d\d$/);
      const secs=t=>t.split(':').reduce((a,b)=>a*60+Number(b),0);
      await until(async()=>secs(await page("q('pureTime').textContent"))>secs(first),'用时没有增加',3000);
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
        const result=await page(`ezmsPure.click('${String.fromCharCode(65+cell%w)}${Math.floor(cell/w)+1}')`);
        assert.deepEqual(result,{ok:true});
        const outcome=await until(()=>page(`q('board').querySelector('[data-cell="${cell}"] [data-effect="rejected"]') ? 'rejected' :
          ezmsPure.state().confirmed!==${before} ? 'marked' : false`),'点格没有反馈');
        if(outcome==='rejected') {rejected=cell;break;}
      }
      assert.notEqual(rejected,undefined,'没有找到会点错的格子');
      assert.ok(await page('ezmsPure.state().wrong')>=1,'点错次数没有增加');
      assert.equal(await page("q('pureWrong').textContent"),String(await page('ezmsPure.state().wrong')),'信息栏点错次数与接口不一致');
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

    await t.test('标齐后停 1 秒自动开格，不显示倒计时',async()=>{
      assert.equal(await solveToCommit(),true,'未能标齐本轮');
      await checkCommit('横屏');
    });

    await t.test('竖屏下标齐同样停 1 秒开格',async()=>{
      await size(390,844);
      portrait(await layout());
      await settle();
      assert.equal(await solveToCommit(),true,'未能标齐本轮');
      await checkCommit('竖屏');
      await size(960,540);
      landscape(await layout());
    });

    await t.test('接口右键与手点右键相同：右键旗子拔旗并发出事件',async()=>{
      await settle();
      assert.equal(await page("solveUntil(()=>settled() && ezmsPure.state().flags.length>0)",true),true,'未能得到旗子');
      await settle();
      const flag=await page('ezmsPure.state().flags[0]');
      assert.deepEqual(await page(`ezmsPure.rightClick(${flag})`),{ok:true});
      await until(()=>page(`!ezmsPure.state().flags.includes(${flag})`),'接口右键没有拔旗');
      assert.equal(await page(`events.some(([type,d])=>type==='unflagged' && d.cell===${flag})`),true,'拔旗没有发出事件');
    });

    await t.test('接口点击数字格按游戏规则自动开格或插旗',async()=>{
      // 找一个周围未开格数恰好等于数字的数字格：右键它会把周围全部插旗，与手点数字相同。
      await settle();
      const target=await page(`(() => {
        const s=ezmsPure.state(), w=s.w, h=s.h;
        for(let i=0;i<s.visible.length;i++) {
          const n=s.visible[i]; if(n<=0 || s.hidden.includes(i)) continue;
          const x=i%w, y=Math.floor(i/w), around=[];
          for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) {
            const nx=x+dx, ny=y+dy; if((dx||dy) && nx>=0 && ny>=0 && nx<w && ny<h && s.visible[ny*w+nx]<0) around.push(ny*w+nx);
          }
          const unflagged=around.filter(j=>!s.flags.includes(j));
          if(around.length===n && unflagged.length) return {i,unflagged};
        }
        return null;
      })()`);
      if(!target) {t.skip('当前局面没有可一键插旗的数字');return;}
      const before=await page('ezmsPure.state().confirmed');
      assert.deepEqual(await page(`ezmsPure.rightClick(${target.i})`),{ok:true});
      await until(()=>page(`ezmsPure.state().confirmed>${before} || ezmsPure.state().status!=='playing'`),'右键数字没有自动插旗');
    });

    await t.test('通关后停 1 秒，再 5 秒倒计时换局',async()=>{
      await page(`(() => {
        window.win=null;
        const games=()=>events.filter(([type])=>type==='game').length, count=games();
        const timer=setInterval(()=>{
          const s=ezmsPure.state();
          if(!win && s.status==='won') win={start:performance.now(),celebrating:q('board').classList.contains('celebrating'),
            early:seen('#pureCountdown'),visible:s.visible.join()};
          if(win && win.shown===undefined && seen('#pureCountdown')) {win.shown=performance.now()-win.start;win.number=q('pureCountdownNumber').textContent;win.seen=true;}
          if(win && games()>count) {win.after=performance.now()-win.start;win.next=ezmsPure.state();clearInterval(timer);}
        },10);
      })()`);
      assert.equal(await page('solveUntil(()=>!!win)',true),true,'未能通关');
      const win=await until(()=>page('win.after!==undefined && win'),'通关后没有换局',15000);
      assert.equal(win.celebrating,true,'通关时没有播放通关效果');
      assert.equal(win.early,false,'通关的同一刻不应显示倒计时');
      assert.equal(win.seen,true,'停顿后没有显示倒计时');
      assert.ok(win.shown>=850 && win.shown<=1600,`通关 ${Math.round(win.shown)} 毫秒后才显示倒计时，应约 1 秒`);
      assert.equal(win.number,'5');
      assert.ok(win.after>=5500 && win.after<=7500,`通关 ${Math.round(win.after)} 毫秒后才换局`);
      assert.equal(win.next.status,'playing');
      assert.notEqual(win.next.visible.join(),win.visible,'没有换到新局');
      assert.equal(await page("q('board').classList.contains('celebrating')"),false);
    });
  } finally { await rm(dir,{recursive:true,force:true}); }
}));
