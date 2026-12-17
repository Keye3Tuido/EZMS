// 浏览器实测的运行环境：启动无头 Chromium，提供页面调用、点击、触屏与载入棋局等辅助函数。
// 每个测试文件各启动一个浏览器；文件内的子测试按顺序共用同一页面。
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

const skip=chrome&&typeof WebSocket==='function'?false:'需要 Chromium 和 Node.js WebSocket';

async function withBrowser(t,body) {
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
    const loadGame=async(seed="!~!1C('JKn6a1FFf31{",resize=()=>size(960,720),beforeImport)=>{
      await resize();
      await send('Page.navigate',{url:pathToFileURL(join(__dirname,'..','..','index.html')).href});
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
    const actions=['reasonMenu','focus','hint','answers','apply','solve','markMenu','selectionMenu'];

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
    async function loadTouchFlagPosition() {
      const seed=await page(`(() => {
        const codec=makePositionSeeds(makeMinesEngine().adj);
        return codec.encode(codec.create(5,5,'21000'+'22000'+'0'.repeat(15)));
      })()`);
      await loadGame(seed,()=>phoneSize(390,640));
      await openTouchProof();
    }
    await body({t,send,page,watchAudio,size,click,waitForHits,loadGame,actions,openFullscreen,openProof,phoneSize,touch,tap,openTouchProof,loadTouchFlagPosition});
  } finally {
    socket?.close();
    browser.kill();
    await browserStopped;
    await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
}

module.exports={skip,until,withBrowser};
