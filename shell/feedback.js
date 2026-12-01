function isDirectPointer(event) {
  return event.pointerType==='touch' || event.pointerType==='pen' || event.sourceCapabilities?.firesTouchEvents;
}

function suppressToolContextMenu(event) {
  // Canceling a touch context menu makes Android Chromium vibrate at its own long-press threshold.
  // These non-selectable buttons have no native touch menu to suppress.
  if(!isDirectPointer(event)) event.preventDefault();
}

function makeGameFeedback(toggle, vibrationToggle) {
  const phone = navigator.userAgentData?.mobile === true ||
    /\b(iPhone|iPod|Windows Phone)\b|\b(Android|HarmonyOS)\b.*\b(Mobile|Phone)\b/i.test(navigator.userAgent);
  const canVibrate = phone && typeof navigator.vibrate === 'function';
  const vibrationPreference = 'ms-vibration-mode';
  let vibrationEnabled = canVibrate;
  if(canVibrate) {
    try { vibrationEnabled = localStorage.getItem(vibrationPreference)!=='off'; }
    catch {}
    const reflectVibration = ()=>{
      vibrationToggle.setAttribute('aria-pressed',String(vibrationEnabled));
      vibrationToggle.title=vibrationEnabled?'关闭长按震动':'开启长按震动';
    };
    reflectVibration();
    vibrationToggle.hidden=false;
    vibrationToggle.addEventListener('click',()=>{
      vibrationEnabled=!vibrationEnabled;
      reflectVibration();
      try {
        if(vibrationEnabled) localStorage.removeItem(vibrationPreference);
        else localStorage.setItem(vibrationPreference,'off');
      } catch {}
    });
  }
  function longPress(event) {
    if(vibrationEnabled && event.isTrusted && isDirectPointer(event)) navigator.vibrate(20);
  }

  const playing = new WeakMap();
  const ease = 'cubic-bezier(.24,.85,.27,1)';
  const frames = {
    board: [{opacity:.52,translate:'0 5px'},{opacity:1,translate:'0 0'}],
    open: [{clipPath:'inset(0)',opacity:1},{clipPath:'inset(0 0 0 85%)',opacity:.95,offset:.56},
      {clipPath:'inset(0 0 0 100%)',opacity:0}],
    flag: [{opacity:0,translate:'0 -35%',scale:.85},{opacity:1,translate:'0 7%',scale:1.10,offset:.65},{opacity:1,translate:'0 0',scale:1}],
    flagSet: [{opacity:0},{opacity:.75,offset:.25},{opacity:0}],
    rejected: [{opacity:1,backgroundColor:'#db315236'},{opacity:1,backgroundColor:'transparent',offset:.18},
      {opacity:1,offset:.76,easing:ease},{opacity:0}],
    ink: [{opacity:.85,scale:.72},{opacity:1,scale:1,offset:.25},{opacity:0,scale:1}],
    handoff: [{opacity:1},{opacity:.8,offset:.23},{opacity:0}]
  };
  const durations={board:255,open:250,flag:260,flagSet:310,rejected:1800,ink:350,handoff:195};
  function visual(kind,node,delay=0) {
    if (!node?.animate) return;
    playing.get(node)?.cancel();
    const rejected=kind==='rejected';
    const animation=node.animate(frames[kind],{delay,duration:durations[kind],
      easing:rejected?'linear':ease,fill:rejected?'both':'backwards'});
    playing.set(node,animation);
    const release=()=>{
      if(playing.get(node)===animation) playing.delete(node);
    };
    animation.finished.then(release,release);
    return animation;
  }

  const effects=new WeakMap();
  function clearRejection(cell) {
    const effect=effects.get(cell);
    if(effect?.kind==='rejected') effect.remove();
  }
  function tile(kind,cell,delay=0) {
    const rejected=kind==='rejected';
    if (!cell || (!rejected && !cell.animate)) return;
    effects.get(cell)?.remove();
    const effect=document.createElement('span');
    effect.className='tile-effect'; effect.dataset.effect=kind;
    effect.setAttribute('aria-hidden','true');
    cell.append(effect);
    const animation=visual(kind==='blue'?'ink':kind,effect,delay);
    let timer;
    const entry={kind,remove};
    effects.set(cell,entry);
    function remove() {
      clearTimeout(timer);
      if(animation && animation.playState!=='finished') animation.cancel();
      effect.remove();
      if(effects.get(cell)===entry) effects.delete(cell);
    }
    // Keep the warning visible for the full duration, including without Web Animations support.
    if(rejected) timer=setTimeout(remove,durations.rejected);
    else if(animation) animation.finished.then(remove,remove);
    else remove();
  }

  function handoff(ink) {
    if (!ink?.animate || !ink.querySelector('.red')) return;
    const previous=ink.cloneNode(false);
    previous.classList.add('retiring-ink');
    previous.append(...Array.from(ink.querySelectorAll('.red'),path=>path.cloneNode(false)));
    ink.before(previous);
    visual('handoff',previous).finished.then(()=>previous.remove(),()=>previous.remove());
  }

  // Voices specify offset, pitch, duration, peak gain, wave, and optional glide destination.
  const redMark=[[0,410,.046,.027,'triangle'],[.032,615,.066,.022,'sine']];
  const cues={
    click:[[0,700,.031,.016,'sine']],
    enabled:[[0,660,.084,.030,'sine']],
    ink:[[0,480,.043,.030,'triangle']],
    erase:[[0,370,.048,.025,'triangle']],
    selectionAdd:[[0,520,.125,.026,'sine',760]],
    selectionSubtract:[[0,680,.125,.026,'sine',495]],
    red:redMark,
    redErase:[[0,615,.040,.023,'sine'],[.032,410,.062,.023,'triangle']],
    ready:[...redMark,[.084,820,.135,.028,'sine']],
    open:[[0,478,.072,.036,'sine'],[.038,690,.090,.022,'sine']],
    flag:[[0,310,.044,.034,'triangle'],[.029,940,.093,.019,'sine']],
    rejected:[[0,392,.090,.036,'sine'],[.073,262,.112,.033,'sine']],
    won:[[0,523,.111,.033,'sine'],[.065,659,.116,.030,'sine'],[.130,784,.131,.028,'sine'],[.213,1047,.195,.028,'sine']]
  };
  const Audio=window.AudioContext || window.webkitAudioContext;
  const preference='ms-sound-mode';
  const masterVolume=4;
  let context, output, resuming, nextMark=0, enabled=!!Audio;
  const pendingSounds=[], activeTones=new Set();
  try { if(localStorage.getItem(preference)==='muted') enabled=false; }
  catch {}
  toggle.disabled=!Audio;

  function voice(start,hz,duration,volume,wave,endHz) {
    const end=start+duration;
    const tone=context.createOscillator(), gain=context.createGain();
    tone.type=wave;
    tone.frequency.value=hz;
    if(endHz) {
      tone.frequency.setValueAtTime(hz,start);
      tone.frequency.exponentialRampToValueAtTime(endHz,end);
    }
    gain.gain.setValueAtTime(.001,start);
    gain.gain.exponentialRampToValueAtTime(volume,start+.008);
    gain.gain.exponentialRampToValueAtTime(.001,end);
    tone.connect(gain).connect(output);
    activeTones.add(tone);
    tone.onended=()=>{activeTones.delete(tone);tone.disconnect();gain.disconnect();};
    tone.start(start); tone.stop(end);
  }

  function play(kind,count) {
    const now=context.currentTime;
    function playCue(name,start=now) {
      for(const [at,hz,duration,volume,wave,endHz] of cues[name]) voice(start+at,hz,duration,volume,wave,endHz);
    }
    if(kind==='commit') {
      playCue('open');
      playCue('flag',now+.095);
      return;
    }
    const pen=kind==='ink' || kind==='erase';
    const confirmation=kind==='red' || kind==='redErase';
    if(!pen && !confirmation) {playCue(kind);return;}
    // Keep drag feedback responsive and leave no long queue after a fast stroke.
    for(let i=0;i<(pen?Math.min(count,4):1);i++) {
      const start=Math.max(now,nextMark);
      if(start>=now+.18) break;
      playCue(kind,start);
      nextMark=start+(pen ? .024 : .048);
    }
  }

  function flush() {
    if(!enabled || context?.state!=='running') return;
    for(const [kind,count,at] of pendingSounds.splice(0)) if(performance.now()-at<1000) play(kind,count);
  }

  function sound(kind,count=1) {
    if(!enabled || !count) return;
    if(context?.state==='running') {flush();play(kind,count);}
    else {
      if(pendingSounds.length===16) pendingSounds.shift();
      pendingSounds.push([kind,count,performance.now()]);
    }
  }

  function unlock() {
    if(!enabled || resuming) return;
    try {
      if(!context || context.state==='closed') {
        const audio=new Audio(), gain=audio.createGain();
        gain.gain.value=masterVolume;
        gain.connect(audio.destination);
        context=audio; output=gain; nextMark=0;
      }
      if(context.state==='running') {flush();return;}
      resuming=Promise.resolve(context.resume()).then(flush,()=>{}).finally(()=>{resuming=undefined;});
    } catch { /* Audio is optional; another gesture can retry. */ }
  }

  function clickTarget(event) {
    return event.target.closest?.('button,input[type=checkbox],input[type=radio],a[href]');
  }

  // Touch unlocks on pointer release; mouse, right click and keyboard can unlock earlier.
  for(const name of ['pointerdown','pointerup','keydown','contextmenu','click']) {
    document.addEventListener(name,event=>{
      if(!event.isTrusted || name==='pointerdown' && event.pointerType!=='mouse') return;
      if(name==='click' && clickTarget(event)===toggle) return;
      unlock();
    },true);
  }
  document.addEventListener('click',event=>{
    const target=clickTarget(event);
    if(target && target!==toggle && !target.disabled && !target.closest('[inert],[aria-disabled=true],[data-cell],[data-sound-handled]')) sound('click');
  },true);

  function reflect() {
    toggle.setAttribute('aria-pressed',String(enabled));
    toggle.querySelector('use').setAttribute('href',enabled?'#volumeOn':'#volumeOff');
    toggle.title=enabled?'关闭反馈音效':'开启反馈音效';
  }
  toggle.addEventListener('click',()=>{
    if (!Audio) return;
    enabled=!enabled;
    reflect();
    try {
      if(enabled) localStorage.removeItem(preference);
      else localStorage.setItem(preference,'muted');
    } catch {}
    if(!enabled) {
      if(output) output.gain.value=0;
      for(const tone of activeTones) tone.stop();
      pendingSounds.length=0;
      nextMark=0;
      return;
    }
    if(output) output.gain.value=masterVolume;
    unlock();
    sound('enabled');
  });
  reflect();
  return {visual,tile,clearRejection,handoff,sound,longPress};
}
