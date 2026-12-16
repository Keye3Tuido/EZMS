const assert=require('node:assert/strict');
const test=require('node:test');
const {skip,withBrowser,until}=require('./harness.cjs');

test("浏览器实测（12/12）：zoom-and-mobile",{skip,timeout:150000},t=>withBrowser(t,async({t,send,page,size,loadGame,phoneSize,openTouchProof})=>{
  const frame=()=>page('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',true);
  // 载入棋局时棋盘有一段淡入位移动画，等它结束再量格子位置。
  const settle=()=>until(()=>page("q('board').getAnimations().length===0"),'棋盘载入动画未结束');
  const setup=async()=>{await settle();await page(`window.zoom=()=>parseFloat(q('board').style.getPropertyValue('--board-zoom'))||1;
    window.cellBox=i=>q('board').querySelector('[data-cell="'+i+'"]').getBoundingClientRect().toJSON();
    window.cellCenter=i=>{const {x,y,width,height}=cellBox(i);return [x+width/2,y+height/2];};`);};
  const flagSeed=()=>page(`(() => {
    const codec=makePositionSeeds(makeMinesEngine().adj);
    return codec.encode(codec.create(5,5,'21000'+'22000'+'0'.repeat(15)));
  })()`);
  const largeSeed=()=>page(`(() => {
    const codec=makePositionSeeds(makeMinesEngine().adj);
    return codec.encode(codec.create(16,18,'21'+'0'.repeat(286)));
  })()`);
  const jumboSeed=()=>page(`(() => {
    const codec=makePositionSeeds(makeMinesEngine().adj);
    return codec.encode(codec.create(60,60,'21'+'0'.repeat(58)+'22'+'0'.repeat(3535)+'120'));
  })()`);
  const mouse=async(type,x,y,extra={})=>send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1,...extra});

  await t.test('鼠标滚轮以指针为中心缩放棋盘，Shift+滚轮仍横向滚动',async()=>{
    await loadGame(undefined,()=>size(960,720));
    await loadGame(await largeSeed(),()=>size(960,720));
    await setup();
    const [x,y]=await page('cellCenter(20)');
    const before=await page('cellBox(20).width');
    await mouse('mouseWheel',x,y,{deltaX:0,deltaY:-200,button:'none'});
    await until(()=>page('zoom()>1.2'),'滚轮未放大棋盘');
    await frame();
    const after=await page(`(() => {const [cx,cy]=cellCenter(20);return {cx,cy,width:cellBox(20).width,page:scrollY};})()`);
    assert.ok(after.width>before*1.2,JSON.stringify(after));
    assert.ok(Math.abs(after.cx-x)<2 && Math.abs(after.cy-y)<2,`指针下的格子应保持原位：${JSON.stringify([x,y,after])}`);
    assert.equal(after.page,0,'缩放不滚动页面');
    const zoomed=await page('zoom()');
    const left=await page("q('board').parentElement.scrollLeft");
    await mouse('mouseWheel',x,y,{deltaX:0,deltaY:120,button:'none',modifiers:8});
    await until(()=>page(`q('board').parentElement.scrollLeft>${left}`),'Shift+滚轮未横向滚动');
    assert.equal(await page('zoom()'),zoomed,'Shift+滚轮不缩放');
    // 页面其他部分的尺寸不随棋盘缩放改变。
    assert.deepEqual(await page(`[q('generate').offsetHeight,q('width').offsetWidth,document.documentElement.scrollWidth]`),[37,88,960]);
  });

  await t.test('加号、减号键缩放棋盘，输入框中的按键不受影响',async()=>{
    await loadGame(undefined,()=>size(960,720));
    await setup();
    const key=(k,code)=>send('Input.dispatchKeyEvent',{type:'keyDown',key:k,code,text:k});
    await key('=','Equal');
    await until(()=>page('Math.abs(zoom()-1.25)<.01'),'等号键未放大');
    await key('+','Equal');
    await until(()=>page('Math.abs(zoom()-1.5625)<.01'),'加号键未放大');
    await key('-','Minus');
    await key('-','Minus');
    await until(()=>page('zoom()===1'),'减号键未缩回 1 倍');
    await page("q('width').focus()");
    await key('-','Minus');
    await frame();
    assert.equal(await page('zoom()'),1,'在输入框中按减号不缩放棋盘');
    await page('document.activeElement.blur()');
  });

  await t.test('大棋盘落笔只更新受影响棋格并保留键盘焦点',async()=>{
    await loadGame(undefined,()=>phoneSize(390,780));
    await loadGame(await jumboSeed(),()=>phoneSize(390,780));
    await settle();
    const result=await page(`(() => {
      const board=q('board'), cell=i=>board.querySelector('[data-cell="'+i+'"]');
      const initial=board.querySelector('[data-cell][tabindex="0"]').dataset.cell;
      q('markMenu').click();q('markFlower').querySelector('[data-ink="x"]').click();
      const observe=new MutationObserver(()=>{});
      observe.observe(board,{subtree:true,attributes:true,attributeFilter:['aria-label','tabindex']});
      cell(64).click();
      const first=[...new Set(observe.takeRecords().map(record=>record.target.dataset.cell))];
      const marked=cell(64).ariaLabel;
      cell(64).click();
      const second=[...new Set(observe.takeRecords().map(record=>record.target.dataset.cell))];
      observe.disconnect();
      return {initial,first:first.slice(0,8),second:second.slice(0,8),firstCount:first.length,secondCount:second.length,
        marked,erased:cell(64).ariaLabel,tabStops:[...board.querySelectorAll('[data-cell][tabindex="0"]')].map(b=>b.dataset.cell)};
    })()`);
    assert.deepEqual(result.first.sort(),[result.initial,'64'].sort());
    assert.deepEqual(result.second,['64']);
    assert.equal(result.firstCount,2);
    assert.equal(result.secondCount,1);
    assert.match(result.marked,/蓝色 x/);
    assert.doesNotMatch(result.erased,/蓝色/);
    assert.deepEqual(result.tabStops,['64']);

    await page("q('board').querySelector('[data-cell=\"64\"]').focus()");
    const key=async(key,windowsVirtualKeyCode,text='')=>{
      await send('Input.dispatchKeyEvent',{type:'keyDown',key,code:key,windowsVirtualKeyCode,text});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode});
    };
    const active=()=>page(`(() => {
      const {dataset,tabIndex,ariaLabel}=document.activeElement;
      return [dataset.cell,tabIndex,ariaLabel?.includes('蓝色 x')];
    })()`);
    await key('ArrowRight',39);
    assert.deepEqual(await active(),['65',0,false]);
    await key('Enter',13,'\r');
    assert.deepEqual(await active(),['65',0,true]);
    await key('Enter',13,'\r');
    assert.deepEqual(await active(),['65',0,false]);
  });

  await t.test('大棋盘合并和拆分蓝笔只重算受影响的连片',async()=>{
    await loadGame(undefined,()=>phoneSize(390,780));
    await loadGame(await jumboSeed(),()=>phoneSize(390,780));
    const result=await page(`(() => {
      const board=q('board'), changes=[];
      const overlays=makeBoardOverlays({$:q,inkPath,
        inkComponents:window.inkComponents,
        inkTrails:(cells,w)=>{changes.push([...cells]);return inkTrails(cells,w);}});
      const paths=color=>[...overlays.inkDrawing.querySelectorAll('path.'+color)];
      const slash={symbol:'/',level:0};
      const remote=Array.from({length:16},(_,i)=>(4+Math.floor(i/4))*60+4+i%4);
      const blue=new Map([64,66,...remote].map(i=>[i,slash])), red=new Map();
      const game={board:{w:60},notes:{layers:{red,blue}},visible:new Int8Array(3600).fill(-1)};
      const paint=()=>{changes.length=0;overlays.paintInk(game,true);return changes.slice();};
      paint();
      const bluePaths=paths('blue'), remoteNode=bluePaths.at(-1), remoteD=remoteNode.getAttribute('d');
      blue.set(65,slash);
      const merge=paint(), mergedCount=paths('blue').length;
      const mergeRetained=paths('blue').includes(remoteNode);
      blue.delete(65);
      const split=paint(), splitCount=paths('blue').length;
      const splitRetained=paths('blue').includes(remoteNode);
      const firstD=paths('blue').find(p=>p!==remoteNode).getAttribute('d');
      red.set(64,slash);
      const addRed=paint();
      const offsetApplied=!paths('blue').some(p=>p.getAttribute('d')===firstD);
      const redCount=paths('red').length;
      red.clear();
      const clearRed=paint(), restored=paths('blue').some(p=>p.getAttribute('d')===firstD);
      const remoteUnchanged=paths('blue').includes(remoteNode) && remoteNode.getAttribute('d')===remoteD;
      board.style.setProperty('--board-zoom','1.25');
      const zoom=paint(), zoomRepainted=paths('blue').length===3 && !paths('blue').some(p=>p.getAttribute('d')===remoteD);
      return {merge,split,mergedCount,splitCount,mergeRetained,splitRetained,addRed,clearRed,offsetApplied,redCount,restored,
        remoteUnchanged,zoom,zoomRepainted};
    })()`);
    assert.deepEqual(result,{
      merge:[[64,65,66]],split:[[64],[66]],mergedCount:2,splitCount:3,mergeRetained:true,splitRetained:true,
      addRed:[[64]],clearRed:[],offsetApplied:true,redCount:1,restored:true,remoteUnchanged:true,zoom:[],zoomRepainted:true,
    });
  });

  await t.test('缩小大棋盘时蓝笔层号仍在右下角清晰显示',async()=>{
    await loadGame(undefined,()=>phoneSize(390,780));
    const seed=await page(`(() => {
      const codec=makePositionSeeds(makeMinesEngine().adj);
      return codec.encode(codec.create(30,10,'21'+'0'.repeat(28)+'22'+'0'.repeat(265)+'120'));
    })()`);
    await loadGame(seed,()=>phoneSize(390,780));
    await setup();
    await page(`window.noteCell=i=>q('board').querySelector('[data-cell="'+i+'"]');
      const pen=s=>q('markFlower').querySelector('[data-ink="'+s+'"]');
      const mark=(first)=>['x','s','o','/'].forEach((s,i)=>{pen(s).click();noteCell(first+i).click();});
      q('markMenu').click();pen('+').click();mark(32);
      for(let rank=2;rank<99;rank++) pen('+').click();
      mark(36);q('markMenu').click();noteCell(32).scrollIntoView({block:'center'});`);
    const badges=()=>page(`(() => {
      const boardInk=q('board').querySelector('.board-ink');
      boardInk.style.pointerEvents='all';
      try {
        return Array.from({length:8},(_,i)=>{
          const cell=noteCell(32+i), badge=cell.querySelector('.ink-rank');
          const c=cell.getBoundingClientRect(), b=badge.getBoundingClientRect();
          badge.style.pointerEvents='auto';
          const onTop=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)===badge;
          badge.style.removeProperty('pointer-events');
          const backdrop=getComputedStyle(badge).backgroundColor===getComputedStyle(cell).backgroundColor;
          const inCorner=b.right<=c.right && b.right>=c.right-2 && b.bottom<=c.bottom && b.bottom>=c.bottom-2
            && b.left>=c.left && b.top>=c.top;
          return [badge.textContent,onTop,backdrop,inCorner];
        });
      } finally {boardInk.style.removeProperty('pointer-events');}
    })()`);
    const expected=Array.from({length:8},(_,i)=>[i<4?'2':'99',true,true,true]);
    assert.deepEqual(await badges(),expected,'默认大小的角标独立显示');
    for(let i=0;i<8;i++) await send('Input.dispatchKeyEvent',{type:'keyDown',key:'-',code:'Minus'});
    await until(()=>page('cellBox(32).width<=12'),'棋格未缩到最小');
    await page('noteCell(32).focus(); noteCell(32).scrollIntoView({block:"center"});');
    await frame();
    assert.equal(await page('noteCell(32).matches(":focus-visible")'),true);
    assert.deepEqual(await badges(),expected,'缩小并聚焦棋格后，角标仍在笔画上方并完整落在棋格内');
  });

  await t.test('缩放后鼠标拖旗照常，拖动未开格平移棋盘且不触发点按',async()=>{
    await loadGame(await flagSeed(),()=>size(960,720));
    await setup();
    for(let i=0;i<3;i++) await send('Input.dispatchKeyEvent',{type:'keyDown',key:'+',code:'Equal',text:'+'});
    await until(()=>page('zoom()>1.9'),'未放大');
    await page("q('board').parentElement.scrollTo(0,0)");
    await frame();
    const [sx,sy]=await page('cellCenter(0)'), [tx,ty]=await page('cellCenter(1)');
    await mouse('mousePressed',sx,sy);
    await mouse('mouseMoved',(sx+tx)/2,(sy+ty)/2,{buttons:1});
    await mouse('mouseMoved',tx,ty,{buttons:1});
    await mouse('mouseReleased',tx,ty);
    await until(()=>page(`q('board').querySelector('[data-cell="1"]').ariaLabel.includes('已确认有雷')`),'缩放后拖旗未确认雷格');

    const scroller="q('board').parentElement";
    assert.equal(await page(`${scroller}.scrollWidth>${scroller}.clientWidth`),true,'放大后棋盘应可平移');
    const [px,py]=await page('cellCenter(7)');
    const label=await page(`q('board').querySelector('[data-cell="7"]').ariaLabel`);
    await mouse('mousePressed',px,py);
    for(const step of [1,2,3]) await mouse('mouseMoved',px-step*30,py-step*20,{buttons:1});
    await mouse('mouseReleased',px-90,py-60);
    const view=await page(`({left:${scroller}.scrollLeft,top:${scroller}.scrollTop,label:q('board').querySelector('[data-cell="7"]').ariaLabel})`);
    assert.ok(view.left>=85 && view.top>=55,JSON.stringify(view));
    assert.equal(view.label,label,'平移后松手不应操作格子');
  });

  await t.test('触屏双指捏合缩放棋盘，两指中点下的格子跟随中点',async()=>{
    try {
      await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
      await loadGame(await largeSeed(),()=>phoneSize(390,780));
      await setup();
      await page("q('board').scrollIntoView({block:'center'})");
      await settle();
      const [x,y]=await page('cellCenter(37)');
      const pinch=(type,spread,shift=0)=>send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[
        {x:x-spread+shift,y,id:1},{x:x+spread+shift,y,id:2}]});
      await pinch('touchStart',20);
      for(const spread of [30,40,50,60]) {await pinch('touchMove',spread);await frame();}
      await until(()=>page('zoom()>2'),'捏合未放大棋盘');
      const center=await page('cellCenter(37)');
      assert.ok(Math.abs(center[0]-x)<3 && Math.abs(center[1]-y)<3,`捏合中心的格子应保持原位：${JSON.stringify([x,y,center])}`);
      await pinch('touchMove',60,-40);
      await frame();await frame();
      const moved=await page('cellCenter(37)');
      assert.ok(Math.abs(moved[0]-(x-40))<3,`两指平移时棋盘应跟随：${JSON.stringify(moved)}`);
      await pinch('touchEnd');
      assert.equal(await page('visualViewport.scale'),1,'捏合只缩放棋盘，不缩放页面');
    } finally {
      await send('Emulation.setTouchEmulationEnabled',{enabled:false});
    }
  });

  await t.test('换尺寸的新棋局恢复 1 倍并显示开局格，同尺寸的新棋局保留缩放',async()=>{
    await loadGame(undefined,()=>size(420,720));
    await setup();
    for(let i=0;i<2;i++) await send('Input.dispatchKeyEvent',{type:'keyDown',key:'+',code:'Equal',text:'+'});
    await until(()=>page('zoom()>1.5'),'未放大');
    const importSeed=async seed=>{
      await page(`q('importPosition').click();q('positionSeedText').value=${JSON.stringify(seed)};q('confirmImport').click()`);
      await until(()=>page("!q('seedDialog').open"),'新棋局未载入');
    };
    await importSeed(await flagSeed());
    assert.equal(await page('zoom()'),1.5625,'同为 5 × 5 的棋局保留缩放');
    const seed=await page(`(() => {
      const codec=makePositionSeeds(makeMinesEngine().adj);
      return codec.encode(codec.create(16,18,'0'.repeat(226)+'21'+'0'.repeat(60)));
    })()`);
    await importSeed(seed);
    await settle();
    const view=await page(`(() => {
      const board=q('board'), scroll=board.parentElement;
      const opening=board.querySelector('.cell.first').getBoundingClientRect(), bounds=scroll.getBoundingClientRect();
      return {zoom:zoom(),visible:opening.left>=bounds.left && opening.right<=bounds.left+scroll.clientWidth &&
        opening.top>=bounds.top && opening.bottom<=bounds.top+scroll.clientHeight};
    })()`);
    assert.deepEqual(view,{zoom:1,visible:true});
  });

  await t.test('画笔模式下开始捏合撤回第一根手指的笔画，棋盘外的手指不算捏合',async()=>{
    try {
      await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
      await loadGame(await flagSeed(),()=>phoneSize(390,780));
      await setup();
      await page(`q('markMenu').click();q('markFlower').querySelector('[data-ink="x"]').click();
        q('board').scrollIntoView({block:'center'})`);
      await settle();
      const [x,y]=await page('cellCenter(7)');
      const points=(...list)=>list.map(([px,py],i)=>({x:px,y:py,id:i+1}));
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points([x,y])});
      await until(()=>page(`q('board').querySelector('[data-cell="7"]').ariaLabel.includes('蓝色')`),'第一根手指未落笔');
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points([x,y],[x+60,y])});
      await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points([x-20,y],[x+80,y])});
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await frame();
      assert.deepEqual(await page(`[q('board').querySelector('[data-cell="7"]').ariaLabel.includes('蓝色'),q('undoMark').disabled]`),
        [false,true],'捏合撤回笔画，且不留撤销记录');
      await page("q('markMenu').click();q('markFlower').querySelector('[data-ink=\"cursor\"]')?.click()");
      await page(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
      // 一指按在工具按钮上，另一指在棋盘上移动：不缩放。
      const [dx,dy]=await page("center('reasonMenu')");
      const zoomed=await page('zoom()');
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points([dx,dy])});
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points([dx,dy],[x,y])});
      for(const step of [1,2,3]) await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points([dx,dy],[x-step*15,y])});
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await frame();
      assert.equal(await page('zoom()'),zoomed,'棋盘外的手指不参与捏合');
    } finally {
      await send('Emulation.setTouchEmulationEnabled',{enabled:false});
    }
  });

  await t.test('滚轮到缩放极限后滚动页面，触控板滑动不缩放，鼠标轻微移动仍算点击',async()=>{
    await loadGame(await flagSeed(),()=>size(700,720));
    await setup();
    // 5 × 5 棋盘 1 倍已完整显示，继续缩小的滚轮交给页面滚动。
    await page('scrollTo(0,0)');
    const [x,y]=await page('cellCenter(12)');
    await mouse('mouseWheel',x,y,{deltaX:0,deltaY:120,button:'none'});
    await until(()=>page('scrollY>0'),'缩到极限后滚轮未滚动页面');
    assert.equal(await page('zoom()'),1);
    assert.equal(await page(`q('board').parentElement.dispatchEvent(new WheelEvent('wheel',
      {deltaY:4.5,deltaMode:0,cancelable:true,bubbles:true,clientX:${x},clientY:${y}}))`),true,'触控板滑动不被拦下');
    await frame();
    assert.equal(await page('zoom()'),1,'触控板滑动不缩放');
    for(let i=0;i<3;i++) await send('Input.dispatchKeyEvent',{type:'keyDown',key:'+',code:'Equal',text:'+'});
    await until(()=>page('zoom()>1.9'),'未放大');
    await page(`window.boardClicks=0;q('board').addEventListener('click',()=>boardClicks++)`);
    const [cx,cy]=await page('cellCenter(7)');
    await mouse('mousePressed',cx,cy);
    await mouse('mouseMoved',cx+5,cy+5,{buttons:1});
    await mouse('mouseReleased',cx+5,cy+5);
    assert.equal(await page('boardClicks'),1,'7px 以内的移动仍算点击');
  });

  await t.test('生成中同尺寸候选替换时棋盘不重播载入动画',async()=>{
    await loadGame(undefined,()=>size(960,720));
    await page("q('width').value=8;q('height').value=8;q('generate').click()");
    await until(()=>page("!q('useCandidate').disabled"),'未出现候选',20000);
    await page(`window.boardAnimations=0;window.firstCell=q('board').querySelector('[data-cell]');
      const animate=Element.prototype.animate;
      q('board').animate=function(...args) {boardAnimations++;return animate.apply(this,args);};`);
    await until(()=>page("q('board').querySelector('[data-cell]')!==firstCell"),'候选未更新',20000);
    assert.equal(await page('boardAnimations'),0,'候选替换不应让棋盘跳动');
    await page("q('cancel').click()");
  });

  await t.test('矮屏搜索候选时难度提示完整可见，且不挡住开局按钮和搜索卡片',async()=>{
    await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    try {
      await loadGame(undefined,()=>phoneSize(320,568));
      await page("Object.defineProperty(navigator,'hardwareConcurrency',{value:2}); q('width').value=8; q('height').value=8; q('generate').click()");
      await until(()=>page("!q('useCandidate').disabled && !q('searchCard').hidden && q('status').textContent.includes('当前最难')"),'未出现候选和搜索进度',20000);
      const layout=await page(`(() => {
        const hint=q('candidateHint'), button=q('useCandidate');
        hint.scrollIntoView({block:'center'});
        const bounds=element=>element.getBoundingClientRect();
        const hintBox=bounds(hint), buttonBox=bounds(button), cardBox=bounds(q('searchCard'));
        const text=document.createRange(); text.selectNodeContents(hint);
        const {left,right,top,bottom}=text.getBoundingClientRect();
        return {text:hint.textContent, readable:right>left && bottom>top && left>=0 && right<=innerWidth && top>=0 && bottom<=innerHeight,
          cardBelowHint:cardBox.top>=hintBox.bottom, hintBelowButton:hintBox.top>=buttonBox.bottom,
          buttonExposed:document.elementFromPoint(buttonBox.x+buttonBox.width/2,buttonBox.y+buttonBox.height/2)?.closest('button')===button};
      })()`);
      assert.deepEqual(layout,{text:'搜索越久，棋局难度可能越高',readable:true,cardBelowHint:true,hintBelowButton:true,buttonExposed:true});
      await page("q('useCandidate').click()");
      assert.equal(await page("getComputedStyle(q('candidateHint')).display"),'none','开局后应隐藏提示');
    } finally {
      await send('Emulation.setTouchEmulationEnabled',{enabled:false});
    }
  });

  await t.test('窄屏游戏完整显示两位数及更长的总雷数和棋盘规格',async()=>{
    await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    try {
      await loadGame(undefined,()=>phoneSize(320,568));
      for (const mines of [24,123,1234]) {
        const seed=await page(`(() => {
          const codec=makePositionSeeds(makeMinesEngine().adj);
          return codec.encode(codec.create(30,100,'20'+'1'.repeat(${mines})+'0'.repeat(2998-${mines})));
        })()`);
        await loadGame(seed,()=>phoneSize(320,568));
        const layout=await page(`(() => {
          const title=q('size'), total=q('totalMines'), head=title.closest('.board-head');
          const text=document.createRange(); text.selectNodeContents(total);
          const {left,right,top}=text.getBoundingClientRect(), titleBox=title.getBoundingClientRect();
          const dimensions=document.createRange(); dimensions.selectNode(title.firstChild);
          const controls=[q('remaining').closest('.counter'),q('gameTime'),q('restart')];
          const firstControl=controls[0].getBoundingClientRect();
          return {text:total.textContent, clipped:title.scrollWidth>title.clientWidth || left<titleBox.left || right>titleBox.right,
            titleSingleLine:Math.abs(top-dimensions.getBoundingClientRect().top)<1,
            overlapsControls:right>firstControl.left, sameControlRow:controls.every(control=>Math.abs(control.getBoundingClientRect().y+control.getBoundingClientRect().height/2-firstControl.y-firstControl.height/2)<1),
            overflow:head.scrollWidth>head.clientWidth || document.documentElement.scrollWidth>innerWidth};
        })()`);
        assert.deepEqual(layout,{text:`${mines} 雷`,clipped:false,titleSingleLine:true,overlapsControls:false,sameControlRow:true,overflow:false});
      }
    } finally {
      await send('Emulation.setTouchEmulationEnabled',{enabled:false});
    }
  });

  await t.test('触屏手机和平板竖屏的控件足够大，不横向溢出，棋盘规格完整显示',async()=>{
    try {
      await send('Network.setUserAgentOverride',{userAgent:'Mozilla/5.0 (Linux; Android 14) Mobile'});
      await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
      const seed=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        return codec.encode(codec.create(30,100,'212522'+'2'.repeat(84)+'0'.repeat(2910)));
      })()`);
      for(const [width,height] of [[375,812],[800,1280]]) {
        await loadGame(seed,()=>phoneSize(width,height));
        const layout=await page(`(() => {
          const h=id=>q(id).getBoundingClientRect().height;
          const level=q('difficultyLevel').getBoundingClientRect(), form=q('settings').getBoundingClientRect();
          return {overflow:document.documentElement.scrollWidth-innerWidth,
            controls:Math.min(h('width'),h('generate'),h('importPosition'),h('gameMode'),h('restart'),
              ...[...q('difficultyLevel').querySelectorAll('label')].map(label=>label.getBoundingClientRect().height)),
            levelBelowInputs:level.top>=q('width').getBoundingClientRect().bottom,
            levelWidth:level.width/form.width,
            sizeClipped:q('size').scrollWidth>q('size').clientWidth};
        })()`);
        assert.equal(layout.overflow,0,`${width} 宽不应横向溢出`);
        assert.ok(layout.controls>=38,`${width} 宽控件高度 ${layout.controls}`);
        assert.ok(layout.levelBelowInputs && layout.levelWidth>.9,JSON.stringify(layout));
        assert.equal(layout.sizeClipped,false,`${width} 宽棋盘规格被截断`);
      }
    } finally {
      await send('Network.setUserAgentOverride',{userAgent:''});
      await send('Emulation.setTouchEmulationEnabled',{enabled:false});
    }
  });

  await t.test('触屏手机自动求解时底栏和棋盘区高度不变',async()=>{
    await send('Emulation.setTouchEmulationEnabled',{enabled:true});
    try {
      for(const split of [false,true]) {
        await loadGame(undefined,()=>phoneSize(390,740));
        if(split) await openTouchProof();
        // 逐帧记录底栏与棋盘区高度，求解中每轮出现进度、提交按钮和「正在开格」都不应改变它们。
        // 通关后分屏退出，布局本就改变，只记录通关前的帧。
        await page(`window.footerSizes=new Set();(function sample(){
          if(q('operationText').textContent.includes('所有安全格已打开')) return;
          footerSizes.add(document.querySelector('.board-footer').offsetHeight+':'+document.querySelector('.board-scroll').offsetHeight);
          requestAnimationFrame(sample);
        })()`);
        await page("q('solve').click()");
        await until(()=>page("q('operationText').textContent.includes('所有安全格已打开')"),'自动求解未通关',15000);
        const solving=await page('[...footerSizes]');
        assert.equal(solving.length,1,`${split?'分屏':'普通'}视图底栏或棋盘区高度变化：${solving.join(' ')}`);
      }
    } finally {
      await send('Emulation.setTouchEmulationEnabled',{enabled:false});
    }
  });
}));
