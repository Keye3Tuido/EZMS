const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {runInNewContext} = require('node:vm');

const source = readFileSync(`${__dirname}/../shell/feedback.js`, 'utf8');
const key = 'ms-sound-mode';
const vibrationKey = 'ms-vibration-mode';
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup({settings = new Map(), resume, supported = true, storageBlocked = false, device = {}, vibrationSupported = true} = {}) {
  const listeners = {}, starts = [], stops = [], glides = [], contexts = [], vibrations = [];
  function button() {
    return {
      attrs: {}, listeners: {},
      setAttribute(k,v) { this.attrs[k] = v; },
      querySelector() { return this; },
      closest() { return null; },
      addEventListener(k,f) { this.listeners[k] = f; }
    };
  }
  const toggle = button(), vibrationToggle = {...button(),hidden:true};
  class AudioContext {
    state = 'suspended';
    currentTime = 3;
    destination = {};
    constructor() { contexts.push(this); }
    resume() {
      if(resume) return resume(this);
      this.state = 'running';
      return Promise.resolve();
    }
    createGain() {
      const gain={value:1,setValueAtTime(){},exponentialRampToValueAtTime(){}};
      return {gain, connect:target=>{if(target===this.destination) this.outputGain=gain;}, disconnect(){}};
    }
    createOscillator() {
      return {
        frequency:{setValueAtTime(){},exponentialRampToValueAtTime(hz,at){glides.push([hz,at]);}}, connect(gain){return gain;}, disconnect(){},
        start(at){starts.push([at,this.frequency.value]);}, stop(at){stops.push(at);}
      };
    }
  }
  const feedback = runInNewContext(`${source}\nmakeGameFeedback(toggle, vibrationToggle)`, {
    toggle, vibrationToggle, window:supported?{AudioContext}:{},
    navigator:{...device, vibrate:vibrationSupported?duration=>vibrations.push(duration):undefined},
    document:{
      addEventListener(name, f){(listeners[name]??=[]).push(f);}
    },
    localStorage:{
      getItem(name){if(storageBlocked) throw Error(); return settings.get(name);},
      setItem(name,value){if(storageBlocked) throw Error(); settings.set(name,value);},
      removeItem(name){if(storageBlocked) throw Error(); settings.delete(name);}
    },
    performance:{now:()=>0}
  });
  function dispatch(name,{trusted=true, pointerType='mouse', target={disabled:false}}={}) {
    for(const fn of listeners[name]) fn({isTrusted:trusted,pointerType,target:{closest:selector=>selector.startsWith('button')?target:null}});
    if(name==='click') target.listeners?.click?.();
  }
  const click = ({handled=false,disabled=false}={}) => dispatch('click',{target:{disabled,closest:()=>handled}});
  return {feedback,toggle,vibrationToggle,vibrations,contexts,starts,stops,glides,dispatch,click,
    switchSound:()=>dispatch('click',{target:toggle}),switchVibration:()=>dispatch('click',{target:vibrationToggle})};
}

test('a phone keeps vibration and sound preferences independent across reloads', () => {
  const options={device:{userAgent:'Mozilla/5.0 (Linux; Android 15) Mobile'},settings:new Map()};
  const press={isTrusted:true,pointerType:'touch'};
  const ui=setup(options);
  assert.equal(ui.vibrationToggle.hidden,false);
  assert.equal(ui.vibrationToggle.attrs['aria-pressed'],'true');
  ui.switchSound();
  ui.feedback.longPress(press);
  assert.deepEqual(ui.vibrations,[20]);
  ui.switchVibration();
  assert.equal(ui.vibrationToggle.attrs['aria-pressed'],'false');
  ui.feedback.longPress(press);
  assert.deepEqual(ui.vibrations,[20]);
  assert.equal(options.settings.get(key),'muted');
  assert.equal(options.settings.get(vibrationKey),'off');

  const reloaded=setup(options);
  assert.equal(reloaded.toggle.attrs['aria-pressed'],'false');
  assert.equal(reloaded.vibrationToggle.attrs['aria-pressed'],'false');
  reloaded.feedback.longPress(press);
  assert.deepEqual(reloaded.vibrations,[]);
  reloaded.switchVibration();
  reloaded.feedback.longPress(press);
  assert.deepEqual(reloaded.vibrations,[20]);
  assert.equal(options.settings.get(key),'muted');
  assert.equal(options.settings.has(vibrationKey),false);
});

test('desktop and tablet touch input cannot request phone vibration', () => {
  const devices=[
    {userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',maxTouchPoints:10},
    {userAgent:'Mozilla/5.0 (Linux; Android 15) Safari/537.36',userAgentData:{mobile:false}},
    {userAgent:'Mozilla/5.0 (iPad; CPU OS 18_0) Mobile'},
  ];
  for(const device of devices) {
    const ui=setup({device});
    assert.equal(ui.vibrationToggle.hidden,true);
    ui.feedback.longPress({isTrusted:true,pointerType:'touch'});
    assert.deepEqual(ui.vibrations,[]);
  }
  const noApi=setup({device:{userAgentData:{mobile:true}},vibrationSupported:false});
  assert.equal(noApi.vibrationToggle.hidden,true);
  assert.doesNotThrow(()=>noApi.feedback.longPress({isTrusted:true,pointerType:'touch'}));
});

test('sound starts enabled but the page is silent until interaction; the first click is retained', async () => {
  const ui=setup();
  assert.equal(ui.toggle.attrs['aria-pressed'],'true');
  assert.equal(ui.toggle.attrs.href,'#volumeOn');
  assert.equal(ui.contexts.length,0);
  ui.click(); await tick();
  assert.equal(ui.contexts.length,1);
  assert.deepEqual(ui.starts,[[3,700]]);
});

test('all cues share the configured output gain, including after a mute round trip', async () => {
  const ui=setup();
  ui.click(); await tick();
  const [audio]=ui.contexts;
  assert.equal(audio.outputGain.value,4);
  ui.switchSound();
  assert.equal(audio.outputGain.value,0);
  ui.switchSound();
  assert.equal(audio.outputGain.value,4);
  assert.deepEqual(ui.contexts,[audio]);
});

test('mute stops scheduled tones, persists on reload, and unmuting plays once', async () => {
  const settings=new Map(), ui=setup({settings});
  ui.click(); await tick();
  ui.feedback.sound('ink',3);
  ui.switchSound();
  assert.equal(settings.get(key),'muted');
  assert.equal(ui.toggle.attrs['aria-pressed'],'false');
  assert.equal(ui.stops.filter(at=>at===undefined).length,4);
  const reloaded=setup({settings});
  reloaded.click();
  assert.equal(reloaded.contexts.length,0);
  reloaded.switchSound(); await tick();
  assert.equal(settings.has(key),false);
  assert.deepEqual(reloaded.starts,[[3,660]]);
});

test('a first touch can queue marks on press and play them after release', async () => {
  const ui=setup();
  ui.dispatch('pointerdown',{pointerType:'touch'});
  ui.feedback.sound('ink');
  assert.equal(ui.contexts.length,0);
  ui.dispatch('pointerup',{pointerType:'touch'});
  await tick();
  assert.deepEqual(ui.starts,[[3,480]]);
});

test('rapid marks retain distinct start times, with different sounds for ink and erase', async () => {
  const ui=setup();
  ui.dispatch('pointerdown'); await tick();
  ui.feedback.sound('ink',4);
  ui.feedback.sound('erase');
  ui.feedback.sound('ink',2);
  assert.deepEqual(ui.starts.map(([,hz])=>hz),[480,480,480,480,370,480,480]);
  assert.ok(ui.starts.every(([at],i)=>!i || at>ui.starts[i-1][0]));
});

test('disabled and individually handled controls do not receive a second, generic sound', async () => {
  const ui=setup();
  ui.click({disabled:true}); ui.click({handled:true});
  await tick();
  assert.deepEqual(ui.starts,[]);
});

test('failure to unlock audio leaves the preference enabled and allows another gesture to retry', async () => {
  let attempts=0;
  const ui=setup({resume(context){
    if(++attempts===1) return Promise.reject(Error());
    context.state='running';return Promise.resolve();
  }});
  ui.dispatch('keydown'); await tick();
  assert.equal(ui.toggle.attrs['aria-pressed'],'true');
  ui.click(); await tick();
  assert.equal(attempts,2);
  assert.deepEqual(ui.starts,[[3,700]]);
});

test('missing storage or a missing audio API does not prevent interaction', async () => {
  const blocked=setup({storageBlocked:true});
  blocked.click(); await tick();
  assert.equal(blocked.starts.length,1);
  blocked.switchSound();
  assert.equal(blocked.toggle.attrs['aria-pressed'],'false');
  const unavailable=setup({supported:false});
  unavailable.click();
  assert.equal(unavailable.toggle.disabled,true);
  assert.deepEqual(unavailable.starts,[]);
});

test('open, flag and rejection have distinct cues, and a mixed batch plays one of each result', async () => {
  async function notes(kind, count) {
    const ui=setup();
    ui.dispatch('pointerdown'); await tick();
    ui.feedback.sound(kind,count);
    return ui.starts.map(([at,hz])=>[Math.round((at-3)*1000),hz]);
  }
  const open=await notes('open'), flag=await notes('flag'), rejected=await notes('rejected');
  assert.equal(new Set([open,flag,rejected].map(cue=>JSON.stringify(cue))).size,3);
  assert.ok(rejected.length>=2 && rejected.at(-1)[1]<rejected[0][1]);
  const mixed=await notes('commit',40);
  assert.deepEqual(mixed,[...open,...flag.map(([delay,hz])=>[delay+95,hz])]);
});


test('click, notes, selections, confirmations, mixed rounds and wins have separate sound patterns', async () => {
  const kinds=['click','ink','selectionAdd','selectionSubtract','red','redErase','ready','commit','won'];
  const patterns=new Map();
  for(const kind of kinds) {
    const ui=setup();
    ui.dispatch('pointerdown'); await tick();
    ui.feedback.sound(kind);
    const pitches=ui.starts.map(([,hz])=>hz);
    assert.ok(pitches.length,kind);
    assert.ok(ui.stops.every(at=>at<=3.5),`${kind}: cue should finish within half a second`);
    patterns.set(kind,pitches);
    if(kind.startsWith('selection')) {
      assert.equal(ui.glides.length,1);
      const [[endHz]]=ui.glides;
      assert.equal(endHz>pitches[0],kind==='selectionAdd');
    }
  }
  assert.equal(new Set([...patterns.values()].map(JSON.stringify)).size,kinds.length);
  assert.equal(patterns.get('click').length,1);
  assert.equal(patterns.get('red').length,2);
  assert.deepEqual(patterns.get('ready').slice(0,2),patterns.get('red'));
  const victory=patterns.get('won');
  assert.ok(victory.every((hz,i)=>!i || hz>victory[i-1]));
});

test('sweeping across a large area does not queue hundreds of note or confirmation sounds', async () => {
  for(const kind of ['ink','red']) {
    const ui=setup();
    ui.dispatch('pointerdown'); await tick();
    for(let i=0;i<40;i++) ui.feedback.sound(kind,60);
    assert.ok(ui.starts.length>=2 && ui.starts.length<=8,kind);
    assert.ok(ui.stops.every(at=>at<=3.25),kind);
  }
});
