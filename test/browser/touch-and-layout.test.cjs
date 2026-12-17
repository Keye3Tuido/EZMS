const assert=require('node:assert/strict');
const {setTimeout:wait}=require('node:timers/promises');
const test=require('node:test');
const {skip,withBrowser,until}=require('./harness.cjs');

test("浏览器实测（1/12）：touch-and-layout",{skip,timeout:150000},t=>withBrowser(t,async({t,send,page,watchAudio,size,click,waitForHits,loadGame,actions,openFullscreen,openProof,touch})=>{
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
        q('archiveMark').click();
        q('markFlower').querySelector('[data-ink="o"]').click();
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

  await t.test('四个蓝笔共用符号，用加减号切层并按原层级撤销和恢复',async()=>{
    await loadGame('!~!&>#ii',()=>size(390,780));
    await page(`window.pen=s=>q('markFlower').querySelector('[data-ink="'+s+'"]');
      window.notesCell=i=>q('board').querySelector('[data-cell="'+i+'"]');
      window.glyph=e=>e.querySelector('.ink-glyph')?.innerHTML??null;
      q('markMenu').click()`);
    assert.deepEqual(await page("[...q('markFlower').querySelectorAll('[data-ink]:not([hidden])')].map(b=>b.dataset.ink)"),['x','o','+','s','/','−']);
    const first=await page(`(() => {
      const symbols=['x','o','s','/'];
      for(const [offset,symbol] of symbols.entries()) {pen(symbol).click();notesCell(4+offset).click();}
      return symbols.map((symbol,i)=>[glyph(pen(symbol)),glyph(notesCell(4+i)),pen(symbol).querySelector('sub')?.textContent??null]);
    })()`);
    assert.ok(first.every(([,,rank])=>rank===null));
    const second=await page(`(() => {
      pen('+').click();
      const symbols=['x','o','s','/'];
      for(const [offset,symbol] of symbols.entries()) {pen(symbol).click();notesCell(4+offset).click();}
      return symbols.map((symbol,i)=>[glyph(pen(symbol)),glyph(notesCell(4+i)),pen(symbol).querySelector('sub')?.textContent,
        notesCell(4+i).querySelector('.ink-rank')?.textContent]);
    })()`);
    assert.deepEqual(second,first.map(([button,cell])=>[button,cell,'2','2']));
    assert.equal(await page("q('board').querySelectorAll('.board-ink .blue').length"),2,'二层叉和斜杠各绘制一条路径');
    await page("q('undoMark').click()");
    assert.doesNotMatch(await page('notesCell(7).ariaLabel'),/2 层/);
    await page("q('redoMark').click();pen('+').click()");
    assert.deepEqual(await page("[pen('/').querySelector('sub').textContent,pen('/').getAttribute('aria-pressed'),notesCell(7).querySelector('.ink-rank').textContent]"),['3','true','2']);
    await page("notesCell(7).click();pen('−').click();pen('−').click();pen('−').click()");
    assert.deepEqual(await page("[pen('/').querySelector('sub')===null,notesCell(7).querySelector('.ink-rank').textContent]"),[true,'3']);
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
    // 载入动画让棋盘短暂下移几像素，按动画结束后的位置判断开局格是否可见。
    await until(()=>page("q('board').getAnimations().length===0"),'棋盘载入动画未结束');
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
    // 普通滚轮用于缩放，纵向平移改由拖动未开格完成。
    const [px,py]=await page(`(() => {
      const {left,top,width,height}=q('board').querySelector('[data-cell="150"]').getBoundingClientRect();
      return [left+width/2,top+height/2];
    })()`);
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x:px,y:py,button:'left',clickCount:1});
    for(const step of [1,2,3,4]) await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:px,y:py-step*30,button:'left',buttons:1});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:px,y:py-120,button:'left',clickCount:1});
    await until(()=>page('boardScroll.scrollTop>50 && boardScroll.scrollLeft===0'),'拖动未开格未纵向移动棋盘');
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
}));
