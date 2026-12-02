const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {existsSync}=require('node:fs');
const {mkdtemp,readFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const test=require('node:test');
const {setTimeout:wait}=require('node:timers/promises');
const {pathToFileURL}=require('node:url');

const chrome=process.env.CHROME_BIN||[
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser',
].find(existsSync);

async function until(check,message,timeout=6000) {
  const deadline=Date.now()+timeout;
  do {
    const result=await check();
    if(result) return result;
    await wait(25);
  } while(Date.now()<deadline);
  assert.fail(message);
}

test('提示圆弧在普通、极小和网页内全屏窗口可点击',{
  skip:chrome&&typeof WebSocket==='function'?false:'需要 Chromium 和 Node.js WebSocket',timeout:150000,
},async t=>{
  const profile=await mkdtemp(join(tmpdir(),'ezms-radial-'));
  const browser=spawn(chrome,['--headless','--no-first-run','--remote-debugging-port=0',
    `--user-data-dir=${profile}`,'about:blank'],{stdio:'ignore'});
  const browserStopped=new Promise(resolve=>browser.once('close',resolve));
  let socket,launchError;
  browser.once('error',error=>{launchError=error;});
  try {
    const port=await until(async()=>{
      if(launchError) throw launchError;
      return (await readFile(join(profile,'DevToolsActivePort'),'utf8').catch(()=>'')).split('\n')[0];
    },'Chromium 未启动');
    const pages=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    socket=new WebSocket(pages.find(page=>page.type==='page').webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
    const pending=new Map();
    let sequence=0;
    socket.onmessage=({data})=>{
      const {id,result,error}=JSON.parse(data);
      const callbacks=pending.get(id);
      if(!callbacks) return;
      pending.delete(id);
      if(error) callbacks.reject(new Error(error.message));
      else callbacks.resolve(result);
    };
    socket.onclose=()=>{
      for(const {reject} of pending.values()) reject(new Error('Chromium 调试连接关闭'));
      pending.clear();
    };
    const send=(method,params={})=>new Promise((resolve,reject)=>{
      const id=++sequence;
      pending.set(id,{resolve,reject});
      socket.send(JSON.stringify({id,method,params}));
    });
    const page=async (expression,awaitPromise=false)=>{
      const {exceptionDetails,result}=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise});
      assert.ok(!exceptionDetails,exceptionDetails?.exception?.description);
      return result.value;
    };
    const watchAudio=()=>page(`(() => {
      window.pitches=[];
      const start=OscillatorNode.prototype.start;
      OscillatorNode.prototype.start=function(...args) {
        pitches.push(this.frequency.value);
        return start.apply(this,args);
      };
    })()`);
    const size=(width,height)=>send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    const click=async id=>{
      const [x,y,target]=await page(`center('${id}')`);
      assert.equal(target,id,`${id} 在 ${x},${y} 被 ${target} 挡住`);
      for(const type of ['mousePressed','mouseReleased']) {
        await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
      }
    };
    async function waitForHits(ids,label,checkArc=false) {
      // Leave time for resize observers and radial layout to run before sampling the new frame.
      await page('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',true);
      await until(()=>page(`(() => {
        const ids=${JSON.stringify(ids)};
        const locations=ids.map(center);
        if(!locations.every(([, ,hit],i)=>hit===ids[i])) return false;
        if([q('reasonFlower'),...ids.map(q)].some(el=>el.getAnimations()
          .some(animation=>['transform','translate'].includes(animation.transitionProperty)))) return false;
        if(!${checkArc}) return true;
        const [x,y]=locations[0];
        const petals=[...q('reasonFlower').querySelectorAll('.petal')];
        const radii=petals.map(petal=>{
          const [px,py]=locations[ids.indexOf(petal.id)];
          return Math.hypot(px-x,py-y);
        });
        return / A /.test(q('reasonTrack').getAttribute('d')) &&
          radii.every(radius=>Math.abs(radius-radii[0])<.5) &&
          petals.every(petal=>petal.offsetWidth>=44 && petal.scrollWidth<=petal.clientWidth);
      })()`),`${label} 圆弧未就位、标签被裁剪或按钮被遮挡`);
    }
    const loadGame=async(seed="C('JKn6a1FFf31{",resize=()=>size(960,720),beforeImport)=>{
      await resize();
      await send('Page.navigate',{url:pathToFileURL(join(__dirname,'..','index.html')).href});
      await until(()=>page("document.readyState==='complete' && typeof document.getElementById('importPosition')?.onclick==='function'"),'游戏未启动');
      await page(`window.q=id=>document.getElementById(id);
        window.center=id=>{const {x,y,width,height}=q(id).getBoundingClientRect();
          const cx=x+width/2,cy=y+height/2;
          return [cx,cy,document.elementFromPoint(cx,cy)?.closest('button')?.id??null];};
        document.documentElement.requestFullscreen=()=>Promise.reject(new Error('测试网页内全屏'));`);
      await beforeImport?.();
      await page(`q('importPosition').click();
        q('positionSeedText').value=${JSON.stringify(seed)};
        q('confirmImport').click()`);
      await until(()=>page("!q('seedDialog').open && !q('reasonMenu').disabled"),'测试棋局未载入');
    };
    await t.test('触屏工具长按在 500 毫秒触发，短按和滑动保持原有行为',async()=>{
      const touch=(type,points=[])=>send('Input.dispatchTouchEvent',{type,touchPoints:points});
      try {
        await send('Network.setUserAgentOverride',{userAgent:'Mozilla/5.0 (Linux; Android 14) Mobile'});
        await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
        await loadGame(undefined,()=>size(320,780));
        await waitForHits(['soundToggle'],'音效开关可点击');
        await page(`window.selectionCleared=()=>q('selectionReadout').hidden;
          q('selectionMenu').click();q('selectionAdd').click();
          q('board').querySelector('[data-cell="1"]').click();
          q('selectionMenu').click()`);
        const point=async id=>{
          const [x,y,hit]=await page(`center('${id}')`);
          assert.equal(hit,id);
          return {x,y};
        };
        const selection=await point('selectionMenu');
        assert.equal(await page('selectionCleared()'),false);
        await touch('touchStart',[selection]);
        await touch('touchEnd');
        assert.equal(await page('selectionCleared()'),false);
        assert.equal(await page("q('selectionFlower').inert"),false,'短按仍打开选区工具');
        await page("q('selectionMenu').click()");
        await touch('touchStart',[selection]);
        await touch('touchMove',[{x:selection.x-18,y:selection.y}]);
        await wait(700);
        await touch('touchEnd');
        assert.equal(await page('selectionCleared()'),false);

        async function holdTool(id,applied) {
          assert.equal(await page(`q('${id}').dispatchEvent(new PointerEvent('contextmenu',
            {bubbles:true,cancelable:true,pointerType:'touch'}))`),false,'工具消化系统长按菜单');
          await page(`window.toolHoldDelays=[];
            q('${id}').addEventListener('pointerdown',()=>{
              const setTimer=window.setTimeout;
              window.setTimeout=(callback,delay,...args)=>{
                toolHoldDelays.push(delay);
                return setTimer(callback,delay,...args);
              };
              q('${id}').addEventListener('pointerdown',()=>{window.setTimeout=setTimer;},{once:true});
            },{capture:true,once:true});`);
          await touch('touchStart',[await point(id)]);
          assert.deepEqual(await page('toolHoldDelays'),[500]);
          assert.equal(await page(`getComputedStyle(q('${id}'),'::after').animationDuration`),'0.5s');
          await until(()=>page(applied),'长按未生效');
          await touch('touchEnd');
        }
        await holdTool('selectionMenu','selectionCleared()');
        assert.equal(await page("q('selectionFlower').inert"),true,'长按后松手不应打开选区工具');
        await page("q('reasonMenu').click()");
        await holdTool('reasonMenu',"q('reasonFlower').inert");

        await page(`q('markMenu').click();
          window.inkState=()=>({blue:q('board').querySelector('[data-cell="1"]').ariaLabel.includes('蓝色'),
            archived:!!q('board').querySelector('.archived-note')});
          for(const [symbol,id] of [['+','archiveMark'],['−','eraseDeduction']]) {
            q('markFlower').querySelector('[data-ink="'+symbol+'"]').id=id;
          }
          q('markFlower').querySelector('[data-ink="ʌ"]').click();
          q('board').querySelector('[data-cell="1"]').click()`);
        await waitForHits(['eraseDeduction','archiveMark','markMenu'],'画笔长按按钮可点击');
        assert.equal(await page('inkState().blue'),true);
        await holdTool('eraseDeduction','!inkState().blue');
        await page(`q('board').querySelector('[data-cell="1"]').click()`);
        await holdTool('archiveMark','inkState().archived');
        await holdTool('markMenu','!inkState().archived');
        assert.equal(await page("q('vibrationToggle')===null"),true);
      } finally {
        await send('Network.setUserAgentOverride',{userAgent:''});
        await send('Emulation.setTouchEmulationEnabled',{enabled:false});
      }
    });
    await t.test('完整显示的普通棋盘支持触屏直接拖旗',async()=>{
      await loadGame();
      const seed=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        return codec.encode(codec.create(5,5,'2100022000'+'0'.repeat(15)));
      })()`);
      await loadGame(seed,()=>size(420,780));
      await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
      try {
        const [source,target]=await page(`(() => {
          const board=q('board'), scroll=board.parentElement;
          if(scroll.scrollWidth>scroll.clientWidth || scroll.scrollHeight>scroll.clientHeight) return [];
          board.scrollIntoView({block:'center'});
          return [0,1].map(i=>{
            const {x,y,width,height}=board.querySelector('[data-cell="'+i+'"]').getBoundingClientRect();
            return {x:x+width/2,y:y+height/2};
          });
        })()`);
        assert.ok(source && target,'测试棋盘应能完整显示');
        await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[source]});
        await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[target]});
        await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await until(()=>page(`q('board').querySelector('[data-cell="1"]').ariaLabel.includes('已确认有雷')`),
          '未长按的拖旗没有确认雷格');
      } finally {
        await send('Emulation.setTouchEmulationEnabled',{enabled:false});
      }
    });
    await t.test('载入新棋局时视图显示开局格',async()=>{
      await loadGame();
      const seeds=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj), w=16, h=18;
        return ['21'+'0'.repeat(286),'0'.repeat(226)+'21'+'0'.repeat(60)].map(cells=>codec.encode(codec.create(w,h,cells)));
      })()`);
      await loadGame(seeds[0],()=>size(420,720));
      assert.equal(await page(`(() => {
        const scroll=q('board').parentElement;
        scroll.scrollTo(scroll.scrollWidth,scroll.scrollHeight);
        return scroll.scrollLeft>0 && scroll.scrollTop>0;
      })()`),true,'测试棋盘应在两个方向均可滚动');
      await page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(seeds[1])};q('confirmImport').click()`);
      await until(()=>page("!q('seedDialog').open"),'新棋局未载入');
      const view=await page(`(() => {
        const board=q('board'), scroll=board.parentElement;
        const opening=board.querySelector('.cell.first').getBoundingClientRect(), bounds=scroll.getBoundingClientRect();
        return {left:scroll.scrollLeft,top:scroll.scrollTop,openingVisible:opening.left>=bounds.left &&
          opening.right<=bounds.left+scroll.clientWidth && opening.top>=bounds.top && opening.bottom<=bounds.top+scroll.clientHeight};
      })()`);
      assert.ok(view.left===0 && view.top>0 && view.openingVisible,JSON.stringify(view));
    });
    await t.test('大棋盘格子可读，行列号不重叠，超出部分可滚动和触屏拖动',async()=>{
      await loadGame();
      const seed=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        return codec.encode(codec.create(30,100,'212522'+'2'.repeat(84)+'0'.repeat(2910)));
      })()`);
      await loadGame(seed,()=>size(420,720));
      const inspection=await page(`(() => {
        const board=q('board'), scroll=board.parentElement;
        const cell=board.querySelector('[data-cell="0"]');
        const column=board.querySelector('[aria-label="选择 AA 列"]');
        const row=board.querySelector('[aria-label="选择第 100 行"]');
        const box=node=>node.getBoundingClientRect();
        const textBox=node=>{const range=document.createRange();range.selectNodeContents(node);return box(range);};
        const fits=(label,axis)=>{
          const text=textBox(label), bounds=box(axis);
          return text.left>=bounds.left && text.right<=bounds.right && text.top>=bounds.top && text.bottom<=bounds.bottom;
        };
        const label=column.firstElementChild??column;
        return {tile:cell.offsetWidth,font:parseFloat(getComputedStyle(cell.querySelector('.cell-number')).fontSize),
          vertical:getComputedStyle(label).writingMode.startsWith('vertical'),
          columnFits:fits(label,column),rowFits:fits(row,row),
          clips:scroll.scrollWidth>scroll.clientWidth && scroll.scrollHeight>scroll.clientHeight &&
            document.documentElement.scrollWidth<=document.documentElement.clientWidth};
      })()`);
      assert.ok(inspection.tile>=28 && inspection.font>=14,JSON.stringify(inspection));
      assert.ok(inspection.vertical && inspection.columnFits && inspection.rowFits && inspection.clips,JSON.stringify(inspection));
      const [x,y]=await page(`(() => {
        window.boardScroll=q('board').parentElement;
        const cell=q('board').querySelector('[data-cell="0"]');
        cell.scrollIntoView({block:'nearest',inline:'nearest'});
        const {left,top,width,height}=cell.getBoundingClientRect();
        return [left+width/2,top+height/2];
      })()`);
      await send('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaX:0,deltaY:110});
      await until(()=>page('boardScroll.scrollTop>50 && boardScroll.scrollLeft===0'),'普通滚轮未纵向移动棋盘');
      const top=await page('boardScroll.scrollTop');
      await send('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaX:0,deltaY:110,modifiers:8});
      await until(()=>page(`boardScroll.scrollLeft>50 && boardScroll.scrollTop===${top}`),'Shift 滚轮未横向移动棋盘');
      await page('window.scrollBy(0,100);boardScroll.scrollTo(boardScroll.scrollWidth,boardScroll.scrollHeight)');
      assert.equal(await page(`(() => {
        const last=q('board').querySelector('[data-cell="2999"]');
        const {x,y,width,height}=last.getBoundingClientRect();
        return document.elementFromPoint(x+width/2,y+height/2)===last;
      })()`),true,'最右下角格子无法显示或点击');
      await page('window.scrollTo(0,0);boardScroll.scrollTo(0,0)');
      await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
      for(const [cell,axis] of [[4,'left'],[3,'top']]) {
        const [touchX,touchY]=await page(`(() => {
          const tile=q('board').querySelector('[data-cell="${cell}"]');
          const {x,y,width,height}=tile.getBoundingClientRect();
          return [x+width/2,y+height/2];
        })()`);
        await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:touchX,y:touchY}]});
        for(let step=1;step<=6;step++) {
          await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{
            x:touchX-(axis==='left'?step*12:0),y:touchY-(axis==='top'?step*12:0),
          }]});
        }
        await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await until(()=>page(`boardScroll.scroll${axis==='left'?'Left':'Top'}>25`),'从已开格或旗格滑动未移动棋盘');
        assert.equal(await page(`!document.querySelector('.drag-flag') &&
          q('board').querySelector('[data-cell="3"]').classList.contains('flagged')`),true,'滑动误触发拖旗');
        await page('boardScroll.scrollTo(0,0)');
      }
      await send('Emulation.setTouchEmulationEnabled',{enabled:false});
    });
    await loadGame();
    await waitForHits(['reasonMenu'],'初次载入');
    const [launchX,launchY]=await page("center('reasonMenu')");
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:launchX,y:launchY});
    await click('reasonMenu');
    await until(()=>page("!q('reasonFlower').inert"),'提示菜单未展开');
    const actions=['reasonMenu','focus','hint','answers','apply','solve','markMenu','selectionMenu'];
    for(const [width,height,fullscreen] of [[960,720,false],[300,220,false],[240,180,false],
      [240,190,true],[320,270,true],[500,280,true],[960,720,false]]) {
      await size(width,height);
      if(Boolean(await page('document.documentElement.dataset.fullscreenMode'))!==fullscreen) {
        await page("q('fullscreenToggle').click()");
      }
      await until(()=>page(`Boolean(document.documentElement.dataset.fullscreenMode)===${fullscreen}`),'网页内全屏状态错误');
      await waitForHits(actions,`${width}×${height} ${fullscreen?'网页内全屏':'普通窗口'}`,true);
      await click('answers');
      await until(()=>page("q('answers').getAttribute('aria-pressed')==='true' && q('board').getAttribute('aria-busy')==='false'"),'答案未打开');
      await click('answers');
      await until(()=>page("q('answers').getAttribute('aria-pressed')==='false'"),'答案未关闭');
    }
    await click('focus');
    await until(()=>page("q('focus').getAttribute('aria-pressed')==='true'"),'线索未打开');
    await click('reasonMenu');
    assert.equal(await page("q('reasonFlower').inert"),true);

    await t.test('红标清除同格蓝绿标，撤销重做有效，提交回合后清理历史',async()=>{
      const seed=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        return codec.encode(codec.create(5,5,'21000'+'11000'+'00100'+'0'.repeat(10)));
      })()`);
      await loadGame(seed);
      await watchAudio();
      await page(`q('board').querySelector('[data-cell="1"]').id='overlapCell';
        for(const [symbol,id] of [['x','overlapBlue'],['+','overlapArchive']]) {
          q('markFlower').querySelector('[data-ink="'+symbol+'"]').id=id;
        }`);
      const marksOnCell=`(() => {
        const cell=q('overlapCell');
        return [cell.ariaLabel.includes('已确认有雷'),Boolean(q('board').querySelector('.board-ink .blue')),
          Boolean(cell.querySelector('.archived-note'))];
      })()`;
      async function chooseBlue() {
        await waitForHits(['markMenu'],'蓝笔开关未就位');
        await click('markMenu');
        await waitForHits(['markMenu','overlapBlue'],'蓝笔未展开');
        await click('overlapBlue');
      }
      await chooseBlue();
      await page('pitches.length=0');
      await click('overlapCell');
      assert.deepEqual(await page('pitches'),[480],'普通标记只响一声轻敲');
      const [x,y,target]=await page("center('overlapArchive')");
      assert.equal(target,'overlapArchive');
      await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});
      await until(()=>page("q('overlapCell').querySelector('.archived-note')!==null"),'长按加号后没有生成绿标');
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
      await click('overlapCell');
      assert.deepEqual(await page(marksOnCell),[false,true,true]);
      await click('markMenu');
      async function confirmMine(id) {
        const [x,y,hit]=await page(`center('${id}')`);
        assert.equal(hit,id);
        for(const type of ['mousePressed','mouseReleased']) {
          await send('Input.dispatchMouseEvent',{type,x,y,button:'right',clickCount:1});
        }
        await until(()=>page(`q('${id}').ariaLabel.includes('已确认有雷')`),'未确认雷格');
      }
      await page('pitches.length=0');
      await confirmMine('overlapCell');
      assert.deepEqual(await page('pitches'),[410,615],'红标应使用两声短音');
      assert.deepEqual(await page(marksOnCell),[true,false,false]);
      await chooseBlue();
      await click('overlapCell');
      assert.deepEqual(await page(marksOnCell),[true,false,false]);
      await click('markMenu');
      await click('undoMark');
      assert.deepEqual(await page(marksOnCell),[false,true,true]);
      await click('redoMark');
      assert.deepEqual(await page(marksOnCell),[true,false,false]);
      for(const cell of [5,6]) {
        const id=`confirmMine${cell}`;
        await page(`q('board').querySelector('[data-cell="${cell}"]').id='${id}'`);
        await confirmMine(id);
      }
      await click('commitMarks');
      await until(()=>page("q('overlapCell').classList.contains('flagged')"),'回合未提交');
      assert.deepEqual(await page(marksOnCell),[false,false,false]);
      assert.equal(await page("q('undoMark').disabled && q('redoMark').disabled"),true);
    });

    await t.test('拖到已确认的雷格后，旗标撤销和重做播放对应音效',async()=>{
      const seed=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        return codec.encode({...codec.create(5,5,'21000'+'11000'+'00100'+'0'.repeat(10)),flags:[5]});
      })()`);
      await loadGame(seed);
      await watchAudio();
      await page(`window.tile=i=>q('board').querySelector('[data-cell="'+i+'"]');
        tile(1).id='targetMine'; tile(5).id='sourceFlag';`);
      const [x,y]=await page("center('targetMine')");
      const target={x,y};
      await send('Input.dispatchMouseEvent',{type:'mousePressed',...target,button:'right',buttons:2,clickCount:1});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',...target,button:'right',clickCount:1});
      await until(()=>page("tile(1).ariaLabel.includes('已确认有雷') && tile(5).classList.contains('flagged')"),'拖旗前未建立红标和旗标');
      const [sx,sy]=await page("center('sourceFlag')");
      await page('pitches.length=0');
      await send('Input.dispatchMouseEvent',{type:'mousePressed',x:sx,y:sy,button:'left',buttons:1,clickCount:1});
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',...target,buttons:1});
      await until(()=>page("!!document.querySelector('.drag-flag')"),'拖旗预览未出现');
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',...target,button:'left',clickCount:1});
      await until(()=>page("!tile(5).classList.contains('flagged')"),'拖放后没有移除原旗');
      const result=await page(`(() => {
        const snapshot=()=>({flag:tile(5).classList.contains('flagged'),red:tile(1).ariaLabel.includes('已确认有雷'),pitch:[...pitches]});
        const result=[snapshot()];
        for(const id of ['undoMark','redoMark']) {pitches.length=0;q(id).click();result.push(snapshot());}
        return result;
      })()`);
      assert.deepEqual(result,[
        {flag:false,red:true,pitch:[370]},
        {flag:true,red:true,pitch:[310,940]},
        {flag:false,red:true,pitch:[370]}
      ]);
    });

    async function openFullscreen() {
      await loadGame();
      await click('fullscreenToggle');
      await until(()=>page("document.documentElement.dataset.fullscreenMode==='page'"),'网页内全屏未打开');
    }

    async function openProof() {
      await click('reasonMenu');
      await wait(380);
      await click('hint');
      await until(()=>page("!q('proofPane').inert && q('board').getAttribute('aria-busy')==='false'"),'推导未打开');
    }

    await t.test('短窗口提示展开后可以直接点击退出全屏',async()=>{
      await openFullscreen();
      await size(361,230);
      await wait(380);
      await click('reasonMenu');
      await wait(380);
      await click('fullscreenToggle');
      await until(()=>page('!document.documentElement.dataset.fullscreenMode'),'未退出网页内全屏');
    });

    await t.test('侧栏推导和提示同时展开后可以点击关闭推导',async()=>{
      await openFullscreen();
      await openProof();
      await size(800,340);
      await wait(380);
      assert.equal(await page("q('proofPane').getAttribute('role')"),'region');
      await click('closeProof');
      assert.equal(await page("q('proofPane').inert"),true);
    });

    await t.test('浮动推导和提示同时展开时缩放后可以点击收起圆弧',async()=>{
      await openFullscreen();
      await openProof();
      await size(361,230);
      await wait(380);
      await size(361,240);
      await wait(380);
      assert.equal(await page("q('proofPane').getAttribute('role')"),'dialog');
      const hits=await page(`${JSON.stringify(actions)}.map(id=>center(id)[2])`);
      assert.deepEqual(hits,actions);
      await click('reasonMenu');
      assert.equal(await page("q('reasonFlower').inert"),true);
      assert.equal(await page("q('proofPane').inert"),false);
      await click('closeProof');
      assert.equal(await page("q('proofPane').inert"),true);
    });

    await t.test('极小全屏中可以同时操作提示、推导和页头按钮',async()=>{
      await openFullscreen();
      await openProof();
      await size(240,190);
      await wait(380);
      const controls=[...actions,'fullscreenToggle','closeProof','gameMode','editMode','soundToggle'];
      const hits=await page(`${JSON.stringify(controls)}.map(id=>center(id)[2])`);
      assert.deepEqual(hits,controls);
      await click('closeProof');
      assert.equal(await page("q('proofPane').inert"),true);
      await click('fullscreenToggle');
      await until(()=>page('!document.documentElement.dataset.fullscreenMode'),'未退出网页内全屏');
    });
    await t.test('桌面和窄屏切换后，键盘焦点留在推导窗的关闭按钮',async()=>{
      await loadGame();
      await click('reasonMenu');
      await waitForHits(['hint'],'推导按钮');
      await click('hint');
      await until(()=>page("!!q('proof').querySelector('.proof-line')"),'推导未渲染');
      await page("q('closeProof').focus({preventScroll:true})");
      assert.equal(await page('document.activeElement.id'),'closeProof');
      for(const width of [375,960]) {
        await size(width,720);
        await until(()=>page(`q('proofPane').getAttribute('role')===${JSON.stringify(width===375?'dialog':'region')}`),'推导窗未切换布局');
        assert.equal(await page('document.activeElement.id'),'closeProof');
      }
    });

    await t.test('推导侧栏和浮窗随可用空间向下伸缩',async()=>{
      await loadGame();
      await openProof();
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最短')"),'最短推导尚未渲染');
      await page(`(() => {
        q('reasonMenu').click();
        const content=document.createElement('div');
        content.style.height='1500px';
        q('proof').append(content);
      })()`);
      const read=()=>page(`(() => {
        const pane=q('proofPane'), body=q('proof');
        const {top,bottom,height}=pane.getBoundingClientRect();
        const oldScroll=body.scrollTop;
        body.scrollTop=14;
        const scrollable=body.scrollTop>0;
        body.scrollTop=oldScroll;
        return {top,bottom,height,scrollable};
      })()`);
      for(const fullscreen of [false,true]) {
        if(fullscreen) {
          await click('fullscreenToggle');
          await until(()=>page("document.documentElement.dataset.fullscreenMode==='page'"),'网页内全屏未打开');
        }
        for(const height of [620,860]) {
          await size(960,height);
          await until(async()=>Math.abs((await read()).bottom-(height-12))<=1,'推导侧栏未填满窗口下方可用空间');
          assert.equal((await read()).scrollable,true);
        }
      }
      await click('fullscreenToggle');
      await until(()=>page('!document.documentElement.dataset.fullscreenMode'),'网页内全屏未关闭');
      await size(390,960);
      await until(()=>page("q('proofPane').getAttribute('role')==='dialog'"),'推导浮窗未打开');
      await until(async()=>{
        const {height,bottom}=await read();
        const {room,controls}=await page(`({room:parseFloat(q('proofPane').style.getPropertyValue('--proof-room')),
          controls:q('toolDock').getBoundingClientRect().top})`);
        return height>960*.55 && Math.abs(height-room)<=1 && bottom<controls;
      },'推导浮窗没有利用工具栏上方的可用空间');
      const tall=await read();
      await size(390,600);
      await until(async()=>{
        const short=await read();
        return short.height<tall.height && short.bottom<=600-12 && short.scrollable;
      },'窗口缩短后推导浮窗没有收缩');
      await click('closeProof');
      assert.equal(await page("q('proofPane').inert"),true);
    });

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
      await loadGame(':%6Y%');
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
      await loadGame('J:eVyiz!}');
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
      await loadGame("F'!.;");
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
      await loadGame(':%6Y%');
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
      await loadGame(':%6Y%');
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
      await loadGame(':JY=N');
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

    await t.test('求解一步使用当前显示的推导并落在同一批格子上',async()=>{
      await loadGame(':JY=N');
      await page("q('reasonMenu').click();q('hint').click()");
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最短')"),'最短推导未就绪');
      const targets=await page("[...q('proof').querySelectorAll('.proof-top .proof-cell')].map(el=>el.textContent)");
      assert.deepEqual(targets,['B3']);
      await page("q('apply').click()");
      await until(()=>page("[...q('board').querySelectorAll('[data-cell]')].some(el=>el.getAttribute('aria-label').includes('已确认'))"),'求解一步未落标');
      assert.deepEqual(await page("[...q('board').querySelectorAll('[data-cell]')].flatMap((el,i)=>el.getAttribute('aria-label').includes('已确认')?[i]:[])"),[9]);
    });

    await t.test('推导链在独立后台计算，等待时可继续查看核心证明和操作棋盘',async()=>{
      await loadGame(':%6Y%');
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
      await loadGame(':%6Y%');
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
        await loadGame(':%6Y%');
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
      await loadGame('B^,8zg&');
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

    await t.test('核心和推导链实时切换并保留正在验证的求解步骤',async()=>{
      await loadGame(':%6Y%');
      await page(`(() => {
        const send=Worker.prototype.postMessage;
        window.proofJobs=0;
        Worker.prototype.postMessage=function(data,...rest) {
          if(data.kind==='shortest') {
            proofJobs++;
            const receive=this.onmessage;
            this.onmessage=event=>{
              if(event.data.progress?.batchPending) window.finishChainProof=()=>receive.call(this,event);
              else if(event.data.progress) {
                const progress=structuredClone(event.data.progress);
                progress.move.shortest.steps+=2;
                receive.call(this,{data:{progress}});
                window.improveChainProof=()=>receive.call(this,event);
                window.repeatPreviousProof=()=>receive.call(this,{data:{progress}});
              } else window.finishChainBatch=()=>receive.call(this,event);
            };
          }
          return send.call(this,data,...rest);
        };
        q('reasonMenu').click();q('hint').click();
      })()`);
      await until(()=>page("!!window.finishChainBatch && q('proof').querySelector('.proof-caption')?.textContent.includes('已找到')"),'候选推导未显示');
      const targets="[...q('proof').querySelectorAll('.proof-top .proof-cell')].map(chip=>chip.textContent)";
      const core=await page(targets);
      await page("q('proofChain').click()");
      assert.equal(await page("q('proofChain').getAttribute('aria-pressed')"),'true');
      await until(()=>page("!!q('proof').querySelector('.proof-transfer')"),'后台推导链未就绪');
      assert.match(await page("q('proofProgress').textContent"),/尚未确认最短/);
      assert.equal(await page("q('board').getAttribute('aria-busy')"),'false');
      assert.equal(await page(`improveChainProof();repeatPreviousProof();
        const message=q('proofProgress').textContent;
        message.includes('找到了更短的方案') && message.includes('尚未确认最短') &&
        q('proof').querySelector('.proof-caption').textContent.includes('1 步')`),true);
      assert.deepEqual(await page(targets),core);
      await page("q('proofCore').click()");
      assert.equal(await page("q('proof').querySelectorAll('.proof-transfer').length"),0);
      await page("q('proofChain').click()");
      await until(()=>page("!!q('proof').querySelector('.proof-transfer')"),'改进候选的后台推导链未就绪');
      await page("window.visibleCertificate=q('proof').querySelector('.proof-card');finishChainProof()");
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证')"),'最短推导未就绪');
      assert.equal(await page("visibleCertificate===q('proof').querySelector('.proof-card') && q('proofProgress').textContent.includes('找到了更短的方案') && !q('proofProgress').textContent.includes('尚未确认最短')"),true);
      assert.equal(await page("proofJobs===1 && !!q('proof').querySelector('.proof-transfer') && !q('proof').querySelector('.proof-pending')"),true);
      assert.deepEqual(await page(targets),core);
      await page('finishChainBatch()');
      await until(async()=> (await page(targets)).length>core.length,'未补齐同组线索证实的其他结论');
      const fullBatch=await page(targets);
      await size(300,480);
      await waitForHits(['proofCore','proofChain','closeProof'],'窄屏推导模式开关');
      await click('proofCore');
      assert.equal(await page("q('proofCore').getAttribute('aria-pressed')"),'true');
      await click('proofChain');
      assert.deepEqual(await page(targets),fullBatch);
      await size(960,720);
      await page("q('focus').click()");
      assert.equal(await page("q('proofStyles').hidden"),true);
    });

    await t.test('推导链在实盘中从公开式取整，保留结论与公式区域高亮',async()=>{
      await loadGame('J:eVyiz!}');
      await page("q('reasonMenu').click();q('hint').click()");
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最短')"),'最短推导未就绪');
      const targets="[...q('proof').querySelectorAll('.proof-top .proof-cell')].map(chip=>chip.textContent)";
      const core=await page(targets);
      assert.ok(core.length);
      await page("q('proofChain').click()");
      await until(()=>page("!!q('proof').querySelector('.proof-transfer')"),'后台推导链未就绪');
      assert.deepEqual(await page(targets),core);
      const result=await page(`(() => {
        const proof=q('proof');
        const row=[...proof.querySelectorAll('.proof-transfer')].find(row=>row.textContent.includes('上界向下取整'));
        if(!row) return null;
        const lines=[...row.querySelectorAll('.formula-chain-row')];
        const term=lines[1].querySelector('.proof-cell');
        term.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
        const preview=q('board').querySelectorAll('.cell.proof-preview').length;
        const exactRows=[...proof.querySelectorAll('.proof-line')]
          .filter(row=>row.querySelector('.formula').textContent==='C1:C3 = 0');
        const conclusion=exactRows[0];
        conclusion?.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
        return {ops:lines.map(line=>line.firstElementChild.textContent),preview,
          exactCount:exactRows.length,isConclusion:conclusion?.classList.contains('conclusion-safe'),
          highlighted:[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>Number(cell.dataset.cell)),
          refuted:/若 |假设|反证|矛盾|排除/.test(proof.querySelector('.proof-steps').textContent)};
      })()`);
      assert.deepEqual(result?.ops,['','=','≤','=']);
      assert.ok(result.preview>0);
      assert.equal(result.exactCount,1);
      assert.equal(result.isConclusion,true);
      assert.deepEqual(result.highlighted,[2,8,14]);
      assert.equal(result.refuted,false);
    });

    await t.test('推导链重叠的黄色区域显示在完整的紫色轮廓内',async()=>{
      await loadGame('Bjjh`=e');
      await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链')"),'最短推导未就绪');
      const preview=await page(`(() => {
        const row=[...q('proof').querySelectorAll('.proof-transfer .formula-chain')]
          .find(formula=>formula.children[1]?.textContent==='=B1 − A1:B2');
        row.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
        const board=q('board'), overlay=board.querySelector('.board-proof');
        const purplePath=overlay.querySelector('.positive.boundary');
        const purple=purplePath.getBBox();
        const yellow=overlay.querySelector('.negative.boundary').getBBox();
        const fills=['positive','negative'].map(kind=>getComputedStyle(overlay.querySelector('.'+kind+':not(.boundary)')).fill);
        return {
          nested:yellow.x>purple.x && yellow.y>purple.y &&
            yellow.x+yellow.width<purple.x+purple.width && yellow.y+yellow.height<purple.y+purple.height,
          purpleContours:purplePath.getAttribute('d').split('M').length-1,
          fills,formula:[...row.children].map(line=>line.textContent),
          cells:[...board.querySelectorAll('.cell.proof-preview')].map(cell=>Number(cell.dataset.cell))
        };
      })()`);
      assert.deepEqual(preview,{
        nested:true,purpleContours:1,fills:['rgb(169, 117, 233)','rgb(241, 206, 70)'],
        formula:['C1:C2','=B1 − A1:B2','=1 − 1','=0'],cells:[0,2,6,7]
      });
    });

    await t.test('共享区回代保留数值代入，同到满格的区域只显示一条结论',async()=>{
      await loadGame('G%)&7c0[T@4r&');
      await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链')"),'最短推导未就绪');
      const arithmetic=await page(`(() => {
        const rows=[...q('proof').querySelectorAll('.proof-transfer')];
        const substitutions=note=>rows.filter(row=>row.querySelector('.proof-note')?.textContent.includes(note))
          .map(row=>[...row.querySelector('.formula').children].slice(1).map(line=>line.textContent));
        return {difference:substitutions('消去两条线索的公共区'),comparison:substitutions('对剩余格取界'),
          remainder:substitutions('回代到'),reversals:rows.filter(row=>row.textContent.includes('雷数差取相反数')).length};
      })()`);
      assert.deepEqual(arithmetic,{
        difference:[['=4 − 1','=3'],['=2 − 1','=1']],comparison:[['≥3 − 3 + 0','=0'],['≥1 − 1','=0']],
        remainder:[['=3 − 0','=3'],['=1 − 0','=1']],reversals:0,
      });
      const conclusion=await page(`(() => {
        const mines=[...q('proof').querySelectorAll('.proof-line.conclusion-mine')];
        const formula=mines[0].querySelector('.formula');
        const previews=[...formula.querySelectorAll('.proof-cell')].map(term=>{
          term.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
          return [...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>Number(cell.dataset.cell));
        });
        const rows=q('proof').querySelectorAll('.proof-steps > li');
        const sources=[...mines[0].querySelectorAll('.proof-note [data-equation]')]
          .map(ref=>rows[Number(ref.dataset.equation)-1].querySelector('.formula').textContent);
        return {count:mines.length,formula:formula.textContent,sources,previews};
      })()`);
      assert.deepEqual(conclusion,{
        count:1,formula:'A4 + E2:E4 = 4',sources:['A4=1 − 0=1','E2:E4 − A1:C1=3 − 0=3'],
        previews:[[15],[9,14,19]],
      });
    });

    await t.test('不同系数的三个必雷格在核心和推导链中共用一条结论',async()=>{
      await loadGame(':=t?[');
      await page("q('reasonMenu').click();q('hint').click()");
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最短结论')"),'核心未就绪');
      const inspect=()=>page(`(() => {
        const rows=[...q('proof').querySelectorAll('.proof-line.conclusion-mine')];
        const lines=[...rows[0].querySelectorAll('.formula-chain-row')];
        const cells=[...lines[0].querySelectorAll('.proof-cell')].flatMap(term=>{
          term.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
          return [...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>Number(cell.dataset.cell));
        }).sort((a,b)=>a-b);
        return {count:rows.length, bound:lines.at(-2).textContent,total:lines.at(-1).textContent,cells};
      })()`);
      const expected={count:1,bound:'≥4 − 1',total:'=3',cells:[0,11,15]};
      assert.deepEqual(await inspect(),expected);
      await page("q('proofChain').click()");
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链')"),'推导链未就绪');
      assert.deepEqual(await inspect(),expected);
    });

    await t.test('实盘按所用共享域逐步回代，同一等式只显示一次，核心输出一致',async()=>{
      await loadGame(':9NN!');
      await page("q('reasonMenu').click();q('hint').click()");
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证') && !q('proofProgress').textContent"),'核心未就绪');
      const core=()=>page(`(() => ({caption:q('proof').querySelector('.proof-caption').textContent,
        equations:q('proof').querySelector('.proof-steps').outerHTML}))()`);
      const before=await core();
      await page("q('proofChain').click()");
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链')"),'推导链未就绪');
      const chain=await page(`(() => {
        const stages=[...q('proof').querySelectorAll('.proof-transfer')];
        stages[0].querySelector('.formula .proof-cell')
          .dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
        return {formulas:stages.map(row=>row.querySelector('.formula').textContent),
          conclusion:stages.at(-1).classList.contains('conclusion-mine'),
          cells:[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>Number(cell.dataset.cell))};
      })()`);
      assert.deepEqual(chain,{formulas:['B3:D3=C2 − C1=2 − 1=1','D4=C4 − B3:D3=2 − 1=1'],conclusion:true,cells:[9,10,11]});
      await page("q('proofCore').click()");
      assert.deepEqual(await core(),before);
    });

    await t.test('两条线索相减直接定格时只显示一条结论',async()=>{
      await loadGame('B^,8zg&');
      await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链')"),'推导链未就绪');
      const rows=await page(`Array.from(q('proof').querySelectorAll('.proof-steps .proof-line'), row=>({
        formula:row.querySelector('.formula').textContent,safe:row.classList.contains('conclusion-safe')}))`);
      assert.deepEqual(rows,[{formula:'A4 = 1',safe:false},{formula:'B4 = 1',safe:false},
        {formula:'C3:C5=B4 − A4=1 − 1=0',safe:true}]);
    });

    await t.test('长推导的首行、中间行和末行都能看到完整的圆圈序号',async()=>{
      await loadGame("_%#/Xd/P8EPzjr&w'P8UtMAo9Fo=(Xs[`zKC~~g[9_gHEPtWphH/_$Xb|=X9xhZ/P//I,o:i7J)MO)ofQV1iwkj(-ev4f;CAq&J@e");
      await page("q('reasonMenu').click();q('hint').click()");
      for(const mode of ['core','chain']) {
        if(mode==='chain') await page("q('proofChain').click()");
        const caption=mode==='chain'?'共享域推导链':'已验证';
        await until(()=>page(`q('proof').querySelector('.proof-caption')?.textContent.includes(${JSON.stringify(caption)}) &&
          !q('proofProgress').textContent.includes('正在补齐') && !!q('proof').querySelector('.proof-many-lines')`),
          `${mode} 的长推导未就绪`,20000);
        const markers="[...q('proof').querySelectorAll('.proof-many-lines > .proof-line > .equation-marker')]";
        const sequence=await page(`${markers}.map(marker=>Number(marker.textContent))`);
        assert.ok(sequence.length>24);
        assert.deepEqual(sequence,Array.from({length:sequence.length},(_,i)=>i+1));
        for(const i of [0,Math.floor(sequence.length/2),sequence.length-1]) {
          await until(()=>page(`(async()=>{
            const marker=${markers}[${i}];
            marker.scrollIntoView({block:'center',inline:'nearest'});
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
            const {left,right,top,height}=marker.getBoundingClientRect();
            const y=top+height/2;
            return height>0 && [left+1,(left+right)/2,right-1].every(x=>document.elementFromPoint(x,y)===marker);
          })()`,true),`${mode} 的第 ${i+1} 个圆圈未完整显示`);
          if(i===0) {
            const [x,y]=await page(`(() => {
              const {left,top,width,height}=${markers}[0].getBoundingClientRect();
              return [left+width/2,top+height/2];
            })()`);
            await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
            await until(()=>page(`(${markers}[0]).parentElement.classList.contains('proof-active')`),
              `${mode} 中悬停序号未高亮对应公式`);
          }
        }
      }
    });

    await t.test('直接差式在同组结论补齐前后与求解一步确认相同的格子',async()=>{
      for(const phase of ['before','pending','after','core']) {
        await loadGame('B<PHKp1',undefined,()=>page(`(() => {
          const send=Worker.prototype.postMessage;
          Worker.prototype.postMessage=function(data,...rest) {
            if(data.kind==='shortest') {
              const receive=this.onmessage;
              this.onmessage=event=>{
                if(event.data.progress) receive.call(this,event);
                else window.completeProof=()=>{
                  window.holdCompleteChain=true;
                  receive.call(this,event);
                };
              };
            }
            if(data.kind==='proof-chain' && window.holdCompleteChain) {
              window.completeChain=()=>send.call(this,data,...rest);
              window.staleChain=()=>this.onmessage({data:{traces:data.conclusions.map(()=>null)}});
              return;
            }
            return send.call(this,data,...rest);
          };
        })()`));
        await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
        await until(()=>page(`window.completeProof &&
          q('proofProgress').textContent.includes('正在补齐同组结论') &&
          q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链')`),'主结论未就绪');
        const complete=phase==='after' || phase==='core';
        if(phase!=='before') {
          const tab=async()=>{
            const key={key:'Tab',code:'Tab',windowsVirtualKeyCode:9};
            await send('Input.dispatchKeyEvent',{type:'rawKeyDown',...key});
            await send('Input.dispatchKeyEvent',{type:'keyUp',...key});
          };
          await tab();
          await page(`{
            const formula=q('proof').querySelector('.proof-steps .proof-line:last-child .formula');
            [...formula.querySelectorAll('button')].find(button=>button.textContent==='C2').focus();
          }`);
          const focused=()=>page(`{
            const active=document.activeElement;
            [active.textContent,active.closest('.proof-line')?.querySelector('.equation-marker').textContent,
              active.matches(':focus-visible')];
          }`);
          assert.deepEqual(await focused(),['C2','3',true]);
          const pinnedCells="[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>cell.dataset.cell)";
          await page(`{
            const row=q('proof').querySelector('.proof-steps .proof-line:last-child');
            window.readingRow=row;
            row.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
            row.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
          }`);
          const pinned=await page(pinnedCells);
          assert.ok(pinned.length>1,'未固定整行范围');
          await page('completeProof()');
          await until(()=>page('!!window.completeChain'),'补齐后没有请求新的推导链');
          assert.equal(await page("window.readingRow===q('proof').querySelector('.proof-steps .proof-line:last-child')"),true);
          assert.deepEqual(await focused(),['C2','3',true]);
          assert.deepEqual(await page(pinnedCells),pinned);
          await tab();
          assert.deepEqual(await focused(),['C3','3',true]);
          if(phase==='core') {
            await page("q('proofCore').click();staleChain()");
            await until(()=>page(`q('proofCore').getAttribute('aria-pressed')==='true' &&
              !q('proofProgress').textContent.includes('正在补齐同组结论') &&
              q('proof').querySelector('.proof-caption')?.textContent.includes('已验证') &&
              q('proof').querySelector('.targets.safe')`),'切到核心后未应用已补齐的结论');
          } else if(complete) {
            await page('completeChain()');
            await until(()=>page(`!q('proofProgress').textContent.includes('正在补齐同组结论') &&
              q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链') &&
              q('proof').querySelector('.targets.safe')`),'同组结论未补齐');
            assert.deepEqual(await focused(),['C3','3',true]);
            await page('document.activeElement.blur()');
            assert.deepEqual(await page(pinnedCells),pinned,'等待后丢失固定的整行高亮');
          }
        }
        const rows=await page(`Array.from(q('proof').querySelectorAll('.proof-steps .proof-line'), row=>({
          formula:row.querySelector('.formula').textContent,safe:row.classList.contains('conclusion-safe'),
          mine:row.classList.contains('conclusion-mine')}))`);
        if(phase!=='core') assert.deepEqual(rows,[{formula:'C2 = 4',safe:false,mine:false},
          {formula:'C3 = 2',safe:false,mine:false},{formula:'B1:D1 − B4:C4=C2 − C3=4 − 2=2',safe:complete,mine:true}]);
        const targets=await page(`Array.from(q('board').querySelectorAll('.target-mine,.target-safe'),el=>Number(el.dataset.cell))`);
        assert.deepEqual(targets,complete?[1,3,16,17]:[1,3]);
        await page("q('apply').click()");
        await until(()=>page(`q('board').querySelector('[data-cell="1"]').getAttribute('aria-label').includes('已确认')`),
          '求解一步未落标');
        const applied=await page(`Array.from(q('board').querySelectorAll('[data-cell]'))
          .filter(el=>el.getAttribute('aria-label').includes('已确认')).map(el=>Number(el.dataset.cell))`);
        assert.deepEqual(applied,targets);
      }
    });

    for(const {target,operand,cells} of [
      {target:'结论整行',cells:[16,17]},
      {target:'结论中的 B4:C4',operand:'B4:C4',cells:[16,17]},
      {target:'整理式整行',cells:[1,3,16,17]},
      {target:'整理式中的 B4:C4',operand:'B4:C4',cells:[16,17]},
      {target:'整理式中的 B1:D1',operand:'B1:D1',cells:[1,3]},
    ]) await t.test(`线索式合并为共享域差式后保留${target}的固定高亮`,async()=>{
      await loadGame('B<PHKp1',undefined,()=>page(`(() => {
        const send=Worker.prototype.postMessage;
        let firstChain=true;
        Worker.prototype.postMessage=function(data,...rest) {
          if(data.kind==='shortest') {
            const receive=this.onmessage;
            this.onmessage=event=>{
              if(event.data.progress) receive.call(this,event);
              else window.completeProof=()=>receive.call(this,event);
            };
          }
          if(data.kind==='proof-chain' && firstChain) {
            firstChain=false;
            queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{
              data:{traces:data.conclusions.map(()=>null)}
            })));
            return;
          }
          return send.call(this,data,...rest);
        };
      })()`));
      await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
      await until(()=>page(`!!window.completeProof && q('proofProgress').textContent.includes('正在补齐同组结论') &&
        q('proof').querySelector('.proof-caption')?.textContent.includes('线索式推导') &&
        !!q('proof').querySelector('.conclusion-mine.proof-transfer')`),'线索式主结论未就绪');
      const tap=(completed=false)=>page(`(() => {
        const rows=[...q('proof').querySelectorAll('.proof-line')];
        const row=${completed || !target.startsWith('整理式')}
          ? rows.find(row=>row.matches('.conclusion-mine.proof-transfer'))
          : rows.find(row=>row.querySelector('.formula').textContent==='B1:D1−B4:C4 = 2');
        const selected=${!!operand}
          ? [...row.querySelectorAll('.formula .proof-cell')].find(button=>button.textContent===${JSON.stringify(operand)})
          : row.querySelector('.equation-marker');
        selected.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
        selected.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
      })()`);
      const preview=()=>page(`({
        cells:[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>+cell.dataset.cell),
        contours:[...q('board').querySelectorAll('.board-proof > path')].map(path=>[path.getAttribute('class'),path.getAttribute('d')])
      })`);
      await tap();
      const before=await preview();
      assert.deepEqual(before.cells,cells);
      assert.ok(before.contours.length);
      await page('completeProof()');
      await until(()=>page(`!q('proofProgress').textContent.includes('正在补齐同组结论') &&
        q('proof').querySelector('.proof-caption')?.textContent.includes('共享域推导链') &&
        !!q('proof').querySelector('.conclusion-mine.conclusion-safe')`),'共享域差式未补齐');
      assert.deepEqual(await preview(),before,`${target}应保留原来固定的格子和轮廓`);
      assert.equal(await page("!!q('proof').querySelector('.conclusion-mine.conclusion-safe.proof-active')"),true);
      await page(`(() => {
        const row=q('proof').querySelector('.conclusion-mine.conclusion-safe');
        row.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
      })()`);
      assert.deepEqual((await preview()).cells,[1,3,16,17],'悬停合并行应预览完整结论');
      await page(`(() => {
        const row=q('proof').querySelector('.conclusion-mine.conclusion-safe');
        row.dispatchEvent(new PointerEvent('pointerout',{bubbles:true,pointerType:'mouse',relatedTarget:q('board')}));
      })()`);
      assert.deepEqual(await preview(),before,'移开鼠标应恢复固定的局部范围');
      await tap(true);
      assert.deepEqual((await preview()).cells,[],'再次点按应取消固定');
    });

    for(const {name,seed,kind,initial,final,operand,nextOperand,cells,hoverCells,occurrences=1,restored=true,replaceRoles,holdShortest=false} of [
      {name:'同一区域换写',seed:'B@5ob4c',kind:'proof-chain',initial:'B1 − A2:B2=-3+A3:B4≤-3 + 3=0',
        final:'A3:B4 − (B1 − A2:B2)=A3 − B1=4 − 1=3',operand:'B1 − A2:B2',nextOperand:'(B1 − A2:B2)',
        cells:[0,2,7],hoverCells:[0,2,7]},
      {name:'中间式并入更大的结论',seed:'J%EHb{=wS9',kind:'shortest',initial:'A4=(A4 + C5) − C5≤0 − 0=0',
        final:'A4 + C5=B4 − C3:C4=1 − 1=0',cells:[18,26],hoverCells:[14,18,20,26]},
      {name:'补齐新增同式',seed:':%6Y%',kind:'shortest',initial:'B3 − A3:B4=3 − 1=2',
        final:'B3 − A3:B4=3 − 1=2',cells:[5,6,8,10,13,14],hoverCells:[5,6,8,10,13,14],occurrences:2},
      {name:'同一区域同时用于中间式和结论',seed:':=t?[',kind:'proof-chain',initial:'D3=4−A1−2·D4≥4 − 1 − 2=1',
        final:'D3 = 1',operand:'D3',nextOperand:'D3',cells:[11],hoverCells:[11],holdShortest:true},
      {name:'补齐后原式消失且同一区域出现在多条新式',seed:'B4HRr?p',kind:'shortest',
        initial:'A3=A2 − A1:B2≤2 − 2=0',final:'A3 + C3:C5 = 0',operand:'A3',nextOperand:'A3',
        cells:[10],hoverCells:[10],restored:false},
      {name:'补齐后同范围的定值式不继承减项',seed:':=t?[',kind:'shortest',
        initial:'B3:D3=C4 − D4≥3 − 1=2',final:'C4 = 3',
        cells:[9,10,11,15],hoverCells:[9,10,11,15],restored:false,replaceRoles:['positive']},
      {name:'链生成后扩大范围的减法不继承减项格子的正色',seed:':UM=|',kind:'proof-chain',holdShortest:true,
        initial:'A2=1+(C2 − B1:C2)≥1 + 0=1',final:'A2 − (C2 − B1:C2)=B1 − C2=2 − 1=1',
        cells:[3,7,9],hoverCells:[3,4,7,9],restored:false,replaceRoles:['positive','negative']},
    ]) await t.test(replaceRoles?name:`${name}后保留原固定高亮`,async()=>{
      await loadGame(seed,undefined,()=>page(`(() => {
        const send=Worker.prototype.postMessage;
        Worker.prototype.postMessage=function(data,...rest) {
          if(data.kind===${JSON.stringify(kind)} || (${holdShortest} && data.kind==='shortest')) {
            const receive=this.onmessage;
            this.onmessage=event=>{
              if(event.data.progress) receive.call(this,event);
              else if(data.kind===${JSON.stringify(kind)}) window.releaseProofUpdate=()=>receive.call(this,event);
            };
          }
          return send.call(this,data,...rest);
        };
      })()`));
      await page("q('reasonMenu').click();q('hint').click();q('proofChain').click()");
      const findTarget=(formula,button)=>`(() => {
        const row=[...q('proof').querySelectorAll('.proof-line')].find(row=>
          row.querySelector('.formula').textContent===${JSON.stringify(formula)});
        return ${button===undefined}
          ? row?.querySelector('.equation-marker')
          : [...(row?.querySelectorAll('.formula .proof-cell')??[])].find(button=>button.textContent===${JSON.stringify(button)});
      })()`;
      const tap=async target=>{
        const [x,y]=await page(`(() => {
          const node=${target};
          node.scrollIntoView({block:'center'});
          const r=node.getBoundingClientRect();
          return [r.x+r.width/2,r.y+r.height/2];
        })()`);
        await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      };
      const preview=()=>page(`({
        cells:[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>+cell.dataset.cell),
        contours:[...q('board').querySelectorAll('.board-proof > path')].map(path=>[path.getAttribute('class'),path.getAttribute('d')])
      })`);
      const oldTarget=findTarget(initial,operand), newTarget=findTarget(final,nextOperand);
      await until(()=>page(`typeof window.releaseProofUpdate==='function' && !!(window.fixedBeforeUpdate=${oldTarget})`),
        '可固定的原公式未显示');
      await tap(oldTarget);
      const before=await preview();
      assert.deepEqual(before.cells,cells);
      assert.ok(before.contours.length);
      await page('releaseProofUpdate()');
      await until(()=>page(`!window.fixedBeforeUpdate.isConnected && q('proof').querySelector('.proof-caption')?.dataset.style==='chain' &&
        !!${newTarget}`),'补齐后的公式未显示');
      assert.equal(await page(`[...q('proof').querySelectorAll('.proof-line .formula')].filter(formula=>
        formula.textContent===${JSON.stringify(final)}).length`),occurrences);
      assert.deepEqual(await preview(),before,'补齐必须保留原格子和轮廓');
      const targetIsActive=()=>page(`(${newTarget}).closest('.proof-line').classList.contains('proof-active')`);
      if(restored) assert.equal(await targetIsActive(),true);
      else assert.equal(await page("!!q('proof').querySelector('.proof-active')"),false);
      await page(`(${newTarget}).dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}))`);
      const hovered=await preview();
      assert.deepEqual(hovered.cells,hoverCells);
      if(replaceRoles) {
        assert.notDeepEqual(hovered.contours,before.contours);
        assert.deepEqual(hovered.contours.map(([role])=>role),replaceRoles.flatMap(role=>[role,`${role} boundary`]));
      }
      await page(`(${newTarget}).dispatchEvent(new PointerEvent('pointerout',{bubbles:true,pointerType:'mouse',relatedTarget:q('board')}))`);
      assert.deepEqual(await preview(),before,'鼠标移开应恢复原固定高亮');
      await tap(newTarget);
      if(replaceRoles) {
        assert.deepEqual(await preview(),hovered,'点按不同公式应切换到该式自己的正负项');
        await tap(newTarget);
      }
      assert.deepEqual(await preview(),{cells:[],contours:[]},'再次点按同一个固定公式应取消');
    });

    await t.test('补齐后按公式和位置恢复重复区域的固定高亮',async()=>{
      const result=await page(`(() => {
        const panel=document.createElement('div');
        document.body.append(panel);
        try {
          const proofTargets=new WeakMap(), proofRows=new WeakMap();
          const game={};
          const view=makeProofHoverView({$:()=>null,document:panel,proofPanel:panel,boardView:{buttons:[]},
            boardOverlays:{paintProofAreas(){}},feedback:{sound(){}},proofTargets,proofRows,
            getGame:()=>game,getProofHighlight:()=>null,getSelectionPreview:()=>null,getDefaultSelection:()=>null});
          function populate(reverse,weight) {
            panel.innerHTML=['甲','乙'].sort((a,b)=>reverse?b.localeCompare(a):a.localeCompare(b)).map(label=>
              '<div class="proof-line" data-label="'+label+'"><span class="formula"><button class="proof-cell">B4:C4</button>'+label+
              '<button class="proof-cell">B4:C4</button></span></div>').join('');
            for(const button of panel.querySelectorAll('button')) proofTargets.set(button,{
              areas:[new Set(),new Set(),new Set(),new Set([16,17])],cells:new Set([16,17]),total:false,weights:new Map([[16,weight],[17,weight]])
            });
          }
          const tap=button=>{
            button.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
            button.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
          };
          const second=()=>panel.querySelectorAll('[data-label="乙"] .proof-cell')[1];
          populate(false,1);
          tap(second());
          const before=view.areaPreview?.weights.get(16);
          view.replaceKeepingPin(()=>populate(true,2),true);
          const after=view.areaPreview?.weights.get(16);
          const row=panel.querySelector('.proof-active')?.dataset.label;
          tap(second());
          return {before,after,row,cleared:view.areaPreview===null};
        } finally { panel.remove(); }
      })()`);
      assert.deepEqual(result,{before:1,after:1,row:'乙',cleared:true});
    });

    await t.test('分阶段补齐暂时找不到原区域时仍保留高亮并可取消',async()=>{
      const result=await page(`(() => {
        const panel=document.createElement('div');
        document.body.append(panel);
        try {
          const proofTargets=new WeakMap(), proofRows=new WeakMap(), game={};
          const view=makeProofHoverView({$:()=>null,document,proofPanel:panel,boardView:{buttons:[]},
            boardOverlays:{paintProofAreas(){}},feedback:{sound(){}},proofTargets,proofRows,
            getGame:()=>game,getProofHighlight:()=>null,getSelectionPreview:()=>null,getDefaultSelection:()=>null});
          const initial={areas:[new Set([4,5])],cells:new Set([4,5]),total:false};
          const other={areas:[new Set([8])],cells:new Set([8]),total:false};
          function populate(preview,title) {
            panel.innerHTML='<div class="proof-line"><div class="formula"><button class="proof-cell"></button></div></div>';
            const button=panel.querySelector('.proof-cell');
            button.textContent=title;
            proofTargets.set(button,preview);
            return button;
          }
          const tap=button=>{
            button.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
            button.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
          };
          tap(populate(initial,'原区域'));
          const waiting=view.replaceKeepingPin(()=>populate(other,'临时区域'),true);
          const retained=view.areaPreview===initial;
          waiting.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
          const duringHover=view.areaPreview===other;
          waiting.dispatchEvent(new PointerEvent('pointerout',{bubbles:true,pointerType:'mouse',relatedTarget:document.body}));
          const afterHover=view.areaPreview===initial;
          const resumed=view.replaceKeepingPin(()=>populate(initial,'换写的原区域'),true);
          const reattached=resumed.closest('.proof-line').classList.contains('proof-active');
          tap(resumed);
          const cancelled=view.areaPreview===null;
          tap(resumed);
          view.replaceKeepingPin(()=>populate(other,'临时区域'),true);
          document.body.click();
          const outsideCleared=view.areaPreview===null;
          tap(populate(initial,'区域'));
          const different=view.replaceKeepingPin(()=>populate(other,'区域'),true);
          tap(different);
          const switched=view.areaPreview===other;
          tap(different);
          const switchedCleared=view.areaPreview===null;
          return {retained,duringHover,afterHover,reattached,cancelled,outsideCleared,switched,switchedCleared};
        } finally { panel.remove(); }
      })()`);
      assert.deepEqual(result,{retained:true,duringHover:true,afterHover:true,reattached:true,cancelled:true,
        outsideCleared:true,switched:true,switchedCleared:true});
    });

    await t.test('扩大后恢复原式及多个真实合并候选的取消',async()=>{
      const result=await page(`(() => {
        const panel=document.createElement('div');
        document.body.append(panel);
        try {
          const proofRows=new WeakMap(), game={};
          const view=makeProofHoverView({$:()=>null,document,proofPanel:panel,boardView:{buttons:[]},
            boardOverlays:{paintProofAreas(){}},feedback:{sound(){}},proofRows,proofTargets:new WeakMap(),
            getGame:()=>game,getProofHighlight:()=>null,getSelectionPreview:()=>null,getDefaultSelection:()=>null});
          function populate(...entries) {
            panel.replaceChildren();
            for(const [formula,positive,negative,concluded] of entries) {
              const row=document.createElement('div');
              row.className=concluded?'proof-line conclusion-safe':'proof-line';
              const content=document.createElement('div');
              content.className='formula';
              content.textContent=formula;
              row.append(content);
              panel.append(row);
              proofRows.set(row,{areas:[new Set(),new Set(positive),new Set(negative)],
                cells:new Set([...positive,...negative]),total:false,conclusionCells:concluded&&new Set(concluded)});
            }
          }
          const tap=index=>{
            const row=panel.children[index];
            row.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
            row.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
          };
          const active=()=>panel.querySelector('.proof-active .formula')?.textContent??null;
          const original=['原式',[1],[]];
          const merged=['合并式',[2],[1],[1,2]];
          populate(original);
          tap(0);
          const initial=view.areaPreview;
          view.replaceKeepingPin(()=>populate(merged),true);
          const expanded=active();
          view.replaceKeepingPin(()=>populate(merged,original),true);
          const restored=active();
          view.replaceKeepingPin(()=>populate(merged,['另一条合并式',[3],[1],[1,3]]),true);
          const ambiguous=active();
          const retained=view.areaPreview===initial;
          tap(1);
          const cleared=view.areaPreview===null;
          return {expanded,restored,ambiguous,retained,cleared};
        } finally { panel.remove(); }
      })()`);
      assert.deepEqual(result,{expanded:'合并式',restored:'原式',ambiguous:null,retained:true,cleared:true});
    });

    await t.test('刷新推理状态时保留提示按钮的命中节点',async()=>{
      await loadGame(':%6Y%');
      await page(`window.reasonIconBefore=q('reasonMenu').querySelector('svg');
        q('reasonMenu').click();q('answers').click()`);
      await until(()=>page("q('answers').getAttribute('aria-pressed')==='true' && q('board').getAttribute('aria-busy')==='false'"),'答案未打开');
      assert.equal(await page("q('reasonMenu').querySelector('svg')===window.reasonIconBefore"),true);
    });

    await t.test('同一份推导核验完成时保留选中的公式和棋盘高亮',async()=>{
      await loadGame(':%6Y%');
      await page(`(() => {
        const send=Worker.prototype.postMessage;
        Worker.prototype.postMessage=function(data,...rest) {
          if(data.kind==='shortest') {
            const receive=this.onmessage;
            this.onmessage=event=>{
              if(event.data.progress?.move.provisional) receive.call(this,event);
              else if(event.data.progress?.batchPending) window.finishProof=()=>receive.call(this,event);
              else window.completeProof=()=>receive.call(this,event);
            };
          }
          return send.call(this,data,...rest);
        };
        q('reasonMenu').click();q('hint').click();
      })()`);
      await until(()=>page("!!window.completeProof && q('proof').querySelector('.proof-caption')?.textContent.includes('已找到')"),'候选推导未显示');
      const pinned=await page(`(() => {
        const proof=q('proof');
        window.pinnedProofToken=proof.querySelector('.proof-body .proof-cell');
        pinnedProofToken.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
        pinnedProofToken.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
        return [...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>cell.dataset.cell);
      })()`);
      assert.ok(pinned.length,'点击公式未高亮棋盘');
      await page('finishProof()');
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最短')"),'最短推导未显示');
      assert.deepEqual(await page("[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>cell.dataset.cell)"),pinned);
      assert.equal(await page("q('proof').contains(window.pinnedProofToken) && !q('proof').querySelector('.proof-pending')"),true);
      await page('completeProof()');
      await until(()=>page("q('proof').querySelector('.proof-top .targets.mine')"),'未补齐其他结论');
      assert.deepEqual(await page("[...q('board').querySelectorAll('.cell.proof-preview')].map(cell=>cell.dataset.cell)"),pinned);
      assert.equal(await page("!!q('proof').querySelector('.proof-active')"),true);
    });

    await t.test('快速提示晚于精确核验时也实时显示候选和最短证明',async()=>{
      await loadGame(':%6Y%',undefined,()=>page(`(() => {
        const send=Worker.prototype.postMessage;
        const terminate=Worker.prototype.terminate;
        let quickWorker;
        window.quickProofTerminated=false;
        Worker.prototype.terminate=function() {
          if(this===quickWorker) window.quickProofTerminated=true;
          return terminate.call(this);
        };
        Worker.prototype.postMessage=function(data,...rest) {
          const receive=this.onmessage;
          if(data.kind==='hint' && data.preview) {
            quickWorker=this;
            this.onmessage=event=>window.releaseQuickProof=()=>receive.call(this,event);
          } else if(data.kind==='shortest') {
            const exact=[];
            window.releasePrimaryProof=()=>receive.call(this,exact.shift());
            window.releaseCompleteProof=()=>receive.call(this,exact.shift());
            this.onmessage=event=>{
              if(event.data.progress?.move.provisional) receive.call(this,event);
              else {
                exact.push(event);
                if(!event.data.progress) window.completeProofReady=true;
              }
            };
          }
          return send.call(this,data,...rest);
        };
      })()`));
      await page("q('reasonMenu').click();q('hint').click()");
      const caption="q('proof').querySelector('.proof-caption')?.textContent";
      await until(()=>page(`!!window.releaseQuickProof && ${caption}?.includes('最佳推导') && q('proofProgress').textContent.includes('尚未确认最短')`),
        '快速提示未返回时未显示候选');
      assert.equal(await page('quickProofTerminated'),false,'只有候选时仍应保留快速提示');
      await until(()=>page('window.completeProofReady'),'后台核验未完成');
      await page('releasePrimaryProof()');
      await until(()=>page(`${caption}?.includes('已验证') && q('proofProgress').textContent.includes('补齐同组结论')`),'尚未补齐时未显示已核验主证明');
      assert.equal(await page('quickProofTerminated'),true,'主证明已核验，快速提示仍在占用独立后台线程');
      await page('releaseCompleteProof()');
      await until(()=>page("q('proof').querySelector('.proof-top .targets.mine')"),'停止快速提示后未补齐其余结论');
      const shortest=await until(()=>page(`${caption}?.includes('已验证') && ${caption}`),'快速提示未返回时未显示已验证方案');
      await page('releaseQuickProof()');
      assert.equal(await page(caption),shortest,'迟到的快速提示覆盖了已验证方案');
    });

    for(const minimumFirst of [false,true]) {
      const name=minimumFirst ? '求解一步等待期间已展示后台证明，普通求解无结果时直接落标' :
        '尚无候选时求解一步未落标，窗口仍接收已核验的证明';
      await t.test(name,async()=>{
        await loadGame(':%6Y%',undefined,()=>page(`(() => {
          const send=Worker.prototype.postMessage;
          Worker.prototype.postMessage=function(data,...rest) {
            const receive=this.onmessage;
            if(data.kind==='hint') {
              if(!data.preview) window.deliverStep=()=>receive.call(this,{data:{status:'minimum-unavailable'}});
              return;
            }
            if(data.kind==='shortest') {
              const held=[];
              this.onmessage=event=>{
                held.push(event);
                if(!event.data.progress) {
                  window.deliverPendingMinimum=()=>{
                    for(const message of held) receive.call(this,message);
                  };
                }
              };
            }
            return send.call(this,data,...rest);
          };
        })()`));
        await page("q('reasonMenu').click();q('hint').click()");
        await until(()=>page(`!!window.deliverPendingMinimum && !!q('proof').querySelector('.proof-pending') &&
          q('proofProgress').textContent.includes('尚未确认最短')`),'测试未建立等待后台证明的状态');
        await page("q('apply').click()");
        await until(()=>page("!!window.deliverStep && q('apply').disabled"),'普通求解未进入等待状态');
        const showMinimum=async()=>{
          await page('deliverPendingMinimum()');
          await until(()=>page(`q('proof').querySelector('.proof-caption')?.textContent.includes('已验证') &&
            !!q('proof').querySelector('.proof-top .targets.mine')`),'窗口未显示已核验的证明');
        };
        if(minimumFirst) await showMinimum();
        assert.equal(await page("q('roundProgress').value"),0);
        await page('deliverStep()');
        await until(()=>page("!q('apply').disabled"),'求解一步未返回');
        if(minimumFirst) {
          await until(()=>page("q('roundProgress').value > 0"),'求解一步没有用已经显示的证明落标');
        } else {
          await showMinimum();
          assert.equal(await page("q('roundProgress').value"),0);
        }
      });
    }

    for(const exactFirst of [false,true]) {
      const name=exactFirst?'完整证明取代未显示的候选时同步发布摘要':'第一份候选公式与侧栏摘要同时显示';
      await t.test(name,async()=>{
        const seed="T&7+`[jEMZjxD|./!Vp]}9{YV),tvNy./='Sb@j%D;9ZTC~~:l+PrZzO>kBdZ.^n=VOK=xRdQ8]PIm,SfE^f?)&%*-m%j-G)R|28u0:7^_;y(CWuJTO*X;Ci_zo*udbwpmkZ";
        await loadGame(seed,undefined,()=>page(`(() => {
          const frame=requestAnimationFrame;
          const post=Worker.prototype.postMessage;
          window.requestAnimationFrame=callback=>{
            if(window.holdFrames && callback.name==='frame') {
              window.releaseFrame=()=>{window.holdFrames=false;callback(performance.now());};
              return 0;
            }
            return frame(callback);
          };
          Worker.prototype.postMessage=function(data,...rest) {
            const receive=this.onmessage;
            if('hasVerification' in data) this.onmessage=event=>receive.call(this,event.data.current?{data:{current:{status:'budget'}}}:event);
            if(data.kind==='shortest') this.onmessage=event=>{
              if(event.data.progress?.move.provisional) window.releaseCandidate??=()=>{
                window.holdFrames=true;
                receive.call(this,event);
              };
              if(!event.data.progress) window.releaseExact=()=>receive.call(this,event);
            };
            if(data.kind==='hint' && data.preview) return;
            return post.call(this,data,...rest);
          };
        })()`));
        await until(()=>page("typeof releaseCandidate==='function' && typeof releaseExact==='function'"),'未等到待发布的候选和完整证明');
        await page("q('reasonMenu').click();q('hint').click()");
        const summary=`({status:q('currentStatus').textContent,safe:q('currentSafe').textContent,mines:q('currentMines').textContent})`;
        const before=await page(summary);
        assert.equal(before.safe,'—');
        await page('releaseCandidate()');
        await until(()=>page("typeof releaseFrame==='function' && !!q('proof').querySelector('.proof-pending')"),'未暂停候选公式的绘制');
        assert.deepEqual(await page(summary),before,'首份候选证明未显示时提前更新了盘面摘要');
        if(exactFirst) {
          await page('releaseExact();Promise.resolve()',true);
          assert.deepEqual(await page(summary),before,'完整证明还未显示时提前更新了盘面摘要');
        }
        const first=await page(`(() => new Promise(resolve=>{
          const observer=new MutationObserver(()=>{
            if(!q('proof').querySelector('.formula')) return;
            observer.disconnect();
            resolve({summary:${summary},caption:q('proof').querySelector('.proof-caption').textContent});
          });
          observer.observe(q('proofContent'),{childList:true});
          releaseFrame();
        }))()`,true);
        assert.deepEqual([first.summary.safe,first.summary.mines],['0','2'],'公式和盘面摘要应一起更新');
        assert.match(first.caption,exactFirst?/已验证/:/最佳推导/);
        if(!exactFirst) await page('releaseExact()');
        await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证')"),'完整证明未显示');
      });
    }

    await t.test('大盘准备核心公式时切到推导链，保留旧结论直到新链就绪',async()=>{
      const seed="T&7+`[jEMZjxD|./!Vp]}9{YV),tvNy./='Sb@j%D;9ZTC~~:l+PrZzO>kBdZ.^n=VOK=xRdQ8]PIm,SfE^f?)&%*-m%j-G)R|28u0:7^_;y(CWuJTO*X;Ci_zo*udbwpmkZ";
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
      await loadGame('J:eVyiz!}',undefined,()=>page(`(() => {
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
      await loadGame('6#$^',undefined,()=>page(`(() => {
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
      await loadGame('J:eVyiz!}',undefined,()=>page(`(() => {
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
      await loadGame('w%!!#!$',undefined,()=>page(`(() => {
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
      await loadGame('J:eVyiz!}',undefined,()=>page(`(() => {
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
        await loadGame('B^,8zg&',undefined,()=>page(`(() => {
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
      await loadGame('B<PHKp1',undefined,()=>page(`(() => {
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
      await loadGame('B<PHKp1',undefined,()=>page(`(() => {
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
      await loadGame('B<PHKp1',undefined,()=>page(`(() => {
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

    await t.test('提交后答案核对未完成时，下一步推导仍可显示',async()=>{
      await loadGame('B<PHKp1',undefined,()=>page(`(() => {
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
          !before.progress.includes('正在补齐');
      },'答案核对阻塞了新局面经验证的结论或公式');
      assert.equal(await page("q('roundProgress').value"),0);
      await page('releaseAnswers()');
      await until(()=>page("q('board').getAttribute('aria-busy')==='false'"),'答案核对未结束');
      assert.deepEqual(await page(proofState),before,'答案核对完成时覆盖了新局面的推导');
    });

    await t.test('核对答案期间可从推导切换到相关线索，并继续完成核验',async()=>{
      await loadGame('B<PHKp1',undefined,()=>page(`(() => {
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
      await loadGame('J:eVyiz!}',undefined,()=>page(`(() => {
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
      await loadGame('B<PHKp1',undefined,()=>page(`(() => {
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
      await loadGame('J:eVyiz!}');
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

    await t.test('编辑器快捷键优先作用于悬停格并保留表单输入',async()=>{
      await loadGame();
      const shortcutHints=()=>page(`Array.from(q('editTools').querySelectorAll('.editor-shortcuts'))
        .filter(hint=>hint.getClientRects().length)
        .map(hint=>Array.from(hint.querySelectorAll('kbd'),key=>key.textContent))`);
      assert.deepEqual(await shortcutHints(),[]);
      await click('editMode');
      assert.deepEqual(await shortcutHints(),[['M','O','F']]);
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
      assert.deepEqual(await shortcutHints(),[['0–8','Delete','Backspace']]);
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
      assert.deepEqual(await shortcutHints(),[['0–8','Delete','Backspace']]);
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

    await t.test('关闭导出窗口后，迟到的复制结果不影响种子导入',async()=>{
      for(const finishCopy of ['resolve','reject']) {
        await loadGame();
        await page(`(() => {
          window.copyProbe={fallbacks:0};
          Object.defineProperty(navigator,'clipboard',{value:{
            writeText:()=>new Promise((resolve,reject)=>Object.assign(copyProbe,{resolve,reject}))
          }});
          document.execCommand=()=>{copyProbe.fallbacks++;return true;};
          q('exportPosition').click();
          q('copyPosition').click();
        })()`);
        assert.equal(await page('typeof copyProbe.resolve'), 'function');
        await page('copyProbe.resolve()');
        await until(()=>page("q('seedFeedback').textContent==='已复制。'"),'当前导出窗口没有报告复制成功');
        await page("q('copyPosition').click();q('closeSeedDialog').click()");
        await until(()=>page("!q('seedDialog').open"),'导出窗口未关闭');
        await page(`(() => {
          const codec=makePositionSeeds(makeMinesEngine().adj);
          const post=Worker.prototype.postMessage;
          Worker.prototype.postMessage=function(data,...args) {
            if(data.kind!=='classify') return post.call(this,data,...args);
            Worker.prototype.postMessage=post;
            window.resumeImportCheck=()=>post.call(this,data,...args);
          };
          q('importPosition').click();
          const box=q('positionSeedText');
          box.value=codec.encode(codec.numbers(3,1,1,'1..',[],[[1,1,0]]));
          box.setSelectionRange(1,1);
          q('confirmImport').click();
          q('closeSeedDialog').focus();
        })()`);
        await until(()=>page("typeof resumeImportCheck==='function'"),'红标核验未开始');
        await page(`copyProbe.${finishCopy}()`);
        assert.deepEqual(await page("[q('seedFeedback').textContent,copyProbe.fallbacks,document.activeElement.id,q('positionSeedText').selectionEnd]"),
          ['正在核对局面，关闭窗口可取消。',0,'closeSeedDialog',1],`迟到的复制 ${finishCopy} 干扰了导入`);
        await page('resumeImportCheck()');
        await until(()=>page("q('seedFeedback').textContent.includes('B1 的红斜杠与公开线索冲突')"),'无效种子没有报告红标冲突');
      }
    });

    await t.test('数字草稿实时更新精确总雷数并保留有效选择',async()=>{
      await loadGame();
      await click('editMode');
      const seed=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        return codec.encode(codec.numbers(4,4,4,'.....3.21..2.11.'));
      })()`);
      await page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
      const options=()=>page(`[...q('draftMines').options].map(o=>o.value).filter(Boolean)`);
      await until(async()=> (await options()).join(',')==='3,5,6','离散的总雷数未显示');
      assert.equal(await page("q('draftMines').value"),'');
      assert.equal(await page("q('totalMines').textContent"),'— 雷');
      assert.equal(await page("q('playPosition').disabled"),true);
      await page(`q('draftMines').value='5';q('draftMines').dispatchEvent(new Event('change'))`);
      assert.equal(await page("q('totalMines').textContent"),'5 雷');
      await page(`q('digitPalette').querySelector('[data-digit="-1"]').click();
        q('board').querySelector('[data-cell="5"]').click()`);
      await until(async()=> (await options()).length>3,'盖回数字后没有更新总雷数');
      assert.equal(await page("q('draftMines').value"),'5');
      await page(`q('editWidth').value=3;q('editHeight').value=1;q('blankPosition').click()`);
      await until(async()=> (await options()).join(',')==='0,1,2,3','空白草稿未提供所有总雷数');
      await page(`q('digitPalette').querySelector('[data-digit="2"]').click();q('board').querySelector('[data-cell="1"]').click()`);
      await until(()=>page("q('draftMines').value==='2' && q('totalMines').textContent==='2 雷'"),'唯一总雷数未自动选中');
    });

    await t.test('大幅数字草稿在可无猜的总雷数下通过验证并可载入游戏',async()=>{
      const seed='n&>U-!%}*J+.+@,!,w-?.O.s/@/f0-0A0S0f0v1=1a242Y3j405!5b5t6V;+?V@:@LA.B&BKC[D!DLDrE9EME`ErF%FIFmG@GfHvI<J.JnK#KcP7TcUFUXV:W2WWXhY.YXY~~ZEZYZlZ~~[1[U[y]L]r_%_H`:`za/aofDkZ';
      await loadGame();
      await click('editMode');
      await page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
      await until(()=>page("q('draftMines').value==='511' && q('currentStatus').textContent.includes('有确定结论')"),
        '未能分析原设总雷数下的开局');
      await page(`q('draftMines').value='148';q('draftMines').dispatchEvent(new Event('change'))`);
      await until(()=>page("q('verificationStatus').textContent==='可行雷图的无猜验证通过' && !q('playPosition').disabled"),
        '148 雷的数字草稿未通过验证');
      await page("q('playPosition').click()");
      await until(()=>page("q('gameMode').getAttribute('aria-pressed')==='true' && q('verificationStatus').textContent==='无猜验证通过'"),
        '148 雷的游戏局面未通过验证');
      await page("q('hint').click()");
      await until(()=>page("q('proof').textContent.includes('由当前全部公开条件确定') && !q('apply').disabled"),
        '推导没有显示公开约束给出的结论');
      assert.equal(await page("q('currentClues').textContent"),'—');
      assert.equal(await page(`(() => {
        const token=q('proof').querySelector('.proof-top .targets.safe button');
        window.hoverSafetyGroup=token;
        token.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
        return q('board').querySelectorAll('.proof-preview').length<467;
      })()`),true,'大区域在单次悬停事件内全部重绘');
      await until(()=>page("q('board').querySelectorAll('.proof-preview').length===467"),'未绘制完整安全区');
      await page(`hoverSafetyGroup.dispatchEvent(new PointerEvent('pointerout',{
        bubbles:true,pointerType:'mouse',relatedTarget:q('proof'),
      }))`);
      await until(()=>page("!q('board').querySelector('.proof-preview') && !q('board').querySelector('.board-proof path')"),
        '离开大区域后残留高亮');
      assert.equal(await page(`(async()=>{
        hoverSafetyGroup.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
        hoverSafetyGroup.dispatchEvent(new PointerEvent('pointerout',{
          bubbles:true,pointerType:'mouse',relatedTarget:q('proof'),
        }));
        for(let frame=0;frame<3;frame++) await new Promise(requestAnimationFrame);
        return !q('board').querySelector('.proof-preview,.board-proof path');
      })()`,true),true,'快速移开时绘制了已退出的区域');
      await page("q('apply').click()");
      await until(()=>page(`q('board').querySelector('[data-cell="0"]').ariaLabel.includes('已确认安全')`),
        '求解一步没有确认公开线索确定的安全格');
      // The 35-clue candidate can arrive before the first click and only stage the 467 safe cells.
      const roundComplete="q('roundProgress').hasAttribute('data-complete')";
      if(!await page(roundComplete)) {
        await until(()=>page("!q('apply').disabled"),'求解一步未恢复可用');
        await page("q('apply').click()");
        await until(()=>page(roundComplete),'求解一步没有补齐首轮标记');
      }
      await until(()=>page("!q('apply').disabled"),'标齐后求解一步仍不可用');
      await page("q('apply').click()");
      await until(()=>page("q('operationText').textContent.includes('本轮已打开') && !q('solve').disabled"),
        '标齐后求解一步没有提交首轮');
      await page("q('solve').click()");
      await until(()=>page("q('operationText').textContent.includes('所有安全格已打开')"),
        '自动求解接手已有进度后没有按整轮确认并通关');

      await page("q('restart').click()");
      await until(()=>page("q('operationText').textContent.includes('已恢复原始开局') && !q('solve').disabled"),
        '没有恢复原局面');
      await page(`(() => {
        const progress=q('roundProgress');
        const pause=new MutationObserver(()=>{
          if(!progress.hasAttribute('data-complete') || q('solve').textContent!=='停止求解') return;
          pause.disconnect();
          q('solve').click();
        });
        pause.observe(progress,{attributes:true,attributeFilter:['data-complete']});
        q('solve').click();
      })()`);
      await until(()=>page("q('operationText').textContent==='已停止自动求解。' && q('roundProgress').hasAttribute('data-complete')"),
        '自动求解没有在首轮已确认时暂停');
      await page("q('solve').click()");
      await until(()=>page("q('operationText').textContent.includes('所有安全格已打开')"),
        '恢复自动求解后没有按整轮确认并通关');

      await page("q('restart').click()");
      await until(()=>page("q('operationText').textContent.includes('已恢复原始开局') && !q('answers').disabled"),
        '没有恢复原局面供手动确认');
      await page("q('answers').click()");
      await until(()=>page("q('board').querySelectorAll('.target-safe,.target-mine').length===505"),
        '未显示首轮全部确定格');
      await page(`(async()=>{
        const targets=[...q('board').querySelectorAll('.target-safe,.target-mine')]
          .map(cell=>({cell,mine:cell.classList.contains('target-mine')}));
        q('answers').click();
        for(const {cell,mine} of targets) {
          if(mine) cell.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}));
          else cell.click();
          await Promise.resolve();
        }
      })()`,true);
      await until(()=>page("q('roundProgress').hasAttribute('data-complete') && !q('commitMarks').disabled"),
        '直接标记棋盘未完成首轮确认');
      await watchAudio();
      await page("q('commitMarks').click()");
      await until(()=>page("q('operationText').textContent.includes('本轮已打开') && !q('solve').disabled"),
        '手动提交首轮未开格');
      assert.deepEqual(await page('pitches'),[478,690,310,940],'提交只播放开格和插旗组合音');
      await page("q('solve').click()");
      await until(()=>page("q('operationText').textContent.includes('所有安全格已打开')"),
        '直接标记并提交首轮后，自动求解没有按整轮确认并通关');
      assert.deepEqual(await page('pitches.slice(-4)'),[523,659,784,1047],'实际通关播放独立旋律');

      await page("q('restart').click()");
      await until(()=>page("q('currentStatus').textContent.includes('正在验证最少线索') && q('proofPane').inert"),
        '未自动开始后台验证最少线索');
      assert.equal(await page(`(async()=>{
        const deadline=performance.now()+350;
        let frames=0;
        while(performance.now()<deadline) {
          await new Promise(requestAnimationFrame);
          frames++;
          if(q('board').getAttribute('aria-busy')!=='false' || q('reasonMenu').disabled || q('editMode').disabled) return false;
        }
        q('reasonMenu').click();
        return frames>=5 && !q('reasonFlower').inert && q('currentClues').textContent==='—';
      })()`,true),true,'后台搜索期间页面未持续响应');
      await until(()=>page("q('proofPane').inert && q('currentClues').textContent==='35' && q('currentStatus').textContent==='有确定结论'"),
        '关闭推导时后台未自动给出 35 条最少线索',30000);
      await page("q('hint').click()");
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('最少 35 条线索')"),
        '重新打开推导未直接复用已验证的证明');

      await page("q('restart').click()");
      await until(()=>page("q('currentStatus').textContent.includes('正在验证最少线索') && q('proofPane').inert"),
        '未开始新一轮验证');
      await send('Emulation.setCPUThrottlingRate',{rate:4});
      try {
        await page(`(() => {
          window.proofPerformance={started:performance.now(),frames:0,longTasks:[]};
          const measure=proofPerformance;
          measure.observer=new PerformanceObserver(list=>measure.longTasks.push(...list.getEntries()
            .filter(task=>task.startTime>=measure.started).map(task=>task.duration)));
          measure.observer.observe({type:'longtask'});
          function sample() {
            if(measure.done) return;
            measure.frames++;
            if(q('board').getAttribute('aria-busy')!=='false' || q('reasonMenu').disabled) measure.locked=true;
            requestAnimationFrame(sample);
          }
          requestAnimationFrame(sample);
          q('hint').click();
        })()`);
        const caption="q('proof').querySelector('.proof-caption')?.textContent";
        await until(()=>page(`${caption}?.includes('最佳推导') && q('proofProgress').textContent.includes('尚未确认最短')`),
          '四倍 CPU 降速时未显示候选',12000);
        await until(()=>page(`${caption}?.includes('最少 35 条线索') && ${caption}?.includes('1 步')`),
          '四倍 CPU 降速时未显示已核验的 35 条线索、1 步',35000);
        await page("q('proofChain').click()");
        await until(()=>page(`${caption}?.includes('最少 35 条线索') && ${caption}?.includes('共享域推导链')`),
          '四倍 CPU 降速时推导链未呈现同一份已验证的证明',10000);
        const {frames,locked,longTasks}=await page(`(async()=>{
          await new Promise(requestAnimationFrame);
          await new Promise(requestAnimationFrame);
          const measure=proofPerformance;
          measure.done=true;
          measure.observer.disconnect();
          return {frames:measure.frames,locked:!!measure.locked,longTasks:measure.longTasks};
        })()`,true);
        assert.ok(frames>10 && !locked,'后台推导时棋盘未保持响应');
        assert.ok(longTasks.every(duration=>duration<95),`后台推导出现长任务 ${JSON.stringify(longTasks)} ms`);
      } finally {
        await send('Emulation.setCPUThrottlingRate',{rate:1});
      }
    });

    await t.test('总雷数计算超出预算仍可原样导出数字草稿',async()=>{
      await loadGame();
      await click('editMode');
      const seed=await page(`(() => {
        const {adj,random}=makeMinesBoard(), codec=makePositionSeeds(adj);
        const ns=adj(60,60), r=random(432), bombs=ns.map(()=>r(100)<22);
        const digits=ns.map((row,i)=>!bombs[i] && r(100)<30?row.filter(v=>bombs[v]).length:'.').join('');
        return codec.encode(codec.numbers(60,60,bombs.filter(Boolean).length,digits));
      })()`);
      await page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
      await until(()=>page("!q('seedDialog').open && q('reasonStatus').dataset.state==='total-budget'"),'未复现总雷数预算耗尽');
      assert.equal(await page("q('playPosition').disabled"),true);
      assert.equal(await page("q('exportPosition').disabled"),false);
      await page("q('exportPosition').click()");
      assert.equal(await page("q('positionSeedText').value"),seed);
    });

    await t.test('数字草稿可在整局验证返回前查看当前推导',async()=>{
      await loadGame();
      await click('editMode');
      await page(`(() => {
        const send=Worker.prototype.postMessage;
        Worker.prototype.postMessage=function(data,...rest) {
          if(data.numbers && 'hasVerification' in data) {
            const receive=this.onmessage;
            const pending=[];
            this.onmessage=event=>{
              if('witness' in event.data || pending.length) pending.push(event);
              else receive.call(this,event);
            };
            window.releaseDraftReport=()=>{
              this.onmessage=receive;
              for(const event of pending) receive.call(this,event);
            };
          }
          return send.call(this,data,...rest);
        };
        const codec=makePositionSeeds(makeMinesEngine().adj);
        q('importPosition').click();
        q('positionSeedText').value=codec.encode(codec.numbers(6,1,1,'0.....'));
        q('confirmImport').click();
      })()`);
      await until(()=>page("!!window.releaseDraftReport && !q('draftProof').disabled"),
        '可推导的数字草稿被整局验证阻塞');
      const switchToMines="q('editTools').querySelector('[data-draft=mine]')";
      assert.equal(await page(`${switchToMines}.disabled && q('playPosition').disabled`),true);
      await page("q('draftProof').click()");
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证')"),
        '未显示当前局面的最短证明');
      await page('releaseDraftReport()');
      await until(()=>page(`!${switchToMines}.disabled && !q('playPosition').disabled`),
        '取得可用雷图后未恢复载入与标雷');
    });

    await t.test('快速检查超限时数字草稿可先查看后台候选',async()=>{
      await loadGame();
      await click('editMode');
      await page(`(() => {
        const send=Worker.prototype.postMessage;
        Worker.prototype.postMessage=function(data,...rest) {
          const receive=this.onmessage;
          if(data.numbers && 'hasVerification' in data) {
            this.onmessage=event=>receive.call(this,event.data.current ? {data:{current:{status:'budget'}}} : event);
          } else if(data.kind==='shortest') {
            const pending=[];
            this.onmessage=event=>{
              pending.push(event);
              if(event.data.progress?.move.provisional) window.draftCandidateReady=true;
            };
            window.releaseDraftCandidate=()=>receive.call(this,pending.shift());
            window.releaseDraftProof=()=>{
              this.onmessage=receive;
              for(const event of pending) receive.call(this,event);
            };
          }
          return send.call(this,data,...rest);
        };
        const codec=makePositionSeeds(makeMinesEngine().adj);
        q('importPosition').click();
        q('positionSeedText').value=codec.encode(codec.numbers(4,4,7,'....1....3.41...'));
        q('confirmImport').click();
      })()`);
      await until(()=>page("window.draftCandidateReady && q('reasonStatus').dataset.state==='budget'"),'快速检查和候选未就绪');
      assert.equal(await page("q('draftProof').disabled"),true);
      await page('releaseDraftCandidate()');
      assert.equal(await page("q('draftProof').disabled"),false,'找到候选后应该立即可以打开推导');
      assert.equal(await page("q('currentClues').textContent"),'—');
      await page("q('draftProof').click()");
      const caption="q('proof').querySelector('.proof-caption')?.textContent";
      await until(()=>page(`${caption}?.includes('最佳推导 · 3 条线索') && q('proofProgress').textContent.includes('尚未确认最短')`),
        '未显示等待核验的后台候选');
      await page('releaseDraftProof()');
      await until(()=>page(`${caption}?.includes('最少 3 条线索') && ${caption}?.includes('已验证') && q('currentClues').textContent==='3'`),
        '最短性核验完成后未更新草稿的推导和摘要');
    });

    await t.test('数字草稿的初步盘面检查失败后自动验证最少线索',async()=>{
      await loadGame();
      await click('editMode');
      await page(`(() => {
        const send=Worker.prototype.postMessage;
        window.inspectionFailures=0;
        window.shortestAttempts=0;
        Worker.prototype.postMessage=function(data,...rest) {
          if(data.numbers && 'hasVerification' in data && ++inspectionFailures===1) {
            queueMicrotask(()=>this.dispatchEvent(new MessageEvent('messageerror')));
            return;
          }
          if(data.kind==='shortest' && data.p.w===4 && data.p.h===4 && data.p.mines===7) shortestAttempts++;
          return send.call(this,data,...rest);
        };
        const codec=makePositionSeeds(makeMinesEngine().adj);
        q('importPosition').click();
        q('positionSeedText').value=codec.encode(codec.numbers(4,4,7,'....1....3.41...'));
        q('confirmImport').click();
      })()`);
      await until(()=>page(`inspectionFailures===1 && shortestAttempts===1 && !q('draftProof').disabled &&
        q('currentClues').textContent==='3' && q('proofPane').inert`),'盘面检查失败后没有自动核验并恢复草稿推导');
      await page("q('draftProof').click()");
      await until(()=>page(`q('proof').querySelector('.proof-caption')?.textContent.includes('最少 3 条线索') &&
        q('proof').querySelector('.proof-caption')?.textContent.includes('已验证')`),'未复用后台已核验的推导');
      assert.equal(await page('shortestAttempts'),1);
    });

    await t.test('回到游戏后恢复后台最少线索核验，即使开局检查尚未完成',async()=>{
      await loadGame(':%6Y%',undefined,()=>page(`(() => {
        const send=Worker.prototype.postMessage;
        window.inspections=[];
        window.minimumAttempts=0;
        Worker.prototype.postMessage=function(data,...rest) {
          if('hasVerification' in data) {
            inspections.push({hasCurrent:data.hasCurrent,needsOpening:!!data.original});
            if(inspections.length===1) {
              queueMicrotask(()=>this.dispatchEvent(new ErrorEvent('error')));
              return;
            }
            const receive=this.onmessage;
            this.onmessage=event=>{
              receive.call(this,event);
              if(event.data.openingVerification) window.openingCheckFinished=true;
            };
            window.resumeOpeningCheck=()=>send.call(this,data,...rest);
            return;
          }
          if(data.kind==='shortest' && ++minimumAttempts===1) {
            this.onmessage=({data})=>{
              if(!data.progress) window.firstMinimumReady=true;
            };
          }
          return send.call(this,data,...rest);
        };
      })()`));
      await until(()=>page('window.firstMinimumReady'),'初步检查失败后没有启动精确核验');
      assert.equal(await page("q('currentStatus').textContent"),'正在精确验证当前线索…');
      await page("q('editMode').click(); q('gameMode').click()");
      await until(()=>page("q('gameMode').getAttribute('aria-pressed')==='true' && inspections.length===2"),'返回后没有恢复开局检查');
      assert.deepEqual(await page('inspections[1]'),{hasCurrent:true,needsOpening:true});
      await until(()=>page(`minimumAttempts===2 && q('proofPane').inert && q('currentClues').textContent==='3' &&
        q('currentStatus').textContent==='有确定结论'`),'切回游戏后，后台精确核验没有恢复并更新棋盘摘要');
      await page('resumeOpeningCheck()');
      await until(()=>page('window.openingCheckFinished'),'独立的开局检查未完成');
      assert.equal(await page("q('currentClues').textContent"),'3');
    });

    await t.test('切回同一局面后先显示已核验的推导',async()=>{
      await loadGame(':%6Y%',undefined,()=>page(`(() => {
        const send=Worker.prototype.postMessage;
        window.holdProofJobs=false;
        window.requestsAfterReturn=[];
        Worker.prototype.postMessage=function(data,...rest) {
          if(holdProofJobs && (data.kind==='shortest' || data.kind==='hint' && data.preview)) {
            requestsAfterReturn.push(data.kind);
            return;
          }
          return send.call(this,data,...rest);
        };
      })()`));
      await page("q('reasonMenu').click(); q('hint').click()");
      const caption="q('proof').querySelector('.proof-caption')?.textContent";
      const proof=await until(()=>page(`${caption}?.includes('已验证') && !q('proofProgress').textContent && ${caption}`),'第一次未得到完整核验的推导');
      assert.match(proof,/3 条线索/);
      await page("holdProofJobs=true; q('editMode').click(); q('gameMode').click(); q('reasonMenu').click(); q('hint').click()");
      assert.equal(await page("q('proofPane').inert"),false);
      const state=await page(`({caption:${caption}??null,progress:q('proofProgress').textContent,summary:q('currentClues').textContent,requests:requestsAfterReturn})`);
      assert.equal(state.summary,'3');
      assert.equal(state.caption,proof,JSON.stringify(state));
      assert.deepEqual(state.requests,[],'已核验的推导不应触发重新搜索');
      await page("q('apply').click()");
      await until(()=>page("q('roundProgress').value>0"),'已验证的推导没有正确落标');
      assert.notEqual(await page(`${caption}??null`),proof,'落标后仍显示原盘面的推导');
      await page("q('editMode').click(); q('gameMode').click(); q('reasonMenu').click(); q('hint').click()");
      assert.notEqual(await page(`${caption}??null`),proof,'重新挂载改变后的盘面恢复了过时的推导');
    });

    await t.test('切回同一局面后恢复未完成推导并隔离过期结果',async()=>{
      for(const verifiedPrimary of [false,true]) {
        await loadGame(':%6Y%',undefined,()=>page(`(() => {
          const send=Worker.prototype.postMessage;
          window.afterSwitch=false;
          Worker.prototype.postMessage=function(data,...rest) {
            if(data.kind==='hint' && data.preview) return;
            if(data.kind==='shortest') {
              if(afterSwitch) {
                window.submitNewSearch=()=>send.call(this,data,...rest);
                return;
              }
              const receive=this.onmessage, held=[];
              this.onmessage=event=>{
                if(event.data.progress && (${verifiedPrimary} || event.data.progress.move.provisional)) receive.call(this,event);
                else held.push(event);
                if(!event.data.progress) window.deliverOldReplies=()=>held.forEach(event=>receive.call(this,event));
              };
            }
            return send.call(this,data,...rest);
          };
        })()`));
        await page("q('reasonMenu').click(); q('hint').click()");
        const caption="q('proof').querySelector('.proof-caption')?.textContent";
        const label=verifiedPrimary?'已验证':'最佳推导';
        const candidate=await until(()=>page(`window.deliverOldReplies && ${caption}?.includes('${label}') && ${caption}`),
          '原盘面的推导未展示');
        await page("afterSwitch=true; q('editMode').click(); q('gameMode').click()");
        await until(()=>page("q('proofPane').inert && typeof window.submitNewSearch==='function'"),'关着推导窗时没有恢复搜索');
        await page("q('reasonMenu').click(); q('hint').click()");
        const progress=await page("q('proofProgress').textContent");
        assert.match(progress,verifiedPrimary?/正在补齐同组结论/:/尚未确认最短/);
        const beforeOld=await page(`${caption}??null`);
        await page('deliverOldReplies()');
        const afterOld=await page(`${caption}??null`);
        await page('submitNewSearch()');
        const verified=await until(()=>page(`${caption}?.includes('已验证') && !q('proofProgress').textContent && ${caption}`),
          '重算未发布完整核验结果');
        assert.match(verified,/3 条线索/);
        assert.equal(afterOld,beforeOld,'迟到的结果覆盖新窗口');
        assert.equal(beforeOld,candidate,'切回时丢掉先前已显示的真实候选');
      }
    });

    await t.test('切回同一数字草稿并核对总雷数后复用已核验的推导',async()=>{
      await loadGame();
      await click('editMode');
      await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        q('importPosition').click();
        q('positionSeedText').value=codec.encode(codec.numbers(4,4,7,'....1....3.41...'));
        q('confirmImport').click();
      })()`);
      await until(()=>page("!q('draftProof').disabled"),'草稿推导未就绪');
      await page("q('draftProof').click()");
      const caption="q('proof').querySelector('.proof-caption')?.textContent";
      const proof=await until(()=>page(`${caption}?.includes('已验证') && !q('proofProgress').textContent && ${caption}`),
        '数字草稿未显示已验证的推导');
      await page(`(() => {
        const send=Worker.prototype.postMessage;
        window.draftSearches=0;
        Worker.prototype.postMessage=function(data,...rest) {
          if((data.kind==='shortest' || data.kind==='hint' && data.preview) && data.p.w===4 && data.p.h===4) {
            draftSearches++;
            return;
          }
          return send.call(this,data,...rest);
        };
        q('gameMode').click(); q('editMode').click();
      })()`);
      await until(()=>page("!q('draftMines').disabled && !q('draftProof').disabled"),'切回数字草稿后未恢复推导入口');
      await page("q('draftProof').click()");
      assert.equal(await page(`${caption}??null`),proof,'重新核对相同总雷数后丢失了草稿的已验证推导');
      assert.equal(await page('draftSearches'),0);
    });

    for(const quick of [false,true]) {
      await t.test(`总雷数核对完即可恢复数字草稿的${quick?'快速提示':'精确搜索'}候选`,async()=>{
        await loadGame();
        await click('editMode');
        await page(`(() => {
          const send=Worker.prototype.postMessage;
          window.returned=false;
          Worker.prototype.postMessage=function(data,...args) {
            if(returned && data.numbers && 'hasVerification' in data) {
              const receive=this.onmessage;
              this.onmessage=event=>{
                receive.call(this,event);
                if(event.data.done) window.inspectionDone=true;
              };
              window.releaseInspection=()=>send.call(this,data,...args);
              return;
            }
            if(returned && !data.kind && data.p?.w===4 && data.p.h===4 && data.visible) {
              window.releaseTotals=()=>send.call(this,data,...args);
              return;
            }
            if(data.kind==='shortest' && data.p.w===4 && data.p.h===4 && data.p.mines===7) {
              if(returned) {
                window.releaseMinimum=()=>send.call(this,data,...args);
                return;
              }
              if(${quick}) return;
              const receive=this.onmessage;
              this.onmessage=event=>{
                if(!event.data.progress?.move.provisional) return;
                window.originalCandidate=event.data.progress;
                receive.call(this,event);
              };
            }
            if(data.kind==='hint' && data.preview) {
              if(!${quick}) return;
              const receive=this.onmessage;
              this.onmessage=event=>{
                window.originalCandidate=event.data;
                receive.call(this,event);
              };
            }
            return send.call(this,data,...args);
          };
          const codec=makePositionSeeds(makeMinesEngine().adj);
          q('importPosition').click();
          q('positionSeedText').value=codec.encode(codec.numbers(4,4,7,'....1....3.41...'));
          q('confirmImport').click();
        })()`);
        await until(()=>page("!q('draftMines').disabled && q('draftMines').value==='7' && !q('draftProof').disabled"),'首次草稿候选入口无法打开');
        await page("q('draftProof').click()");
        const caption="q('proof').querySelector('.proof-caption')?.textContent";
        const candidate=await until(()=>page(`window.originalCandidate?.move && ${caption}?.includes('最佳推导') && ${caption}`),'原局面未显示真实候选');
        assert.equal(await page('!!originalCandidate.position'),!quick);
        assert.match(await page("q('proofProgress').textContent"),/尚未确认最短/);
        await page("returned=true; q('gameMode').click(); q('editMode').click()");
        await until(()=>page('window.releaseTotals'),'切回草稿后未重新核对总雷数');
        assert.equal(await page("q('draftProof').disabled"),true,'总雷数未确认时开放了推导');
        await page('releaseTotals()');
        await until(()=>page("window.releaseMinimum && window.releaseInspection && !q('draftMines').disabled && q('draftMines').value==='7'"),
          '切回草稿后没有确认总雷数并启动两项检查');
        assert.equal(await page("q('draftProof').disabled"),false,'总雷数已确认，但仍无法查看已有候选');
        await page("q('draftProof').click()");
        assert.equal(await page(caption),candidate);
        assert.match(await page("q('proofProgress').textContent"),/尚未确认最短/);
        assert.equal(await page("q('currentClues').textContent"),'—');
        await page('releaseMinimum()');
        await until(()=>page(`${caption}?.includes('最少 3 条线索') && ${caption}?.includes('已验证') && !q('proofProgress').textContent`),
          '盘面检查仍在等待时未发布正式核验结果');
        await page('releaseInspection()');
        await until(()=>page('window.inspectionDone'),'盘面检查未完成');
        assert.equal(await page("q('currentClues').textContent"),'3');
      });
    }

    await t.test('盘面检查失败后精确无解结论恢复摘要和开扩入口',async()=>{
      await loadGame();
      const seed=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        return codec.encode(codec.create(3,2,'100000'));
      })()`);
      await loadGame(seed,undefined,()=>page(`(() => {
        const send=Worker.prototype.postMessage;
        Worker.prototype.postMessage=function(data,...rest) {
          if('hasVerification' in data) {
            queueMicrotask(()=>this.dispatchEvent(new ErrorEvent('error')));
            return;
          }
          if(data.kind==='shortest') {
            const receive=this.onmessage;
            this.onmessage=event=>window.releaseBlockedProof=()=>receive.call(this,event);
          }
          return send.call(this,data,...rest);
        };
      })()`));
      await until(()=>page("typeof window.releaseBlockedProof==='function'"),'初步检查失败后没有启动精确核验');
      assert.equal(await page("q('currentStatus').textContent"),'正在精确验证当前线索…');
      assert.equal(await page("q('expandPosition').hidden"),true);
      await page("q('hint').click(); releaseBlockedProof()");
      await until(()=>page(`q('proof').textContent.includes('当前没有确定格') &&
        q('currentStatus').textContent==='无可解格' && !q('expandPosition').hidden`),'无可解格结论未同步到摘要或开扩入口');
    });

    await t.test('草稿开扩后关闭旧推导，重新打开时显示新盘面的证明',async()=>{
      await loadGame();
      await click('editMode');
      await page(`(() => {
        const send=Worker.prototype.postMessage;
        let firstInspection=true,firstMinimum=true;
        Worker.prototype.postMessage=function(data,...rest) {
          if(data.p?.w===3 && data.p.h===2) {
            if('hasVerification' in data && firstInspection) {
              firstInspection=false;
              queueMicrotask(()=>this.dispatchEvent(new ErrorEvent('error')));
              return;
            }
            if(data.kind==='shortest' && firstMinimum) {
              firstMinimum=false;
              queueMicrotask(()=>this.dispatchEvent(new ErrorEvent('error')));
              return;
            }
          }
          return send.call(this,data,...rest);
        };
        const codec=makePositionSeeds(makeMinesEngine().adj);
        q('importPosition').click();
        q('positionSeedText').value=codec.encode(codec.create(3,2,'100000'));
        q('confirmImport').click();
      })()`);
      await until(()=>page("q('currentStatus').textContent.includes('打开推导可重试') && !q('draftProof').disabled"),'未进入可重试状态');
      await page("q('draftProof').click()");
      await until(()=>page(`!q('proofPane').inert && q('proof').textContent.includes('当前没有确定格') &&
        !q('expandPosition').hidden && !q('expandPosition').disabled`),'重试未返回旧盘面的无确定格结论');
      await page("q('expandPosition').click()");
      await until(()=>page("q('operationText').textContent.includes('已开扩') && q('currentStatus').textContent==='有确定结论'"),'草稿没有开扩为可推理的盘面');
      assert.equal(await page("q('proofPane').inert"),true,'开扩后仍显示旧盘面的无确定格结论');
      await page("q('draftProof').click()");
      await until(()=>page("q('proof').querySelector('.proof-caption')?.textContent.includes('已验证')"),'重开推导没有显示新盘面的已验证证明');
    });

    await t.test('数字草稿的后台核验失败后可打开推导重试',async()=>{
      await loadGame();
      await click('editMode');
      await page(`(() => {
        const send=Worker.prototype.postMessage;
        window.draftProofAttempts=0;
        Worker.prototype.postMessage=function(data,...rest) {
          const receive=this.onmessage;
          if(data.numbers && 'hasVerification' in data) {
            this.onmessage=event=>receive.call(this,event.data.current ? {data:{current:{status:'budget'}}} : event);
          } else if(data.kind==='shortest' && data.p.w===4 && data.p.h===4 && data.p.mines===7) {
            if(++window.draftProofAttempts===1) {
              queueMicrotask(()=>this.dispatchEvent(new ErrorEvent('error')));
              return;
            }
            const pending=[];
            this.onmessage=event=>pending.push(event);
            window.releaseRetriedDraftProof=()=>{
              this.onmessage=receive;
              for(const event of pending) receive.call(this,event);
            };
          }
          return send.call(this,data,...rest);
        };
        const codec=makePositionSeeds(makeMinesEngine().adj);
        q('importPosition').click();
        q('positionSeedText').value=codec.encode(codec.numbers(4,4,7,'....1....3.41...'));
        q('confirmImport').click();
      })()`);
      await until(()=>page("q('currentStatus').textContent.includes('打开推导可重试')"),'首次核验失败没有提示');
      assert.equal(await page("q('draftProof').disabled"),false,'失败提示要求打开推导，但入口不可用');
      await page("q('draftProof').click()");
      const caption="q('proof').querySelector('.proof-caption')?.textContent";
      await until(()=>page(`draftProofAttempts===2 && ${caption}?.includes('最佳推导 · 3 条线索') && q('proofProgress').textContent.includes('尚未确认最短')`),
        '重试期间未显示快速推导');
      assert.equal(await page("q('currentClues').textContent"),'—');
      await page("q('draftProof').click();q('draftProof').click()");
      await until(()=>page(`draftProofAttempts===2 && q('proofPane').classList.contains('is-open') && ${caption}?.includes('最佳推导 · 3 条线索')`),
        '核验期间关闭再打开推导应复用已显示的方案');
      await page('releaseRetriedDraftProof()');
      await until(()=>page(`${caption}?.includes('最少 3 条线索') && ${caption}?.includes('已验证') && q('currentClues').textContent==='3'`),
        '重试完成后未更新为已验证的最少线索');
    });

    await t.test('标雷切换等待数字草稿验证，矛盾确认前保留原草稿',async()=>{
      const seed='S#2!!o###6$3$F$W%V%h%{';
      await loadGame();
      await click('editMode');
      await page(`window.draftTest={Worker:window.Worker,confirm:window.confirm,prompts:0};
        window.confirm=()=>{draftTest.prompts++;return false;};
        window.Worker=class extends draftTest.Worker {
          postMessage(data,...args) {
            if(!data.numbers || !('hasVerification' in data)) return super.postMessage(data,...args);
            draftTest.pending={release:()=>super.postMessage(data,...args),fail:()=>this.dispatchEvent(new ErrorEvent('error'))};
          }
        };`);
      const mine="q('editTools').querySelector('[data-draft=mine]')";
      const digits=()=>page(`[...q('board').querySelectorAll('[data-cell]')]
        .filter(cell=>/^[0-8]$/.test(cell.textContent)).map(cell=>[cell.dataset.cell,cell.textContent])`);
      const importDraft=async seed=>{
        await page(`draftTest.pending=null;q('importPosition').click();
          q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
        await until(()=>page("!q('seedDialog').open && !!draftTest.pending"),'数字草稿未进入验证');
      };
      try {
        await importDraft(seed);
        const opening=await digits();
        assert.equal(opening.length,9);
        await page(`${mine}.click()`);
        assert.equal(await page('draftTest.prompts'),0);
        assert.equal(await page(`${mine}.disabled`),true);
        assert.deepEqual(await digits(),opening);
        await page('draftTest.pending.fail()');
        await until(()=>page("q('verificationStatus').textContent==='未能证实无猜可解'"),'未收到整局验证错误');
        assert.equal(await page("q('playPosition').disabled"),true);
        await page(`${mine}.click()`);
        assert.equal(await page('draftTest.prompts'),0);
        assert.deepEqual(await digits(),opening);

        await importDraft(seed);
        await page('draftTest.pending.release()');
        await until(()=>page(`!${mine}.disabled && !q('playPosition').disabled`),'验证通过后未恢复标雷按钮');
        await page(`${mine}.click()`);
        await until(()=>page("!q('mineTools').hidden"),'验证通过后未切到标雷');
        assert.deepEqual(await digits(),opening);
        assert.equal(await page('draftTest.prompts'),0);

        const numericSeed=(mines,digits)=>page(`(() => {
          const codec=makePositionSeeds(makeMinesEngine().adj);
          return codec.encode(codec.numbers(3,1,${mines},${JSON.stringify(digits)}));
        })()`);
        await importDraft(await numericSeed(1,'...'));
        await page(`${mine}.click()`);
        assert.equal(await page("q('numberTools').hidden"),false);
        assert.equal(await page("q('totalMines').textContent"),'1 雷');
        await page('draftTest.pending.release()');
        await until(()=>page(`!${mine}.disabled`),'总雷数草稿未完成验证');
        await page(`${mine}.click()`);
        assert.equal(await page("q('board').querySelectorAll('.edit-mine').length"),1);

        const invalid=await numericSeed(0,'2..');
        await page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(invalid)};q('confirmImport').click()`);
        await until(()=>page(`!q('seedDialog').open && q('reasonStatus').dataset.state==='invalid-digits' && !${mine}.disabled`),
          '未收到数字矛盾结果');
        await page(`${mine}.click()`);
        assert.equal(await page('draftTest.prompts'),1);
        assert.deepEqual(await digits(),[['0','2']]);
      } finally {
        await page('window.Worker=draftTest.Worker;window.confirm=draftTest.confirm;delete window.draftTest');
      }
    });

    await t.test('数字种子可在编辑器显示推导，载入后能确认无猜并完成首轮求解',async()=>{
      const seed='S#2!!o###6$3$F$W%V%h%{';
      await loadGame();
      await click('editMode');
      const importDraft=async()=>{
        await page(`q('importPosition').click();
          q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
        await until(()=>page("!q('seedDialog').open && !q('numberTools').hidden && !q('playPosition').disabled"),
          '数字草稿未生成可用雷图');
        assert.equal(await page("q('reasonStatus').dataset.state"),'deducible');
        assert.equal(await page("q('currentSafe').textContent"),'8');
        assert.equal(await page("q('currentMines').textContent"),'4');
      };
      const digits=()=>page(`[...q('board').querySelectorAll('[data-cell]')]
        .filter(cell=>/^[0-8]$/.test(cell.textContent)).map(cell=>[cell.dataset.cell,cell.textContent])`);
      await importDraft();
      const opening=await digits();
      assert.equal(opening.length,9);
      await until(()=>page("q('verificationStatus').textContent==='可行雷图的无猜验证通过'"),'编辑器未通过雷图验证');
      assert.deepEqual(await page("[...q('toolDock').children].filter(el=>!el.hidden).map(el=>el.id)"),
        ['markMenu','draftProof']);
      await waitForHits(['markMenu','draftProof'],'编辑器悬浮工具');
      await click('markMenu');
      await until(()=>page("!q('markFlower').inert"),'编辑器记号菜单未展开');
      await waitForHits(['markMenu','draftProof'],'展开记号菜单后的编辑器推导按钮');
      await click('markMenu');
      await click('draftProof');
      await until(()=>page("!!q('proof').querySelector('.proof-line') && !q('draftProof').disabled"),'编辑器没有显示实际推导');
      assert.match(await page("q('proof').querySelector('.proof-caption').textContent"),/最少 5 条线索/);
      assert.equal(await page("q('draftProof').getAttribute('aria-pressed')"),'true');
      assert.deepEqual(await digits(),opening);
      await click('draftProof');
      assert.equal(await page("q('proofPane').inert && q('draftProof').getAttribute('aria-pressed')==='false'"),true);

      await click('fullscreenToggle');
      await until(()=>page('!!document.documentElement.dataset.fullscreenMode'),'编辑器未进入全屏');
      await size(568,240);
      const markMine=async()=>page(`(() => {
        const button=q('markFlower').querySelector('[data-ink="x"]');
        const {left,top,width,height}=button.getBoundingClientRect();
        return document.elementFromPoint(left+width/2,top+height/2)?.closest('button')===button;
      })()`);
      for(const [first,second] of [['markMenu','draftProof'],['draftProof','markMenu']]) {
        await waitForHits(['markMenu','draftProof'],'矮屏全屏的编辑器悬浮工具');
        await click(first);
        if(first==='draftProof') await until(()=>page("!!q('proof').querySelector('.proof-line') && !q('markMenu').disabled"),'编辑器推导未完成');
        await waitForHits([second],'另一个编辑器悬浮工具');
        await click(second);
        await until(()=>page("!!q('proof').querySelector('.proof-line') && !q('draftProof').disabled"),'矮屏全屏未显示推导');
        await waitForHits(['markMenu','draftProof','closeProof'],'记号和推导同时展开');
        assert.equal(await page("q('markFlower').inert"),false,'矮屏有空间同时保留记号工具和推导');
        assert.equal(await markMine(),true,'展开的红色标雷按钮也应可点击');
        await click('closeProof');
        assert.equal(await page("q('proofPane').inert && document.activeElement===q('draftProof')"),true);
        await waitForHits(['markMenu'],'关闭推导后的记号按钮');
        await click('markMenu');
        assert.equal(await page("q('markFlower').inert"),true);
      }

      await size(240,180);
      await waitForHits(['markMenu','draftProof'],'编辑器极小全屏的悬浮工具');
      await click('draftProof');
      await until(()=>page("!!q('proof').querySelector('.proof-line') && !q('draftProof').disabled"),'极小全屏未显示推导');
      await waitForHits(['markMenu','draftProof','closeProof'],'编辑器极小全屏打开推导后的悬浮工具');
      await click('closeProof');
      assert.equal(await page("document.activeElement===q('draftProof')"),true);
      await size(960,720);
      await waitForHits(['fullscreenToggle'],'编辑器退出全屏');
      await click('fullscreenToggle');
      await until(()=>page('!document.documentElement.dataset.fullscreenMode'),'编辑器未退出全屏');

      await send('Emulation.setTouchEmulationEnabled',{enabled:true});
      try {
        await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
        await waitForHits(['markMenu','draftProof'],'手机编辑器的悬浮工具');
        const [x,y]=await page("center('draftProof')");
        await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await until(()=>page("!!document.querySelector('.mobile-proof-split') && !q('draftProof').disabled"),'手机编辑器未打开分屏推导');
        await waitForHits(['markMenu','draftProof','closeProof'],'手机编辑器分屏后的悬浮工具');
        await click('closeProof');
        assert.equal(await page("q('proofPane').inert"),true);
      } finally {
        await send('Emulation.setTouchEmulationEnabled',{enabled:false});
        await size(960,720);
      }
      await page(`q('editTools').querySelector('[data-draft="mine"]').click()`);
      await until(()=>page("!q('mineTools').hidden"),'数字草稿未能切换到标雷');
      assert.equal(await page("q('board').querySelectorAll('.edit-mine').length"),16);
      assert.deepEqual(await digits(),opening);
      await importDraft();
      await click('playPosition');
      await until(()=>page("q('editorSettings').hidden && !q('reasonMenu').disabled"),'数字草稿未能载入游戏');
      assert.deepEqual(await page("[...q('toolDock').children].filter(el=>!el.hidden).map(el=>el.id)"),
        ['markMenu','selectionMenu','reasonMenu']);
      assert.equal(await page("q('board').querySelectorAll('[data-cell]').length"),49);
      assert.deepEqual(await digits(),opening);
      await until(()=>page("q('verificationStatus').textContent==='无猜验证通过'"),'载入游戏后未通过整局验证');
      await click('reasonMenu');
      const step=async()=>{
        await waitForHits(['apply'],'求解一步按钮');
        await until(()=>page("center('apply')[2]==='apply' && !q('apply').disabled"),'求解一步未就绪');
        await click('apply');
      };
      await step();
      await until(()=>page("q('roundProgress').value===8"),'求解一步没有确认 8 个安全格');
      await step();
      await until(()=>page("q('roundProgress').value===12"),'第二步没有确认 4 个雷格');
      await step();
      await until(async()=> (await digits()).length>opening.length,'完成确认后没有开格');
      await page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
      await until(()=>page("!q('seedDialog').open && q('verificationStatus').textContent==='无猜验证通过'"),
        '直接导入游戏后未通过整局验证');
      assert.deepEqual(await digits(),opening);
    });

    await t.test('超矮全屏中提示圆弧和关闭推导可点击',async()=>{
      await loadGame();
      await click('fullscreenToggle');
      await until(()=>page('!!document.documentElement.dataset.fullscreenMode'),'未进入网页内全屏');
      await click('reasonMenu');
      await waitForHits(['reasonMenu','hint'],'超矮全屏准备打开推导');
      await click('hint');
      await until(()=>page("!!q('proof').querySelector('.proof-line')"),'推导未渲染');
      const controls=[...actions,'closeProof','fullscreenToggle'];
      for(const [width,height] of [[240,150],[200,180]]) {
        await size(width,height);
        await waitForHits(controls,`${width}×${height} 网页内全屏`);
      }
      await size(320,120);
      await waitForHits(['closeProof','fullscreenToggle'],'320×120 网页内全屏');
      const scrollPoint=await page(`(() => {
        const body=q('proof'), {left,right,top,height}=body.getBoundingClientRect();
        if(body.clientHeight<16) return null;
        const y=top+height/2;
        for(let x=left+4;x<right;x+=4) {
          if(body.contains(document.elementFromPoint(x,y))) return {x,y};
        }
        return null;
      })()`);
      assert.ok(scrollPoint,'超矮全屏的推导正文被裁掉或遮挡');
      await send('Input.dispatchMouseEvent',{type:'mouseWheel',...scrollPoint,deltaX:0,deltaY:60});
      await until(()=>page("q('proof').scrollTop>0"),'超矮全屏的推导正文无法滚动');
      const closeArea=()=>page(`(() => {
        const button=q('closeProof'), rect=button.getBoundingClientRect();
        const misses=[];
        for(let dy=4;dy<rect.height-3;dy+=4) for(let dx=4;dx<rect.width-3;dx+=4) {
          const x=rect.left+dx,y=rect.top+dy;
          const hit=document.elementFromPoint(x,y)?.closest('button');
          if(hit!==button) misses.push({x,y,hit:hit?.id});
        }
        return misses;
      })()`);
      await size(320,140);
      await waitForHits(['closeProof','fullscreenToggle'],'320×140 网页内全屏');
      const shorter=await page("q('proof').clientHeight");
      const covered=await closeArea();
      await size(320,141);
      await waitForHits(['closeProof','fullscreenToggle'],'320×141 网页内全屏');
      const taller=await page("q('proof').clientHeight");
      assert.ok(taller>=shorter,`窗口增高后推导正文由 ${shorter}px 缩到 ${taller}px`);
      assert.deepEqual(covered,[],'320×140 的关闭按钮与提示圆弧重叠');
      assert.deepEqual(await closeArea(),[],'320×141 的关闭按钮与提示圆弧重叠');
      await size(320,140);
      await waitForHits(['closeProof','fullscreenToggle'],'缩回 320×140 网页内全屏');
      const before=await page("q('roundProgress').value");
      const corner=await page(`(() => {
        const {left,top}=q('closeProof').getBoundingClientRect();
        return {x:left+5,y:top+5};
      })()`);
      for(const type of ['mousePressed','mouseReleased']) {
        await send('Input.dispatchMouseEvent',{type,...corner,button:'left',clickCount:1});
      }
      assert.equal(await page("q('roundProgress').value"),before);
      assert.equal(await page("q('proofPane').inert"),true);
      await click('fullscreenToggle');
      await until(()=>page('!document.documentElement.dataset.fullscreenMode'),'未退出网页内全屏');
    });
    await t.test('收起圆弧后增高狭窄全屏不会缩短推导正文',async()=>{
      await openFullscreen();
      await openProof();
      await click('reasonMenu');
      assert.equal(await page("q('reasonFlower').inert"),true);
      let previous=0;
      for(const height of [180,181,219,220,240,241,300,301]) {
        await size(220,height);
        await waitForHits(['closeProof','fullscreenToggle'],`220×${height} 网页内全屏`);
        const current=await page("q('proof').clientHeight");
        assert.ok(current>=previous,`窗口增高到 ${height}px 时，推导正文由 ${previous}px 缩到 ${current}px`);
        previous=current;
      }
    });
    await t.test('狭窄全屏可关闭推导且不触发求解',async()=>{
      for(const {width,height,expanded} of [
        {width:220,height:190,expanded:true},
        {width:200,height:150,expanded:false},
      ]) {
        await openFullscreen();
        await openProof();
        await size(width,height);
        await page('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',true);
        assert.equal(await page("!q('reasonFlower').inert"),expanded);
        const before=await page("q('roundProgress').value");
        await click('closeProof');
        assert.equal(await page("q('proofPane').inert"),true);
        assert.equal(await page("q('roundProgress').value"),before);
        if(!expanded) await click('reasonMenu');
        await waitForHits(actions,`${width}×${height} 关闭推导后提示圆弧可用`);
      }
    });
    await send('Emulation.setTouchEmulationEnabled',{enabled:true});
    const phoneSize=(width,height)=>send('Emulation.setDeviceMetricsOverride',{
      width,height,deviceScaleFactor:1,mobile:true,
    });
    const touch=(type,x,y)=>send('Input.dispatchTouchEvent',{
      type,touchPoints:type==='touchEnd'?[]:[{x,y}],
    });
    async function tap(id) {
      const [x,y,hit]=await page(`center('${id}')`);
      assert.equal(hit,id,`${id} 在 ${x},${y} 被 ${hit} 挡住`);
      await touch('touchStart',x,y);
      await touch('touchEnd');
    }
    async function openTouchProof() {
      await tap('reasonMenu');
      await waitForHits(['hint'],'触屏推导按钮可点击');
      await tap('hint');
      await until(()=>page("!!q('proof').querySelector('.proof-line') && q('board').getAttribute('aria-busy')==='false'"),'触屏推导未就绪');
    }
    await t.test('手机竖屏和横屏时棋盘与推导各占半屏',async()=>{
      await loadGame(undefined,()=>phoneSize(390,844));
      assert.equal(await page("matchMedia('(pointer: coarse)').matches"),true);
      await page('window.scrollTo(0,150)');
      const previousScroll=await page('scrollY');
      assert.ok(previousScroll>0);
      await openTouchProof();
      await page(`const longProof=document.createElement('div');
        longProof.style.height='1200px';q('proof').append(longProof)`);
      for(const [width,height] of [[390,844],[844,390],[360,640]]) {
        await phoneSize(width,height);
        const [board,proof]=await page(`[document.querySelector('.game'),q('proofPane')]
          .map(el=>el.getBoundingClientRect().toJSON())`);
        if(width<height) {
          assert.deepEqual([board.top,board.bottom,proof.top,proof.bottom],[0,height/2,height/2,height]);
          assert.deepEqual([board.width,proof.width],[width,width]);
        } else {
          assert.deepEqual([board.left,board.right,proof.left,proof.right],[0,width/2,width/2,width]);
          assert.deepEqual([board.height,proof.height],[height,height]);
        }
        assert.equal(await page(`(() => {
          const cell=q('board').querySelector('.cell');
          const {x,y,width,height}=cell.getBoundingClientRect();
          return document.elementFromPoint(x+width/2,y+height/2)?.closest('.cell')===cell;
        })()`),true);
        await waitForHits(['closeProof','markMenu','selectionMenu','reasonMenu'],`${width}×${height} 手机分屏`);
        assert.equal(await page(`(() => {
          const proof=q('proof'),board=document.querySelector('.board-scroll');
          const boardTop=board.scrollTop;
          proof.scrollTop=70;
          return proof.scrollTop===70 && board.scrollTop===boardTop;
        })()`),true);
      }
      assert.equal(await page(`(() => {
        const board=document.querySelector('.board-scroll'), proof=q('proof');
        q('board').style.minHeight='1200px';
        board.scrollTop=90;
        return board.scrollTop===90 && proof.scrollTop===70;
      })()`),true);
      await phoneSize(390,844);
      await waitForHits(['closeProof'],'恢复竖屏后可关闭推导');
      await tap('closeProof');
      assert.equal(await page("q('proofPane').inert && getComputedStyle(document.querySelector('header')).display!=='none'"),true);
      assert.equal(await page('scrollY'),previousScroll);
    });
    await t.test('矮屏打开推导后棋格保持最小尺寸，滚动可操作全部五行',async()=>{
      await loadGame(undefined,()=>phoneSize(320,480));
      await openTouchProof();
      const visible=await page(`(() => {
        const board=q('board'), scroll=board.parentElement;
        if(scroll.scrollHeight<=scroll.clientHeight) return 0;
        return [...board.querySelectorAll('.cell')].filter(cell=>{
          cell.scrollIntoView({block:'nearest',inline:'nearest'});
          const {x,y,width,height}=cell.getBoundingClientRect();
          return width>=28 && height>=28 && document.elementFromPoint(x+width/2,y+height/2)?.closest('.cell')===cell;
        }).length;
      })()`);
      assert.equal(visible,25);
    });
    await t.test('分屏大棋盘可以从已开格起手滑动',async()=>{
      await loadGame(undefined,()=>phoneSize(320,568));
      const seed=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj),w=25,h=34;
        const cells=Array.from({length:w*h},(_,i)=>i%w===w-1 && (i/w|0)%2===0?'1':i%w<20?'2':'0').join('');
        return codec.encode(codec.create(w,h,cells));
      })()`);
      await loadGame(seed,()=>phoneSize(320,568));
      await openTouchProof();
      assert.equal(await page("q('reasonFlower').inert"),true);
      const [x,y]=await page(`(() => {
        const r=document.querySelector('.board-scroll').getBoundingClientRect();
        // Anchor the swipe to a visible cell, not a pixel that can fall between tiles.
        for(const cell of document.querySelectorAll('.cell.open')) {
          const bounds=cell.getBoundingClientRect(), x=bounds.x+bounds.width/2, y=bounds.y+bounds.height/2;
          if(x<r.left+32 || x>r.left+110 || y<r.bottom-40 || y>r.bottom-4) continue;
          if(document.elementFromPoint(x,y)?.closest('.cell')===cell) return [x,y];
        }
        return [];
      })()`);
      assert.ok(Number.isFinite(x),'滑动起点不是已开格');
      await touch('touchStart',x,y);
      for(let step=1;step<=8;step++) {
        await touch('touchMove',x,y-step*8);
        await wait(20);
      }
      await touch('touchEnd');
      await until(()=>page("document.querySelector('.board-scroll').scrollTop>25"),'从已开格上滑无法滚动');
      assert.equal(await page("q('proofPane').inert || Boolean(document.querySelector('.drag-flag'))"),false);
    });
    async function loadTouchFlagPosition() {
      const seed=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        return codec.encode(codec.create(5,5,'21000'+'22000'+'0'.repeat(15)));
      })()`);
      await loadGame(seed,()=>phoneSize(390,640));
      await openTouchProof();
    }
    await t.test('分屏长按后原地松手保留推导和高亮，随后点按仍生效',async()=>{
      await loadTouchFlagPosition();
      const [proofX,proofY]=await page(`(() => {
        const {x,y,width,height}=q('proof').querySelector('.proof-line').getBoundingClientRect();
        return [x+width/2,y+height/2];
      })()`);
      const proofHighlighted="!!q('proof').querySelector('.proof-line.proof-active')";
      await touch('touchStart',proofX,proofY);
      await touch('touchEnd');
      await until(()=>page(proofHighlighted),'点按公式应保留高亮');
      const [x,y,cell]=await page(`(() => {
        const {x,y,width,height}=q('board').querySelector('[data-cell="0"]').getBoundingClientRect();
        const cx=x+width/2,cy=y+height/2;
        return [cx,cy,document.elementFromPoint(cx,cy)?.closest('.cell')?.dataset.cell];
      })()`);
      const mineConfirmed=`q('board').querySelector('[data-cell="1"]').ariaLabel.includes('已确认有雷')`;
      assert.equal(cell,'0');
      assert.equal(await page(mineConfirmed),false);
      await touch('touchStart',x,y);
      await wait(430);
      await touch('touchEnd');
      await page('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',true);
      assert.equal(await page("!q('proofPane').inert"),true,'长按后松手不应关闭推导');
      assert.equal(await page(mineConfirmed),false,'长按后松手不应确认雷格');
      assert.equal(await page(proofHighlighted),true,'长按后松手应保留公式高亮');
      await touch('touchStart',x,y);
      await touch('touchEnd');
      await until(()=>page(mineConfirmed),'随后点按已开格仍应确认雷格');
    });
    await t.test('分屏画笔和长按拖旗保持可用',async()=>{
      await loadTouchFlagPosition();
      await tap('markMenu');
      await page(`q('markFlower').querySelector('[data-ink="x"]').id='testBluePen'`);
      await waitForHits(['testBluePen'],'分屏画笔可选');
      await tap('testBluePen');
      const points=await until(()=>page(`(() => {
        const cells=[...q('board').querySelectorAll('.cell.covered')];
        const point=cell=>{
          const {x,y,width,height}=cell.getBoundingClientRect(), cx=x+width/2, cy=y+height/2;
          return document.elementFromPoint(cx,cy)?.closest('.cell')===cell?[cx,cy,cell.dataset.cell]:null;
        };
        for(const cell of cells) {
          const i=Number(cell.dataset.cell);
          const next=i%5!==4 && cells.find(other=>Number(other.dataset.cell)===i+1);
          if(next) {
            const a=point(cell),b=point(next);
            if(a && b) return [a,b];
          }
        }
      })()`),'分屏没有可用于画线的相邻棋格');
      await touch('touchStart',...points[0]);
      await touch('touchMove',...points[1]);
      await touch('touchEnd');
      assert.equal(await page(`!q('proofPane').inert && ${JSON.stringify(points.map(point=>point[2]))}.every(i=>
        q('board').querySelector('[data-cell="'+i+'"]').ariaLabel.includes('蓝色 x'))`),true);
      await waitForHits(['markMenu'],'分屏可以退出画笔');
      await tap('markMenu');
      const [[x,y],[targetX,targetY]]=await page(`[0,1].map(i=>{
        const {x,y,width,height}=q('board').querySelector('[data-cell="'+i+'"]').getBoundingClientRect();
        return [x+width/2,y+height/2];
      })`);
      await touch('touchStart',x,y);
      await wait(360);
      await touch('touchMove',targetX,targetY);
      const [ghostX,ghostY,flagWidth,cellWidth]=await page(`(() => {
        const ghost=document.querySelector('.drag-flag');
        const {left,top,width,height}=ghost.getBoundingClientRect();
        const cell=q('board').querySelector('[data-cell="0"]');
        return [left+width/2,top+height/2,ghost.querySelector('.icon').getBoundingClientRect().width,
          cell.getBoundingClientRect().width];
      })()`);
      const offset=cellWidth/2;
      assert.ok(Math.abs(targetX-ghostX-offset)<1 && Math.abs(targetY-ghostY-offset)<1,
        '触屏拖旗预览应在触点左上方，各偏移半格');
      assert.ok(Math.abs(flagWidth-cellWidth*.375)<.06,'触屏拖旗预览应随格宽缩放');
      await touch('touchEnd');
      await until(()=>page(`q('board').querySelector('[data-cell="1"]').ariaLabel.includes('已确认有雷')`),'长按拖旗未确认雷格');
    });

    await t.test('拖旗的图标与指针偏移随棋格缩放',async()=>{
      await send('Emulation.setTouchEmulationEnabled',{enabled:false});
      const seed=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        return codec.encode(codec.create(5,5,'21000'+'22000'+'0'.repeat(15)));
      })()`);
      const points=()=>page(`[0,1].map(i=>{
        const cell=q('board').querySelector('[data-cell="'+i+'"]');
        const {x,y,width,height}=cell.getBoundingClientRect();
        return {x:x+width/2,y:y+height/2};
      })`);
      const preview=()=>page(`(() => {
        const flag=document.querySelector('.drag-flag > .icon');
        if(!flag) return;
        const {width:cellWidth}=q('board').querySelector('[data-cell="0"]').getBoundingClientRect();
        const {x,y,width,height}=flag.getBoundingClientRect();
        return {cellWidth,width,height,x:x+width/2,y:y+height/2};
      })()`);
      function checkPreview(pointer,{cellWidth,width,height,x,y}) {
        assert.ok(Math.abs(width-cellWidth*.375)<.06 && Math.abs(height-width)<.06,
          `棋格宽 ${cellWidth}px，旗子预览应是等比方形，实为 ${width}×${height}px`);
        const offset=cellWidth/2;
        assert.ok(Math.abs(pointer.x-x-offset)<1 && Math.abs(pointer.y-y-offset)<1,
          `棋格宽 ${cellWidth}px，指针应在旗子中心右下各半格`);
      }
      const widths=[];
      for(const [width,height] of [[1120,900],[470,560]]) {
        await loadGame(seed,()=>size(width,height));
        const [source,target]=await points();
        await send('Input.dispatchMouseEvent',{type:'mousePressed',...source,button:'left',buttons:1,clickCount:1});
        await send('Input.dispatchMouseEvent',{type:'mouseMoved',...target,buttons:1});
        const initial=await until(preview,'拖旗预览未出现');
        checkPreview(target,initial);
        widths.push(initial.cellWidth);
        if(width===1120) {
          await page(`q('reasonStatus').querySelector('[data-collapse-reason]').click()`);
          await until(async()=>Math.abs((await preview())?.cellWidth-initial.cellWidth)>10,'拖动时棋格未重新布局');
          await page('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',true);
          checkPreview(target,await preview());
        }
        const [,drop]=await points();
        await send('Input.dispatchMouseEvent',{type:'mouseReleased',...drop,button:'left',clickCount:1});
        await until(()=>page(`q('board').querySelector('[data-cell="1"]').ariaLabel.includes('已确认有雷')`),'拖旗未确认雷格');
      }
      assert.ok(Math.abs(widths[0]-widths[1])>10,'需覆盖两种不同棋格尺寸');
    });

    await t.test('拖旗途中退出网页全屏仍保持半格偏移',async()=>{
      const seed=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj), w=40, h=18;
        const row='21000'.padEnd(w,'0');
        return codec.encode(codec.create(w,h,row+'22000'.padEnd(w*(h-1),'0')));
      })()`);
      await loadGame(seed,()=>size(470,560));
      await waitForHits(['fullscreenToggle'],'全屏入口');
      await click('fullscreenToggle');
      await until(()=>page("document.documentElement.dataset.fullscreenMode==='page'"),'未进入网页全屏');
      await until(()=>page("!q('board').getAnimations().length"),'棋盘入场动画未结束');
      const points=()=>page(`[0,1].map(i=>{
        const {x,y,width,height}=q('board').querySelector('[data-cell="'+i+'"]').getBoundingClientRect();
        return {x:x+width/2,y:y+height/2,width};
      })`);
      const checkOffset=async (pointer,width)=>{
        const center=await page(`(() => {
          const flag=document.querySelector('.drag-flag > .icon');
          if(!flag) return;
          const {x,y,width,height}=flag.getBoundingClientRect();
          return [x+width/2,y+height/2];
        })()`);
        assert.ok(center,'换屏后应保留拖旗预览');
        const dx=pointer.x-center[0], dy=pointer.y-center[1];
        assert.ok(Math.abs(dx-width/2)<1 && Math.abs(dy-width/2)<1,
          `预览应相对指针左上各偏移 ${width/2}px，实际为 ${dx}px、${dy}px`);
      };
      const [source,target]=await points();
      const initialPointer={x:target.x,y:target.y};
      await send('Input.dispatchMouseEvent',{type:'mousePressed',x:source.x,y:source.y,button:'left',buttons:1,clickCount:1});
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',...initialPointer,button:'left',buttons:1});
      await checkOffset(initialPointer,source.width);

      for(const type of ['keyDown','keyUp']) {
        await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      }
      await until(()=>page('!document.documentElement.dataset.fullscreenMode'),'未退出网页全屏');
      await page('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',true);
      const [,drop]=await points();
      assert.equal(drop.width,source.width,'全屏切换前后应使用同一棋格宽度');
      await checkOffset(initialPointer,drop.width);
      const dropPointer={x:drop.x,y:drop.y};
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',...dropPointer,button:'left',buttons:1});
      await checkOffset(dropPointer,drop.width);
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',...dropPointer,button:'left',clickCount:1});
      await until(()=>page(`!document.querySelector('.drag-flag') &&
        q('board').querySelector('[data-cell="1"]').ariaLabel.includes('已确认有雷')`),'拖旗未确认雷格或预览未清除');
    });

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
      await send('Page.navigate',{url:pathToFileURL(join(__dirname,'..','index.html')).href});
      await until(()=>page("document.readyState==='complete' && typeof document.getElementById('importPosition')?.onclick==='function'"),'游戏未启动');
      const levels=await page(`[...document.querySelectorAll('#difficultyLevel input')].map(input=>[input.value,input.checked,input.parentElement.textContent])`);
      assert.deepEqual(levels,[['normal',true,'普通'],['hard',false,'困难'],['extreme',false,'极难']]);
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
      assert.equal(await page("document.getElementById('board').querySelectorAll('[data-cell]').length"),25);
      await page("document.getElementById('useCandidate').click()");
      const {tone,text,cells}=await page(`(() => {
        const status=document.getElementById('status');
        const board=document.getElementById('board');
        return {tone:status.dataset.tone,text:status.textContent,cells:board.querySelectorAll('[data-cell]').length};
      })()`);
      assert.deepEqual(await page('searchErrors'),[],'生成线程异常退出');
      assert.equal(tone,'success',text);
      assert.equal(cells,25);
    });

    await t.test('10×10 困难档持续搜索，开局采用当前最优候选',async()=>{
      await page(`(() => {
        window.q=id=>document.getElementById(id);
        let seed=3;
        crypto.getRandomValues=values=>values.fill(seed++);
        q('width').value=10;
        q('height').value=10;
        q('levelHard').click();
        q('generate').click();
      })()`);
      await until(()=>page(`q('generate').disabled && !q('useCandidate').disabled && q('levelHard').disabled &&
        q('board').querySelectorAll('[data-cell]').length===100 && Number(q('peakClues').textContent)>=10`),
      '10×10 困难档未显示候选',30000);
      const shown=await page("Number(q('peakClues').textContent)");
      assert.ok(shown>=10);
      await page("q('useCandidate').click()");
      await until(()=>page(`!q('generate').disabled && q('status').dataset.tone==='success' &&
        q('status').textContent.startsWith('已开局') && q('verificationStatus').textContent==='无猜验证通过'`),'未开局');
      assert.ok(Number(await page("q('peakClues').textContent"))>=shown);
      assert.deepEqual(await page('searchErrors'),[],'生成线程异常退出');
    });
    await t.test('20×20 困难档可继续搜索并开局更高峰值候选',async()=>{
      await page(`(() => {
        let seed=3;
        crypto.getRandomValues=values=>values.fill(seed++);
        q('width').value=20;
        q('height').value=20;
        q('generate').click();
      })()`);
      await until(()=>page(`q('generate').disabled && !q('useCandidate').disabled &&
        Number(q('status').textContent.match(/峰值线索 (\\d+)/)?.[1])>=34`),
      '困难档未找到实际峰值至少 34 的候选',30000);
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
        q('levelHard').click();
        q('generate').click();
      })()`);
      await until(()=>page("sharedCandidateReady && !q('useCandidate').disabled"),'线程未返回多盖格交汇',30000);
      const key=await page("q('useCandidate').click();q('exportPosition').click();q('positionSeedText').value");
      const {adj}=require('../engine'), codec=require('../features/seed/codec')(adj);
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
      await send('Page.navigate',{url:pathToFileURL(join(__dirname,'..','index.html')).href});
      await until(()=>page("document.readyState==='complete' && typeof document.getElementById('importPosition')?.onclick==='function'"),'游戏未启动');
      await page(`(() => {
        window.q=id=>document.getElementById(id);
        Object.defineProperty(navigator,'hardwareConcurrency',{value:2});
        window.sample=0;
        crypto.getRandomValues=values=>values.fill(sample);
        q('width').value=6;
        q('height').value=5;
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
  } finally {
    socket?.close();
    browser.kill();
    await browserStopped;
    await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
});
