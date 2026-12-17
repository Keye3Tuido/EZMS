const assert=require('node:assert/strict');
const {setTimeout:wait}=require('node:timers/promises');
const test=require('node:test');
const {skip,withBrowser,until}=require('./harness.cjs');

test("浏览器实测（10/12）：seeds-and-flags",{skip,timeout:150000},t=>withBrowser(t,async({t,send,page,size,click,waitForHits,loadGame,actions,openFullscreen,openProof,phoneSize,touch,tap,openTouchProof,loadTouchFlagPosition})=>{

  await t.test('数字种子可在编辑器显示推导，载入后能确认无猜并完成首轮求解',async()=>{
    const seed='!~!8S#2!!o###6$3$F$W%V%h%{';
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
}));
